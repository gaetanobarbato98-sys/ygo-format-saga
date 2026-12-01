"""Bot di test: risponde in modo valido (e un po' sensato) a ogni richiesta del core.

Non e' l'AI del gioco: serve a far arrivare i duelli fino in fondo per testare
motore, regole e mazzi. L'AI vera arriva in M3.
"""
import itertools
import random
import struct

MSG = {
    1: "RETRY", 2: "HINT", 5: "WIN", 10: "SELECT_BATTLECMD", 11: "SELECT_IDLECMD",
    12: "SELECT_EFFECTYN", 13: "SELECT_YESNO", 14: "SELECT_OPTION", 15: "SELECT_CARD",
    16: "SELECT_CHAIN", 18: "SELECT_PLACE", 19: "SELECT_POSITION", 20: "SELECT_TRIBUTE",
    21: "SORT_CHAIN", 22: "SELECT_COUNTER", 23: "SELECT_SUM", 24: "SELECT_DISFIELD",
    25: "SORT_CARD", 26: "SELECT_UNSELECT_CARD", 132: "ROCK_PAPER_SCISSORS",
    140: "ANNOUNCE_RACE", 141: "ANNOUNCE_ATTRIB", 142: "ANNOUNCE_CARD", 143: "ANNOUNCE_NUMBER",
}
SELECT_TYPES = {10, 11, 12, 13, 14, 15, 16, 18, 19, 20, 21, 22, 23, 24, 25, 26, 132, 140, 141, 142, 143}


class Reader:
    def __init__(self, b):
        self.b, self.i = b, 0

    def _r(self, fmt):
        v = struct.unpack_from("<" + fmt, self.b, self.i)
        self.i += struct.calcsize(fmt)
        return v[0]

    u8 = lambda s: s._r("B")
    u16 = lambda s: s._r("H")
    u32 = lambda s: s._r("I")
    i32 = lambda s: s._r("i")
    u64 = lambda s: s._r("Q")

    def loc(self):  # loc_info: controller u8, location u8, sequence u32, position u32
        return self.u8(), self.u8(), self.u32(), self.u32()


def i32(*vals):
    return b"".join(struct.pack("<i", v) for v in vals)


def card_select(indices):
    """Risposta tipo 0 per SELECT_CARD / SELECT_TRIBUTE / SELECT_SUM."""
    return i32(0) + struct.pack("<I", len(indices)) + b"".join(struct.pack("<I", x) for x in indices)


class RandomBot:
    def __init__(self, rng: random.Random, db=None):
        self.rng, self.db = rng, db
        self.idle_actions = 0  # limita le azioni per turno per evitare loop infiniti

    def new_turn(self):
        self.idle_actions = 0

    def respond(self, mtype, payload, attempt):
        r = Reader(payload)
        fn = getattr(self, "on_" + MSG[mtype].lower())
        return fn(r, attempt)

    # --- fasi di gioco -----------------------------------------------------
    def on_select_idlecmd(self, r, attempt):
        r.u8()
        lists = []
        for kind, has_desc, seq8 in ((0, 0, 0), (1, 0, 0), (2, 0, 1), (3, 0, 0), (4, 0, 0), (5, 1, 0)):
            n = r.u32()
            for _ in range(n):
                r.u32(); r.u8(); r.u8()
                r.u8() if seq8 else r.u32()
                if has_desc:
                    r.u64(); r.u8()
            lists.append(n)
        to_bp, to_ep = r.u8(), r.u8()
        self.idle_actions += 1
        choices = []
        if self.idle_actions < 12 and attempt < 5:
            weights = {0: 6, 1: 5, 5: 4, 3: 3, 4: 2, 2: 1}  # summon > spsummon > attiva > set...
            for kind, w in weights.items():
                if lists[kind]:
                    choices += [(kind, i) for i in range(lists[kind])] * w
        if choices and self.rng.random() < 0.85:
            kind, idx = self.rng.choice(choices)
            return i32((idx << 16) | kind)
        if to_bp:
            return i32(6)
        return i32(7)

    def on_select_battlecmd(self, r, attempt):
        r.u8()
        n_chain = r.u32()
        for _ in range(n_chain):
            r.u32(); r.u8(); r.u8(); r.u32(); r.u64(); r.u8()
        n_att = r.u32()
        for _ in range(n_att):
            r.u32(); r.u8(); r.u8(); r.u8(); r.u8()
        to_m2, to_ep = r.u8(), r.u8()
        if n_att and attempt < 3:
            return i32((self.rng.randrange(n_att) << 16) | 1)
        if to_m2 and self.rng.random() < 0.5:
            return i32(2)
        return i32(3 if to_ep else 2)

    # --- scelte semplici ------------------------------------------------------
    def on_select_effectyn(self, r, attempt):
        return i32(1 if attempt == 0 else 0)

    def on_select_yesno(self, r, attempt):
        return i32(1 if attempt == 0 and self.rng.random() < 0.7 else 0)

    def on_select_option(self, r, attempt):
        r.u8()
        n = r.u8()
        return i32(self.rng.randrange(n))

    def on_select_chain(self, r, attempt):
        r.u8(); r.u8()
        forced = r.u8()
        r.u32(); r.u32()
        n = r.u32()
        if n == 0:
            return i32(-1)
        if forced or (attempt == 0 and self.rng.random() < 0.4):
            return i32(self.rng.randrange(n))
        return i32(-1)

    def _cards(self, r, n, extra=None):
        out = []
        for _ in range(n):
            code = r.u32()
            loc = r.loc()
            out.append((code, loc, extra(r) if extra else None))
        return out

    def on_select_card(self, r, attempt):
        r.u8()
        cancel = r.u8()
        mn, mx, n = r.u32(), r.u32(), r.u32()
        k = mn if mn > 0 else 1
        k = min(k, n, mx)
        if k == 0 and cancel:
            return i32(-1)
        return card_select(self.rng.sample(range(n), k))

    def on_select_unselect_card(self, r, attempt):
        r.u8()
        finishable, cancelable = r.u8(), r.u8()
        r.u32(); r.u32()
        n_sel = r.u32()
        self._cards(r, n_sel)
        n_unsel = r.u32()
        if (finishable or cancelable) and (n_sel == 0 or attempt > 0):
            return i32(-1)
        if n_sel:
            return i32(1, self.rng.randrange(n_sel))
        return i32(1, n_sel + self.rng.randrange(n_unsel))

    def on_select_tribute(self, r, attempt):
        r.u8()
        cancel = r.u8()
        mn, mx, n = r.u32(), r.u32(), r.u32()
        params = []
        for _ in range(n):
            r.u32(); r.u8(); r.u8(); r.u32()
            params.append(r.u8())
        for size in range(1, n + 1):
            for combo in itertools.combinations(range(n), size):
                if mn <= sum(params[i] for i in combo) and size <= mx:
                    return card_select(list(combo))
        return i32(-1) if cancel else card_select([0])

    def on_select_sum(self, r, attempt):
        r.u8()
        mode = r.u8()  # 0 = somma esatta, 1 = somma "almeno"
        acc, mn, mx = r.u32(), r.u32(), r.u32()
        must = [p for *_, p in self._cards(r, r.u32(), lambda rr: rr.u32())]
        n = r.u32()
        cand = [p for *_, p in self._cards(r, n, lambda rr: rr.u32())]

        def vals(p):
            lo, hi = p & 0xFFFF, p >> 16
            return {lo, hi} - {0} or {lo}

        def ok(params):
            totals = {0}
            for p in params:
                totals = {t + v for t in totals for v in vals(p)}
            if mode == 0:
                return acc in totals
            return max(totals) >= acc  # approssimazione per "almeno"

        upper = n if mode == 1 else min(n, mx or n)
        for size in range(max(mn, 1) if mode == 0 else 1, upper + 1):
            for combo in itertools.combinations(range(n), size):
                if ok(must + [cand[i] for i in combo]):
                    return card_select(list(combo))
        return card_select(list(range(n)))

    def on_select_place(self, r, attempt, disfield=False):
        player = r.u8()
        count = r.u8()
        flag = r.u32()
        out, used = b"", 0
        # ordine: proprie zone mostri, magie/trappole, poi avversario
        candidates = []
        for owner, base in ((player, 0), (1 - player, 16)):
            for seq in range(7):
                candidates.append((owner, 0x04, seq, 1 << (base + seq)))
            for seq in range(8):
                candidates.append((owner, 0x08, seq, 1 << (base + 8 + seq)))
        if attempt:
            self.rng.shuffle(candidates)
        for owner, loc, seq, bit in candidates:
            if len(out) == 3 * count:
                break
            if not (flag | used) & bit:
                out += bytes([owner, loc, seq])
                used |= bit
        return out

    def on_select_disfield(self, r, attempt):
        return self.on_select_place(r, attempt, True)

    def on_select_position(self, r, attempt):
        r.u8(); r.u32()
        pos = r.u8()
        for p in (0x1, 0x8, 0x4, 0x2):
            if pos & p:
                return i32(p)
        return i32(1)

    def on_select_counter(self, r, attempt):
        r.u8(); r.u16()
        count, n = r.u16(), r.u32()
        have = []
        for _ in range(n):
            r.u32(); r.u8(); r.u8(); r.u8()
            have.append(r.u16())
        out = []
        for h in have:
            take = min(h, count)
            out.append(take)
            count -= take
        return b"".join(struct.pack("<h", x) for x in out)

    def on_sort_chain(self, r, attempt):
        return struct.pack("<b", -1)

    on_sort_card = on_sort_chain

    def on_rock_paper_scissors(self, r, attempt):
        return i32(self.rng.randint(1, 3))

    def on_announce_race(self, r, attempt):
        r.u8()
        count = r.u8()
        avail = r.u64()
        bits = [1 << i for i in range(64) if avail & (1 << i)]
        return struct.pack("<Q", sum(self.rng.sample(bits, count)))

    def on_announce_attrib(self, r, attempt):
        r.u8()
        count = r.u8()
        avail = r.u32()
        bits = [1 << i for i in range(32) if avail & (1 << i)]
        return struct.pack("<I", sum(self.rng.sample(bits, count)))

    def on_announce_number(self, r, attempt):
        r.u8()
        n = r.u8()
        return i32(self.rng.randrange(n))

    def on_announce_card(self, r, attempt):
        # Prototipo: dichiara una carta a caso del database; il core fa RETRY se non valida.
        codes = list(self.db.rows) if self.db else [0]
        return i32(self.rng.choice(codes))
