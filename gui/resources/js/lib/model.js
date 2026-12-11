// Pure helpers over the snapshot DTO (docs/contract.md). No DOM, no network:
// testable with Node.

export const CONTRACT_VERSION = 1;

// Can this GUI read the snapshot?
export function isCompatible(snap) {
  return snap?.type === "snapshot" && snap.v === CONTRACT_VERSION;
}

export function speciesName(snap, id) {
  return snap.catalog?.species?.[String(id)]?.name ?? `#${id}`;
}

// One line per Pokemon: what the first, spartan page shows.
export function monSummary(snap, mon) {
  if (mon.invalid) return { slot: mon.slot, invalid: true };
  return {
    slot: mon.slot,
    nickname: mon.nickname,
    species: speciesName(snap, mon.speciesId),
    level: mon.level ?? null,
    hp: mon.hp ?? null,
    ivTotal: Object.values(mon.ivs).reduce((a, b) => a + b, 0),
    evTotal: Object.values(mon.evs).reduce((a, b) => a + b, 0),
  };
}

// The Pokemon on the field, resolved against party/opponent lists.
export function battleSummary(snap) {
  const b = snap.battle;
  if (!b) return null;
  const active = (b.active ?? []).map((a) => {
    const list = a.side === "player" ? snap.party : snap.opponent?.party;
    const mon = (list ?? []).find((m) => m.slot === a.slot);
    return { side: a.side, slot: a.slot, hp: a.hp, stages: a.stages,
      nickname: mon?.nickname ?? "?", species: mon ? speciesName(snap, mon.speciesId) : "?" };
  });
  return { kind: b.kind, double: b.double, pending: b.pending, active };
}
