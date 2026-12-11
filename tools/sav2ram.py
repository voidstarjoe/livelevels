#!/usr/bin/env python3
"""Build a fake RAM image (Lua table of memory regions) from a Gen 3 FRLG .sav,
placing party/PC data at the addresses ivev.lua reads. Used by tests/test.lua.

Usage: sav2ram.py <file.sav> <out.lua> [<rom.gba>]
With the ROM, the base stats table (EV yields, abilities) and ability names/descriptions are included too.
The party is also copied into the enemy party, and party slot 1 into box slot 3,
to exercise those code paths.
"""
import struct
import sys

sys.path.insert(0, __import__("os").path.dirname(__file__))
from ivev_sav import load_sections, parse_mon  # noqa: E402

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
FAKE_STORAGE = 0x02029000  # arbitrary EWRAM spot for the PokemonStorage struct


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
    mon = parse_mon(party[:100], party=True)
    hp = struct.unpack_from("<H", party, 86)[0]

    def battle_mon(stages):
        b = bytearray(0x58)
        struct.pack_into("<6H", b, 0, mon["species"], *mon["stats"][1:])
        b[24:32] = bytes(stages)
        struct.pack_into("<H", b, 40, hp)
        struct.pack_into("<H", b, 44, mon["stats"][0])
        return bytes(b)
    battle_mons = battle_mon([6, 7, 6, 6, 6, 6, 6, 6]) + battle_mon([6, 6, 4, 6, 6, 6, 6, 6])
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
        for k in range(78):
            ptr = struct.unpack_from("<I", rom, ABILITY_DESCS - 0x08000000 + 4 * k)[0]
            regions.setdefault(ptr, rom[ptr - 0x08000000:ptr - 0x08000000 + 60])
    with open(sys.argv[2], "w") as f:
        f.write("return {\n")
        for addr, blob in regions.items():
            f.write(f'  {{0x{addr:08X}, "{"".join(f"\\x{b:02x}" for b in blob)}"}},\n')
        f.write("}\n")


if __name__ == "__main__":
    main()
