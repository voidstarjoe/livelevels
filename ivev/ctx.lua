-- Shared state: the active game profile and the memory readers.
-- Reads go through the global `emu` at call time, so tests can mock it.
local ctx = { profile = nil, addr = nil }

function ctx.use(profile)
  ctx.profile = profile
  ctx.addr = profile and profile.addr or nil
end

function ctx.r8(a) return emu:read8(a) end
function ctx.r16(a) return emu:read16(a) end
function ctx.r32(a) return emu:read32(a) end

return ctx
