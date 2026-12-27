-- livelevels.lua loaded the way mGBA loads it, with mock console/callbacks/sockets:
-- no return values (they crash mGBA 0.10.5), diagnostics, debug logs, reload,
-- GUI connection messages, unsupported game.
-- Usage (from backends/mgba, or `mise run test`): lua tests/test_script.lua tests/fixtures/ram.lua
package.path = "./?.lua;./tests/?.lua;" .. package.path
local D = require("json_decode")
local regions = dofile(arg[1])

local function byteAt(a)
  for _, r in ipairs(regions) do
    local base, blob = r[1], r[2]
    if a >= base and a < base + #blob then return blob:byte(a - base + 1) end
  end
  return 0
end

local gameCode = "AGB-BPRE"
emu = {
  read8 = function(_, a) return byteAt(a) end,
  read16 = function(_, a) return byteAt(a) | (byteAt(a + 1) << 8) end,
  read32 = function(_, a)
    return byteAt(a) | (byteAt(a + 1) << 8) | (byteAt(a + 2) << 16) | (byteAt(a + 3) << 24)
  end,
  getGameCode = function() return gameCode end,
}

local messages = {}
console = {
  log = function(_, s) messages[#messages + 1] = "LOG " .. s end,
  warn = function(_, s) messages[#messages + 1] = "WARN " .. s end,
  error = function(_, s) error("console:error called: " .. s) end,
  createBuffer = function() error("the script must not create text panes any more") end,
}
local function said(pattern)
  for _, m in ipairs(messages) do if m:find(pattern, 1, true) then return true end end
  return false
end

local cbs, nextId, removed = {}, 1, 0
callbacks = {
  add = function(_, name, fn) cbs[nextId] = { name = name, fn = fn }; nextId = nextId + 1; return nextId - 1 end,
  remove = function(_, id) if cbs[id] then cbs[id] = nil; removed = removed + 1 end end,
}
local function fire(name, times)
  for _ = 1, times or 1 do
    for _, cb in pairs(cbs) do if cb.name == name then cb.fn() end end
  end
end
local function count(name)
  local n = 0
  for _, cb in pairs(cbs) do if cb.name == name then n = n + 1 end end
  return n
end

-- mock sockets (same API as mGBA 0.10.5's socket wrapper)
local function newSock()
  local s = { cbs = {}, sent = "", closed = false, inbox = {} }
  function s:add(ev, cb) self.cbs[ev] = cb; return 1 end
  function s:fire(ev) if self.cbs[ev] then self.cbs[ev](self) end end
  function s:receive() return table.remove(self.inbox, 1), "disconnected" end
  function s:send(data) self.sent = self.sent .. data; return #data end
  function s:close() self.closed = true end
  return s
end
local listener, pendingClients = newSock(), {}
function listener:listen() return 1 end
function listener:accept() return table.remove(pendingClients, 1) end
socket = { bind = function() return listener end }

LIVELEVELS_TEST = false
LIVELEVELS_CONFIG = false -- the developer's own livelevels-config.lua must not change the results
LIVELEVELS_LOG_DIR = assert(os.getenv("TMPDIR") or "/tmp")
for _, f in ipairs({ "livelevels-live.json", "livelevels-catalog.json", "livelevels-seen.log", "livelevels-trace.log" }) do os.remove(LIVELEVELS_LOG_DIR .. "/" .. f) end

------------------------------------------------------------------------
-- load
------------------------------------------------------------------------
local n = select("#", dofile("livelevels.lua"))
assert(n == 0, "livelevels.lua must not return values when run in mGBA, got " .. n)
assert(said(" loaded. Ready for the app on port 8642."), "startup message (lan on by default)")
assert(said("game detected: Pokemon FRLG+ (AGB-BPRE, profile frlgplus)"), "detection message")
assert(count("frame") == 1 and count("start") == 1, "callbacks registered")
fire("frame", 60)
fire("start")
print("OK: loads without return values, startup and detection messages")

------------------------------------------------------------------------
-- GUI connection messages and published data
------------------------------------------------------------------------
local gui = newSock()
gui.inbox[1] = "GET /events HTTP/1.1\r\n\r\n"
pendingClients[1] = gui
listener:fire("received"); gui:fire("received")
assert(said("GUI connected (1 open)"), "connect message")
assert(gui.sent:find('data: {"backend":', 1, true), "the GUI gets the current snapshot on connect")
gui.inbox = {}
gui:fire("received") -- EOF
assert(said("GUI disconnected: closed by the GUI"), "disconnect message, with the reason")
do
  local stamped = true
  for _, m in ipairs(messages) do if not m:match("^%u+ %d%d:%d%d:%d%d livelevels: ") then stamped = false end end
  assert(stamped, "every console line starts with the time")
end
print("OK: GUI connect/disconnect messages")

local function get(path)
  local c = newSock()
  c.inbox[1] = "GET " .. path .. " HTTP/1.1\r\n\r\n"
  pendingClients[1] = c
  listener:fire("received"); c:fire("received")
  return c.sent
end
local live0 = D.decode(assert(io.open(LIVELEVELS_LOG_DIR .. "/livelevels-live.json")):read("a"))
local iconRes = get("/icon/" .. live0.party[1].speciesId)
assert(iconRes:find("^HTTP/1.1 200 OK") and iconRes:find("Content-Type: application/json", 1, true), "icon served")
local icon = D.decode(iconRes:match("\r\n\r\n(.*)$"))
assert(#icon.pixels == 1024 and #icon.palette == 16, "icon body")
assert(get("/icon/egg"):find("^HTTP/1.1 200"), "egg icon")
assert(get("/icon/5000"):find("^HTTP/1.1 404"), "unknown species: 404")
assert(get("/nope"):find("^HTTP/1.1 404"), "unknown path: 404")
local body = function(res) return D.decode(res:match("\r\n\r\n(.*)$")) end
local catRes = get("/catalog")
assert(catRes:find("^HTTP/1.1 200") and catRes:find("Access-Control-Allow-Origin: *", 1, true), "catalog served (CORS)")
local cat = body(catRes)
assert(cat.romId == live0.game.romId and cat.species["1"].name == "BULBASAUR", "catalog body")
local cur = live0.boxes.current
local box = body(get("/box/" .. cur))
assert(box.index == cur and box.hash == live0.boxes.hashes[cur + 1] and #box.mons >= 1, "box body")
assert(get("/box/14"):find("^HTTP/1.1 404") and get("/box/x"):find("^HTTP/1.1 404"), "no such box: 404")
print("OK: /icon/<id>, /catalog, /box/<n>")

-- phone pairing: hint at startup, /pair page, pair() in the console opens it
assert(said("To connect a phone, type pair()"), "pairing hint (lan on by default)")
local pairRes = get("/pair")
assert(pairRes:find("^HTTP/1.1 200") and pairRes:find("Content-Type: text/html", 1, true)
  and pairRes:find("Pair a phone", 1, true), "/pair served")
local realExecute, opened = os.execute, nil
os.execute = function(cmd) opened = cmd; return true end
assert(type(pair) == "function", "pair() is a global for the console")
pair()
os.execute = realExecute
assert(opened and opened:find("http://127.0.0.1:8642/pair", 1, true), "pair() opens the page")
assert(said("pairing page: http://127.0.0.1:8642/pair"), "pair() prints the URL")
-- no game loaded: mGBA doesn't poll the sockets, the page would hang
local realEmu = emu
emu, opened = nil, nil
os.execute = function(cmd) opened = cmd; return true end
pair()
os.execute, emu = realExecute, realEmu
assert(not opened and said("load the game first"), "pair() without a game: says to load it, opens nothing")
print("OK: phone pairing (hint, /pair, pair())")

------------------------------------------------------------------------
-- debug logs: snapshots as JSON
------------------------------------------------------------------------
local live = D.decode(assert(io.open(LIVELEVELS_LOG_DIR .. "/livelevels-live.json")):read("a"))
assert(live.type == "snapshot" and live.status.state == "ok" and #live.party >= 1, "live snapshot")
local seenLines = {}
for line in assert(io.open(LIVELEVELS_LOG_DIR .. "/livelevels-seen.log")):lines() do seenLines[#seenLines + 1] = D.decode(line) end
-- one line per party Pokemon + the opponent copy of party slot 1 (fixture)
assert(#seenLines == #live.party + #live.opponent.party, "seen: one line per Pokemon, got " .. #seenLines)
local first = seenLines[1]
assert(first.side == "party" and first.mon.speciesId and first.catalog.species[tostring(first.mon.speciesId)]
  and first.rules.evCapStat == 252, "seen line: mon + catalog + rules")
local catFile = D.decode(assert(io.open(LIVELEVELS_LOG_DIR .. "/livelevels-catalog.json")):read("a"))
assert(catFile.romId == live.game.romId and catFile.species["1"], "the ROM's catalog next to the logs")
local traceLines = 0
for line in assert(io.open(LIVELEVELS_LOG_DIR .. "/livelevels-trace.log")):lines() do
  assert(D.decode(line).type == "snapshot"); traceLines = traceLines + 1
end
assert(traceLines >= 1, "trace")
print("OK: debug logs (live/catalog/seen/trace as JSON)")

------------------------------------------------------------------------
-- data checks in the console: the profile check once; a Pokemon failing the
-- game's checksum is reported once, and again only when that changes
------------------------------------------------------------------------
assert(said("profile check: the party passes the game's checksum"), "profile check after detection")
messages = {}
fire("frame", 90)
assert(not said("profile check"), "not repeated while nothing changes")
local real32 = emu.read32
local slot2 = 0x02024204 + 100 + 40 -- an encrypted word of party slot 2
emu.read32 = function(s, a) if a == slot2 then return real32(s, a) ~ 1 end return real32(s, a) end
messages = {}
fire("frame", 90)
local fails = 0
for _, m in ipairs(messages) do if m:find("livelevels: 1 Pokemon failed the game's checksum (party slot 2)", 1, true) then fails = fails + 1 end end
assert(fails == 1, "checksum failure reported once, got " .. fails)
emu.read32 = function(s, a) -- every party slot unreadable: the addresses are wrong
  if a >= 0x02024204 and a < 0x02024204 + 600 then return real32(s, a) ~ 0x01010101 end
  return real32(s, a)
end
fire("frame", 30)
assert(said("profile check FAILED"), "profile check failure")
emu.read32 = real32
messages = {}
fire("frame", 30)
assert(said("profile check: the party passes"), "back to normal: reported again")
print("OK: data checks in the console (profile check, checksum failures)")

------------------------------------------------------------------------
-- reload: the previous instance stops
------------------------------------------------------------------------
removed = 0
dofile("livelevels.lua")
assert(removed == 2 and count("frame") == 1 and count("start") == 1, "reload removes the old callbacks")
print("OK: reload replaces the previous instance")

------------------------------------------------------------------------
-- the port: taken (what to do), another error (why), this computer only
------------------------------------------------------------------------
do
  local bind = socket.bind
  local function loadWith(err)
    messages = {}
    socket.bind = err and function() return nil, err end or bind
    dofile("livelevels.lua")
    local about = 0
    for _, m in ipairs(messages) do if m:find("the app can't connect", 1, true) then about = about + 1 end end
    return about
  end
  assert(loadWith("address in use") == 1, "the port taken: said once")
  assert(said("loaded, but the app can't connect: port 8642 is already in use."), "the port taken")
  assert(said("choose mGBA in Settings > Backend and press Apply, then load this script again."), "what to do")
  assert(loadWith("not permitted") == 1 and said("loaded, but the app can't connect: not permitted (port 8642)."), "another error")
  assert(not said("Settings > Backend"), "no advice for another error")
  LIVELEVELS_CONFIG = LIVELEVELS_LOG_DIR .. "/livelevels-config-test.lua"
  local f = assert(io.open(LIVELEVELS_CONFIG, "w")); f:write("return { lan = false }"); f:close()
  assert(loadWith() == 0 and said("loaded. Ready for the app on port 8642 (this computer only)."), "lan = false")
  os.remove(LIVELEVELS_CONFIG)
  LIVELEVELS_CONFIG = false
  loadWith()
  print("OK: startup messages (port taken, another error, this computer only)")
end

------------------------------------------------------------------------
-- unsupported game: one warning, no error
------------------------------------------------------------------------
messages = {}
gameCode = "AGB-BPEE"
fire("start")
fire("frame", 90)
local warnings = 0
for _, m in ipairs(messages) do if m:find("unsupported game AGB-BPEE", 1, true) then warnings = warnings + 1 end end
assert(warnings == 1, "one 'unsupported game' warning, got " .. warnings)
local after = D.decode(assert(io.open(LIVELEVELS_LOG_DIR .. "/livelevels-live.json")):read("a"))
assert(after.status.state == "unsupported", "unsupported snapshot published")
gameCode = "AGB-BPRE"
fire("start")
assert(said("game detected: Pokemon FRLG+"), "detected again")
print("OK: unsupported game reported once, then detected again")
