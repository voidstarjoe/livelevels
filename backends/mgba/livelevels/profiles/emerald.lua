-- Profile: Pokemon Emerald (USA/Europe), BPEE rev 0 (CRC32 1f1c08fb).
-- Data only: addresses and rules. RAM addresses as in the pokeemerald decomp,
-- confirmed by counting their literals in the ROM; ROM tables found by their
-- contents (tools/find_addrs.py style searches). To check in-game: see the notes.
return {
  id = "emerald",
  family = "emerald",
  name = "Pokemon Emerald",
  gameCode = "AGB-BPEE",
  engine = "gen3",
  generation = 3,
  language = "en",
  -- ROMs checked in the game (CRC32 of the whole ROM); listed in docs/backends/mgba/README.md
  -- (a test keeps the two equal). Other ROMs passing the fingerprint are accepted too.
  verified = {
    { crc32 = "1f1c08fb", edition = "Emerald (USA, Europe)" },
  },
  fingerprint = {
    { addr = 0x083185C8 + 1 * 11, text = "BULBASAUR" }, -- gSpeciesNames[1]
    { addr = 0x0831B6DB + 1 * 13, text = "STENCH" },    -- gAbilityNames[1]
  },
  -- (the rivals, Brendan and May, have fixed names in the ROM: nothing to read from the save)
  -- gBattleTypeFlags of the battles where no Pokemon of the player's is on the field: bit 7, the
  -- Safari Zone (bit 9 is Wally's lesson here: he sends out a Zigzagoon, put in the party meanwhile)
  nobodyFlags = 0x80,
  -- the Day Care (Route 117), in SaveBlock1: DaycareMon = BoxPokemon 80B, mail 56B, u32 steps
  -- @0x88; then offspringPersonality @0x118, stepCounter @0x11C (pokeemerald global.h)
  daycare = {
    monSize = 0x8C,
    steps = 0x88,
    places = {
      { id = "route117", offset = 0x3030, count = 2, eggPid = 0x118, eggSteps = 0x11C },
    },
  },
  moveCount = 355,
  machineCount = 58,
  tmhmFormat = "mask", -- a 64-bit mask per species
  tutorCount = 30,     -- moves taught by people
  tutorBytes = 4,      -- a u32 mask of them per species
  locationCount = 213,
  mapNameStride = 8, mapNameOffset = 4, -- gRegionMapEntries: {x, y, width, height, name ptr}
  rules = {
    ivMax = 31,
    evCapStat = 255,
    evCapTotal = 510,
    maxLevel = 100,
    physicalSpecial = "by-type",
    natureBoost = { 110, 90 },
    hatchAbilities = true,     -- Flame Body / Magma Armor halve the steps to hatch
    timeEvolutions = "clock",  -- Espeon by day, Umbreon at night (the cartridge's clock)
  },
  addr = {
    -- RAM (pokeemerald; refs in the ROM in brackets)
    playerPartyCount  = 0x020244E9, -- u8 (41)
    playerParty       = 0x020244EC, -- 6 x 100B (1091)
    enemyParty        = 0x02024744, -- 6 x 100B (532)
    saveBlock1Ptr     = 0x03005D8C, -- (829)
    saveBlock2Ptr     = 0x03005D90, -- (812)
    pokemonStoragePtr = 0x03005D94, -- (30)
    gMainInBattle     = 0x030026F9, -- gMain (0x030022C0, 794) + 0x439, bit 1 = inBattle
    battleTypeFlags   = 0x02022FEC, -- u32; bit 0 double, bit 3 trainer (428)
    battlersCount     = 0x0202406C, -- u8 (155)
    battlerPartyIdx   = 0x0202406E, -- u16[4] (386)
    battleMons        = 0x02024084, -- 4 x 0x58B (397)
    trainerOpponentA  = 0x02038BCA, -- u16 (121)
    -- ROM
    baseStats         = 0x083203CC, -- gSpeciesInfo, 28B per species (74 refs)
    abilityNames      = 0x0831B6DB, -- 13B each (STENCH = 1)
    abilityDescs      = 0x0831BAD4, -- u32 ptr each
    speciesNames      = 0x083185C8, -- 11B each (132 refs)
    evolutions        = 0x0832531C, -- 5 x 8B per species
    expTables         = 0x0831F72C, -- [6][101] u32 (18 refs)
    trainers          = 0x08310030, -- 40B each (35 refs; ROXANNE = 265, class LEADER = 32)
    trainerClassNames = 0x0830FCD4, -- 13B each (PKMN TRAINER = 0 ... PYRAMID KING)
    nationalDex       = 0x0831DC82, -- u16 per species 1..411 (Shedinja 303 -> 292)
    monIcons          = 0x0857BCA8, -- u32 ptr per species
    monIconPalIdx     = 0x0857C388, -- u8 per species
    monIconPals       = 0x0857C540, -- SpritePalette {ptr, tag 0xDAC0+k} (9 refs)
    items             = 0x085839A0, -- 44B per item (MASTER BALL = 1; 15 refs)
    heldItemIcon      = 0x08615E30, -- held-item marks (SpriteSheet tag 0xD750 at 0x08615EB0)
    heldItemPal       = 0x08615E70,
    battleMoves       = 0x0831C898, -- 12B per move (142 refs)
    moveNames         = 0x0831977C, -- 13B per move (56 refs)
    typeEffectiveness = 0x0831ACE8, -- {atk, def, x10} triplets (10 refs)
    mapNames          = 0x085A147C, -- gRegionMapEntries, 8B each, name ptr at +4 (5 refs; LITTLEROOT TOWN = 0)
    levelUpLearnsets  = 0x0832937C, -- u32 ptr per species (8 refs)
    eggMoves          = 0x0832ADD8, -- u16 list (2 refs)
    tmhmLearnsets     = 0x0831E898, -- u32[2] mask per species (4 refs)
    machineMoves      = 0x08616040, -- u16 per machine (2 refs)
    tutorMoves        = 0x0861500C, -- gTutorMoves, u16 per tutor move (3 refs)
    tutorLearnsets    = 0x08615048, -- sTutorLearnsets, a mask per species (1 ref; the same as pokeemerald's)
  },
}
