#!/usr/bin/env python3
"""Erzeugt web/js/layouts.js aus den XKB-Daten des Systems (Pakete libxkbcommon0, xkb-data).

Je Belegung: Zeichen -> [Taste, Stufe] oder [Tottaste, Stufe, Taste, Stufe].
Stufe: 0 ohne, 1 Umschalt, 2 AltGr, 3 beides. Stufe 3 bleibt außen vor, Windows kennt sie meist nicht.
"""
import ctypes, json, unicodedata
x = ctypes.CDLL('libxkbcommon.so.0'); P = ctypes.c_void_p; U = ctypes.c_uint32
class Names(ctypes.Structure): _fields_ = [(n, ctypes.c_char_p) for n in ('rules', 'model', 'layout', 'variant', 'options')]
x.xkb_context_new.restype = P; x.xkb_keymap_new_from_names.restype = P
x.xkb_keymap_new_from_names.argtypes = [P, ctypes.POINTER(Names), ctypes.c_int]
x.xkb_keymap_key_get_syms_by_level.argtypes = [P, U, U, U, ctypes.POINTER(ctypes.POINTER(U))]
x.xkb_keysym_to_utf32.argtypes = [U]; x.xkb_keysym_to_utf32.restype = U
x.xkb_keysym_get_name.argtypes = [U, ctypes.c_char_p, ctypes.c_size_t]
KEYS = {41: 'Backquote', 12: 'Minus', 13: 'Equal', 26: 'BracketLeft', 27: 'BracketRight', 39: 'Semicolon', 40: 'Quote', 43: 'Backslash', 86: 'IntlBackslash', 51: 'Comma', 52: 'Period', 53: 'Slash', 57: 'Space'}
KEYS |= {2 + i: f'Digit{(i + 1) % 10}' for i in range(10)}
for start, row in ((16, 'QWERTYUIOP'), (30, 'ASDFGHJKL'), (44, 'ZXCVBNM')): KEYS |= {start + i: f'Key{c}' for i, c in enumerate(row)}
DEAD = {'dead_circumflex': ('^', '\u0302'), 'dead_acute': ('´', '\u0301'), 'dead_grave': ('`', '\u0300'), 'dead_diaeresis': ('¨', '\u0308'), 'dead_tilde': ('~', '\u0303')}
ctx = x.xkb_context_new(0)

def build(layout, variant):
    km = x.xkb_keymap_new_from_names(ctx, Names(b'evdev', b'pc105', layout.encode(), variant.encode(), b''), 0)
    direct, dead = {}, {}
    for level in range(3):
        for code, key in KEYS.items():
            syms = ctypes.POINTER(U)()
            if x.xkb_keymap_key_get_syms_by_level(km, code + 8, 0, level, ctypes.byref(syms)) != 1: continue
            buf = ctypes.create_string_buffer(64); x.xkb_keysym_get_name(syms[0], buf, 64); n = buf.value.decode()
            if n in DEAD: dead.setdefault(n, (key, level)); continue
            cp = x.xkb_keysym_to_utf32(syms[0])
            if cp >= 32 and cp != 127: direct.setdefault(chr(cp), (key, level))
    out = {c: list(v) for c, v in direct.items()}
    for n, pos in dead.items():
        plain, comb = DEAD[n]
        out.setdefault(plain, [*pos, 'Space', 0])
        for base in 'aeiouyAEIOUYnN':
            c = unicodedata.normalize('NFC', base + comb)
            if len(c) == 1 and base in direct: out.setdefault(c, [*pos, *direct[base]])
    return dict(sorted(out.items()))

LAYOUTS = [('de', 'Deutsch', 'de', ''), ('de-nd', 'Deutsch ohne Tottasten', 'de', 'nodeadkeys'), ('ch', 'Schweiz (Deutsch)', 'ch', ''), ('us', 'Englisch (USA)', 'us', ''), ('gb', 'Englisch (UK)', 'gb', ''), ('fr', 'Französisch', 'fr', '')]
with open('web/js/layouts.js', 'w') as f:
    f.write('// Erzeugt mit tools/tastatur.py aus den XKB-Daten. Nicht von Hand ändern.\nexport const LAYOUTS = {\n')
    for i, label, l, v in LAYOUTS: f.write(f'  {json.dumps(i)}: {{ label: {json.dumps(label, ensure_ascii=False)}, keys: {json.dumps(build(l, v), ensure_ascii=False, separators=(",", ":"))} }},\n')
    f.write('};\n')
