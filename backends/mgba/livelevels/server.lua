-- HTTP server for the GUI (docs/dev/README.md), on mGBA's non-blocking sockets.
--   GET /events    Server-Sent Events: the latest snapshot on connect, then one per change
--   GET /snapshot  the latest snapshot as JSON
--   anything else: asked to opts.handle(path) (e.g. /icon/<id>), else 404
-- Listens on 127.0.0.1 only, or on every interface with opts.lan (phones on the
-- local network). mGBA polls the sockets every frame and fires the
-- "received"/"error" callbacks; sends may be partial, so each client has an
-- outgoing buffer flushed by tick().
local server = {}

local MAX_REQUEST = 8192          -- bytes of request headers we accept
local MAX_PENDING = 1024 * 1024   -- outgoing bytes before a slow client is dropped
local PING_FRAMES = 900           -- ~15 s at 60 fps
local STALL_FRAMES = 600          -- ~10 s with output waiting and none of it sent: the client is gone

local S = { sock = nil, clients = {}, latest = nil, seq = 0, frames = 0, log = function() end, seenWhy = {},
  onEvents = function() end, -- onEvents(count, joined, why): number of /events clients changed (joined: one connected; else why it left)
  handle = function() end,   -- handle(path) -> status, contentType, body (or nil: 404)
  trace = function() end,    -- trace(line): every connection event, for debugging (livelevels-net.log)
  nextId = 0 }
local function tr(c, what) S.trace(("f%d #%d%s %s"):format(S.frames, c.id or 0, c.sse and " sse" or "", what)) end

local CORS = "Access-Control-Allow-Origin: *\r\nCache-Control: no-cache\r\n"

local function eventClients()
  local n = 0
  for _, c in ipairs(S.clients) do if c.sse then n = n + 1 end end
  return n
end

-- mGBA 0.10.5 (src/script/socket.c): close() closes the file descriptor but
-- doesn't mark it closed, and the socket's destructor (Lua garbage
-- collection) calls close() again. By then the descriptor number has often
-- been given to a newer connection, which dies at a random moment (the
-- browser's /events stream after a refresh, the phone's). So a client socket
-- is never closed by us: its callbacks are removed (what the wrapper's close()
-- does on the Lua side) and the destructor closes it, once; a collection runs
-- at most every GC_FRAMES while there are sockets waiting for it. Sockets
-- that don't look like that wrapper (other mGBA versions, the tests' mocks)
-- are closed as usual.
local GC_FRAMES = 30
local function release(sock)
  if type(sock) == "table" and rawget(sock, "_s") ~= nil and type(rawget(sock, "_callbacks")) == "table" then
    if sock._onframecb then callbacks:remove(sock._onframecb); sock._onframecb = nil end
    sock._callbacks = {}
    S.gcPending = true
  else
    pcall(function() sock:close() end)
  end
end
-- the listening socket must close at once (a reloaded script binds the port
-- again): closed, and kept for ever so its destructor never runs
LIVELEVELS_CLOSED_SOCKETS = LIVELEVELS_CLOSED_SOCKETS or {}
local function closeForGood(sock)
  pcall(function() sock:close() end)
  LIVELEVELS_CLOSED_SOCKETS[#LIVELEVELS_CLOSED_SOCKETS + 1] = sock
end

-- why: shown in the console when an /events client leaves
local function drop(c, why)
  local found = false
  for i, x in ipairs(S.clients) do
    if x == c then table.remove(S.clients, i); found = true; break end
  end
  if found then release(c.sock) end
  if found then tr(c, "drop: " .. tostring(why or "done")) end
  if found and c.sse then S.onEvents(eventClients(), false, why or "closed") end
end

-- mGBA 0.10.5's socket wrapper reports some transient conditions as errors:
-- its poll turns a failed select() (e.g. interrupted by a signal) into an
-- "error" event, and receive() returns the socket's last error code, which
-- can be stale ("temporary failure" from an earlier send). Seen with mGBA
-- in the background: the phone's connection dropped every few seconds.
-- So a client is dropped only when the trouble lasts STRIKES frames in a
-- row; a dead connection keeps failing on every frame, a hiccup doesn't.
-- From mGBA 0.10.5's source (src/script/socket.c, engines/lua.c): each
-- socket is polled with its own select(); when select() itself fails (e.g.
-- interrupted) every socket polled then gets an "error" event, healthy ones
-- too (a browser refresh dropped the phone's connection). And recv() of 0
-- bytes (closed by the peer) reports the process's last errno, often left
-- by another socket, instead of "disconnected".
-- An /events client sends nothing after its request, so "received" (the
-- socket is readable) means it was closed: it goes when reading fails on
-- STRIKES frames in a row; its "error" events are ignored. Sending:
-- STRIKES frames in a row (one failed send used to drop it at once). Output
-- that doesn't move for STALL_FRAMES (a peer gone without closing): dropped.
local STRIKES = 3
local function note(why)
  if not S.seenWhy[why] then S.seenWhy[why] = true; S.log("GUI connection: " .. why .. " (ignored unless it lasts)") end
end
-- kind: "send" or "read", counted apart; limit: frames in a row
local function strike(c, why, kind, limit)
  local k = c.strikes[kind]
  if k.frame == S.frames - 1 or k.frame == S.frames then
    if k.frame ~= S.frames then k.count = k.count + 1 end
  else
    k.count = 1
  end
  k.frame = S.frames
  tr(c, ("strike %s %d: %s"):format(kind, k.count, why))
  note(why)
  if k.count >= limit then drop(c, why) end
end
local function readTrouble(c, why) strike(c, why, "read", STRIKES) end

local function flush(c)
  while #c.out > 0 do
    local n, err = c.sock:send(c.out)
    if not n then
      -- would block: retry next frame; any other error: the data stays queued
      -- and is retried next frame too, the client goes if it keeps failing
      if err ~= "temporary failure" then strike(c, "send: " .. tostring(err), "send", STRIKES)
      else tr(c, "send would block (" .. #c.out .. " bytes waiting)") end
      break
    end
    if n <= 0 then break end
    c.out = c.out:sub(n + 1)
    c.sentFrame = S.frames
  end
  if #c.out == 0 and c.closeAfter then drop(c) end
end

local function write(c, data)
  if #c.out == 0 then c.sentFrame = S.frames end -- the stall clock starts now
  c.out = c.out .. data
  if #c.out > MAX_PENDING then drop(c, "too much output waiting"); return end
  flush(c)
end

local function event(json, seq)
  return "event: snapshot\nid: " .. seq .. "\ndata: " .. json .. "\n\n"
end

local function respond(c, status, ctype, body)
  write(c, "HTTP/1.1 " .. status .. "\r\nContent-Type: " .. ctype .. "\r\n" .. CORS
    .. "Content-Length: " .. #body .. "\r\nConnection: close\r\n\r\n" .. body)
  c.closeAfter = true
  flush(c)
end

local function route(c)
  local method, path = c.request:match("^(%u+) ([^ ]+)")
  path = path and path:gsub("%?.*$", "")
  if method == "OPTIONS" then
    write(c, "HTTP/1.1 204 No Content\r\n" .. CORS
      .. "Access-Control-Allow-Methods: GET\r\nAccess-Control-Allow-Headers: *\r\nConnection: close\r\n\r\n")
    c.closeAfter = true
    flush(c)
  elseif method == "GET" and path == "/events" then
    c.sse = true
    S.onEvents(eventClients(), true)
    write(c, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n" .. CORS .. "Connection: keep-alive\r\n\r\n")
    if S.latest then write(c, event(S.latest, S.seq)) end
  elseif method == "GET" and path == "/snapshot" then
    if S.latest then respond(c, "200 OK", "application/json", S.latest)
    else respond(c, "503 Service Unavailable", "text/plain", "no snapshot yet\n") end
  else
    local status, ctype, body
    if method == "GET" then
      local ok, err = pcall(function() status, ctype, body = S.handle(path) end)
      if not ok then
        S.log("error serving " .. tostring(path) .. ": " .. tostring(err))
        status, ctype, body = "500 Internal Server Error", "text/plain", "internal error\n"
      end
    end
    if status then respond(c, status, ctype, body)
    else respond(c, "404 Not Found", "text/plain", "not found\n") end
  end
end

local function onData(c)
  local data, err = c.sock:receive(4096)
  if not data then
    if err == "disconnected" then drop(c, "closed by the GUI") else readTrouble(c, "receive: " .. tostring(err)) end
    return
  end
  if c.sse or c.routed then return end -- nothing more to read from these clients
  c.request = c.request .. data
  if #c.request > MAX_REQUEST then drop(c); return end
  if c.request:find("\r\n\r\n", 1, true) then
    c.routed = true
    tr(c, "request: " .. (c.request:match("^[^\r\n]*") or "?"))
    route(c)
  end
end

local function accept()
  local sock = S.sock:accept()
  if not sock then return end
  local c = { sock = sock, request = "", out = "", sse = false, routed = false, closeAfter = false,
    strikes = { read = { count = 0, frame = -10 }, send = { count = 0, frame = -10 } }, sentFrame = S.frames }
  S.nextId = S.nextId + 1
  c.id = S.nextId
  S.clients[#S.clients + 1] = c
  tr(c, "accept (" .. #S.clients .. " clients)")
  sock:add("received", function() onData(c) end)
  sock:add("error", function(_, err)
    local why = "error: " .. tostring(err)
    if c.sse then tr(c, "ignored " .. why); note(why) else readTrouble(c, why) end -- see above: not about this socket
  end)
end

-- Returns true, or nil plus an error message.
-- opts: { log = function(msg), onEvents = function(count), handle = function(path),
--         lan = true to listen on every interface instead of 127.0.0.1 only }
function server.start(port, opts)
  server.stop()
  opts = opts or {}
  S.log = opts.log or S.log
  S.onEvents = opts.onEvents or S.onEvents
  S.handle = opts.handle or S.handle
  S.trace = opts.trace or S.trace
  if not socket then return nil, "socket API not available" end
  local sock, err = socket.bind(opts.lan and "0.0.0.0" or "127.0.0.1", port)
  if not sock then return nil, err end
  local ok, lerr = sock:listen(8)
  if not ok then sock:close(); return nil, lerr end
  S.sock = sock
  sock:add("received", accept)
  sock:add("error", function(_, e) S.log("server socket error: " .. tostring(e)) end)
  return true
end

function server.stop()
  local quiet = S.onEvents
  S.onEvents = function() end -- no "disconnected" messages while shutting down
  for i = #S.clients, 1, -1 do drop(S.clients[i]) end
  if S.gcPending then S.gcPending = false; collectgarbage("collect") end -- no more ticks to do it
  S.onEvents = quiet
  if S.sock then closeForGood(S.sock) end
  S.sock = nil
end

-- New snapshot (JSON text) with its sequence number: sent to every SSE client.
function server.publish(json, seq)
  S.latest, S.seq = json, seq
  for _, c in ipairs({ table.unpack(S.clients) }) do
    if c.sse then write(c, event(json, seq)) end
  end
end

-- Called every frame: flushes pending output and keeps SSE connections alive.
function server.tick()
  S.frames = S.frames + 1
  local ping = S.frames % PING_FRAMES == 0
  for _, c in ipairs({ table.unpack(S.clients) }) do
    if ping and c.sse then
      if #c.out == 0 then c.sentFrame = S.frames end
      c.out = c.out .. ": ping\n\n"
    end
    if #c.out > 0 then
      flush(c)
      if #c.out > 0 and S.frames - c.sentFrame > STALL_FRAMES then drop(c, "not reading (stalled)") end
    end
  end
  if S.gcPending and S.frames - (S.gcFrame or -GC_FRAMES) >= GC_FRAMES then
    S.gcPending, S.gcFrame = false, S.frames
    collectgarbage("collect") -- released sockets: their destructors close them now
    S.gcRuns = (S.gcRuns or 0) + 1
  end
end

function server.clientCount() return #S.clients end
function server.gcRuns() return S.gcRuns or 0 end
function server.eventClientCount() return eventClients() end
function server.running() return S.sock ~= nil end

return server
