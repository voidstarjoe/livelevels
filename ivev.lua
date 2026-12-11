-- ivev.lua — live IV/EV viewer for Gen 3 Pokemon games in mGBA 0.10+
-- (supported today: Pokemon FRLG+, see ivev/profiles/).
--
-- Load in mGBA: Tools -> Scripting -> File -> Load script.
-- * Two text panes in the scripting window, refreshed automatically:
--     "IV/EV Party"  party + opponent (in battle: the Pokemon on the field first, boxed)
--     "IV/EV Box"    the PC box opened last
-- * An HTTP server on 127.0.0.1 for the GUI (docs/contract.md); port from
--   ivev-config.lua next to this file, default 8642.
-- Read-only: never writes to game memory.
--
-- Layout: ivev/ctx (active profile), ivev/detect + ivev/profiles (which game),
-- ivev/gen3 (struct decoding, ROM tables, battle), ivev/dto + ivev/json +
-- ivev/server (data for the GUI), ivev/panes (text panes), ivev/logs.

-- Reloading the script in mGBA must pick up edited modules: drop the cached ones.
for name in pairs(package.loaded) do
  if name:match("^ivev%.") then package.loaded[name] = nil end
end

local ctx = require("ivev.ctx")
local detect = require("ivev.detect")
local pokemon = require("ivev.gen3.pokemon")
local panes = require("ivev.panes")
local dto = require("ivev.dto")
local json = require("ivev.json")
local server = require("ivev.server")
local logs = require("ivev.logs")

local VERSION = "0.2.0"
local DEFAULT_PORT = 8642
local REFRESH_FRAMES = 30            -- ~0.5 s at 60 fps
local BUF_COLS, BUF_ROWS = 110, 400  -- text buffer size (mGBA default 80x24)

-- When loaded by the tests: FRLG+ profile, no mGBA APIs.
if IVEV_TEST then
  ctx.use(detect.byId("frlgplus"))
  local M = { ADDR = ctx.addr, readMon = pokemon.read, dto = dto, json = json, server = server }
  for k, v in pairs(panes) do M[k] = v end
  return M
end

------------------------------------------------------------------------
-- Script folder and optional config (ivev-config.lua returns a table)
------------------------------------------------------------------------
-- mGBA loads scripts with chunk name "@<full path>"
local src = debug.getinfo(1, "S").source
local scriptDir = src:sub(1, 1) == "@" and (src:sub(2):match("^(.*)[/\\]") or ".") or nil

local config = {}
if scriptDir then
  local chunk = loadfile(scriptDir .. "/ivev-config.lua")
  if chunk then
    local ok, t = pcall(chunk)
    if ok and type(t) == "table" then config = t
    else console:warn("ivev: ignoring ivev-config.lua: " .. tostring(t)) end
  end
end
local port = tonumber(config.port) or DEFAULT_PORT

------------------------------------------------------------------------
-- A previous load of this script keeps running unless stopped: remove its
-- callbacks and server, reuse its text buffers.
------------------------------------------------------------------------
local prev = IVEV_INSTANCE
if prev then
  if callbacks.remove then
    for _, id in ipairs(prev.callbacks or {}) do callbacks:remove(id) end
  end
  if prev.server then prev.server.stop() end
end

local partyBuf = prev and prev.partyBuf or console:createBuffer("IV/EV Party")
local boxBuf = prev and prev.boxBuf or console:createBuffer("IV/EV Box")
-- default is 80x24: too few rows for party + a 6-mon opponent (old rows get dropped)
partyBuf:setSize(BUF_COLS, BUF_ROWS)
boxBuf:setSize(BUF_COLS, BUF_ROWS)

logs.init(IVEV_LOG_DIR or scriptDir, function(msg) console:warn(msg) end)

------------------------------------------------------------------------
-- Refresh: detect the game, update panes, logs and the GUI snapshot
------------------------------------------------------------------------
local lastParty, lastBox, lastKey = nil, nil, nil
local seq = 0
local status, statusMsg, gameCode = "no-game", nil, nil
local frame = 0

-- While a battle is starting, keep the previous party pane for up to this many
-- refreshes instead of flashing the plain layout (then show it anyway, in case
-- the battle indexes never become usable).
local PENDING_MAX = 4
local pending = 0

-- mGBA 0.10.5's TextBuffer wraps by the length of the whole string passed to
-- print(), newlines included, so print one line per call.
local function show(buf, text, last)
  if text ~= last then
    buf:clear()
    for line in (text .. "\n"):gmatch("(.-)\n") do buf:print(line .. "\n") end
  end
  return text
end

local function detectGame()
  gameCode = emu and emu:getGameCode() or nil
  local p, reason = detect.run()
  ctx.use(p)
  if p then
    status, statusMsg = "ok", nil
  elseif reason == "no-game" then
    status, statusMsg = "no-game", nil
  else
    status, statusMsg = "unsupported", reason
    console:warn("ivev: " .. reason .. " (no matching profile in ivev/profiles)")
  end
end

local function publish()
  local snap = dto.build({
    backend = { name = "ivev-mgba", version = VERSION, emulator = "mGBA" },
    gameCode = gameCode, state = status, message = statusMsg,
  })
  local key = json.encode(snap)
  if key == lastKey then return end
  lastKey = key
  seq = seq + 1
  snap.seq = seq
  snap.time = os.date("!%Y-%m-%dT%H:%M:%SZ")
  server.publish(json.encode(snap), seq)
end

local function refresh()
  local ok, err = pcall(function()
    if not ctx.profile then detectGame() end
    if ctx.profile then
      local partyText, battlePending = panes.buildPartyText()
      if battlePending and lastParty and pending < PENDING_MAX then
        pending = pending + 1
        partyText = lastParty
      elseif not battlePending then
        pending = 0
      end
      local boxText = panes.buildBoxText()
      if partyText ~= lastParty or boxText ~= lastBox then
        logs.changes(partyText, boxText, partyText ~= lastParty, panes.lastShown())
      end
      lastParty = show(partyBuf, partyText, lastParty)
      lastBox = show(boxBuf, boxText, lastBox)
    else
      local msg = status == "unsupported" and ("Unsupported game: " .. tostring(statusMsg))
        or "No game loaded."
      lastParty = show(partyBuf, msg, lastParty)
      lastBox = show(boxBuf, msg, lastBox)
    end
    publish()
  end)
  if not ok then console:error("ivev: " .. tostring(err)) end
end

local cbStart = callbacks:add("start", function()
  -- a (possibly different) game was loaded: detect again, redraw everything
  ctx.use(nil)
  lastParty, lastBox = nil, nil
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
  local ok, err = server.start(port, function(msg) console:warn("ivev: " .. msg) end)
  if ok then
    serverMsg = "GUI server on http://127.0.0.1:" .. port .. " (/events, /snapshot)"
  else
    serverMsg = "GUI server NOT started on port " .. port .. ": " .. tostring(err)
    console:warn("ivev: " .. serverMsg)
  end
end

IVEV_INSTANCE = { callbacks = { cbStart, cbFrame }, server = server,
  partyBuf = partyBuf, boxBuf = boxBuf }

refresh()
console:log("ivev " .. VERSION .. ": loaded. " .. serverMsg .. ".")
-- Deliberately return nothing here. mGBA 0.10.5 converts a script's return
-- values; a table it can't convert (e.g. one with nested tables) makes it pop
-- one value too many, and with Lua >= 5.4.3 that aborts the whole emulator
-- ("PANIC: unprotected error in call to Lua API (attempt to call a nil value)").
