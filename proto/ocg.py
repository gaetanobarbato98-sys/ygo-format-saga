"""Binding minimale (ctypes) verso ocgcore + lettura database carte e script.

Prototipo M0: serve a validare che il motore giri con le regole di ogni fase.
"""
import ctypes as C
import os
import sqlite3
import struct
from pathlib import Path

# --- costanti principali (da ocgapi_constants.h) ---------------------------
LOCATION_DECK, LOCATION_HAND, LOCATION_MZONE, LOCATION_SZONE = 0x01, 0x02, 0x04, 0x08
LOCATION_GRAVE, LOCATION_REMOVED, LOCATION_EXTRA = 0x10, 0x20, 0x40
POS_FACEUP_ATTACK, POS_FACEDOWN_ATTACK, POS_FACEUP_DEFENSE, POS_FACEDOWN_DEFENSE = 0x1, 0x2, 0x4, 0x8
TYPE_MONSTER, TYPE_SPELL, TYPE_TRAP = 0x1, 0x2, 0x4
TYPE_FUSION, TYPE_SYNCHRO, TYPE_XYZ, TYPE_LINK = 0x40, 0x2000, 0x800000, 0x4000000
TYPE_TOKEN = 0x4000
EXTRA_TYPES = TYPE_FUSION | TYPE_SYNCHRO | TYPE_XYZ | TYPE_LINK

_MR1 = 0x100 | 0x200 | 0x400 | 0x40000 | 0x10000 | 0x80000
DUEL_MODES = {
    # Regole per epoca: il cuore della richiesta "ogni fase ha il suo ruling"
    "GOAT": _MR1 | 0x400000000 | 0x04 | 0x08 | 0x20 | 0x8000000 | 0x10000000
            | 0x20000000 | 0x40000000 | 0x80000000 | 0x100000000 | 0x200000000,
    "MR1": _MR1,
    "MR2": 0x200 | 0x400 | 0x40000 | 0x10000 | 0x80000,
    "MR3": 0x800 | 0x1000 | 0x40000 | 0x10000 | 0x80000,
    "MR4": 0x800 | 0x2000 | 0x40000 | 0x10000 | 0x80000,
    "MR5": 0x800 | 0x2000 | 0x4000 | 0x8000 | 0x20000,
}


class CardData(C.Structure):
    _fields_ = [("code", C.c_uint32), ("alias", C.c_uint32), ("setcodes", C.POINTER(C.c_uint16)),
                ("type", C.c_uint32), ("level", C.c_uint32), ("attribute", C.c_uint32),
                ("race", C.c_uint64), ("attack", C.c_int32), ("defense", C.c_int32),
                ("lscale", C.c_uint32), ("rscale", C.c_uint32), ("link_marker", C.c_uint32)]


class Player(C.Structure):
    _fields_ = [("startingLP", C.c_uint32), ("startingDrawCount", C.c_uint32),
                ("drawCountPerTurn", C.c_uint32)]


DataReader = C.CFUNCTYPE(None, C.c_void_p, C.c_uint32, C.POINTER(CardData))
DataReaderDone = C.CFUNCTYPE(None, C.c_void_p, C.POINTER(CardData))
ScriptReader = C.CFUNCTYPE(C.c_int, C.c_void_p, C.c_void_p, C.c_char_p)
LogHandler = C.CFUNCTYPE(None, C.c_void_p, C.c_char_p, C.c_int)


class DuelOptions(C.Structure):
    _fields_ = [("seed", C.c_uint64 * 4), ("flags", C.c_uint64), ("team1", Player), ("team2", Player),
                ("cardReader", DataReader), ("payload1", C.c_void_p),
                ("scriptReader", ScriptReader), ("payload2", C.c_void_p),
                ("logHandler", LogHandler), ("payload3", C.c_void_p),
                ("cardReaderDone", DataReaderDone), ("payload4", C.c_void_p),
                ("enableUnsafeLibraries", C.c_uint8)]


class NewCardInfo(C.Structure):
    _fields_ = [("team", C.c_uint8), ("duelist", C.c_uint8), ("code", C.c_uint32), ("con", C.c_uint8),
                ("loc", C.c_uint32), ("seq", C.c_uint32), ("pos", C.c_uint32)]


class CardDB:
    """Unisce piu' database .cdb (ufficiale, goat, unofficial/pre-errata)."""

    def __init__(self, paths):
        self.rows, self.names = {}, {}
        for p in paths:
            con = sqlite3.connect(p)
            for row in con.execute("select id, alias, setcode, type, atk, def, level, race, attribute from datas"):
                self.rows.setdefault(row[0], row)
            for cid, name in con.execute("select id, name from texts"):
                self.names.setdefault(cid, name)
            con.close()
        self._keep = {}  # mantiene vivi i buffer setcodes passati al core

    def name(self, code):
        return self.names.get(code, str(code))

    def is_extra(self, code):
        row = self.rows.get(code)
        return bool(row and row[3] & EXTRA_TYPES)

    def fill(self, code, out):
        row = self.rows.get(code)
        if not row:
            out.contents.code = 0
            return
        cid, alias, setcode, typ, atk, df, level, race, attr = row
        sets = [(setcode >> (16 * i)) & 0xFFFF for i in range(4)]
        arr = (C.c_uint16 * 5)(*[s for s in sets if s], 0)
        self._keep[code] = arr
        d = out.contents
        d.code, d.alias, d.setcodes, d.type = cid, alias, C.cast(arr, C.POINTER(C.c_uint16)), typ
        d.level = level & 0xFF
        d.lscale, d.rscale = (level >> 24) & 0xFF, (level >> 16) & 0xFF
        d.attribute, d.race, d.attack = attr, race, atk
        if typ & TYPE_LINK:
            d.defense, d.link_marker = 0, df
        else:
            d.defense, d.link_marker = df, 0


class Core:
    def __init__(self, lib_path, db: CardDB, script_dirs, mode="GOAT", seed=None, log=None):
        self.lib = C.CDLL(str(lib_path))
        self.lib.OCG_CreateDuel.argtypes = [C.POINTER(C.c_void_p), C.POINTER(DuelOptions)]
        self.lib.OCG_DuelNewCard.argtypes = [C.c_void_p, C.POINTER(NewCardInfo)]
        self.lib.OCG_StartDuel.argtypes = [C.c_void_p]
        self.lib.OCG_DuelProcess.argtypes = [C.c_void_p]
        self.lib.OCG_DuelGetMessage.argtypes = [C.c_void_p, C.POINTER(C.c_uint32)]
        self.lib.OCG_DuelGetMessage.restype = C.c_void_p
        self.lib.OCG_DuelSetResponse.argtypes = [C.c_void_p, C.c_char_p, C.c_uint32]
        self.lib.OCG_LoadScript.argtypes = [C.c_void_p, C.c_char_p, C.c_uint32, C.c_char_p]
        self.lib.OCG_DestroyDuel.argtypes = [C.c_void_p]
        self.db = db
        self.script_dirs = [Path(d) for d in script_dirs]
        self.log = log or (lambda s: None)

        # callback: devono restare referenziate finche' il duello vive
        self._cb_card = DataReader(lambda _p, code, out: db.fill(code, out))
        self._cb_done = DataReaderDone(lambda _p, _d: None)
        self._cb_script = ScriptReader(self._read_script)
        self._cb_log = LogHandler(lambda _p, s, t: self.log(f"[core:{t}] {s.decode(errors='replace')}"))

        opts = DuelOptions()
        seed = seed if seed is not None else int.from_bytes(os.urandom(8), "little")
        for i in range(4):
            opts.seed[i] = (seed * (i + 1) * 0x9E3779B97F4A7C15 + i) & 0xFFFFFFFFFFFFFFFF or 1
        opts.flags = DUEL_MODES[mode]
        opts.team1 = Player(8000, 5, 1)
        opts.team2 = Player(8000, 5, 1)
        opts.cardReader, opts.cardReaderDone = self._cb_card, self._cb_done
        opts.scriptReader, opts.logHandler = self._cb_script, self._cb_log
        self.duel = C.c_void_p()
        res = self.lib.OCG_CreateDuel(C.byref(self.duel), C.byref(opts))
        if res != 0:
            raise RuntimeError(f"OCG_CreateDuel fallito: {res}")
        for base in ("constant.lua", "utility.lua"):
            if not self._read_script(None, self.duel, base.encode()):
                raise RuntimeError(f"script base mancante: {base}")

    def _read_script(self, _payload, duel, name):
        fname = Path(name.decode()).name
        for d in self.script_dirs:
            f = d / fname
            if f.exists():
                buf = f.read_bytes()
                return self.lib.OCG_LoadScript(duel, buf, len(buf), name)
        return 0

    def add_card(self, team, code, loc):
        info = NewCardInfo(team, 0, code, team, loc, 0, POS_FACEDOWN_DEFENSE)
        self.lib.OCG_DuelNewCard(self.duel, C.byref(info))

    def load_deck(self, team, main, extra):
        for code in main:
            self.add_card(team, code, LOCATION_DECK)
        for code in extra:
            self.add_card(team, code, LOCATION_EXTRA)

    def start(self):
        self.lib.OCG_StartDuel(self.duel)

    def process(self):
        """Ritorna (stato, [messaggi]) dove ogni messaggio e' bytes (tipo + payload)."""
        status = self.lib.OCG_DuelProcess(self.duel)
        ln = C.c_uint32()
        ptr = self.lib.OCG_DuelGetMessage(self.duel, C.byref(ln))
        raw = C.string_at(ptr, ln.value) if ln.value else b""
        msgs, i = [], 0
        while i < len(raw):
            (size,) = struct.unpack_from("<I", raw, i)
            msgs.append(raw[i + 4:i + 4 + size])
            i += 4 + size
        return status, msgs

    def respond(self, data: bytes):
        self.lib.OCG_DuelSetResponse(self.duel, data, len(data))

    def close(self):
        if self.duel:
            self.lib.OCG_DestroyDuel(self.duel)
            self.duel = None


def load_lflist(path, section):
    """Legge una sezione di un file .lflist.conf -> (whitelist?, {code: max_copie})."""
    allowed, whitelist, inside = {}, False, False
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith("!"):
            inside = line[1:].strip() == section
            continue
        if not inside or not line or line.startswith("#"):
            continue
        if line.startswith("$whitelist"):
            whitelist = True
            continue
        parts = line.split()
        if len(parts) >= 2 and parts[0].isdigit():
            allowed[int(parts[0])] = int(parts[1])
    return whitelist, allowed


def load_ydk(path):
    main, extra, cur = [], [], None
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip() if not line.startswith(("#main", "#extra")) else line.strip()
        if line == "#main":
            cur = main
        elif line == "#extra":
            cur = extra
        elif line.startswith("!side"):
            cur = None
        elif line.isdigit() and cur is not None:
            cur.append(int(line))
    return main, extra
