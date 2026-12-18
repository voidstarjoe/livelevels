-- Gen 3 text decoding: the western character set, as in pokeemerald's charmap.txt (the
-- same in pokefirered). Letters and digits by range, every other glyph from GLYPHS;
-- control codes are skipped (a line break counts as a space).
local ctx = require("livelevels.ctx")

local GLYPHS = {
  [0x00] = " ", [0x01] = "À", [0x02] = "Á", [0x03] = "Â", [0x04] = "Ç", [0x05] = "È", [0x06] = "É", [0x07] = "Ê",
  [0x08] = "Ë", [0x09] = "Ì", [0x0B] = "Î", [0x0C] = "Ï", [0x0D] = "Ò", [0x0E] = "Ó", [0x0F] = "Ô", [0x10] = "Œ",
  [0x11] = "Ù", [0x12] = "Ú", [0x13] = "Û", [0x14] = "Ñ", [0x15] = "ß", [0x16] = "à", [0x17] = "á", [0x19] = "ç",
  [0x1A] = "è", [0x1B] = "é", [0x1C] = "ê", [0x1D] = "ë", [0x1E] = "ì", [0x20] = "î", [0x21] = "ï", [0x22] = "ò",
  [0x23] = "ó", [0x24] = "ô", [0x25] = "œ", [0x26] = "ù", [0x27] = "ú", [0x28] = "û", [0x29] = "ñ", [0x2A] = "º",
  [0x2B] = "ª", [0x2D] = "&", [0x2E] = "+", [0x35] = "=", [0x36] = ";", [0x51] = "¿", [0x52] = "¡", [0x5A] = "Í",
  [0x5B] = "%", [0x5C] = "(", [0x5D] = ")", [0x68] = "â", [0x6F] = "í", [0x85] = "<", [0x86] = ">", [0xAB] = "!",
  [0xAC] = "?", [0xAD] = ".", [0xAE] = "-", [0xAF] = "·", [0xB0] = "…", [0xB1] = "“", [0xB2] = "”", [0xB3] = "‘",
  [0xB4] = "'", [0xB5] = "♂", [0xB6] = "♀", [0xB7] = "¥", [0xB8] = ",", [0xB9] = "×", [0xBA] = "/", [0xEF] = "▶",
  [0xF0] = ":", [0xF1] = "Ä", [0xF2] = "Ö", [0xF3] = "Ü", [0xF4] = "ä", [0xF5] = "ö", [0xF6] = "ü",
  -- glyphs drawn as words: superscripts, "Lv", "PKMN" (two tiles), "POKéBLOCK" (five tiles)
  [0x2C] = "er", [0x34] = "Lv", [0x84] = "e", [0xA0] = "re",
  [0x53] = "PK", [0x54] = "MN",
  [0x55] = "POKéBLOCK", [0x56] = "", [0x57] = "", [0x58] = "", [0x59] = "",
  [0x77] = " ", [0x79] = "↑", [0x7A] = "↓", [0x7B] = "←", [0x7C] = "→",
}

-- The bytes after an 0xFC code (color, font, sound...) by its first byte (pokeemerald
-- text.c GetExtCtrlCodeLength, less the code itself).
local FC_ARGS = { [0x00] = 0, 1, 1, 1, 3, 1, 1, 0, 1, 0, 0, 2, 1, 1, 1, 0, 2, 1, 1, 1, 0, 0, 0, 0, 0 }

local text = {}

function text.decode(addr, len)
  local out = {}
  local i = 0
  while i < len do
    local c = ctx.r8(addr + i)
    if c == 0xFF then break end
    if c >= 0xBB and c <= 0xD4 then out[#out + 1] = string.char(65 + c - 0xBB)
    elseif c >= 0xD5 and c <= 0xEE then out[#out + 1] = string.char(97 + c - 0xD5)
    elseif c >= 0xA1 and c <= 0xAA then out[#out + 1] = string.char(48 + c - 0xA1)
    elseif c == 0xFD or c == 0xF7 then i = i + 1 -- a placeholder ({PLAYER}, {STR_VAR_1}...): its text is not here
    elseif c == 0xFC then i = i + 1 + (FC_ARGS[ctx.r8(addr + i + 1)] or 0)
    elseif c == 0xFA or c == 0xFB or c == 0xFE then out[#out + 1] = " " -- line breaks
    else out[#out + 1] = GLYPHS[c] or "?" end
    i = i + 1
  end
  return table.concat(out)
end

return text
