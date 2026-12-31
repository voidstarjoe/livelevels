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
