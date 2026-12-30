#!/usr/bin/env python3
"""Build a fake RAM image (Lua table of memory regions) from a Gen 3 FRLG .sav,
placing party/PC data at the addresses livelevels.lua reads. Used by tests/test_backend.lua and
tests/test_script.lua (run from backends/mgba: `mise run fixture`).

Usage: sav2ram.py <file.sav> <out.lua> [<rom.gba>]
With the ROM, the ROM tables the script reads are included too (base stats, names,
abilities, evolutions, EXP, icons of the party species and of the egg).
The party is also copied into the enemy party, and party slot 1 into box slot 3,
to exercise those code paths.
"""
import json
import os
import struct
import sys

sys.path.insert(0, __import__("os").path.dirname(__file__))
from livelevels_sav import ORDERS, load_sections, parse_mon  # noqa: E402

PLAYER_PARTY_COUNT = 0x02023FA9
ENEMY_PARTY = 0x02023FAC
PLAYER_PARTY = 0x02024204
STORAGE_PTR = 0x03005014  # gPokemonStoragePtr in FRLG+ (vanilla 0x03005010)
GMAIN_INBATTLE = 0x03003529
BATTLE_TYPE_FLAGS = 0x02022ACC
BATTLERS_COUNT = 0x02023B4C
BATTLER_PARTY_IDX = 0x02023B4E
BATTLE_MONS = 0x02023B64  # gBattleMons[4], 0x58 bytes each
BASE_STATS = 0x0827FC20  # ROM gBaseStats (FRLG+)
BASE_STATS_LEN = 440 * 28
ABILITY_NAMES = 0x082778EC  # ROM gAbilityNames (13B each)
ABILITY_DESCS = 0x082777B4  # ROM gAbilityDescriptionPointers
SPECIES_NAMES = 0x0826DB8C  # ROM gSpeciesNames (11B each)
EVOLUTIONS = 0x08284BF0  # ROM gEvolutionTable (5 x 8B per species)
EXP_TABLES = 0x0827EF80  # ROM gExperienceTables [6][101] u32
MON_ICONS = 0x0845CA68  # ROM gMonIconTable (u32 ptr per species)
MON_ICON_PAL_IDX = 0x0845D148  # ROM gMonIconPaletteIndices (u8 per species)
MON_ICON_PALS = 0x0845D300  # ROM gMonIconPaletteTable (8B per palette)
NATIONAL_DEX = 0x08279C9A  # ROM sSpeciesToNationalPokedexNum (u16 per species 1..411)
EGG = 412
TRAINER_OPPONENT_A = 0x0203830E  # u16 gTrainerBattleOpponent_A (FRLG+)
SAVE_BLOCK1_PTR = 0x0300500C  # gSaveBlock1Ptr (FRLG+)
RIVAL_NAME_OFF = 0x3A4C  # SaveBlock1.rivalName
TRAINERS = 0x08264C1C  # ROM gTrainers (40B each)
TRAINER_CLASS_NAMES = 0x082646AC  # ROM gTrainerClassNames (13B each)
ITEMS = 0x08464448  # ROM gItems (44B each, 377 entries)
HELD_ITEM_ICON = 0x084F10F0  # ROM held-item marks (2 tiles of 8x8, 4bpp)
HELD_ITEM_PAL = 0x084F1130  # ROM their palette
BATTLE_MOVES = 0x082788B0  # ROM gBattleMoves (12B each, 355)
MOVE_NAMES = 0x0826ED40  # ROM gMoveNames (13B each, 355)
TYPE_EFFECTIVENESS = 0x08276CFC  # ROM gTypeEffectiveness (3B triplets, 0xFF at the end)
MAP_NAMES = 0x0847C90C  # ROM sMapNames (u32 ptr each, 213)
LEVEL_UP_LEARNSETS = 0x08288C50  # ROM gLevelUpLearnsets (u32 ptr per species to u16 lists, 0xFFFF end)
EGG_MOVES = 0x0828A4C4  # ROM gEggMoves (u16: 20000 + species, moves...; 0xFFFF end)
TMHM_LEARNSETS = 0x0827E6D0  # ROM gTMHMLearnsets (FRLG+: u32 ptr per species to u8 lists, 0xFF end)
MACHINE_MOVES = 0x084F14F0  # ROM sTMHMMoves (u16 per machine, 58)
TUTOR_MOVES = 0x084EFED4  # ROM sTutorMoves (u16 each, 33)
TUTOR_LEARNSETS = 0x084EFF18  # ROM sTutorLearnsets (u64 mask per species)
SAVE_BLOCK2_PTR = 0x03005010  # gSaveBlock2Ptr (FRLG+); trainer ID at +0x0A
FAKE_STORAGE = 0x02029000
FAKE_SAVE_BLOCK2 = 0x02038000  # arbitrary EWRAM spot; only the name and trainer ID are filled
FAKE_SAVE_BLOCK1 = 0x02030000  # arbitrary EWRAM spot; only rivalName is filled  # arbitrary EWRAM spot for the PokemonStorage struct


def main():
    data = open(sys.argv[1], "rb").read()
    secs = load_sections(data)
    team = secs[1]
    count = struct.unpack_from("<I", team, 0x34)[0]
    party = team[0x38:0x38 + 600]
    storage = bytearray(b"".join(secs[s][:0xF80] for s in range(5, 14)))
    # test aid: copy party slot 1 (BoxPokemon part = first 80 bytes) into
    # the current box, slot 3, so the box view has something to show
    cur = storage[0]
    off = 4 + (cur * 30 + 2) * 80
    storage[off:off + 80] = party[:80]
    storage = bytes(storage)
    # gBattleMons for battler 0 (player) and 1 (opponent), both = party slot 1:
    # stats from the party struct, player Atk +1, opponent Def -2 (two Leers)
    # and paralyzed
    mon = parse_mon(party[:100], party=True)
    hp = struct.unpack_from("<H", party, 86)[0]

    # its moves, PP and PP Ups (attacks substructure; ppBonuses = growth byte 8)
    pid0, otid0 = struct.unpack_from("<II", party, 0)
    plain = b"".join(struct.pack("<I", struct.unpack_from("<I", party, 32 + i)[0] ^ pid0 ^ otid0) for i in range(0, 48, 4))
    order = ORDERS[pid0 % 24]
    sub = {order[i]: plain[i * 12:(i + 1) * 12] for i in range(4)}

    def battle_mon(stages, status1=0):
        b = bytearray(0x58)
        b[0x0C:0x14] = sub["A"][0:8]  # moves
        b[0x24:0x28] = sub["A"][8:12]  # PP
        b[0x3B] = sub["G"][8]  # PP Ups
        struct.pack_into("<6H", b, 0, mon["species"], *mon["stats"][1:])
        b[24:32] = bytes(stages)
        struct.pack_into("<H", b, 40, hp)
        struct.pack_into("<H", b, 44, mon["stats"][0])
        struct.pack_into("<I", b, 0x48, struct.unpack_from("<I", party, 0)[0])  # personality
        struct.pack_into("<I", b, 0x4C, status1)
        return bytes(b)
    # opponent: paralyzed (status1 bit 6)
    battle_mons = battle_mon([6, 7, 6, 6, 6, 6, 6, 6]) + battle_mon([6, 6, 4, 6, 6, 6, 6, 6], 0x40)
    regions = {
        PLAYER_PARTY_COUNT: bytes([count]),
        PLAYER_PARTY: party,
        ENEMY_PARTY: party,
        STORAGE_PTR: struct.pack("<I", FAKE_STORAGE),
        GMAIN_INBATTLE: b"\x02",
        # single wild battle, party slot 1 vs enemy slot 1
        BATTLE_TYPE_FLAGS: struct.pack("<I", 0),
        BATTLERS_COUNT: b"\x02",
        BATTLER_PARTY_IDX: struct.pack("<4H", 0, 0, 0, 0),
        BATTLE_MONS: battle_mons,
        FAKE_STORAGE: storage,
        # trainer battles: opponent = trainer 414 (Brock in FRLG+); the rival's
        # name comes from the save (SaveBlock1 = sections 1-4)
        TRAINER_OPPONENT_A: struct.pack("<H", 414),
        SAVE_BLOCK1_PTR: struct.pack("<I", FAKE_SAVE_BLOCK1),
        FAKE_SAVE_BLOCK1 + RIVAL_NAME_OFF:
            b"".join(secs[k][:0xF80] for k in range(1, 5))[RIVAL_NAME_OFF:RIVAL_NAME_OFF + 8],
        # save identity: the trainer ID (SaveBlock2 = section 0)
        SAVE_BLOCK2_PTR: struct.pack("<I", FAKE_SAVE_BLOCK2),
        FAKE_SAVE_BLOCK2: secs[0][0x00:0x09],  # the player's name and gender
        FAKE_SAVE_BLOCK2 + 0x0A: secs[0][0x0A:0x0E],
    }
    if len(sys.argv) > 3:
        rom = open(sys.argv[3], "rb").read()
        off = BASE_STATS - 0x08000000
        regions[BASE_STATS] = rom[off:off + BASE_STATS_LEN]
        # ability names + description pointers, and each description string
        for addr, size in ((ABILITY_NAMES, 78 * 13), (ABILITY_DESCS, 78 * 4),
                           (SPECIES_NAMES, 440 * 11), (EVOLUTIONS, 440 * 40),
                           (EXP_TABLES, 6 * 101 * 4)):
            regions[addr] = rom[addr - 0x08000000:addr - 0x08000000 + size]
        # icons: the tables, the 3 palettes, the graphics of the party and PC species + egg
        for addr, size in ((TRAINERS, 744 * 40), (TRAINER_CLASS_NAMES, 107 * 13), (NATIONAL_DEX, 411 * 2), (MON_ICONS, 440 * 4), (MON_ICON_PAL_IDX, 440), (MON_ICON_PALS, 3 * 8),
                           (ITEMS, 378 * 44),  # one entry past the end: the script finds the end itself
                           (HELD_ITEM_ICON, 64), (HELD_ITEM_PAL, 32),
                           (BATTLE_MOVES, 355 * 12), (MOVE_NAMES, 355 * 13), (MAP_NAMES, 213 * 4)):
            regions[addr] = rom[addr - 0x08000000:addr - 0x08000000 + size]
        end = rom.index(b"\xff", TYPE_EFFECTIVENESS - 0x08000000)
        while (end - (TYPE_EFFECTIVENESS - 0x08000000)) % 3:  # (0xFF inside a triplet: not the end)
            end = rom.index(b"\xff", end + 1)
        regions[TYPE_EFFECTIVENESS] = rom[TYPE_EFFECTIVENESS - 0x08000000:end + 1]
        for k in range(213):
            ptr = struct.unpack_from("<I", rom, MAP_NAMES - 0x08000000 + 4 * k)[0]
            regions.setdefault(ptr, rom[ptr - 0x08000000:ptr - 0x08000000 + 24])
        for k in range(3):
            ptr = struct.unpack_from("<I", rom, MON_ICON_PALS - 0x08000000 + 8 * k)[0]
            regions.setdefault(ptr, rom[ptr - 0x08000000:ptr - 0x08000000 + 32])
        party_species = {m["species"] for i in range(count)
                         if (m := parse_mon(party[i * 100:(i + 1) * 100], party=True))}
        box_species = {m["species"] for b in range(14) for k in range(30)
                       if (m := parse_mon(storage[4 + (b * 30 + k) * 80:4 + (b * 30 + k + 1) * 80]))}
        for sp in sorted(party_species | box_species | {EGG}):
            ptr = struct.unpack_from("<I", rom, MON_ICONS - 0x08000000 + 4 * sp)[0]
            regions.setdefault(ptr, rom[ptr - 0x08000000:ptr - 0x08000000 + 0x400])
        # moves learned: level-up lists, egg moves, TM/HM lists (every species: the catalog has them all)
        regions[LEVEL_UP_LEARNSETS] = rom[LEVEL_UP_LEARNSETS - 0x08000000:LEVEL_UP_LEARNSETS - 0x08000000 + 412 * 4]
        regions[TMHM_LEARNSETS] = rom[TMHM_LEARNSETS - 0x08000000:TMHM_LEARNSETS - 0x08000000 + 412 * 4]
        regions[MACHINE_MOVES] = rom[MACHINE_MOVES - 0x08000000:MACHINE_MOVES - 0x08000000 + 58 * 2]
        regions[TUTOR_MOVES] = rom[TUTOR_MOVES - 0x08000000:TUTOR_MOVES - 0x08000000 + 33 * 2]
        regions[TUTOR_LEARNSETS] = rom[TUTOR_LEARNSETS - 0x08000000:TUTOR_LEARNSETS - 0x08000000 + 412 * 8]
        for sp in range(412):
            ptr = struct.unpack_from("<I", rom, LEVEL_UP_LEARNSETS - 0x08000000 + 4 * sp)[0] - 0x08000000
            end = ptr
            while struct.unpack_from("<H", rom, end)[0] != 0xFFFF:
                end += 2
            regions.setdefault(ptr + 0x08000000, rom[ptr:end + 2])
            ptr = struct.unpack_from("<I", rom, TMHM_LEARNSETS - 0x08000000 + 4 * sp)[0] - 0x08000000
            regions.setdefault(ptr + 0x08000000, rom[ptr:rom.index(b"\xff", ptr) + 1])
        end = EGG_MOVES - 0x08000000
        while struct.unpack_from("<H", rom, end)[0] != 0xFFFF:
            end += 2
        regions[EGG_MOVES] = rom[EGG_MOVES - 0x08000000:end + 2]
        for k in range(78):
            ptr = struct.unpack_from("<I", rom, ABILITY_DESCS - 0x08000000 + 4 * k)[0]
            regions.setdefault(ptr, rom[ptr - 0x08000000:ptr - 0x08000000 + 60])
    # the reference decoding (livelevels_sav.py, independent of the Lua decoder) of
    # the same bytes, for tests/test_structs.lua: party + every PC box slot
    def ref(raw, party):
        m = parse_mon(raw, party=party)
        if m:
            m["pid"] = struct.unpack_from("<I", raw, 0)[0]
        return m
    expected = {
        "party": [ref(party[i * 100:(i + 1) * 100], True) for i in range(count)],
        "boxes": [[ref(storage[4 + (b * 30 + s) * 80:4 + (b * 30 + s + 1) * 80], False) for s in range(30)]
                  for b in range(14)],
    }
    with open(os.path.join(os.path.dirname(sys.argv[2]) or ".", "expected.json"), "w") as f:
        json.dump(expected, f)
    with open(sys.argv[2], "w") as f:
        f.write("return {\n")
        for addr, blob in regions.items():
            f.write(f'  {{0x{addr:08X}, "{"".join(f"\\x{b:02x}" for b in blob)}"}},\n')
        f.write("}\n")


if __name__ == "__main__":
    main()
