// Pure helpers over the snapshot DTO (docs/dev/README.md). No DOM, no network:
// testable with Node.

export const CONTRACT_VERSION = 2;

// Can this GUI read the snapshot?
export function isCompatible(snap) {
  return snap?.type === "snapshot" && snap.v === CONTRACT_VERSION;
}

export function speciesName(snap, id) {
  return snap.catalog?.species?.[String(id)]?.name ?? `#${id}`;
}

// The name of a Pokemon's icon (`GET /icon/<name>`): the backend tells it where forms and
// females can look different (Gen 5), else the species' own.
export const iconName = (mon) => (mon.isEgg ? "egg" : mon.icon ?? mon.speciesId);

// The name of its form ("Summer Form"), null for a species with only one (or without names).
export function formName(catalog, mon) {
  const sp = catalog?.species?.[String(mon.speciesId)];
  return sp?.form || sp?.forms?.[mon.form ?? 0] || null;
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

// The ability a Pokemon has: the backend tells it (abilityId, Gen 5), or its species lists two
// IDs and abilitySlot picks one, falling back to the first when the second is empty. { id, name, description, hidden } or null. hidden: the species'
// Hidden Ability (Gen 5: abilitySlot 2), which it has in place of a normal one.
export function abilityOf(catalog, mon) {
  const ids = catalog.species?.[String(mon.speciesId)]?.abilities ?? [0, 0];
  const id = mon.abilityId ? mon.abilityId : mon.abilitySlot === 1 && ids[1] !== 0 ? ids[1] : ids[0];
  const a = catalog.abilities?.[String(id)];
  return a ? { id, ...a, hidden: mon.abilitySlot === 2 } : null;
}
// Does the game have Hidden Abilities? (its species list a third one)
export const hasHiddenAbilities = (catalog) => Object.values(catalog?.species ?? {}).some((s) => s.abilities?.[2]);

// Everyone on the field: an ally's Pokemon too, with a side of their own ("ally": their slot is
// in the ally's party).
export function activeOnField(battle) {
  return [...(battle?.active ?? []), ...(battle?.ally?.active ?? []).map((a) => ({ ...a, side: "ally" }))];
}
// The party an entry of the field belongs to, and its Pokemon there
export function partyOf(snap, side) {
  return (side === "opponent" ? snap.opponent?.party : side === "ally" ? snap.battle?.ally?.party : snap.party) ?? [];
}
export const monOf = (snap, a) => partyOf(snap, a.side).find((m) => m.slot === a.slot) ?? null;

export const trainerName = (tr) => [tr?.className, tr?.name].filter(Boolean).join(" ");
// The opponent's Pokemon by whose they are: [{ trainer (null: wild or not known), mons }], one
// group or two (a second trainer's follow the first one's in the list).
export function opponentTeams(snap) {
  const b = snap.battle, mons = snap.opponent?.party ?? [], from = b?.second?.firstSlot ?? Infinity;
  return [{ trainer: b?.trainer ?? null, mons: mons.filter((m) => m.slot < from) },
    ...(b?.second ? [{ trainer: b.second.trainer ?? null, mons: mons.filter((m) => m.slot >= from) }] : [])];
}

// The opposing trainers: "LEADER BROCK"; two: "X & Y", or "Team Plasma Grunts" when they are
// called the same. "" when not known.
export function opponentNames(battle) {
  const a = trainerName(battle?.trainer), b = trainerName(battle?.second?.trainer);
  return !a || !b ? a || b : a === b ? a + "s" : `${a} & ${b}`;
}

// The Pokemon on the field of one side, in the order they appear in the game
// (left to right as seen by the player): yours by position (0 = left, 2 =
// right), the opponent's mirrored (its right, position 3, is on your left).
// Your side includes the ally's (side "ally", see activeOnField).
export function fieldOrder(active, side) {
  const list = (active ?? []).filter((a) => a.side === side || (side === "player" && a.side === "ally"));
  return list.sort((x, y) => (side === "player" ? x.position - y.position : y.position - x.position));
}
