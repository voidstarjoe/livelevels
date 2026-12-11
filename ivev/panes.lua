-- Text panes for mGBA's scripting window ("IV/EV Party", "IV/EV Box"),
-- including the per-role analysis. They stay until the GUI replaces them.
local ctx = require("ivev.ctx")
local pokemon = require("ivev.gen3.pokemon")
local rom = require("ivev.gen3.rom")
local battle = require("ivev.gen3.battle")

local BOX_COUNT, BOX_SLOTS = 14, 30
local EXP_BAR_CELLS = 20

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

local function hiddenPower(ivs)
  local t, p = 0, 0
  for i = 1, 6 do
    t = t | ((ivs[i] & 1) << (i - 1))
    p = p | (((ivs[i] >> 1) & 1) << (i - 1))
  end
  return HP_TYPES[t * 15 // 63 + 1], p * 40 // 63 + 30
end

-- "+1 Spe, +2 Atk" text of the EVs a species gives on KO
local function evYield(species)
  if not rom.validSpecies(species) then return nil end
  local y, parts = rom.evYield(species), {}
  for i = 1, 6 do
    if y[i] > 0 then parts[#parts + 1] = "+" .. y[i] .. " " .. STATS[i] end
  end
  return #parts > 0 and table.concat(parts, ", ") or "none"
end

-- name, description of a Pokemon's ability (nil if none)
local function ability(species, abilityNum)
  local id = rom.abilityOf(species, abilityNum)
  local name = rom.abilityName(id)
  if not name then return nil end
  return name, rom.abilityDesc(id)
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

local baseStats = rom.baseStats

-- Gen 3 stat formula (CalculateMonStats), i.e. what the game will store at
-- the next recalculation (level up, PC withdrawal, vitamin/berry).
-- Assumes FRLG+'s IV/EV Calculation keys are on their default (actual values).
local function calcStats(species, base, ivs, evs, level, nature)
  local up, down = nature // 5 + 2, nature % 5 + 2 -- stat indices (2..6 = Atk..SpD)
  local out = {}
  for i = 1, 6 do
    local core = (2 * base[i] + ivs[i] + evs[i] // 4) * level // 100
    if i == 1 then
      out[i] = (species == rom.SHEDINJA) and 1 or core + level + 10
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

local speciesName, finalForm = rom.speciesName, rom.finalForm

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
  local b = baseStats(sp)
  local atk, spa = b[2], b[5]
  for _, t in ipairs(rom.types(sp)) do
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
  if mon.egg or not rom.validSpecies(mon.species) then return nil end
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
  if not mon.level or not rom.validSpecies(mon.species) then return nil end
  if mon.level >= 100 then return "  EXP   " .. progressBar(1, EXP_BAR_CELLS) .. "  MAX" end
  local growth = rom.growthRate(mon.species)
  if growth > 5 then return nil end
  local lo, hi = rom.expForLevel(growth, mon.level), rom.expForLevel(growth, mon.level + 1)
  if hi <= lo then return nil end
  local done, need = mon.exp - lo, hi - lo
  return string.format("  EXP   %s %3d%%  %d/%d to Lv.%d", progressBar(done / need, EXP_BAR_CELLS),
    math.floor(done * 100 / need), done, need, mon.level + 1)
end

-- Rows "Stage" (stat stages, 0 = unchanged) and "Battle" (current HP and the
-- stats after stages) for a Pokemon on the field. Empty if gBattleMons does
-- not hold this species (stale data).
local function battleRows(mon)
  local bm = battle.mon(mon.battler)
  if bm.species ~= mon.species then return {} end
  local stage, eff, marks = { "" }, { bm.hp }, { "" }
  for i = 1, 5 do -- Atk Def Spe SpA SpD = STATS[2..6]
    local st = bm.stages[i]
    stage[i + 1] = st == 0 and "0" or string.format("%+d", st)
    eff[i + 1] = battle.applyStage(bm.stats[i], st)
    marks[i + 1] = st > 0 and "+" or st < 0 and "-" or ""
  end
  local srow = "  Stage "
  for i = 1, 6 do srow = srow .. string.format("%6s", stage[i]) end
  if bm.acc ~= 0 or bm.eva ~= 0 then srow = srow .. string.format("   Acc %+d  Eva %+d", bm.acc, bm.eva) end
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
  local A = ctx.addr
  local count = ctx.r8(A.playerPartyCount)
  if count > 6 then
    return "Invalid party count (" .. count .. "): wrong RAM addresses for this ROM?"
  end
  local party, enemy = {}, {}
  local partyPokerus = false
  for i = 0, count - 1 do
    local mon = pokemon.read(A.playerParty + i * pokemon.PARTY_SIZE, true)
    if mon then
      party[#party + 1] = { i + 1, mon }
      if mon.pokerus then partyPokerus = true end
    end
  end
  for i = 0, 5 do
    local mon = pokemon.read(A.enemyParty + i * pokemon.PARTY_SIZE, true)
    if mon then enemy[#enemy + 1] = { i + 1, mon } end
  end
  -- each participant gets the full yield; doubled for those with active Pokerus
  local note = partyPokerus and " (x2 if your Pokemon has Pokerus)" or ""

  -- in battle: which party/enemy slots are on the field
  local inBattle = battle.inBattle()
  local bs = inBattle and battle.state() or nil
  local activeP, activeE = bs and bs.player or {}, bs and bs.opponent or {}
  local yours, foes = {}, {}
  for _, e in ipairs(party) do if activeP[e[1]] then yours[#yours + 1] = e end end
  for _, e in ipairs(enemy) do if activeE[e[1]] then foes[#foes + 1] = e end end

  if #yours > 0 and #foes > 0 then
    local title = "BATTLE (" .. bs.kind .. (bs.double and ", double" or "") .. ")"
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
  local ptr = ctx.r32(ctx.addr.pokemonStoragePtr)
  if ptr < 0x02000000 or ptr >= 0x02040000 then
    return "Invalid PC storage pointer (game not loaded yet?)"
  end
  local box = ctx.r8(ptr)
  if box >= BOX_COUNT then return "Invalid box number: " .. box end
  local lines = { string.format("=== BOX %d (last box opened in the PC) ===", box + 1),
    "    Name       Nature   IV HP/At/Df/Sp/SA/SD (tot)  EV tot  Hidden Power", "" }
  local n = 0
  for i = 0, BOX_SLOTS - 1 do
    local mon = pokemon.read(ptr + 4 + (box * BOX_SLOTS + i) * pokemon.BOX_MON_SIZE, false)
    if mon then
      lines[#lines + 1] = fmtMonShort(i + 1, mon)
      n = n + 1
    end
  end
  if n == 0 then lines[#lines + 1] = "(empty box)" end
  return table.concat(lines, "\n")
end

return {
  hiddenPower = hiddenPower, ability = ability, evYield = evYield,
  baseStats = baseStats, calcStats = calcStats, progressBar = progressBar, expLine = expLine,
  ivTier = ivTier, finalForm = finalForm, roleOf = roleOf, speciesName = speciesName, analyze = analyze,
  buildPartyText = buildPartyText, buildBoxText = buildBoxText,
  lastShown = function() return shown end,
}
