# Grades and analysis

Every Pokémon whose IVs are known gets **grades** and a short **analysis**. All of it is
computed by the app from the data the game holds: nothing is guessed, and nothing changes
in the game.

## The grade scale

Sixteen grades, from the worst to the best:

`E-` `E` `E+` `D-` `D` `D+` `C-` `C` `C+` `B-` `B` `B+` `A-` `A` `A+` **`S`**

Colors go from red (E-) to green (A+); S is purple.

## One stat's IV

Each IV (0–31) has its own grade, shown on the radar chart: two IV values per grade
(0–2 E-, 3–4 E, … 27–28 A, 29–30 A+), and S for a perfect 31.

## The overall grade

On a phone, the number in the middle of the radar chart says how rare a Pokémon this good is: **how many
of its own species it is better than**. *Settings → In the middle of the IV chart* shows its grade there
instead, a letter for the same thing, or both. On the computer both are at the top right of the page, and the
chart shows what its IVs alone are worth: the same percentage with a neutral nature. "B, better than 92% of Golem" means that 92 in 100 Golem
generated at random (any IVs, any nature) are worse.

1. **It is judged as its final form at level 100**, where IVs and nature have their full effect. A
   Pidgey is judged as a Pidgeot. A species with more than one final form (Eevee) is judged as the one it
   is best as, until you choose another: tap the form's name in the title of Quick Analysis to see its grade as
   each one. The choice is for that Pokémon only, and is kept on the device. Only the forms it can still become count: whether a
   Wurmple will be a Beautifly or a Dustox is decided at birth, as is the gender that some evolutions need.
2. **Each stat has a weight**: how much a point there counts for that species. The two stats to train
   and the weights are the species' own, the same the Atlas shows: see [The Atlas](atlas.md#ivs-and-natures).
3. **The app adds up its level-100 stats by weight**, with 252 EVs in the two stats to train. Its own
   EVs don't change the grade: only its IVs and its nature do.
4. **That sum is compared with every possible specimen** of the species.

Each letter is twice as rare as the one before it:

| Grade | C+ | B- | B | B+ | A- | A | A+ | S |
|---|---|---|---|---|---|---|---|---|
| Better than at least | 50% | 75% | 87.5% | 93.8% | 96.9% | 98.4% | 99.2% | 99.6% |

The PC's list shows the same letter. Its Nature filter: *best* (no other suits it better), *helps* (a better
grade than with a neutral nature), *doesn't help* (the same, or a worse one).

Under the half it is the same the other way round, from C (25% to 50%) down to E- (the worst 0.4%).

## Quick Analysis, and the card's back

- **Train**: the two stats worth 252 EVs each.
- **Nature**: what it does for it, and how many it would be better than with the best one. *Suboptimal* is worse
  than a neutral one, *detrimental* is in the worse half of those. The nature's name at the top of the card
  has the same measure as a color: red the worst for the species, yellow as a neutral one, green, purple the best.
- **IVs**: the one that holds it back the most, and how many it would be better than with 31 there.

The back has the rest (tap an underlined word to see what it means):

- **Grade**: every IV, its weight, and how far the grade would go with a 31 there.
- **Strength** (Hits and Resists): how hard it hits with the best move it can have (known or not), and how much
  damage it stands, against every final form of the game at its best. The full part of the bar is with the EVs it has
  now, the striped one with 252 EVs in its two stats; a wild Pokémon has only the second.

A tap on a species' name, wherever it is written, opens it in the Atlas.

## The previous grade

On the computer, the VS view of a battle still shows this one: the two can disagree.

The verdict says how good **this** Pokémon is compared with every other possible specimen of
its species. It weighs its IVs and its nature together, in the same unit: stat points.

1. **It is judged as its final form at level 100**, where IVs and nature have their full
   effect. A Pidgey is judged as a Pidgeot.
2. **Each stat gets a weight** from that form's base stats: how much the stat matters to it
   (see below).
3. **The app computes its level-100 stats** with its IVs, its nature and the EV plan (below),
   and adds them up by weight.
4. **That sum is placed between the worst specimen** (all IVs 0, the worst nature for it) **and
   the best** (all IVs 31, the best nature). The position gives the grade: the bottom is E-,
   near the top A+. **S** only for a specimen as good as the best possible one.

Next to the verdict, two hints at where it comes from:

- **IVs**: the same measure with a neutral nature, between all IVs 0 and all IVs 31;
- **nature**: how its nature compares with the others (below).

Example: `B+ (IVs B-, nature ideal)` is a Pokémon with average-good IVs whose nature is the
best one for it, which lifts it to B+.

### Its weights

- **The attacking stat.** Attack or Sp. Atk, whichever the species is built for: the higher
  base stat, nudged by its own types (in Gen 3 a move's type decides whether it is physical
  or special, so a Fire type favors Sp. Atk). A category in which it can learn no damaging
  move of 60 power or more doesn't count. When the two are close, both count (a mixed
  attacker). The other one doesn't matter.
- **Speed**, by its base Speed: a slow species gains little from it, a fast one a lot.
- **HP, Defense, Sp. Def** share the rest. A point counts more where the species is weaker
  (physical bulk is HP × Defense, special bulk HP × Sp. Def, so the lower one gains more),
  and a sturdy species gains more from bulk than a frail one.
- **Defensive species** (attacks well below their best defense, e.g. Chansey, Shuckle): the
  defenses weigh more, attack and speed less.

### Its branched evolutions

A species that can evolve into different forms (Eevee, Wurmple, Poliwhirl…) is judged as the
form it would be best as; the analysis lists the grades as the **others** too.

### Its analysis

Under the grades, one line each:

- **Nature**: what it raises and lowers, how much those stats matter to the species, and the
  verdict against the other natures:
  - *ideal*: as good as the best one;
  - *good*: better than a neutral nature;
  - *neutral*: no effect, or close to it;
  - *poor*: worse than a neutral nature;
  - *harmful*: as bad as the worst one.

  When it isn't ideal, the best natures for the species are listed.
- **IVs**: *good* (a stat that matters, IV 21 or more), *poor* (a stat that matters, IV 10 or
  less), *wasted* (a stat that doesn't matter, IV 21 or more).
- **Hidden Power**: its type and power, which come from the IVs. In Gen 3 the type decides
  the category, so it is useful only when that category matches the stat the species
  attacks with; then *strong* (power 60 or more), *decent* (50 or more) or *weak*. It also
  says whether the type is one of the species' own (same-type bonus) or one it lacks
  (coverage).
- **Verdict**: the overall grade, as above.
- **EVs**: the plan. The maximum per stat in the two stats that matter most, the rest of the
  total in the third: e.g. `Atk & Spe (rest in HP)`. The cap per stat is 252 in FRLG+ and
  255 in the original games; the total is 510.

## Who gets what

- **Your Pokémon** (party, PC, Day Care) and **wild opponents**: everything.
- **Trainers' Pokémon**: no grades and no analysis (you can't catch them); the radar shows
  the stat names without values.
- **Eggs**: their IVs are already decided, so they are graded like any Pokémon. The egg
  still waiting at the Day Care has no IVs yet: the game decides them when you collect it.

## Limits

- The game's own options are not taken into account: e.g. FRLG+'s *IV Calculation* and *EV
  Calculation* in the Key System menu change how the game computes stats, not the stored
  IVs and EVs the app reads.
- The grades measure stats only. Movesets, abilities and the metagame are up to you.
