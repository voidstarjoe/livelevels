// The Safari Zone's odds in FireRed / LeafGreen (and FRLG+), from battle.safari (docs/dev/README.md).
// - rock: the catch factor doubles (20 at most), 2-6 turns of anger more (6 at most), no more eating;
//   when the anger ends, the factor is the species' own again
// - bait: the factor is halved (3 at least) and stays so, 2-6 turns of eating more, no more anger
// The turn of the throw is one of those turns.

// The chance that a Ball catches it: the game's formula at full HP, without a status (nothing in
// the Safari Zone changes them). factor: 0-20.
export function ballChance(factor) {
  const rate = Math.floor((factor * 1275) / 100) & 0xff, odds = Math.floor(Math.floor((rate * 15) / 10) / 3);
  if (odds > 254) return 1;
  if (odds < 1) return 0;
  const shake = Math.floor(1048560 / Math.floor(Math.sqrt(Math.floor(Math.sqrt(Math.floor(16711680 / odds))))));
  return Math.min(1, shake / 65536) ** 4;
}
// The chance that it flees at the end of a turn
export function fleeChance(flee, angry, eating) {
  return (5 * (angry ? Math.min(20, flee * 2) : eating ? Math.max(1, Math.floor(flee / 4)) : flee)) / 100;
}

// What each throw does now: { ball, rock, bait }, each { catch, flee, all } (0-1): a Ball's chance
// and the chance to flee in the state that throw leaves it in; all: the chance to catch it in the
// end, throwing that now and then only Balls. null where the numbers are not known.
export function safariOdds(s) {
  if (s?.balls == null || s.catch == null || s.flee == null) return null;
  const memo = new Map();
  // only Balls from here on
  const balls = (f, angry, eating, n) => {
    if (n <= 0) return 0;
    const key = ((f * 8 + angry) * 8 + eating) * 64 + n;
    let v = memo.get(key);
    if (v === undefined) {
      const p = ballChance(f), stays = 1 - fleeChance(s.flee, angry, eating);
      v = p + (1 - p) * stays * after(f, angry, eating, n - 1);
      memo.set(key, v);
    }
    return v;
  };
  // the same once its turn has gone by
  const after = (f, angry, eating, n) => (angry ? balls(angry === 1 ? s.catchBase : f, angry - 1, 0, n) : balls(f, 0, Math.max(0, eating - 1), n));
  // (whether it flees at the end of this turn is decided before the throw)
  const flee = fleeChance(s.flee, s.angry, s.eating);
  const average = (of) => [2, 3, 4, 5, 6].reduce((sum, k) => sum + of(k), 0) / 5;
  const rock = Math.min(20, s.catch * 2), half = s.catch >> 1, bait = half <= 2 ? 3 : half;
  return {
    ball: { catch: ballChance(s.catch), flee, all: balls(s.catch, s.angry, s.eating, s.balls) },
    rock: { catch: ballChance(rock), flee: fleeChance(s.flee, 1, 0), all: (1 - flee) * average((k) => after(rock, Math.min(6, s.angry + k), 0, s.balls)) },
    bait: { catch: ballChance(bait), flee: fleeChance(s.flee, 0, 1), all: (1 - flee) * average((k) => after(bait, 0, Math.min(6, s.eating + k), s.balls)) },
  };
}
