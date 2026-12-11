-- Offline test: run ivev.lua's parsers against a fake RAM image built from a .sav.
-- Usage (from repo root, Lua provided by mise.toml): lua tests/test.lua tests/fixtures/ram.lua
package.path = "./?.lua;" .. package.path -- modules in ./ivev (mGBA does this via its require shim)
local regions = dofile(arg[1])

local function byteAt(a)
  for _, r in ipairs(regions) do
    local base, blob = r[1], r[2]
    if a >= base and a < base + #blob then return blob:byte(a - base + 1) end
  end
  return 0
end

emu = {
  read8 = function(_, a) return byteAt(a) end,
  read16 = function(_, a) return byteAt(a) | (byteAt(a + 1) << 8) end,
  read32 = function(_, a)
    return byteAt(a) | (byteAt(a + 1) << 8) | (byteAt(a + 2) << 16) | (byteAt(a + 3) << 24)
  end,
}

IVEV_TEST = true
local M = dofile("ivev.lua")

-- IVEV_SHOW=1 prints the panes as mGBA would show them
if os.getenv("IVEV_SHOW") then
  print(M.buildPartyText())
  print()
  print(M.buildBoxText())
end

-- Checks below must not depend on which Pokemon the save holds (it changes as
-- the user plays): species-specific checks use synthetic data, party checks
-- read the fixture itself. ROM tables are needed (sav2ram.py ... <rom.gba>).
local party = M.buildPartyText()
local first = M.readMon(M.ADDR.playerParty, true)
if M.evYield(7) == "none" then
  print("SKIP: ROM-based checks (fixture built without the ROM)")
else
  assert(M.evYield(7) == "+1 Def" and M.evYield(16) == "+1 Spe", "EV yields Squirtle/Pidgey")
  assert(party:find("EV yield on KO: ", 1, true), "opponents show an EV yield line")
  local an, ad = M.ability(7, 0)
  assert(an == "TORRENT" and ad == "Ups WATER moves in a pinch.", "Torrent name/description")
  assert(party:find("Ability: " .. M.ability(first.species, first.abilityNum), 1, true), "party ability line")
  -- second-ability path: Geodude (species 74) = ROCK HEAD / STURDY
  assert(M.ability(74, 0) == "ROCK HEAD", "Geodude ability 0")
  assert(M.ability(74, 1) == "STURDY", "Geodude ability 1")
  assert(M.ability(7, 1) == "TORRENT", "single-ability species must ignore abilityNum")
  print("OK: EV yield and ability checks passed")

  -- Stats formula vs the game: with 1 EV nothing has matured yet, so the
  -- recomputed stats must equal the stored ones for every party Pokemon.
  -- (matured EVs can legitimately make some Next rows differ, so: at least one)
  local up = select(2, party:gsub("%(up to date%)", ""))
  assert(up >= 1, "at least one party Next row should be '(up to date)'")
  -- Squirtle base stats 44/48/65/43/50/64 (BST 314)
  local b = M.baseStats(7)
  assert(table.concat(b, "/") == "44/48/65/43/50/64", "Squirtle base stats: " .. table.concat(b, "/"))
  -- Bulbasaur Lv5, IV/EV 0, Impish (+Def -SpA): seen in-game as 19/9/9/9/9/11
  local st = M.calcStats(1, M.baseStats(1), {0,0,0,0,0,0}, {0,0,0,0,0,0}, 5, 8)
  assert(table.concat(st, "/") == "19/9/9/9/9/11", "rival Bulbasaur stats: " .. table.concat(st, "/"))
  -- Lv.100, IV 31, 252 EV in Spe on Squirtle Modest: Spe = 2*43+31+63+5 = 185
  st = M.calcStats(7, b, {31,31,31,31,31,31}, {0,0,0,252,0,0}, 100, 15)
  assert(st[4] == 185 and st[1] == 2*44+31+100+10, "Lv100 formula")
  print("OK: stat formula checks passed")

  -- IV tiers: 0-2 E-, 3-4 E, ..., 29-30 A+, 31 S
  for v, t in pairs({ [0] = "E-", [2] = "E-", [3] = "E", [6] = "E+", [16] = "C", [23] = "B+",
                      [27] = "A", [30] = "A+", [31] = "S" }) do
    assert(M.ivTier(v) == t, "ivTier(" .. v .. ") = " .. M.ivTier(v) .. ", expected " .. t)
  end
  -- evolution chains: Pidgey -> Pidgeot; Eevee branches (stays Eevee)
  assert(M.speciesName((M.finalForm(16))) == "PIDGEOT", "Pidgey final form")
  local ev, branched = M.finalForm(133)
  assert(ev == 133 and branched, "Eevee should be a branched evolution")
  -- roles of a few well-known final forms
  for sp, r in pairs({ [9] = "special", [18] = "physical", [143] = "physical", [94] = "special",
                       [113] = "defensive", [213] = "defensive" }) do
    assert(M.roleOf(sp) == r, M.speciesName(sp) .. " role " .. M.roleOf(sp) .. ", expected " .. r)
  end
  -- the user's Squirtle (Modest, IV 3/6/27/24/23/6)
  local sq = table.concat(M.analyze({ species = 7, ivs = { 3, 6, 27, 24, 23, 6 }, nature = 15 }), "\n")
  for _, want in ipairs({ "Analysis (as BLASTOISE, special attacker):",
      "Modest: +SpA main, -Atk unused -> ideal", "Bug 64 is physical (uses Atk): not useful",
      "Verdict  B- (weighted IVs C+, nature ideal +1)" }) do
    assert(sq:find(want, 1, true), "Squirtle analysis missing: " .. want)
  end
  assert(party:find("Analysis (as ", 1, true), "party shows the analysis")
  -- the wild Pidgey seen in-game: Gentle, IV 22/5/2/28/30/30
  local pid = table.concat(M.analyze({ species = 16, ivs = { 22, 5, 2, 28, 30, 30 }, nature = 21 }), "\n")
  for _, want in ipairs({ "as PIDGEOT, physical attacker", "-> neutral (best: Adamant, Jolly)",
      "wasted: SpA 30", "Verdict  C (" }) do
    assert(pid:find(want, 1, true), "Pidgey analysis missing: " .. want)
  end
  -- Timid (+Spe -Atk) on a physical attacker: poor; Brave (+Atk -Spe): neutral
  local timid = table.concat(M.analyze({ species = 16, ivs = { 5, 6, 6, 14, 9, 14 }, nature = 10 }), "\n")
  assert(timid:find("Timid: +Spe key, -Atk main -> poor", 1, true), "Timid on Pidgeot should be poor")
  local brave = table.concat(M.analyze({ species = 16, ivs = { 10, 20, 29, 8, 17, 11 }, nature = 2 }), "\n")
  assert(brave:find("Brave: +Atk main, -Spe key -> neutral", 1, true), "Brave on Pidgeot should be neutral")
  -- Hidden Power strength: Ground 34 weak, Fighting 63 strong
  local weak = table.concat(M.analyze({ species = 16, ivs = { 2, 14, 14, 28, 9, 4 }, nature = 7 }), "\n")
  assert(weak:find("Ground 34 is physical (uses Atk): matches its role, but weak", 1, true), "weak HP")
  assert(pid:find("Fighting 63 is physical (uses Atk): matches its role, strong", 1, true), "strong HP")
  print("OK: tier and analysis checks passed")
end

-- Battle layout: the fixture is a single wild battle, party slot 1 vs enemy slot 1
do
  local txt = M.buildPartyText()
  assert(txt:find("┌─ BATTLE (wild) ", 1, true), "battle box title")
  assert(txt:find("│ YOURS  #1: " .. first.name, 1, true), "player's active Pokemon in the box")
  assert(txt:find("│ FOE    #1: " .. first.name, 1, true), "opponent's active Pokemon in the box")
  -- every box line has the same display width
  local width
  for line in (txt .. "\n"):gmatch("(.-)\n") do
    local c = line:sub(1, 3)
    if c == "┌" or c == "│" or c == "├" or c == "└" then
      local w = utf8.len(line)
      width = width or w
      assert(w == width, "box line width " .. w .. " ~= " .. width .. ": " .. line)
    end
  end
  assert(width, "no box lines found")
  -- out of battle: plain layout with "last battle"
  local real8 = emu.read8
  emu.read8 = function(self, a) if a == M.ADDR.gMainInBattle then return 0 end return real8(self, a) end
  local out = M.buildPartyText()
  emu.read8 = real8
  assert(not out:find("┌", 1, true) and out:find("=== PARTY ===", 1, true)
    and out:find("=== OPPONENT (last battle) ===", 1, true), "layout outside battle")
  -- battle starting: in battle but the field indexes match nothing yet -> pending
  local _, pend = M.buildPartyText()
  assert(not pend, "resolved battle must not be pending")
  local real16 = emu.read16
  emu.read16 = function(self, a)
    if a >= M.ADDR.battlerPartyIdx and a < M.ADDR.battlerPartyIdx + 8 then return 9 end
    return real16(self, a)
  end
  local plain, pend2 = M.buildPartyText()
  emu.read16 = real16
  assert(pend2 == true and plain:find("=== OPPONENT (in battle) ===", 1, true), "pending battle layout")
  -- stat stages: player Atk +1 (x1.5), opponent Def -2 (x0.5); HP = current
  local sep = (txt:find("├", 1, true))
  local yourPart, foePart = txt:sub(1, sep), txt:sub(sep)
  assert(yourPart:find("Stage       %s+%+1%s+0%s+0%s+0%s+0"), "player stage row")
  assert(foePart:find("Stage       %s+0%s+%-2%s+0%s+0%s+0"), "opponent stage row")
  local function nums(part, label)
    local l = part:match(label .. "[^\n]*")
    local t = {}
    for n in l:gmatch("%d+") do t[#t + 1] = tonumber(n) end
    return t
  end
  local st, yb, fb = nums(yourPart, "Stats "), nums(yourPart, "Battle"), nums(foePart, "Battle")
  assert(yb[2] == st[2] * 15 // 10 and yb[3] == st[3], "player Atk +1 = x1.5")
  assert(fb[3] == st[3] * 10 // 20 and fb[2] == st[2], "opponent Def -2 = x0.5")
  assert(not txt:find("Base ", 1, true), "Base row must be gone")
  print("OK: battle box layout checks passed (width " .. width .. ")")
end

-- EXP bar: 1/8-cell resolution, % and counter
assert(M.progressBar(0, 4) == "░░░░" and M.progressBar(1, 4) == "████", "bar ends")
assert(M.progressBar(0.5, 4) == "██░░" and M.progressBar(1 / 32, 4) == "▏░░░", "bar partial")
do
  -- Squirtle (Medium Slow): Lv.7 = 236 EXP, Lv.8 = 314 -> 50 EXP into the level = 64%
  local l = M.expLine({ species = 7, level = 7, exp = 236 + 50 })
  assert(l:find("  64%%  50/78 to Lv.8"), "exp line: " .. l)
  assert(M.expLine({ species = 7, level = 100, exp = 0 }):find("MAX", 1, true), "Lv.100")
  local party = M.buildPartyText()
  assert(party:find("EXP   [█▏▎▍▌▋▊▉░]+%s+%d+%%  %d+/%d+ to Lv%.%d+"), "party EXP line")
  print("OK: EXP bar checks passed")
end

-- Hidden Power sanity checks (known values)
local t, p = M.hiddenPower({ 31, 31, 31, 31, 31, 31 })
assert(t == "Dark" and p == 70, "HP all-31 should be Dark 70")
t, p = M.hiddenPower({ 0, 0, 0, 0, 0, 0 })
assert(t == "Fighting" and p == 30, "HP all-0 should be Fighting 30")
print("\nOK: hidden power checks passed")

-- Regression: loaded the way mGBA loads it, the script must return nothing
-- (a returned table crashes mGBA 0.10.5, see the end of ivev.lua).
IVEV_TEST = false
IVEV_LOG_DIR = assert(os.getenv("TMPDIR") or "/tmp")
os.remove(IVEV_LOG_DIR .. "/ivev-seen.log")
os.remove(IVEV_LOG_DIR .. "/ivev-trace.log")
local logs, bufs = {}, {}
console = {
  createBuffer = function(_, name)
    local buf = { name = name, cols = 80, rows = 24, lines = 0 }
    function buf:setSize(c, r) self.cols, self.rows = c, r end
    function buf:clear() self.lines = 0 end
    function buf:print(s)
      -- mGBA 0.10.5 wraps on the length of the whole printed string: one line per call
      local nl = select(2, s:gsub("\n", ""))
      assert(nl == 1 and s:sub(-1) == "\n", "print() must get exactly one line: " .. s)
      assert(utf8.len(s) - 1 <= self.cols, "line wider than buffer: " .. s)
      self.lines = self.lines + 1
      assert(self.lines < self.rows, "more lines than buffer rows (" .. self.rows .. ")")
    end
    bufs[#bufs + 1] = buf
    return buf
  end,
  log = function(_, s) logs[#logs + 1] = s end,
  warn = function(_, s) logs[#logs + 1] = "WARN " .. s end,
  error = function(_, s) error("console:error called: " .. s) end,
}
local cbs = {}
callbacks = { add = function(_, name, fn) cbs[name] = fn end }
emu.getGameCode = function() return "AGB-BPRE" end
local n = select("#", dofile("ivev.lua"))
assert(n == 0, "ivev.lua must not return values when run in mGBA, got " .. n)
assert(cbs.frame and cbs.start, "frame/start callbacks not registered")
cbs.start()
for _ = 1, 60 do cbs.frame() end
for _, b in ipairs(bufs) do assert(b.lines > 0, "nothing printed to " .. b.name) end
print("OK: mGBA-mode load returns nothing, callbacks run, buffer output fits")

-- log files: live view rewritten, each Pokemon logged once per side
local live = assert(io.open(IVEV_LOG_DIR .. "/ivev-live.txt")):read("a")
assert(live:find("BATTLE (wild)", 1, true) and live:find("=== BOX", 1, true), "live file content")
local seenLog = assert(io.open(IVEV_LOG_DIR .. "/ivev-seen.log")):read("a")
local _, entries = seenLog:gsub("\n%-%-%- ", "")
entries = entries + (seenLog:sub(1, 4) == "--- " and 1 or 0)
-- one entry per party Pokemon + one for the opponent (the fixture copies party slot 1 there)
local partySize = select(2, M.buildPartyText():gsub("Analysis %(", "")) - 1
assert(entries == partySize + 1, "expected " .. (partySize + 1) .. " seen entries, got " .. entries)
assert(seenLog:find("  party\n", 1, true) and seenLog:find("  opponent\n", 1, true), "both sides logged")
assert(seenLog:find("Verdict", 1, true), "seen log should contain the analysis")
local trace = assert(io.open(IVEV_LOG_DIR .. "/ivev-trace.log")):read("a")
assert(trace:find("^=== %d%d%d%d%-") and trace:find("Analysis (", 1, true), "trace log content")
print("OK: log files written")
