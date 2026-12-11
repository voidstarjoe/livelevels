-- Minimal JSON encoder (the backend only needs to write JSON).
-- Object keys are sorted, so equal data always gives the same string.
local json = {}

json.null = setmetatable({}, { __tostring = function() return "null" end })
local ARRAY = {}

-- Marks a table as a JSON array (needed for arrays that may be empty).
function json.array(t) return setmetatable(t or {}, ARRAY) end

local function isArray(t)
  if getmetatable(t) == ARRAY then return true end
  local n = #t
  if n == 0 then return false end
  local count = 0
  for _ in pairs(t) do count = count + 1 end
  return count == n
end

local ESC = { ['"'] = '\\"', ['\\'] = '\\\\', ['\b'] = '\\b', ['\f'] = '\\f',
  ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }

local function encodeString(s)
  return '"' .. (s:gsub('[%c"\\]', function(c)
    return ESC[c] or string.format("\\u%04x", c:byte())
  end)) .. '"'
end

local encode

local function encodeTable(t, out)
  if t == json.null then out[#out + 1] = "null"; return end
  if isArray(t) then
    out[#out + 1] = "["
    for i = 1, #t do
      if i > 1 then out[#out + 1] = "," end
      encode(t[i], out)
    end
    out[#out + 1] = "]"
    return
  end
  local keys = {}
  for k in pairs(t) do
    if type(k) ~= "string" then error("json: object keys must be strings, got " .. type(k)) end
    keys[#keys + 1] = k
  end
  table.sort(keys)
  out[#out + 1] = "{"
  for i, k in ipairs(keys) do
    if i > 1 then out[#out + 1] = "," end
    out[#out + 1] = encodeString(k)
    out[#out + 1] = ":"
    encode(t[k], out)
  end
  out[#out + 1] = "}"
end

encode = function(v, out)
  local ty = type(v)
  if v == nil then out[#out + 1] = "null"
  elseif ty == "boolean" then out[#out + 1] = v and "true" or "false"
  elseif ty == "number" then
    if math.type(v) == "integer" then out[#out + 1] = string.format("%d", v)
    elseif v ~= v or v == math.huge or v == -math.huge then out[#out + 1] = "null"
    else out[#out + 1] = string.format("%.14g", v) end
  elseif ty == "string" then out[#out + 1] = encodeString(v)
  elseif ty == "table" then encodeTable(v, out)
  else error("json: cannot encode " .. ty) end
end

function json.encode(v)
  local out = {}
  encode(v, out)
  return table.concat(out)
end

return json
