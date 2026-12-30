#!/usr/bin/env python3
"""Re-derive the EWRAM party addresses from a FireRed-based ROM.

Counts 32-bit literals in the ROM and looks for a pair (gEnemyParty, gPlayerParty)
with gPlayerParty = gEnemyParty + 0x258 (6 * 100 bytes), both heavily referenced.
gPlayerPartyCount is gEnemyParty - 3. Also reports refs to vanilla IWRAM addresses.
Usage: find_addrs.py <rom.gba>
"""
import collections
import struct
import sys

d = open(sys.argv[1], "rb").read()
print("header:", d[0xA0:0xB0])
c = collections.Counter()
for i in range(0, len(d) - 3, 4):
    v = struct.unpack_from("<I", d, i)[0]
    if 0x02000000 <= v < 0x03008000:
        c[v] += 1
pairs = sorted(((n + c[a + 0x258], a) for a, n in c.items()
                if n > 20 and c.get(a + 0x258, 0) > 20 and a < 0x02040000), reverse=True)
for score, a in pairs[:3]:
    print(f"gEnemyParty 0x{a:08X} ({c[a]} refs)  gPlayerParty 0x{a + 0x258:08X} "
          f"({c[a + 0x258]} refs)  gPlayerPartyCount 0x{a - 3:08X} ({c[a - 3]} refs)")
# IWRAM save pointers: vanilla gSaveBlock1Ptr/gSaveBlock2Ptr/gPokemonStoragePtr =
# 0x03005008/0C/10. In FRLG+ they are shifted by +4 (0C/10/14): the most
# referenced one is gSaveBlock1Ptr, the next two follow it. Counts are shown
# for the neighbourhood so a further shift is visible. (A ref count alone does
# not say *what* a pointer points to: check in-game, e.g. the PC box pane.)
for a in range(0x03005004, 0x0300501C, 4):
    print(f"IWRAM 0x{a:08X}: {c[a]} refs")
sb1 = max(range(0x03005004, 0x0300501C, 4), key=lambda a: c[a])
print(f"=> gSaveBlock1Ptr 0x{sb1:08X}, gSaveBlock2Ptr 0x{sb1 + 4:08X}, gPokemonStoragePtr 0x{sb1 + 8:08X}")
print(f"gMain vanilla 0x030030F0: {c[0x030030F0]} refs")

# gBaseStats (ROM): 28-byte entries indexed by species; find species 1-3
# (Bulbasaur line) by their base stats. EV yield = u16 at +10 of each entry.
BULBA = bytes([45, 49, 49, 45, 65, 65, 12, 3])
i = d.find(BULBA)
while i != -1:
    base = i - 28
    if (list(d[base + 56:base + 62]) == [60, 62, 63, 60, 80, 80]
            and list(d[base + 84:base + 90]) == [80, 82, 83, 80, 100, 100]):
        addr = 0x08000000 + base
        print(f"gBaseStats 0x{addr:08X} ({d.count(struct.pack('<I', addr))} refs)")
    i = d.find(BULBA, i + 1)


def enc(s):
    """Gen 3 text encoding for A-Z, a-z, space, '.'."""
    out = []
    for ch in s:
        if "A" <= ch <= "Z":
            out.append(0xBB + ord(ch) - 65)
        elif "a" <= ch <= "z":
            out.append(0xD5 + ord(ch) - 97)
        elif ch == ".":
            out.append(0xAD)
        else:
            out.append(0)
    return bytes(out)


def refs(addr):
    return d.count(struct.pack("<I", addr))


# gSpeciesNames: 11B per species, BULBASAUR (1) followed by IVYSAUR (2)
i = d.find(enc("BULBASAUR") + b"\xff")
while i != -1:
    if d[i + 11:i + 18] == enc("IVYSAUR"):
        a = 0x08000000 + i - 11
        print(f"gSpeciesNames 0x{a:08X} ({refs(a)} refs)")
        break
    i = d.find(enc("BULBASAUR") + b"\xff", i + 1)

# gEvolutionTable: 5 x {u16 method, u16 param, u16 target, u16 pad} per species
i = d.find(struct.pack("<HHHH", 4, 16, 2, 0))  # Bulbasaur: level 16 -> Ivysaur
while i != -1:
    base = i - 40
    if d[base + 16 * 40:base + 16 * 40 + 8] == struct.pack("<HHHH", 4, 18, 17, 0):  # Pidgey
        a = 0x08000000 + base
        print(f"gEvolutionTable 0x{a:08X} ({refs(a)} refs)")
        break
    i = d.find(struct.pack("<HHHH", 4, 16, 2, 0), i + 1)

# gAbilityNames: 13B each, entry 1 = STENCH; descriptions: u32 pointers,
# entry 67 (TORRENT) -> "Ups WATER moves in a pinch."
i = d.find(enc("STENCH") + b"\xff")
if i != -1:
    a = 0x08000000 + i - 13
    print(f"gAbilityNames 0x{a:08X} ({refs(a)} refs)")
t = d.find(enc("Ups WATER moves in a pinch.") + b"\xff")
if t != -1:
    p = d.find(struct.pack("<I", 0x08000000 + t))
    while p != -1:
        base = p - 67 * 4
        ptrs = struct.unpack_from("<78I", d, base)
        if all(0x08000000 <= x < 0x0A000000 for x in ptrs):
            a = 0x08000000 + base
            print(f"gAbilityDescriptionPointers 0x{a:08X} ({refs(a)} refs)")
            break
        p = d.find(struct.pack("<I", 0x08000000 + t), p + 1)

# Pokemon icons: gMonIconPaletteTable = SpritePalette {u32 ptr, u16 tag, u16} with
# tags 0xDAC0, 0xDAC1, ...; right before it gMonIconPaletteIndices (u8 per
# species, 440) and before that gMonIconTable (u32 ptr per species, 440).
for i in range(0, len(d) - 24, 4):
    tags = [struct.unpack_from("<H", d, i + 4 + 8 * k)[0] for k in range(2)]
    if tags == [0xDAC0, 0xDAC1] and 0x08000000 <= struct.unpack_from("<I", d, i)[0] < 0x0A000000:
        pal = 0x08000000 + i
        idx = pal - 440
        table = idx - 440 * 4
        ok = all(x <= 5 for x in d[idx - 0x08000000:pal - 0x08000000])
        print(f"gMonIconPaletteTable 0x{pal:08X} ({refs(pal)} refs)  gMonIconPaletteIndices 0x{idx:08X} "
              f"({'ok' if ok else 'CHECK'})  gMonIconTable 0x{table:08X} ({refs(table)} refs)")
        break

# sSpeciesToNationalPokedexNum: u16 per internal species 1..411; starts 1, 2, ..., 251
seq = b"".join(struct.pack("<H", n) for n in range(1, 252))
i = d.find(seq)
if i != -1:
    a = 0x08000000 + i
    shedinja = struct.unpack_from("<H", d, i + (303 - 1) * 2)[0]
    print(f"sSpeciesToNationalPokedexNum 0x{a:08X} ({refs(a)} refs; Shedinja 303 -> #{shedinja}, expected 292)")

# Trainers: gTrainerClassNames (13B, LEADER = class 84), gTrainers (40B, name
# at +4, LEADER BROCK = trainer 414) right after it; gTrainerBattleOpponent_A
# = the EWRAM literal found most often next to the gTrainers literals (it is
# not at a fixed shift from vanilla). The rival's name: gSaveBlock1Ptr + 0x3A4C.
i = d.find(enc("BROCK") + b"\xff")
while i != -1:
    base = i - 4 - 414 * 40
    if base > 0 and refs(0x08000000 + base) > 5 and d[i - 3] == 84:
        trainers = 0x08000000 + base
        # the class names table (107 x 13B) ends where gTrainers starts
        cls = d.find(enc("LEADER") + b"\xff", base - 2000, base)
        while cls != -1 and not 0 <= base - (cls - 84 * 13 + 107 * 13) < 4:
            cls = d.find(enc("LEADER") + b"\xff", cls + 1, base)
        print(f"gTrainers 0x{trainers:08X} ({refs(trainers)} refs)  gTrainerClassNames 0x{0x08000000 + cls - 84 * 13:08X}")
        near = collections.Counter()
        lit = struct.pack("<I", trainers)
        j = d.find(lit)
        while j != -1:
            for off in range(-24, 28, 4):
                v = struct.unpack_from("<I", d, j + off)[0]
                if 0x02030000 <= v < 0x02040000:
                    near[v] += 1
            j = d.find(lit, j + 1)
        for a, n in near.most_common(2):
            print(f"  gTrainerBattleOpponent_A candidate 0x{a:08X} ({n} times next to gTrainers, {c[a]} refs)")
        break
    i = d.find(enc("BROCK") + b"\xff", i + 1)


# Moves learned (breeding): find Bulbasaur's lists by their first entries, then
# the pointer tables (entries 0 and 1 both point to Bulbasaur's list).
def find_all(b):
    out, i = [], d.find(b)
    while i >= 0:
        out.append(i)
        i = d.find(b, i + 1)
    return out


def u16s(*v):
    return struct.pack("<%dH" % len(v), *v)


# gLevelUpLearnsets: u16 (level << 9 | move): 1 Tackle, 4 Growl, 7 Leech Seed, 10 Vine Whip
for off in find_all(u16s((1 << 9) | 33, (4 << 9) | 45, (7 << 9) | 73, (10 << 9) | 22)):
    for p in find_all(struct.pack("<I", 0x08000000 + off)):
        if refs(0x08000000 + p - 4):
            print(f"gLevelUpLearnsets 0x{0x08000000 + p - 4:08X} ({refs(0x08000000 + p - 4)} refs)")
# gEggMoves: 20000 + species, then its moves (Bulbasaur: Light Screen, Skull Bash, Safeguard, Charm)
for off in find_all(u16s(20001, 113, 130, 219, 204)):
    print(f"gEggMoves 0x{0x08000000 + off:08X} ({refs(0x08000000 + off)} refs)")
# sTMHMMoves: Focus Punch, Dragon Claw, Water Pulse, Calm Mind, Roar
for off in find_all(u16s(264, 337, 352, 347, 46)):
    print(f"sTMHMMoves 0x{0x08000000 + off:08X} ({refs(0x08000000 + off)} refs)")
# gTMHMLearnsets, FRLG+ format: u8 machine list per species, 0xFF at the end
# (Bulbasaur TM06 TM09 TM10 TM11 TM17...); vanilla Gen 3 uses a 64-bit mask instead
for off in find_all(bytes([5, 8, 9, 10, 16, 18, 20, 21, 26, 31, 35, 41, 42, 43, 44, 50, 53, 54, 55, 0xFF])):
    for p in find_all(struct.pack("<I", 0x08000000 + off)):
        if refs(0x08000000 + p - 4):
            print(f"gTMHMLearnsets 0x{0x08000000 + p - 4:08X} ({refs(0x08000000 + p - 4)} refs; list format)")
# sTutorMoves: Mega Punch, Swords Dance, Mega Kick, Body Slam (a u16 each); sTutorLearnsets (a mask per
# species, u32 or u64) starts at the next word with references
for off in find_all(u16s(5, 14, 25, 34)):
    print(f"sTutorMoves 0x{0x08000000 + off:08X} ({refs(0x08000000 + off)} refs)")
    for p in range(off + 30, off + 80):
        if p % 4 == 0 and refs(0x08000000 + p):
            print(f"sTutorLearnsets 0x{0x08000000 + p:08X} ({refs(0x08000000 + p)} refs)")
