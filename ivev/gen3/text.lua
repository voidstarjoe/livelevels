-- Gen 3 text decoding (western character set, the subset seen in names).
local ctx = require("ivev.ctx")

local PUNCT = { [0x00] = " ", [0xAB] = "!", [0xAC] = "?", [0xAD] = ".", [0xAE] = "-",
  [0xB4] = "'", [0xB5] = "M", [0xB6] = "F", [0xB8] = ",", [0xBA] = "/",
  [0x1B] = "é" }

local text = {}

function text.decode(addr, len)
  local out = {}
  for i = 0, len - 1 do
    local c = ctx.r8(addr + i)
    if c == 0xFF then break end
    if c >= 0xBB and c <= 0xD4 then out[#out + 1] = string.char(65 + c - 0xBB)
    elseif c >= 0xD5 and c <= 0xEE then out[#out + 1] = string.char(97 + c - 0xD5)
    elseif c >= 0xA1 and c <= 0xAA then out[#out + 1] = string.char(48 + c - 0xA1)
    else out[#out + 1] = PUNCT[c] or "?" end
  end
  return table.concat(out)
end

return text
