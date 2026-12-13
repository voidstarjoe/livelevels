-- ivev.lua — ivev backend for mGBA 0.10+: reads Gen 3 Pokemon games
-- (supported today: Pokemon FRLG+, see ivev/profiles/) and publishes the data
-- for the ivev GUI (gui/) on 127.0.0.1 (docs/contract.md).
--
-- Load in mGBA: Tools -> Scripting -> File -> Load script. The scripting
-- console shows only diagnostics (startup, game detection, GUI connections,
-- errors); the data is shown by the GUI (`mise run gui`).
-- Port: ivev-config.lua next to this file (see ivev-config.example.lua), default 8642.
-- Read-only: never writes to game memory.
--
-- Layout: ivev/ctx (active profile), ivev/detect + ivev/profiles (which game),
-- ivev/gen3 (struct decoding, ROM tables, battle), ivev/dto + ivev/json +
-- ivev/server (data for the GUI), ivev/logs (debug logs).

-- Reloading the script in mGBA must pick up edited modules: drop the cached ones.
for name in pairs(package.loaded) do
  if name:match("^ivev%.") then package.loaded[name] = nil end
end

local ctx = require("ivev.ctx")
local detect = require("ivev.detect")
local pokemon = require("ivev.gen3.pokemon")
local dto = require("ivev.dto")
local json = require("ivev.json")
local server = require("ivev.server")
local logs = require("ivev.logs")

local VERSION = "0.3.0"
local DEFAULT_PORT = 8642
local REFRESH_FRAMES = 30 -- ~0.5 s at 60 fps

-- When loaded by the tests: FRLG+ profile, no mGBA APIs.
if IVEV_TEST then
  ctx.use(detect.byId("frlgplus"))
  return { ADDR = ctx.addr, readMon = pokemon.read, dto = dto, json = json, server = server, logs = logs }
end

local function log(msg) console:log("ivev: " .. msg) end
local function warn(msg) console:warn("ivev: " .. msg) end

------------------------------------------------------------------------
-- Script folder and optional config (ivev-config.lua returns a table)
------------------------------------------------------------------------
-- mGBA loads scripts with chunk name "@<full path>"
local src = debug.getinfo(1, "S").source
local scriptDir = src:sub(1, 1) == "@" and (src:sub(2):match("^(.*)[/\\]") or ".") or nil

local config = {}
-- IVEV_CONFIG (tests): another config file, or false for none
local configPath = IVEV_CONFIG
if configPath == nil then configPath = scriptDir and (scriptDir .. "/ivev-config.lua") end
if configPath then
  local chunk = loadfile(configPath)
  if chunk then
    local ok, t = pcall(chunk)
    if ok and type(t) == "table" then config = t else warn("ignoring ivev-config.lua: " .. tostring(t)) end
  end
end
local port = tonumber(config.port) or DEFAULT_PORT
local lan = config.lan == true

------------------------------------------------------------------------
-- A previous load of this script keeps running unless stopped: remove its
-- callbacks and server.
------------------------------------------------------------------------
local prev = IVEV_INSTANCE
if prev then
  if callbacks.remove then
    for _, id in ipairs(prev.callbacks or {}) do callbacks:remove(id) end
  end
  if prev.server then prev.server.stop() end
end

logs.init(IVEV_LOG_DIR or scriptDir, warn)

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
    elseif status == "unsupported" then warn(reason .. " (no matching profile in ivev/profiles)")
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
    backend = { name = "ivev-mgba", version = VERSION, emulator = "mGBA" },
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
    console:error("ivev: " .. lastError)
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
local serverMsg
if config.server == false then
  serverMsg = "GUI server disabled in ivev-config.lua"
else
  local ok, err = server.start(port, {
    lan = lan,
    log = warn,
    onEvents = function(n) log(n > 0 and ("GUI connected (" .. n .. " open)") or "GUI disconnected") end,
    -- static data and boxes on request (docs/contract.md): /catalog, /box/<n>, /icon/<id>
    handle = function(path)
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
    serverMsg = lan and ("GUI server on port " .. port .. ", open to the local network (lan = true)")
      or ("GUI server on http://127.0.0.1:" .. port)
  else
    serverMsg = "GUI server NOT started on port " .. port .. ": " .. tostring(err)
    warn(serverMsg)
  end
end

IVEV_INSTANCE = { callbacks = { cbStart, cbFrame }, server = server }

log(VERSION .. " loaded. " .. serverMsg .. ".")
refresh()
-- Deliberately return nothing here. mGBA 0.10.5 converts a script's return
-- values; a table it can't convert (e.g. one with nested tables) makes it pop
-- one value too many, and with Lua >= 5.4.3 that aborts the whole emulator
-- ("PANIC: unprotected error in call to Lua API (attempt to call a nil value)").
