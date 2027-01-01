-- Profile: Pokemon FRLG+ (Deokishisu), built on FireRed US 1.0.
-- Data only: addresses and rules. Derived with tools/find_addrs.py and
-- checked in-game. EWRAM variables are vanilla FireRed - 0x80; the IWRAM
-- save pointers are vanilla + 4.
return {
  id = "frlgplus",
  -- the game the saves belong to: stays the same across versions of the ROM
  -- (a new FRLG+ release changes the romId, maybe the profile, not the family)
  family = "frlgplus",
  name = "Pokemon FRLG+",
  gameCode = "AGB-BPRE",
  engine = "gen3",
  generation = 3,
  language = "en",
  -- FRLG+ shares its game code with vanilla FireRed: these ROM texts must be
  -- found at these addresses (they are elsewhere in the vanilla ROM)
  -- ROMs checked in the game (CRC32 of the whole ROM); listed in docs/backends/mgba/README.md
  -- (a test keeps the two equal). Other ROMs passing the fingerprint are accepted too.
  verified = {
    { crc32 = "964763c0", edition = "the latest FRLG+ patch on FireRed (USA) 1.0" },
  },
  fingerprint = {
    { addr = 0x0826DB8C + 1 * 11, text = "BULBASAUR" }, -- gSpeciesNames[1]
    { addr = 0x082778EC + 1 * 13, text = "STENCH" },    -- gAbilityNames[1]
  },
  -- trainer classes whose name is the rival's (the player's choice, in the save)
  rivalClasses = { [81] = true, [89] = true, [90] = true }, -- RIVAL, RIVAL, CHAMPION
  rivalNameOffset = 0x3A4C, -- in SaveBlock1
  -- gBattleTypeFlags of the battles where no Pokemon of the player's is on the field: bit 7, the
  -- Safari Zone (the game zeroes gBattleMons[0]; seen in the game 2027-01-01: flags 0x84); bit 9,
  -- the old man's catching lesson (gBattleMons[0] holds the player's first one, never sent out)
  nobodyFlags = 0x280,
  -- the Safari Zone's battles: gBattleStruct's bytes safariRockThrowCounter, safariBaitThrowCounter,
  -- safariEscapeFactor, safariCatchFactor, in this order (seen in the game: 6 0 5 18 for a Rhyhorn
  -- after a rock)
  safariBytes = 0x79,
  -- the Day Cares, in SaveBlock1 (FRLG+ include/global.h; offsets checked by the ROM's literals
  -- and, Route 5, in the game 2026-12-16). DaycareMon = BoxPokemon 80B, mail 56B, u32 steps @0x88.
  daycare = {
    monSize = 0x8C,
    steps = 0x88,
    places = {
      { id = "route5", offset = 0x3C98, count = 1 },  -- route5DayCareMon: one Pokemon, no eggs
      -- daycare.mons[2] (FRLG+ header comment says 0x2F80: stale); after the 2 mons
      -- offspringPersonality (not 0 = an egg is waiting) and stepCounter (u8: every egg in
      -- the party loses a cycle when it hits 255)
      { id = "fourIsland", offset = 0x2F7C, count = 2, eggPid = 0x118, eggSteps = 0x11C },
    },
  },
  moveCount = 355,     -- move IDs 1..354
  machineCount = 58,   -- TM01..TM50, HM01..HM08
  tmhmFormat = "list", -- FRLG+ change: a u8 list of machines per species (vanilla: a 64-bit mask)
  tutorCount = 33,     -- moves taught by people: FRLG+ has more than FireRed's 15 (Emerald's and three more)
  tutorBytes = 8,      -- a species' mask of them: u64 (FRLG+), u32 (Emerald)
  -- three more in the game's code, not in its tables (party_menu.c CanLearnTutorMove): Frenzy Plant,
  -- Blast Burn, Hydro Cannon, each for one species
  tutorExtra = { { move = 338, species = 3 }, { move = 307, species = 6 }, { move = 308, species = 9 } },
  locationCount = 213, -- map sections with a name (the met location of a Pokemon)
  rules = {
    ivMax = 31,
    evCapStat = 252, -- FRLG+ change; vanilla Gen 3 is 255
    evCapTotal = 510,
    maxLevel = 100,
    physicalSpecial = "by-type",
    natureBoost = { 110, 90 },
    -- FRLG+ changes (src/daycare.c, pokemon.c): Flame Body / Magma Armor in the party
    -- halve the steps to hatch (vanilla FRLG: no effect); the "day"/"night"
    -- friendship evolutions (Espeon, Umbreon) need outdoors / indoors instead
    -- (vanilla FRLG has no clock: they never happen)
    hatchAbilities = true,
    timeEvolutions = "location",
  },
  addr = {
    -- RAM
    playerPartyCount  = 0x02023FA9, -- u8       (vanilla 0x02024029)
    enemyParty        = 0x02023FAC, -- 6 x 100B (vanilla 0x0202402C)
    playerParty       = 0x02024204, -- 6 x 100B (vanilla 0x02024284)
    pokemonStoragePtr = 0x03005014, -- ptr to PokemonStorage (vanilla 0x03005010; in FRLG+
                                    -- 0x03005010 is gSaveBlock2Ptr, whose +0 is the player name)
    gMainInBattle     = 0x03003529, -- gMain+0x439, bit 1 = inBattle (same as vanilla)
    battleStructPtr   = 0x02023F68, -- gBattleStruct (275; vanilla 0x02023FE8)
    safariBalls       = 0x0203977C, -- u8 gNumSafariBalls, 30 at the entrance; the steps left (u16, 600) follow
    battleTypeFlags   = 0x02022ACC, -- u32; bit 0 = double, bit 3 = trainer (vanilla 0x02022B4C)
    questLogState     = 0x0203ABEA, -- u8 gQuestLogState: 2/3 = replaying the recap at the start of
                                    -- a session, when the game swaps fake party/PC data into RAM
                                    -- (vanilla 0x0203ADFA; found by its neighbors' literals and
                                    -- 22 `== 2` compares in the ROM)
    battlersCount     = 0x02023B4C, -- u8; 2 = single, 4 = double (vanilla 0x02023BCC)
    battlerPartyIdx   = 0x02023B4E, -- u16[4] party slot per battler; even = player (vanilla 0x02023BCE)
    battleMons        = 0x02023B64, -- gBattleMons[4], 0x58B each (vanilla 0x02023BE4)
    trainerOpponentA  = 0x0203830E, -- u16 gTrainerBattleOpponent_A (vanilla 0x020386AE; found next
                                    -- to the gTrainers literals; to check in-game)
    saveBlock1Ptr     = 0x0300500C, -- gSaveBlock1Ptr (vanilla 0x03005008); rivalName at +0x3A4C
    saveBlock2Ptr     = 0x03005010, -- gSaveBlock2Ptr (vanilla 0x0300500C); trainer ID (u32) at +0x0A
    -- ROM
    baseStats         = 0x0827FC20, -- gBaseStats, 28B per species (vanilla 0x08254784)
    abilityNames      = 0x082778EC, -- gAbilityNames, 13B per ability
    abilityDescs      = 0x082777B4, -- gAbilityDescriptionPointers, u32 per ability
    speciesNames      = 0x0826DB8C, -- gSpeciesNames, 11B per species
    evolutions        = 0x08284BF0, -- gEvolutionTable, 5 x 8B per species
    expTables         = 0x0827EF80, -- gExperienceTables, [6 growth rates][101 levels] u32
    trainers          = 0x08264C1C, -- gTrainers, 40B each: class u8 @1, name 12B @4 (Brock = 414)
    trainerClassNames = 0x082646AC, -- gTrainerClassNames, 13B each (LEADER = 84)
    nationalDex       = 0x08279C9A, -- sSpeciesToNationalPokedexNum, u16 per species 1..411
    monIcons          = 0x0845CA68, -- gMonIconTable, u32 ptr per species (4bpp, 2 frames of 32x32)
    monIconPalIdx     = 0x0845D148, -- gMonIconPaletteIndices, u8 per species
    monIconPals       = 0x0845D300, -- gMonIconPaletteTable, 8B SpritePalette {u32 ptr, u16 tag, u16}
    items             = 0x08464448, -- gItems, 44B per item: name 14B @0, id u16 @14 (377 entries,
                                    -- unused ones "????????" with id 0)
    heldItemIcon      = 0x084F10F0, -- the party menu's held-item marks: 4bpp, 2 tiles of 8x8
                                    -- (item, mail); found by its SpriteSheet {ptr, 0x40, tag 0xD750}
    heldItemPal       = 0x084F1130, -- their palette (SpritePalette tag 0xD750)
    battleMoves       = 0x082788B0, -- gBattleMoves, 12B per move: effect, power, type, accuracy, PP,
                                    -- effect chance, target, priority, flags (Pound 40/100/35)
    moveNames         = 0x0826ED40, -- gMoveNames, 13B per move (355 with the empty 0, last PSYCHO BOOST)
    typeEffectiveness = 0x08276CFC, -- gTypeEffectiveness: {attacker, defender, x10} triplets, 0xFE
                                    -- before the ones Foresight ignores, 0xFF at the end (110 pairs)
    mapNames          = 0x0847C90C, -- sMapNames, u32 ptr per map section (213; PALLET TOWN = 0x58)
    levelUpLearnsets  = 0x08288C50, -- gLevelUpLearnsets, u32 ptr per species to u16 (level << 9 | move),
                                    -- 0xFFFF at the end (5 refs; Bulbasaur 1 Tackle, 4 Growl, 7 Leech Seed)
    eggMoves          = 0x0828A4C4, -- gEggMoves, u16: 20000 + species, its moves...; 0xFFFF at the end
                                    -- (2 refs; 165 species, 1138 entries as in FRLG+'s egg_moves.h)
    tmhmLearnsets     = 0x0827E6D0, -- gTMHMLearnsets, u32 ptr per species to a u8 list of machines,
                                    -- 0xFF at the end (1 ref; Bulbasaur TM06 TM09 TM10...)
    machineMoves      = 0x084F14F0, -- sTMHMMoves, u16 move per machine (2 refs; Focus Punch, Dragon
                                    -- Claw, Water Pulse...; HMs Cut Fly Surf Strength Flash Rock Smash
                                    -- Waterfall Dive)
    tutorMoves        = 0x084EFED4, -- sTutorMoves, u16 per tutor move (1 ref; Mega Punch, Swords Dance...)
    tutorLearnsets    = 0x084EFF18, -- sTutorLearnsets, a mask per species (1 ref; the same as FRLG+'s
                                    -- tutor_learnsets.h for all 386 species)
  },
}
