"""
Chaos test dell'interfaccia: un "giocatore impazzito" clicca ovunque, preme tasti a caso, ridimensiona
la finestra, ricarica a meta' duello, corrompe il salvataggio... e intanto si registra tutto quello che si rompe.

  python3 tools/chaos-test.py [--url http://localhost:4173/] [--seed 1] [--steps 400] [--out /tmp/chaos]
Richiede: pip install playwright (e un Chrome/Chromium).
"""
import argparse, asyncio, json, os, random, time
from playwright.async_api import async_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--url", default="http://localhost:4173/")
ap.add_argument("--seed", type=int, default=1)
ap.add_argument("--steps", type=int, default=400)
ap.add_argument("--out", default="/tmp/chaos")
ap.add_argument("--chrome", default="/usr/bin/google-chrome")
ap.add_argument("--duel", default="", help="parte subito in duello contro questo avversario (es. nico) e fa caos solo li'")
A = ap.parse_args()
os.makedirs(A.out, exist_ok=True)
R = random.Random(A.seed)

VIEWPORTS = [(1600, 900), (1280, 720), (1024, 600), (390, 844), (844, 390), (1920, 1080), (800, 1000)]
KEYS = ["Escape", "Enter", "Tab", "Space", "ArrowLeft", "ArrowRight", "Backspace", "Delete", "a", "1", "F5"]
# elementi che fanno andare avanti il gioco: il "giocatore impazzito" li preferisce, cosi' arriva anche ai duelli
PROGRESS = "[data-act=next]:visible, [data-plus]:visible, [data-act=open]:visible, [data-act=ok]:visible, [data-act=continue]:visible, [data-act=new]:visible, .node:visible, [data-act=go]:visible, [data-act=duel]:visible, [data-id]:visible, .actionable:visible, .menu button:visible, .modal:not(.hidden) button:visible, .pickitem:visible, [data-buy]:visible, [data-act=shop]:visible, .loc-panel button:visible"
CLICKABLE = "button:visible, [data-act]:visible, [data-a]:visible, [data-plus]:visible, [data-minus]:visible, .card:visible, .node:visible, select:visible, input:visible, .zone:visible, .opt:visible, .tab:visible, li:visible"

findings = []
def note(kind, detail, shot=None):
    findings.append({"kind": kind, "detail": str(detail)[:400], "shot": shot, "t": round(time.time() - T0, 1)})
    print(f"[{kind}] {str(detail)[:160]}")

async def layout_check(pg, tag):
    """problemi visivi: scroll orizzontale, pulsanti col testo tagliato, elementi fuori dallo schermo"""
    r = await pg.evaluate("""() => {
      const out = [];
      const W = innerWidth, H = innerHeight;
      if (document.documentElement.scrollWidth > W + 4) out.push(`scroll orizzontale: pagina larga ${document.documentElement.scrollWidth}px su ${W}px`);
      for (const b of document.querySelectorAll('button')) {
        const s = getComputedStyle(b); if (s.display === 'none' || s.visibility === 'hidden' || !b.offsetParent) continue;
        if (b.scrollWidth > b.clientWidth + 2 && s.overflow !== 'visible') out.push(`testo tagliato nel pulsante "${b.textContent.trim().slice(0,30)}"`);
        const rc = b.getBoundingClientRect();
        if (rc.width > 0 && (rc.right > W + 2 || rc.left < -2)) out.push(`pulsante "${b.textContent.trim().slice(0,30)}" fuori dallo schermo (${Math.round(rc.left)}..${Math.round(rc.right)} su ${W})`);
        if (rc.width > 0 && rc.width < 24 && rc.height < 24 && b.textContent.trim()) out.push(`pulsante minuscolo "${b.textContent.trim().slice(0,20)}" ${Math.round(rc.width)}x${Math.round(rc.height)}`);
      }
      const m = document.querySelector('.modal:not(.hidden) .box');
      if (m) { const rc = m.getBoundingClientRect(); if (rc.bottom > H + 2 || rc.top < -2) out.push(`finestra di dialogo esce dallo schermo (alto ${Math.round(rc.top)}, basso ${Math.round(rc.bottom)} su ${H})`); }
      return [...new Set(out)].slice(0, 6);
    }""")
    for x in r:
        note("visivo", f"{tag}: {x}")

async def screen_name(pg):
    return await pg.evaluate("() => { const s = document.querySelector('.screen'); return s ? s.className : (document.querySelector('.duel') ? 'duel' : document.body.innerText.slice(0,40)); }")

async def main():
    global T0
    T0 = time.time()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=A.chrome, args=["--no-sandbox"])
        ctx = await b.new_context(viewport={"width": 1600, "height": 900})
        pg = await ctx.new_page()
        pg.on("pageerror", lambda e: note("errore js", e))
        pg.on("console", lambda m: m.type == "error" and "404" not in m.text and note("console", m.text))
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept() if R.random() < 0.7 else d.dismiss()))
        await pg.goto(A.url + "#debug")
        await pg.wait_for_timeout(4000)
        async def enter_duel():
            # partita nuova "pulita" fino al duello, poi da li' il caos
            await pg.evaluate("() => localStorage.clear()"); await pg.reload(); await pg.wait_for_timeout(2500)
            await pg.click("text=Nuova partita")
            while await pg.query_selector("[data-act=next]"): await pg.click("[data-act=next]")
            for pid in ["monsters", "monsters", "spells", "traps", "traps"]: await pg.click(f"[data-plus={pid}]")
            await pg.click("[data-act=open]"); await pg.wait_for_timeout(800); await pg.click("[data-act=ok]")
            while await pg.query_selector("[data-act=next]"): await pg.click("[data-act=next]")
            await pg.evaluate(f"() => {{ const g = window.__game; const loc = g.c.campaign.locations.find(l => l.opponents.includes('{A.duel}')); g.challenge('{A.duel}', loc); }}")
            await pg.click("[data-act=go]"); await pg.wait_for_timeout(1500)
        if A.duel: await enter_duel()
        last_change, last_html, vp = time.time(), "", VIEWPORTS[0]
        for step in range(A.steps):
            roll = R.random()
            # all'inizio si gioca "quasi normalmente", poi sempre piu' caos
            calm = step < A.steps * 0.35
            if calm and roll >= 0.62: roll = R.random() * 0.62
            try:
                if roll < 0.40 and await pg.query_selector(PROGRESS):
                    els = await pg.query_selector_all(PROGRESS)
                    await R.choice(els).click(timeout=1500)
                elif roll < 0.62:   # clic su un elemento cliccabile a caso
                    els = await pg.query_selector_all(CLICKABLE)
                    if els:
                        el = R.choice(els)
                        if await el.evaluate("e => e.tagName") == "SELECT":
                            opts = await el.evaluate("e => [...e.options].map(o => o.value)")
                            if opts: await el.select_option(R.choice(opts))
                        elif await el.evaluate("e => e.tagName") == "INPUT":
                            await el.fill(R.choice(["", "dark", "zzzz", "'\"<b>x</b>", "999999", "pot of"]))
                        else:
                            await (el.dblclick(timeout=1500) if R.random() < 0.12 else el.click(timeout=1500))
                elif roll < 0.74:  # clic in un punto qualsiasi
                    await pg.mouse.click(R.randint(0, vp[0] - 1), R.randint(0, vp[1] - 1))
                elif roll < 0.80:  # raffica di clic nello stesso punto (doppio premio? doppio acquisto?)
                    els = await pg.query_selector_all("button:visible")
                    if els:
                        el = R.choice(els)
                        for _ in range(R.randint(3, 8)):
                            try: await el.click(timeout=300, no_wait_after=True)
                            except Exception: break
                elif roll < 0.86:
                    k = R.choice(KEYS)
                    if k == "F5": await pg.reload(); await pg.wait_for_timeout(2500)
                    else: await pg.keyboard.press(k)
                elif roll < 0.90:
                    vp = R.choice(VIEWPORTS); await pg.set_viewport_size({"width": vp[0], "height": vp[1]})
                    await pg.wait_for_timeout(200); await layout_check(pg, f"finestra {vp[0]}x{vp[1]} su {await screen_name(pg)}")
                elif roll < 0.93:  # trascina qualcosa da qualche parte
                    await pg.mouse.move(R.randint(0, vp[0]), R.randint(0, vp[1])); await pg.mouse.down()
                    await pg.mouse.move(R.randint(0, vp[0]), R.randint(0, vp[1]), steps=5); await pg.mouse.up()
                elif roll < 0.95:
                    await pg.go_back(); await pg.wait_for_timeout(800)
                    if not pg.url.startswith(A.url): await pg.goto(A.url + "#debug"); await pg.wait_for_timeout(2500)
                elif roll < 0.965:  # ricarica a meta' di qualsiasi cosa
                    await pg.reload(); await pg.wait_for_timeout(2500)
                elif roll < 0.975:  # salvataggio corrotto o vecchio
                    bad = R.choice(['{"broken":', '{}', '{"money":-5,"phases":{"goat":{"started":true}}}', 'null', '{"money":"tanti","phases":[]}'])
                    await pg.evaluate("v => localStorage.setItem('ygo-format-saga:save', v)", bad)
                    await pg.reload(); await pg.wait_for_timeout(2500)
                    txt = await pg.evaluate("() => document.body.innerText.slice(0,200)")
                    if "Error" in txt or "undefined" in txt or "NaN" in txt: note("salvataggio corrotto", f"{bad} -> {txt}")
                else:
                    await pg.wait_for_timeout(R.randint(500, 4000))  # a volte non fare nulla
            except Exception as e:
                if "Timeout" not in str(e) and "not attached" not in str(e) and "detached" not in str(e) and "intercepts" not in str(e):
                    note("playwright", e)
            await pg.wait_for_timeout(R.randint(30, 250))
            if not pg.url.startswith(A.url):
                await pg.goto(A.url + "#debug"); await pg.wait_for_timeout(2500)
            if A.duel and not await pg.query_selector(".board"):
                if await pg.query_selector(".modal:not(.hidden) button"): await pg.click(".modal:not(.hidden) button")
                await pg.wait_for_timeout(500)
                if not await pg.query_selector(".board"):
                    try:
                        await pg.evaluate(f"() => {{ const g = window.__game; const loc = g.c.campaign.locations.find(l => l.opponents.includes('{A.duel}')); g.challenge('{A.duel}', loc); }}")
                        await pg.click("[data-act=go]", timeout=2000); await pg.wait_for_timeout(1000)
                    except Exception: await enter_duel()
            # testo sospetto a schermo
            txt = await pg.evaluate("() => document.body.innerText")
            for bad in ["undefined", "NaN", "[object Object]", "null 🪙", "Infinity"]:
                if bad in txt:
                    i = txt.index(bad); note("testo sospetto", f"'{bad}' a schermo: …{txt[max(0,i-60):i+40]!r}…")
            # blocco: il duello e' fermo, non tocca all'AI e non c'e' niente da scegliere
            html = await pg.evaluate("() => document.body.innerHTML.length + '|' + (document.querySelector('.log')?.innerText.length || 0)")
            if html != last_html: last_html, last_change = html, time.time()
            elif time.time() - last_change > 45:
                state = await pg.evaluate("() => ({duel: !!document.querySelector('.duel'), status: document.querySelector('.status, .bar')?.innerText?.slice(0,80), modal: !!document.querySelector('.modal:not(.hidden)'), sel: document.querySelectorAll('.selectable, .can').length})")
                if state["duel"] and not state["modal"] and state["sel"] == 0:
                    shot = f"{A.out}/stuck_{A.seed}_{step}.png"; await pg.screenshot(path=shot)
                    note("duello bloccato?", state, shot)
                last_change = time.time()
            if step % 50 == 0:
                await pg.screenshot(path=f"{A.out}/s{A.seed}_{step:04d}.png")
                await layout_check(pg, f"passo {step} su {await screen_name(pg)}")
        await pg.screenshot(path=f"{A.out}/s{A.seed}_end.png")
        await b.close()
    uniq = {}
    for f in findings: uniq.setdefault((f["kind"], f["detail"][:90]), f)
    json.dump(list(uniq.values()), open(f"{A.out}/findings_{A.seed}.json", "w"), ensure_ascii=False, indent=1)
    print(f"\n== seed {A.seed}: {len(findings)} segnalazioni, {len(uniq)} distinte ==")
    for (k, d), f in uniq.items(): print(f" - [{k}] {d}")

asyncio.run(main())
