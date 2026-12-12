-- HTTP server for the GUI (docs/contract.md), on mGBA's non-blocking sockets.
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

local S = { sock = nil, clients = {}, latest = nil, seq = 0, frames = 0, log = function() end,
  onEvents = function() end, -- onEvents(count): number of /events clients changed
  handle = function() end }  -- handle(path) -> status, contentType, body (or nil: 404)

local CORS = "Access-Control-Allow-Origin: *\r\nCache-Control: no-cache\r\n"

local function eventClients()
  local n = 0
  for _, c in ipairs(S.clients) do if c.sse then n = n + 1 end end
  return n
end

local function drop(c)
  local found = false
  for i, x in ipairs(S.clients) do
    if x == c then table.remove(S.clients, i); found = true; break end
  end
  pcall(function() c.sock:close() end)
  if found and c.sse then S.onEvents(eventClients()) end
end

local function flush(c)
  while #c.out > 0 do
    local n, err = c.sock:send(c.out)
    if not n then
      if err == "temporary failure" then break end -- would block: retry next frame
      drop(c)
      return
    end
    if n <= 0 then break end
    c.out = c.out:sub(n + 1)
  end
  if #c.out == 0 and c.closeAfter then drop(c) end
end

local function write(c, data)
  c.out = c.out .. data
  if #c.out > MAX_PENDING then drop(c); return end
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
    S.onEvents(eventClients())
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
  local data = c.sock:receive(4096)
  if not data then drop(c); return end -- disconnected or error
  if c.sse or c.routed then return end -- nothing more to read from these clients
  c.request = c.request .. data
  if #c.request > MAX_REQUEST then drop(c); return end
  if c.request:find("\r\n\r\n", 1, true) then
    c.routed = true
    route(c)
  end
end

local function accept()
  local sock = S.sock:accept()
  if not sock then return end
  local c = { sock = sock, request = "", out = "", sse = false, routed = false, closeAfter = false }
  S.clients[#S.clients + 1] = c
  sock:add("received", function() onData(c) end)
  sock:add("error", function() drop(c) end)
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
  S.onEvents = quiet
  if S.sock then pcall(function() S.sock:close() end) end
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
    if ping and c.sse then c.out = c.out .. ": ping\n\n" end
    if #c.out > 0 then flush(c) end
  end
end

function server.clientCount() return #S.clients end
function server.eventClientCount() return eventClients() end
function server.running() return S.sock ~= nil end

return server
