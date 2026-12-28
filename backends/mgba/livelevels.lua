-- livelevels.lua — livelevels backend for mGBA 0.10+: reads Gen 3 Pokemon games
-- (supported today: Pokemon FRLG+, see livelevels/profiles/) and publishes the data
-- for the livelevels GUI (gui/) on 127.0.0.1 (docs/dev/README.md).
--
-- Load in mGBA: Tools -> Scripting -> File -> Load script. The scripting
-- console shows only diagnostics (startup, game detection, GUI connections,
-- errors); the data is shown by the GUI (`mise run gui`).
-- Port: livelevels-config.lua next to this file (see livelevels-config.example.lua), default 8642.
-- Read-only: never writes to game memory.
--
-- Layout: livelevels/ctx (active profile), livelevels/detect + livelevels/profiles (which game),
-- livelevels/gen3 (struct decoding, ROM tables, battle), livelevels/dto + livelevels/json +
-- livelevels/server (data for the GUI), livelevels/logs (debug logs).

-- Reloading the script in mGBA must pick up edited modules: drop the cached ones.
for name in pairs(package.loaded) do
  if name:match("^livelevels%.") then package.loaded[name] = nil end
end

local ctx = require("livelevels.ctx")
local detect = require("livelevels.detect")
local pokemon = require("livelevels.gen3.pokemon")
local dto = require("livelevels.dto")
local json = require("livelevels.json")
local server = require("livelevels.server")
local logs = require("livelevels.logs")
local net = require("livelevels.net")
local pair = require("livelevels.pair")

local VERSION = "0.3.1"
local DEFAULT_PORT = 8642
local REFRESH_FRAMES = 30 -- ~0.5 s at 60 fps

-- When loaded by the tests: FRLG+ profile, no mGBA APIs.
if LIVELEVELS_TEST then
  ctx.use(detect.byId("frlgplus"))
  return { ADDR = ctx.addr, readMon = pokemon.read, dto = dto, json = json, server = server, logs = logs,
    net = net, pair = pair }
end

-- every console line starts with the time (to match it with what the GUI did)
local function stamp() return os.date("%H:%M:%S") .. " livelevels: " end
local function log(msg) console:log(stamp() .. msg) end
local function warn(msg) console:warn(stamp() .. msg) end

------------------------------------------------------------------------
-- Script folder and optional config (livelevels-config.lua returns a table)
------------------------------------------------------------------------
-- mGBA loads scripts with chunk name "@<full path>"
local src = debug.getinfo(1, "S").source
local scriptDir = src:sub(1, 1) == "@" and (src:sub(2):match("^(.*)[/\\]") or ".") or nil

local config = {}
-- LIVELEVELS_CONFIG (tests): another config file, or false for none
local configPath = LIVELEVELS_CONFIG
if configPath == nil then configPath = scriptDir and (scriptDir .. "/livelevels-config.lua") end
if configPath then
  local chunk = loadfile(configPath)
  if chunk then
    local ok, t = pcall(chunk)
    if ok and type(t) == "table" then config = t else warn("ignoring livelevels-config.lua: " .. tostring(t)) end
  end
end
local port = tonumber(config.port) or DEFAULT_PORT
local lan = config.lan ~= false -- (default: open to the local network, for phones)

------------------------------------------------------------------------
-- A previous load of this script keeps running unless stopped: remove its
-- callbacks and server. (IVEV_INSTANCE: the same script under its old name, ivev.lua,
-- still running in this mGBA: it would keep the port.)
------------------------------------------------------------------------
for _, prev in ipairs({ LIVELEVELS_INSTANCE or false, IVEV_INSTANCE or false }) do
  if prev then
    if callbacks.remove then
      for _, id in ipairs(prev.callbacks or {}) do callbacks:remove(id) end
    end
    if prev.server then prev.server.stop() end
  end
end
IVEV_INSTANCE = nil

logs.init(LIVELEVELS_LOG_DIR or scriptDir, warn)

------------------------------------------------------------------------
-- Refresh: detect the game, publish the snapshot when it changes
------------------------------------------------------------------------
local lastKey, lastStatus = nil, nil
local seq = 0
local status, statusMsg, gameCode = "no-game", nil, nil
local frame = 0
local lastError = nil

local function detectGame()
  gameCode = emu and emu:getGameCode() or nil
  local p, reason = detect.run()
  ctx.use(p)
  if p then status, statusMsg = "ok", nil
  elseif reason == "no-game" then status, statusMsg = "no-game", nil
  else status, statusMsg = "unsupported", reason end
  local key = status .. tostring(statusMsg) .. tostring(gameCode)
  if key ~= lastStatus then -- report only changes
    lastStatus = key
    if p then log("game detected: " .. p.name .. " (" .. tostring(gameCode) .. ", profile " .. p.id .. ")")
    elseif status == "unsupported" then warn(reason .. " (no matching profile in livelevels/profiles)")
    else log("no game loaded") end
  end
end

-- Data checks in the console, each message once until it changes: the profile
-- check (the party passes the game's checksum: the RAM addresses are right for
-- this ROM) and Pokemon failing the checksum (corrupted data or wrong addresses).
local lastCheck = nil
local function checkData(snap)
  if snap.status.state ~= "ok" or not snap.party then return end
  local bad, good = {}, 0
  for _, side in ipairs({ { "party", snap.party }, { "opponent", snap.opponent.party } }) do
    for _, m in ipairs(side[2]) do
      if m.invalid then bad[#bad + 1] = side[1] .. " slot " .. m.slot
      elseif side[1] == "party" then good = good + 1 end
    end
  end
  local key, msg, isWarn
  if #snap.party > 0 and good == 0 then
    key, isWarn = "nogood", true
    msg = "profile check FAILED: no party Pokemon passes the game's checksum (wrong RAM addresses for this ROM?)"
  elseif #bad > 0 then
    key, isWarn = "bad:" .. table.concat(bad, ","), true
    msg = #bad .. " Pokemon failed the game's checksum (" .. table.concat(bad, ", ") .. "): corrupted data or wrong addresses"
  elseif good > 0 then
    key, msg = "ok", "profile check: the party passes the game's checksum (" .. good .. " Pokemon)"
  end
  if key and key ~= lastCheck then
    lastCheck = key
    if isWarn then warn(msg) else log(msg) end
  end
end

local function publish()
  local snap = dto.build({
    backend = { name = "livelevels-mgba", version = VERSION, emulator = "mGBA" },
    gameCode = gameCode, state = status, message = statusMsg,
  })
  checkData(snap)
  local key = json.encode(snap)
  if key == lastKey then return end
  lastKey = key
  seq = seq + 1
  snap.seq = seq
  snap.time = os.date("!%Y-%m-%dT%H:%M:%SZ")
  local text = json.encode(snap)
  server.publish(text, seq)
  logs.snapshot(snap, text, snap.status.state == "ok" and dto or nil)
end

local function refresh()
  local ok, err = pcall(function()
    if not ctx.profile then detectGame() end
    publish()
  end)
  if ok then
    lastError = nil
  elseif tostring(err) ~= lastError then -- don't repeat the same error every refresh
    lastError = tostring(err)
    console:error(stamp() .. lastError)
  end
end

local cbStart = callbacks:add("start", function()
  -- a (possibly different) game was loaded: detect again
  ctx.use(nil)
  lastCheck = nil
  refresh()
end)
local cbFrame = callbacks:add("frame", function()
  frame = frame + 1
  server.tick()
  if frame % REFRESH_FRAMES == 0 then refresh() end
end)

------------------------------------------------------------------------
-- Start
------------------------------------------------------------------------
local loadedMsg, hint -- hint: what to do when the port is taken
if config.server == false then
  loadedMsg = " loaded. GUI server disabled in livelevels-config.lua."
else
  local ok, err = server.start(port, {
    lan = lan,
    log = warn,
    trace = logs.net,
    onEvents = function(n, joined, why)
      if joined then log("GUI connected (" .. n .. " open)")
      else log("GUI disconnected: " .. tostring(why) .. (n > 0 and (" (" .. n .. " still open)") or "")) end
    end,
    -- static data and boxes on request (docs/dev/README.md): /catalog, /box/<n>, /icon/<id>
    handle = function(path)
      if path == "/pair" then
        return "200 OK", "text/html; charset=utf-8", pair.page({ port = port, lan = lan, addresses = net.addresses() })
      end
      local icon, box = path:match("^/icon/(%w+)$"), path:match("^/box/(%d+)$")
      if path ~= "/catalog" and not icon and not box then return nil end
      if not ctx.profile then return "503 Service Unavailable", "text/plain", "no supported game\n" end
      local body
      if path == "/catalog" then body = dto.catalogBody()
      elseif icon then body = dto.icon(icon)
      else body = dto.box(box) end
      if body then return "200 OK", "application/json", body end
      return "404 Not Found", "text/plain", "not found\n"
    end,
  })
  if ok then
    loadedMsg = " loaded. Ready for the app on port " .. port .. (lan and "." or " (this computer only).")
  elseif tostring(err):find("in use", 1, true) then -- (mGBA's "address in use")
    loadedMsg = " loaded, but the app can't connect: port " .. port .. " is already in use."
    hint = "if the livelevels app is open, choose mGBA in Settings > Backend and press Apply, then load this script again."
  else
    warn(VERSION .. " loaded, but the app can't connect: " .. tostring(err) .. " (port " .. port .. ").")
  end
end

LIVELEVELS_INSTANCE = { callbacks = { cbStart, cbFrame }, server = server }

-- pair(): typed in mGBA's scripting console, opens the phone pairing page
-- (QR codes, livelevels/pair.lua) in the browser.
local pairUrl = "http://127.0.0.1:" .. port .. "/pair"
_G.pair = function() -- a global: the console sees globals (the module `pair` is a local)
  if not server.running() then warn("the GUI server is not running: no pairing page"); return end
  -- mGBA polls the sockets only while a game runs: without one the page
  -- would never load
  if not emu then warn("load the game first: the server answers only while a game is running (not paused)"); return end
  log("pairing page: " .. pairUrl .. (pair.open(pairUrl) and "" or " (open it in a browser)"))
  if not lan then return end
  local addrs = net.addresses()
  log(#addrs > 0 and ("on the phone: scan the QR code, or enter " .. table.concat(addrs, " or ") .. ", port " .. port)
    or "this device's address was not found: look it up and enter it on the phone, port " .. port)
end

if loadedMsg then log(VERSION .. loadedMsg) end
if hint then warn(hint) end
if server.running() then
  log(lan and "To connect a phone, type pair()" or "To connect a phone, set lan = true in livelevels-config.lua")
end
refresh()
-- Deliberately return nothing here. mGBA 0.10.5 converts a script's return
-- values; a table it can't convert (e.g. one with nested tables) makes it pop
-- one value too many, and with Lua >= 5.4.3 that aborts the whole emulator
-- ("PANIC: unprotected error in call to Lua API (attempt to call a nil value)").
