-- ivev.lua — live IV/EV viewer for Pokemon FRLG+ (FireRed base) in mGBA 0.10+
--
-- Load in mGBA: Tools -> Scripting -> File -> Load script.
-- Shows two text panes in the scripting window, refreshed automatically:
--   "IV/EV Party"    party + opponent (current/last battle)
--   "IV/EV Box"      the PC box currently selected
-- Read-only: never writes to game memory.

------------------------------------------------------------------------
-- RAM addresses (FRLG+ build; EWRAM vars are vanilla FireRed - 0x80)
------------------------------------------------------------------------
local ADDR = {
  playerPartyCount = 0x02023FA9, -- u8       (vanilla 0x02024029)
  enemyParty       = 0x02023FAC, -- 6 x 100B (vanilla 0x0202402C)
  playerParty      = 0x02024204, -- 6 x 100B (vanilla 0x02024284)
  pokemonStoragePtr = 0x03005014, -- ptr to struct PokemonStorage (vanilla 0x03005010; in FRLG+
                                  -- 0x03005010 is gSaveBlock2Ptr, whose +0 is the player name)
  gMainInBattle    = 0x03003529, -- gMain+0x439, bit 1 = inBattle (same as vanilla)
  battleTypeFlags  = 0x02022ACC, -- u32; bit 0 = double, bit 3 = trainer (vanilla 0x02022B4C)
  battlersCount    = 0x02023B4C, -- u8; 2 = single, 4 = double (vanilla 0x02023BCC)
  battlerPartyIdx  = 0x02023B4E, -- u16[4] party slot of each battler; even = player,
                                 -- odd = opponent (vanilla 0x02023BCE)
  baseStats        = 0x0827FC20, -- ROM: gBaseStats, 28B per species (vanilla 0x08254784)
  abilityNames     = 0x082778EC, -- ROM: gAbilityNames, 13B per ability
  abilityDescs     = 0x082777B4, -- ROM: gAbilityDescriptionPointers, u32 per ability
  speciesNames     = 0x0826DB8C, -- ROM: gSpeciesNames, 11B per species
  evolutions       = 0x08284BF0, -- ROM: gEvolutionTable, 5 x 8B per species
  expTables        = 0x0827EF80, -- ROM: gExperienceTables, [6 growth rates][101 levels] u32
  battleMons       = 0x02023B64, -- gBattleMons[4], 0x58B each (vanilla 0x02023BE4)
}

local REFRESH_FRAMES = 30   -- ~0.5 s at 60 fps
local BUF_COLS, BUF_ROWS = 110, 400 -- text buffer size (mGBA default 80x24)
local PARTY_SIZE = 100
local BOX_MON_SIZE = 80
local BOX_COUNT, BOX_SLOTS = 14, 30
local BASE_STATS_SIZE, MAX_SPECIES = 28, 440 -- internal species IDs go up to 411
local ABILITY_NAME_SIZE, NUM_ABILITIES = 13, 78
local SPECIES_NAME_SIZE = 11
local EVO_ENTRY_SIZE, EVOS_PER_SPECIES = 8, 5 -- {u16 method, u16 param, u16 target, u16 pad}
local BATTLE_MON_SIZE = 0x58 -- struct BattlePokemon
local EXP_BAR_CELLS = 20

------------------------------------------------------------------------
-- Static tables
------------------------------------------------------------------------
local ORDERS = { "GAEM", "GAME", "GEAM", "GEMA", "GMAE", "GMEA", "AGEM", "AGME",
  "AEGM", "AEMG", "AMGE", "AMEG", "EGAM", "EGMA", "EAGM", "EAMG",
  "EMGA", "EMAG", "MGAE", "MGEA", "MAGE", "MAEG", "MEGA", "MEAG" }
local NATURES = { "Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile",
  "Relaxed", "Impish", "Lax", "Timid", "Hasty", "Serious", "Jolly",
  "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash", "Calm",
  "Gentle", "Sassy", "Careful", "Quirky" }
-- IV/EV/stat order in memory: HP Atk Def Spe SpA SpD
local STATS = { "HP", "Atk", "Def", "Spe", "SpA", "SpD" }
-- nature boost/penalty order: Atk Def Spe SpA SpD
local NAT_STATS = { "Atk", "Def", "Spe", "SpA", "SpD" }
local HP_TYPES = { "Fighting", "Flying", "Poison", "Ground", "Rock", "Bug",
  "Ghost", "Steel", "Fire", "Water", "Grass", "Electric",
  "Psychic", "Ice", "Dragon", "Dark" }
local PUNCT = { [0x00] = " ", [0xAB] = "!", [0xAC] = "?", [0xAD] = ".", [0xAE] = "-",
  [0xB4] = "'", [0xB5] = "M", [0xB6] = "F", [0xB8] = ",", [0xBA] = "/",
  [0x1B] = "é" }

------------------------------------------------------------------------
-- Memory helpers (overridable for tests via the global `emu`)
------------------------------------------------------------------------
local function r8(a) return emu:read8(a) end
local function r16(a) return emu:read16(a) end
local function r32(a) return emu:read32(a) end

local function decodeText(addr, len)
  local out = {}
  for i = 0, len - 1 do
    local c = r8(addr + i)
    if c == 0xFF then break end
    if c >= 0xBB and c <= 0xD4 then out[#out + 1] = string.char(65 + c - 0xBB)
    elseif c >= 0xD5 and c <= 0xEE then out[#out + 1] = string.char(97 + c - 0xD5)
    elseif c >= 0xA1 and c <= 0xAA then out[#out + 1] = string.char(48 + c - 0xA1)
    else out[#out + 1] = PUNCT[c] or "?" end
  end
  return table.concat(out)
end

------------------------------------------------------------------------
-- Pokemon parsing (Gen 3 BoxPokemon / Pokemon structs)
------------------------------------------------------------------------
-- Returns a table, or nil for empty slot, or {invalid=true} on bad checksum.
local function readMon(addr, isParty)
  local pid, otid = r32(addr), r32(addr + 4)
  if pid == 0 and otid == 0 then return nil end
  local key = pid ~ otid

  -- decrypt the 48-byte substructure block into 12 words
  local words, sum = {}, 0
  for i = 0, 11 do
    local w = r32(addr + 32 + i * 4) ~ key
    words[i] = w
    sum = sum + (w & 0xFFFF) + (w >> 16)
  end
  if (sum & 0xFFFF) ~= r16(addr + 28) then return { invalid = true } end

  local order = ORDERS[pid % 24 + 1]
  local base = {}
  for i = 1, 4 do base[order:sub(i, i)] = (i - 1) * 3 end -- word index of each substruct
  local G, E, M = base.G, base.E, base.M

  local species = words[G] & 0xFFFF
  if species == 0 then return nil end

  local e0, e1 = words[E], words[E + 1]
  local evs = { e0 & 0xFF, (e0 >> 8) & 0xFF, (e0 >> 16) & 0xFF, (e0 >> 24) & 0xFF,
    e1 & 0xFF, (e1 >> 8) & 0xFF }
  local ivw = words[M + 1]
  local ivs = {}
  for i = 0, 5 do ivs[i + 1] = (ivw >> (5 * i)) & 31 end

  local mon = {
    pid = pid,
    name = decodeText(addr + 8, 10),
    nature = pid % 25,
    ivs = ivs,
    evs = evs,
    egg = ((ivw >> 30) & 1) == 1,
    species = species,
    exp = words[G + 1],
    abilityNum = (ivw >> 31) & 1, -- which of the species' two abilities
    -- Pokerus byte: high nibble = strain, low nibble = days left (0 = cured)
    pokerus = (words[M] & 0x0F) ~= 0,
    pokerusCured = (words[M] & 0xF0) ~= 0 and (words[M] & 0x0F) == 0,
  }
  if isParty then
    mon.level = r8(addr + 84)
    mon.stats = {}
    for i = 0, 5 do mon.stats[i + 1] = r16(addr + 88 + i * 2) end
  end
  return mon
end

local function hiddenPower(ivs)
  local t, p = 0, 0
  for i = 1, 6 do
    t = t | ((ivs[i] & 1) << (i - 1))
    p = p | (((ivs[i] >> 1) & 1) << (i - 1))
  end
  return HP_TYPES[t * 15 // 63 + 1], p * 40 // 63 + 30
end

-- EVs this species gives when knocked out: u16 bitfield at +10 of its base
-- stats entry, 2 bits per stat in the order HP Atk Def Spe SpA SpD.
local function evYield(species)
  if species <= 0 or species >= MAX_SPECIES then return nil end
  local bits = r16(ADDR.baseStats + species * BASE_STATS_SIZE + 10)
  local parts = {}
  for i = 0, 5 do
    local n = (bits >> (2 * i)) & 3
    if n > 0 then parts[#parts + 1] = "+" .. n .. " " .. STATS[i + 1] end
  end
  return #parts > 0 and table.concat(parts, ", ") or "none"
end

-- Ability of a Pokemon: the species has 1-2 abilities (u8 at +22/+23 of its
-- base stats entry); abilityNum picks one, falling back to the first if the
-- second is empty. Returns name, description (both read from the ROM).
local function ability(species, abilityNum)
  if species <= 0 or species >= MAX_SPECIES then return nil end
  local entry = ADDR.baseStats + species * BASE_STATS_SIZE
  local id = r8(entry + 22)
  local second = r8(entry + 23)
  if abilityNum == 1 and second ~= 0 then id = second end
  if id == 0 or id >= NUM_ABILITIES then return nil end
  local name = decodeText(ADDR.abilityNames + id * ABILITY_NAME_SIZE, ABILITY_NAME_SIZE)
  local ptr = r32(ADDR.abilityDescs + id * 4)
  local desc = (ptr >= 0x08000000 and ptr < 0x0A000000) and decodeText(ptr, 60) or ""
  return name, desc
end

local function natureText(n)
  local up, down = n // 5, n % 5
  local s = NATURES[n + 1]
  if up ~= down then s = s .. " (+" .. NAT_STATS[up + 1] .. " -" .. NAT_STATS[down + 1] .. ")" end
  return s
end

local function sumOf(t)
  local s = 0
  for _, v in ipairs(t) do s = s + v end
  return s
end

-- marks (optional): per-value suffix ("+", "-" or "") printed right after the number
local function row(label, vals, extra, marks)
  local s = string.format("  %-6s", label)
  for i, v in ipairs(vals) do
    local m = marks and marks[i] or ""
    s = s .. string.format("%" .. (6 - #m) .. "d%s", v, m)
  end
  return s .. (extra or "")
end

local SPECIES_SHEDINJA = 303 -- internal ID; its HP is always 1

-- Base stats of a species from the ROM, in memory order HP Atk Def Spe SpA SpD.
local function baseStats(species)
  if species <= 0 or species >= MAX_SPECIES then return nil end
  local entry = ADDR.baseStats + species * BASE_STATS_SIZE
  local b = {}
  for i = 0, 5 do b[i + 1] = r8(entry + i) end
  return b
end

-- Gen 3 stat formula (CalculateMonStats), i.e. what the game will store at
-- the next recalculation (level up, PC withdrawal, vitamin/berry).
-- Assumes FRLG+'s IV/EV Calculation keys are on their default (actual values).
local function calcStats(species, base, ivs, evs, level, nature)
  local up, down = nature // 5 + 2, nature % 5 + 2 -- stat indices (2..6 = Atk..SpD)
  local out = {}
  for i = 1, 6 do
    local core = (2 * base[i] + ivs[i] + evs[i] // 4) * level // 100
    if i == 1 then
      out[i] = (species == SPECIES_SHEDINJA) and 1 or core + level + 10
    else
      local v = core + 5
      if up ~= down then
        if i == up then v = v * 110 // 100 elseif i == down then v = v * 90 // 100 end
      end
      out[i] = v
    end
  end
  return out
end

------------------------------------------------------------------------
-- Analysis: role of the species, tiers, nature fit, Hidden Power, EV plan
------------------------------------------------------------------------
-- 16 grades; S only for IV 31 (or a weighted score that rounds to 31)
local TIERS = { "E-", "E", "E+", "D-", "D", "D+", "C-", "C", "C+",
  "B-", "B", "B+", "A-", "A", "A+", "S" }

-- IV 0-31 -> index into TIERS: 0-2 E-, 3-4 E, ... 29-30 A+, 31 S
local function ivTierIndex(v)
  if v >= 31 then return 16 end
  return (math.max(v, 1) - 1) // 2 + 1
end
local function ivTier(v) return TIERS[ivTierIndex(v)] end

-- Gen 3: the move's type decides physical/special. Type IDs 10-17
-- (Fire Water Grass Electric Psychic Ice Dragon Dark) are special; 9 is "???".
local function isSpecialType(t) return t >= 10 and t <= 17 end
-- same order as HP_TYPES: indices 9-16 are the special ones
local function isSpecialHPType(i) return i >= 9 end

local function speciesName(sp)
  return decodeText(ADDR.speciesNames + sp * SPECIES_NAME_SIZE, SPECIES_NAME_SIZE)
end

-- Follows the evolution chain while it is linear. Returns the final species
-- and whether the chain branches (e.g. Eevee), in which case it stops there.
local function finalForm(sp)
  for _ = 1, 3 do
    local targets, n = {}, 0
    for k = 0, EVOS_PER_SPECIES - 1 do
      local e = ADDR.evolutions + sp * EVO_ENTRY_SIZE * EVOS_PER_SPECIES + k * EVO_ENTRY_SIZE
      local method, target = r16(e), r16(e + 4)
      if method ~= 0 and target > 0 and target < MAX_SPECIES and not targets[target] then
        targets[target] = true
        n = n + 1
      end
    end
    if n == 0 then return sp, false end
    if n > 1 then return sp, true end
    sp = next(targets)
  end
  return sp, false
end

-- weights per stat (HP Atk Def Spe SpA SpD) used to judge IVs and nature
local ROLES = {
  physical  = { label = "physical attacker", w = { 2, 3, 1, 2, 0, 1 },
    evs = "Atk + Spe (or HP + Atk for bulk)" },
  special   = { label = "special attacker",  w = { 2, 0, 1, 2, 3, 1 },
    evs = "SpA + Spe (or HP + SpA for bulk)" },
  mixed     = { label = "mixed attacker",    w = { 2, 2, 1, 2, 2, 1 },
    evs = "Atk + SpA, or the stronger one + Spe" },
  defensive = { label = "defensive",         w = { 3, 0, 2, 1, 0, 2 },
    evs = "HP + Def, or HP + SpD" },
}

-- Role from the final form's base stats, nudged by its types (STAB moves are
-- physical or special depending on type): +15 to the matching attack stat.
local function roleOf(sp)
  local entry = ADDR.baseStats + sp * BASE_STATS_SIZE
  local b = baseStats(sp)
  local atk, spa = b[2], b[5]
  local t1, t2 = r8(entry + 6), r8(entry + 7)
  for _, t in ipairs(t1 == t2 and { t1 } or { t1, t2 }) do
    if t ~= 9 then
      if isSpecialType(t) then spa = spa + 15 else atk = atk + 15 end
    end
  end
  local bulk = math.max(b[1], b[3], b[6])
  if math.max(b[2], b[5]) < 0.6 * bulk then return "defensive" end
  if math.abs(atk - spa) < 10 then return "mixed" end
  return atk > spa and "physical" or "special"
end

local IMPORTANCE = { [0] = "unused", "minor", "key", "main" }

-- Nature fit for a role: returns verdict, tier step, text
local function natureFit(nature, w)
  local up, down = nature // 5 + 2, nature % 5 + 2
  local name = NATURES[nature + 1]
  if up == down then return "neutral", 0, name .. ": no effect -> neutral" end
  local d = 0
  if w[up] >= 2 then d = d + 1 elseif w[up] == 0 then d = d - 1 end
  if w[down] >= 2 then d = d - 1 elseif w[down] == 0 then d = d + 1 end
  -- trading one important stat for another (e.g. Timid on a physical
  -- attacker: +Spe -Atk) is a loss when the lowered stat weighs more
  if d == 0 and w[up] >= 2 and w[down] > w[up] then d = -1 end
  local verdict, step
  if d >= 2 then verdict, step = "ideal", 1
  elseif d == 1 then verdict, step = "good", 0
  elseif d == 0 then verdict, step = "neutral", 0
  elseif d == -1 then verdict, step = "poor", -1
  else verdict, step = "harmful", -2 end
  local text = string.format("%s: +%s %s, -%s %s -> %s", name,
    STATS[up], IMPORTANCE[math.min(w[up], 3)], STATS[down], IMPORTANCE[math.min(w[down], 3)], verdict)
  return verdict, step, text
end

-- natures that are "ideal" for a role (for the "better:" hint)
local function bestNatures(w)
  local out = {}
  for n = 0, 24 do
    local v = natureFit(n, w)
    if v == "ideal" then out[#out + 1] = NATURES[n + 1] end
  end
  if #out == 0 then
    for n = 0, 24 do
      local v = natureFit(n, w)
      if v == "good" then out[#out + 1] = NATURES[n + 1] end
    end
  end
  return out
end

-- Analysis lines for a Pokemon (nil for eggs / unknown species)
local function analyze(mon)
  if mon.egg or mon.species <= 0 or mon.species >= MAX_SPECIES then return nil end
  local final, branched = finalForm(mon.species)
  local roleKey = roleOf(final)
  local role = ROLES[roleKey]
  local w = role.w
  local L = {}
  local as = branched and (speciesName(final) .. " - branched evolution, current form")
    or speciesName(final)
  L[#L + 1] = string.format("  Analysis (as %s, %s):", as, role.label)

  local verdict, step, ntext = natureFit(mon.nature, w)
  if verdict ~= "ideal" then
    local best = bestNatures(w)
    if #best > 0 then ntext = ntext .. " (best: " .. table.concat(best, ", ") .. ")" end
  end
  L[#L + 1] = "    Nature   " .. ntext

  local good, poor, wasted = {}, {}, {}
  for i = 1, 6 do
    local s = STATS[i] .. " " .. mon.ivs[i]
    if w[i] > 0 and mon.ivs[i] >= 21 then good[#good + 1] = s
    elseif w[i] > 0 and mon.ivs[i] <= 10 then poor[#poor + 1] = s
    elseif w[i] == 0 and mon.ivs[i] >= 21 then wasted[#wasted + 1] = s end
  end
  local function list(t) return #t > 0 and table.concat(t, ", ") or "none" end
  L[#L + 1] = string.format("    IVs      good: %s | poor: %s | wasted: %s", list(good), list(poor), list(wasted))

  local hpIdx = 1
  local t, p = hiddenPower(mon.ivs)
  for i, name in ipairs(HP_TYPES) do if name == t then hpIdx = i end end
  local special = isSpecialHPType(hpIdx)
  local statIdx = special and 5 or 2
  -- Hidden Power uses the same attack stat as every other move of its
  -- category, so what matters is whether the category fits the role.
  local useful
  if roleKey == "defensive" then useful = "attacking is not its job"
  elseif w[statIdx] >= 2 then
    -- power ranges 30-70; other moves of the same type are usually 60+
    useful = "matches its role" .. (p >= 60 and ", strong" or p >= 50 and ", decent" or ", but weak")
  else useful = "not useful, it attacks with " .. (special and "Atk" or "SpA") end
  L[#L + 1] = string.format("    HidPow   %s %d is %s (uses %s): %s", t, p,
    special and "special" or "physical", STATS[statIdx], useful)

  local sum, ws = 0, 0
  for i = 1, 6 do sum, ws = sum + w[i] * mon.ivs[i], ws + w[i] end
  local baseIdx = ivTierIndex(math.floor(sum / ws + 0.5))
  local idx = baseIdx + step
  if idx >= 16 and baseIdx < 16 then idx = 15 end -- nature alone can't make an S
  idx = math.max(1, math.min(16, idx))
  L[#L + 1] = string.format("    Verdict  %s (weighted IVs %s, nature %s %s)", TIERS[idx], TIERS[baseIdx],
    verdict, step > 0 and ("+" .. step) or step < 0 and tostring(step) or "+0")
  L[#L + 1] = "    EVs      suggested: " .. role.evs
  return L
end

------------------------------------------------------------------------
-- EXP bar and battle stat stages
------------------------------------------------------------------------
-- EXP needed to reach `level` for a growth rate (base stats byte 19)
local function expForLevel(growth, level)
  return r32(ADDR.expTables + (growth * 101 + level) * 4)
end

local PARTIAL = { "▏", "▎", "▍", "▌", "▋", "▊", "▉" } -- 1/8 .. 7/8 of a cell

-- Progress bar with 1/8-cell resolution, `cells` wide
local function progressBar(frac, cells)
  frac = math.max(0, math.min(1, frac))
  local eighths = math.floor(frac * cells * 8 + 0.5)
  local full, part = eighths // 8, eighths % 8
  local s = string.rep("█", full)
  local used = full
  if part > 0 and full < cells then s = s .. PARTIAL[part]; used = used + 1 end
  return s .. string.rep("░", cells - used)
end

-- "EXP" line: progress inside the current level, as bar, % and counter
local function expLine(mon)
  if not mon.level or mon.species <= 0 or mon.species >= MAX_SPECIES then return nil end
  if mon.level >= 100 then return "  EXP   " .. progressBar(1, EXP_BAR_CELLS) .. "  MAX" end
  local growth = r8(ADDR.baseStats + mon.species * BASE_STATS_SIZE + 19)
  if growth > 5 then return nil end
  local lo, hi = expForLevel(growth, mon.level), expForLevel(growth, mon.level + 1)
  if hi <= lo then return nil end
  local done, need = mon.exp - lo, hi - lo
  return string.format("  EXP   %s %3d%%  %d/%d to Lv.%d", progressBar(done / need, EXP_BAR_CELLS),
    math.floor(done * 100 / need), done, need, mon.level + 1)
end

-- Gen 3 gStatStageRatios, stage -6..+6 (index 1..13)
local STAGE_RATIO = { { 10, 40 }, { 10, 35 }, { 10, 30 }, { 10, 25 }, { 10, 20 }, { 10, 15 },
  { 10, 10 }, { 15, 10 }, { 20, 10 }, { 25, 10 }, { 30, 10 }, { 35, 10 }, { 40, 10 } }

-- Rows "Stage" (stat stages, 0 = unchanged) and "Battle" (current HP and the
-- stats after stages) for a Pokemon on the field. Empty if gBattleMons does
-- not hold this species (stale data).
local function battleRows(mon)
  local bm = ADDR.battleMons + mon.battler * BATTLE_MON_SIZE
  if r16(bm) ~= mon.species then return {} end
  local stage, eff, marks = { "" }, { r16(bm + 40) }, { "" }
  for i = 1, 5 do -- Atk Def Spe SpA SpD: stats u16 at +2.., stages s8 at +25.. (6 = neutral)
    local st = r8(bm + 24 + i) - 6
    local ratio = STAGE_RATIO[math.max(-6, math.min(6, st)) + 7]
    stage[i + 1] = st == 0 and "0" or string.format("%+d", st)
    eff[i + 1] = r16(bm + 2 * i) * ratio[1] // ratio[2]
    marks[i + 1] = st > 0 and "+" or st < 0 and "-" or ""
  end
  -- memory order of BattlePokemon stats/stages is Atk Def Spe SpA SpD, same as STATS[2..6]
  local acc, eva = r8(bm + 30) - 6, r8(bm + 31) - 6
  local srow = "  Stage "
  for i = 1, 6 do srow = srow .. string.format("%6s", stage[i]) end
  if acc ~= 0 or eva ~= 0 then srow = srow .. string.format("   Acc %+d  Eva %+d", acc, eva) end
  return { srow, row("Battle", eff, "   (HP = current)", marks) }
end

------------------------------------------------------------------------
-- Formatting
------------------------------------------------------------------------
-- yieldNote: nil for own Pokemon; for opponents, "" or a suffix such as " (x2 with Pokerus)"
local function fmtMonFull(lines, label, mon, yieldNote)
  if mon.invalid then
    lines[#lines + 1] = label .. ": [invalid data - wrong RAM address?]"
    return
  end
  local lvl = mon.level and (" Lv." .. mon.level) or ""
  local tags = (mon.egg and " [EGG]" or "") .. (mon.pokerus and " [Pokerus]" or "")
    .. (mon.pokerusCured and " [Pokerus cured]" or "")
  lines[#lines + 1] = string.format("%s: %s%s%s — %s", label, mon.name, lvl, tags, natureText(mon.nature))
  local hdr = "        "
  for _, s in ipairs(STATS) do hdr = hdr .. string.format("%6s", s) end
  lines[#lines + 1] = hdr .. "   Total"
  lines[#lines + 1] = row("IV", mon.ivs, string.format("%8d", sumOf(mon.ivs)))
  local tierRow = "  Tier  "
  for i = 1, 6 do tierRow = tierRow .. string.format("%6s", ivTier(mon.ivs[i])) end
  lines[#lines + 1] = tierRow
  lines[#lines + 1] = row("EV", mon.evs, string.format("%8d /510", sumOf(mon.evs)))
  local base = baseStats(mon.species)
  if mon.stats then lines[#lines + 1] = row("Stats", mon.stats) end
  -- in battle (box only): stat stages and the stats they produce right now
  if mon.battler then
    for _, l in ipairs(battleRows(mon)) do lines[#lines + 1] = l end
  end
  -- projections, own Pokemon only (opponents' stats are always freshly computed)
  if base and mon.stats and not yieldNote and not mon.egg then
    local nxt = calcStats(mon.species, base, mon.ivs, mon.evs, mon.level, mon.nature)
    local marks, changed = {}, false
    for i = 1, 6 do
      marks[i] = nxt[i] > mon.stats[i] and "+" or nxt[i] < mon.stats[i] and "-" or ""
      if marks[i] ~= "" then changed = true end
    end
    lines[#lines + 1] = row("Next", nxt, changed and "   after level up / PC / vitamin" or "   (up to date)", marks)
    if mon.level < 100 then
      lines[#lines + 1] = row("Lv." .. (mon.level + 1),
        calcStats(mon.species, base, mon.ivs, mon.evs, mon.level + 1, mon.nature))
    end
    local bar = expLine(mon)
    if bar then lines[#lines + 1] = bar end
  end
  local t, p = hiddenPower(mon.ivs)
  lines[#lines + 1] = "  Hidden Power: " .. t .. " " .. p
  local name, desc = ability(mon.species, mon.abilityNum)
  if name then lines[#lines + 1] = "  Ability: " .. name .. (desc ~= "" and (" - " .. desc) or "") end
  for _, l in ipairs(analyze(mon) or {}) do lines[#lines + 1] = l end
  if yieldNote then
    local y = evYield(mon.species)
    if y then lines[#lines + 1] = "  EV yield on KO: " .. y .. (y ~= "none" and yieldNote or "") end
  end
  lines[#lines + 1] = ""
end

local function fmtMonShort(slot, mon)
  if mon.invalid then return string.format("%2d  [invalid data]", slot) end
  local t, p = hiddenPower(mon.ivs)
  return string.format("%2d  %-10s %-8s IV %2d/%2d/%2d/%2d/%2d/%2d (%3d)  EV %3d  %s %d%s",
    slot, mon.name, NATURES[mon.nature + 1],
    mon.ivs[1], mon.ivs[2], mon.ivs[3], mon.ivs[4], mon.ivs[5], mon.ivs[6], sumOf(mon.ivs),
    sumOf(mon.evs), t, p, mon.egg and " [EGG]" or "")
end

-- Pokemon shown by the last buildPartyText() call: { side, key, text } each,
-- used by the mGBA glue to log every newly seen Pokemon.
local shown = {}

-- fmtMonFull + remember the block it produced
local function addMon(lines, side, label, mon, yieldNote)
  local first = #lines + 1
  fmtMonFull(lines, label, mon, yieldNote)
  if not mon.invalid then
    shown[#shown + 1] = { side = side, key = mon.pid .. ":" .. mon.species,
      text = table.concat(lines, "\n", first, #lines) }
  end
end

-- Wraps lines in a box drawn with Unicode box characters. sections = list of
-- line lists, separated by a horizontal rule.
local function boxed(title, sections)
  local w = utf8.len(title) + 2
  for _, sec in ipairs(sections) do
    for _, l in ipairs(sec) do w = math.max(w, utf8.len(l)) end
  end
  local out = { "┌─ " .. title .. " " .. string.rep("─", w - utf8.len(title) - 1) .. "┐" }
  for k, sec in ipairs(sections) do
    if k > 1 then out[#out + 1] = "├" .. string.rep("─", w + 2) .. "┤" end
    for _, l in ipairs(sec) do
      out[#out + 1] = "│ " .. l .. string.rep(" ", w - utf8.len(l)) .. " │"
    end
  end
  out[#out + 1] = "└" .. string.rep("─", w + 2) .. "┘"
  return out
end

-- fmtMonFull into a fresh list, without the trailing blank line
local function monBlock(side, label, mon, yieldNote)
  local l = {}
  addMon(l, side, label, mon, yieldNote)
  if l[#l] == "" then l[#l] = nil end
  return l
end

local function buildPartyText()
  shown = {}
  local lines = {}
  local count = r8(ADDR.playerPartyCount)
  if count > 6 then
    return "Invalid party count (" .. count .. "): wrong RAM addresses for this ROM?"
  end
  local party, enemy = {}, {}
  local partyPokerus = false
  for i = 0, count - 1 do
    local mon = readMon(ADDR.playerParty + i * PARTY_SIZE, true)
    if mon then
      party[#party + 1] = { i + 1, mon }
      if mon.pokerus then partyPokerus = true end
    end
  end
  for i = 0, 5 do
    local mon = readMon(ADDR.enemyParty + i * PARTY_SIZE, true)
    if mon then enemy[#enemy + 1] = { i + 1, mon } end
  end
  -- each participant gets the full yield; doubled for those with active Pokerus
  local note = partyPokerus and " (x2 if your Pokemon has Pokerus)" or ""

  -- in battle: which party/enemy slots are on the field
  local inBattle = (r8(ADDR.gMainInBattle) & 2) ~= 0
  local activeP, activeE = {}, {}
  if inBattle then
    local n = r8(ADDR.battlersCount)
    if n ~= 2 and n ~= 4 then n = 2 end
    for b = 0, n - 1 do
      local slot = r16(ADDR.battlerPartyIdx + b * 2) + 1
      if b % 2 == 0 then activeP[slot] = b else activeE[slot] = b end
    end
  end
  local yours, foes = {}, {}
  for _, e in ipairs(party) do if activeP[e[1]] then yours[#yours + 1] = e end end
  for _, e in ipairs(enemy) do if activeE[e[1]] then foes[#foes + 1] = e end end

  if #yours > 0 and #foes > 0 then
    local flags = r32(ADDR.battleTypeFlags)
    local title = "BATTLE (" .. ((flags & 8) ~= 0 and "trainer" or "wild")
      .. ((flags & 1) ~= 0 and ", double" or "") .. ")"
    local sections = { {}, {} }
    for k, e in ipairs(yours) do
      if k > 1 then table.insert(sections[1], "") end
      e[2].battler = activeP[e[1]]
      for _, l in ipairs(monBlock("party", "YOURS  #" .. e[1], e[2])) do table.insert(sections[1], l) end
    end
    for k, e in ipairs(foes) do
      if k > 1 then table.insert(sections[2], "") end
      e[2].battler = activeE[e[1]]
      for _, l in ipairs(monBlock("opponent", "FOE    #" .. e[1], e[2], note)) do table.insert(sections[2], l) end
    end
    for _, l in ipairs(boxed(title, sections)) do lines[#lines + 1] = l end
    lines[#lines + 1] = ""
    if #party > #yours then
      lines[#lines + 1] = "=== PARTY (not in battle) ==="
      lines[#lines + 1] = ""
      for _, e in ipairs(party) do
        if not activeP[e[1]] then addMon(lines, "party", "#" .. e[1], e[2]) end
      end
    end
    if #enemy > #foes then
      lines[#lines + 1] = "=== OPPONENT (bench) ==="
      lines[#lines + 1] = ""
      for _, e in ipairs(enemy) do
        if not activeE[e[1]] then addMon(lines, "opponent", "#" .. e[1], e[2], note) end
      end
    end
    return table.concat(lines, "\n")
  end

  -- not in battle, or in battle before the game has picked the Pokemon on the
  -- field (start-of-battle animation): plain layout. The second return value
  -- tells the caller the battle layout is still pending.
  lines[#lines + 1] = "=== PARTY ==="
  lines[#lines + 1] = ""
  for _, e in ipairs(party) do addMon(lines, "party", "#" .. e[1], e[2]) end
  if #enemy > 0 then
    lines[#lines + 1] = inBattle and "=== OPPONENT (in battle) ===" or "=== OPPONENT (last battle) ==="
    lines[#lines + 1] = ""
    for _, e in ipairs(enemy) do addMon(lines, "opponent", "#" .. e[1], e[2], note) end
  end
  return table.concat(lines, "\n"), inBattle
end

local function buildBoxText()
  local ptr = r32(ADDR.pokemonStoragePtr)
  if ptr < 0x02000000 or ptr >= 0x02040000 then
    return "Invalid PC storage pointer (game not loaded yet?)"
  end
  local box = r8(ptr)
  if box >= BOX_COUNT then return "Invalid box number: " .. box end
  local lines = { string.format("=== BOX %d (last box opened in the PC) ===", box + 1),
    "    Name       Nature   IV HP/At/Df/Sp/SA/SD (tot)  EV tot  Hidden Power", "" }
  local n = 0
  for i = 0, BOX_SLOTS - 1 do
    local mon = readMon(ptr + 4 + (box * BOX_SLOTS + i) * BOX_MON_SIZE, false)
    if mon then
      lines[#lines + 1] = fmtMonShort(i + 1, mon)
      n = n + 1
    end
  end
  if n == 0 then lines[#lines + 1] = "(empty box)" end
  return table.concat(lines, "\n")
end

------------------------------------------------------------------------
-- mGBA glue
------------------------------------------------------------------------
local M = {
  ADDR = ADDR, readMon = readMon, hiddenPower = hiddenPower, ability = ability, evYield = evYield,
  baseStats = baseStats, calcStats = calcStats, progressBar = progressBar, expLine = expLine,
  ivTier = ivTier, finalForm = finalForm, roleOf = roleOf, speciesName = speciesName, analyze = analyze,
  buildPartyText = buildPartyText, buildBoxText = buildBoxText,
  lastShown = function() return shown end,
}

-- When required from tests, don't touch mGBA APIs.
if IVEV_TEST then return M end

local partyBuf, boxBuf
local lastParty, lastBox = nil, nil
local frame = 0

-- mGBA 0.10.5's TextBuffer wraps by the length of the whole string passed to
-- print(), newlines included, so print one line per call.
local function show(buf, text, last)
  if text ~= last then
    buf:clear()
    for line in (text .. "\n"):gmatch("(.-)\n") do buf:print(line .. "\n") end
  end
  return text
end

------------------------------------------------------------------------
-- Log files next to the script (so the output can be reviewed outside mGBA):
--   ivev-live.txt  what the panes show now (rewritten when it changes)
--   ivev-seen.log  full block of every Pokemon seen for the first time
--   ivev-trace.log every change of the party pane, timestamped (capped)
-- mGBA loads scripts with chunk name "@<full path>". IVEV_LOG_DIR overrides.
------------------------------------------------------------------------
local logDir = IVEV_LOG_DIR
if not logDir then
  local src = debug.getinfo(1, "S").source
  logDir = src:sub(1, 1) == "@" and (src:sub(2):match("^(.*)[/\\]") or ".") or nil
end
local logOk = logDir ~= nil
local seen = {}

local function writeFile(name, mode, text)
  if not logOk then return end
  local f, err = io.open(logDir .. "/" .. name, mode)
  if not f then
    logOk = false
    console:warn("ivev: logging disabled, cannot write " .. logDir .. "/" .. name .. ": " .. tostring(err))
    return
  end
  f:write(text)
  f:close()
end

local TRACE_MAX = 2 * 1024 * 1024 -- bytes; the trace restarts when it gets bigger
local traceSize

local function logChanges(partyText, boxText, partyChanged)
  local now = os.date("%Y-%m-%d %H:%M:%S")
  writeFile("ivev-live.txt", "w", now .. "\n\n" .. partyText .. "\n\n" .. boxText .. "\n")
  if partyChanged and logOk then
    if not traceSize then
      local f = io.open(logDir .. "/ivev-trace.log", "r")
      traceSize = f and f:seek("end") or 0
      if f then f:close() end
    end
    local entry = "=== " .. now .. "\n" .. partyText .. "\n\n"
    local mode = "a"
    if traceSize + #entry > TRACE_MAX then mode, traceSize = "w", 0 end
    writeFile("ivev-trace.log", mode, entry)
    traceSize = traceSize + #entry
  end
  for _, m in ipairs(shown) do
    local key = m.side .. ":" .. m.key
    if not seen[key] then
      seen[key] = true
      writeFile("ivev-seen.log", "a", string.format("--- %s  %s\n%s\n", os.date("%Y-%m-%d %H:%M:%S"), m.side, m.text))
    end
  end
end

-- While a battle is starting, keep the previous party pane for up to this many
-- refreshes instead of flashing the plain layout (then show it anyway, in case
-- the battle indexes never become usable).
local PENDING_MAX = 4
local pending = 0

local function refresh()
  if not emu then return end
  local ok, err = pcall(function()
    local partyText, battlePending = buildPartyText()
    if battlePending and lastParty and pending < PENDING_MAX then
      pending = pending + 1
      partyText = lastParty
    elseif not battlePending then
      pending = 0
    end
    local boxText = buildBoxText()
    if partyText ~= lastParty or boxText ~= lastBox then
      logChanges(partyText, boxText, partyText ~= lastParty)
    end
    lastParty = show(partyBuf, partyText, lastParty)
    lastBox = show(boxBuf, boxText, lastBox)
  end)
  if not ok then console:error("ivev: " .. tostring(err)) end
end

local function checkGame()
  local code = emu:getGameCode()
  if code ~= "AGB-BPRE" then
    console:warn("ivev: game code " .. tostring(code) .. ", expected AGB-BPRE (FireRed). Data may be wrong.")
  end
end

partyBuf = console:createBuffer("IV/EV Party")
boxBuf = console:createBuffer("IV/EV Box")
-- default is 80x24: too few rows for party + a 6-mon opponent (old rows get dropped)
partyBuf:setSize(BUF_COLS, BUF_ROWS)
boxBuf:setSize(BUF_COLS, BUF_ROWS)

callbacks:add("start", function()
  lastParty, lastBox = nil, nil
  checkGame()
  refresh()
end)
callbacks:add("frame", function()
  frame = frame + 1
  if frame % REFRESH_FRAMES == 0 then refresh() end
end)

if emu then checkGame(); refresh() end
console:log("ivev: loaded. Panes 'IV/EV Party' and 'IV/EV Box' refresh every " .. REFRESH_FRAMES .. " frames.")
-- Deliberately return nothing here. mGBA 0.10.5 converts a script's return
-- values; a table it can't convert (M contains the nested ADDR table) makes it
-- pop one value too many, and with Lua >= 5.4.3 that aborts the whole emulator
-- ("PANIC: unprotected error in call to Lua API (attempt to call a nil value)").
