# Grades and analysis

Every Pokémon whose IVs are known gets a **grade** and a short **analysis**: how good it is among all the
possible ones of its species, and what makes it so. The app computes them from what the game holds:
nothing is guessed, and nothing changes in the game. They are a guide: the app measures, the trainer decides.

How the species are compared with each other, and which two stats each one should train: [The Atlas](atlas.md).

## The grade

"92%, B" means that it is **better than 92 in 100** Pokémon of its species generated at random (any IVs, any
nature). The letter says the same thing in short. There are sixteen, from the worst to the best:

`E-` `E` `E+` `D-` `D` `D+` `C-` `C` `C+` `B-` `B` `B+` `A-` `A` `A+` **`S`**

From C+ up, each one is twice as rare as the one before it:

| Grade | C+ | B- | B | B+ | A- | A | A+ | S |
|---|---|---|---|---|---|---|---|---|
| Better than at least | 50% | 75% | 87.5% | 93.8% | 96.9% | 98.4% | 99.2% | 99.6% |

Under the half it is the same the other way round, from C (25% to 50%) down to E- (the worst 0.4%). Colors go
from red (E-) to green (A+); S is purple.

Where it is:

- **on a phone**, in the middle of the IV chart: the percentage, or the letter, or both (*Settings → In the
  middle of the IV chart*);
- **on a computer**, at the top right of the Pokémon's page, and of the wild ones in the VS view of a battle.
  There the middle of the IV chart shows what the IVs alone are worth: the same percentage, with a neutral nature;
- in the lists of the **PC** and the **Day Care**: the letter. The PC can be sorted and filtered by it.

### How it is computed

1. **It is judged as its final form at level 100**, where IVs and nature have their full effect. A Pidgey is
   judged as a Pidgeot.
2. **Each stat has a weight**: how much a point there counts for that species. The weights, and the two stats
   to train, are the species' own, the same the Atlas shows ([how they are chosen](atlas.md#ivs-and-natures)).
3. **Its level-100 stats are added up by weight**, with 252 EVs in the two stats to train. The EVs it has now
   don't change the grade: only its IVs and its nature do. Its attack counts for how hard the stronger of the two
   hits, Atk or SpA with the best move of each, on one scale: a special Dragonite and a physical one are compared by
   the strength of the hit, not by the stat. So a nature that raises Atk does little for a species that hits as
   hard with SpA anyway.
4. **That sum is compared with the one of every possible specimen** of the species.

### More than one final form

An Eevee is judged as the form it is best as, until you choose another: the `▾` beside the form's name, in the title
of Quick Analysis on a phone and under the percentage on a computer, opens the list with its grade as each one.
The choice is for that Pokémon only, and is kept on the device.

Only the forms it can still become count: whether a Wurmple will be a Beautifly or a Dustox is decided at
birth, and so is the gender that some evolutions need.

## One stat's IV

Each IV (0–31) has a letter of its own on the IV chart, which says only how high it is: two values per letter
(0–2 E-, 3–4 E, … 27–28 A, 29–30 A+), and S for a perfect 31.

## The analysis

On a phone it is in *Quick Analysis*, on the front of the card, and on its back; on a computer it is all on the
Pokémon's page. An underlined word tells what it means when you tap it.

- **Train**: the two stats worth 252 EVs each.
- **Nature**: what it does for the grade, and how many it would be better than with the best one. *Suboptimal*
  is worse than a neutral one, *detrimental* is in the worse half of those. The color of the nature's name says the
  same: red the worst for the species, yellow as a neutral one, green, purple the best.
- **IVs**: the one that holds it back the most, and how many it would be better than with 31 there.
- **Weight** and **With 31**, stat by stat: how much each IV point counts, and how far the grade would go
  with a 31 there.
- **Hits** and **Resists**: how hard it hits with the strongest move it can have (known or not), and how much
  damage it stands, against every final form of the game at its best. The full part of the bar is with the EVs it
  has now, the striped one with 252 EVs in its two stats; a wild Pokémon has only the second.

The PC's **Nature** filter uses the same measure: *best* (no other suits it better), *helps* (a better grade than
with a neutral nature), *doesn't help* (the same, or a worse one).

A tap on a species' name opens it in the Atlas.

## Who gets what

- **Your Pokémon** (party, PC, Day Care) and **wild opponents**: everything.
- **Trainers' Pokémon**: no grade and no analysis, and their IVs and EVs are not shown: you can't catch them, and
  the games give them the same IV in every stat (often 0) and no EVs.
- **Eggs**: their IVs are already decided, so they are graded like any Pokémon. The egg still waiting at the Day
  Care has no IVs yet: the game decides them when you collect it.
- **Unown**, whose only attack is Hidden Power: no grade, because each one attacks in its own way.

## Limits

- The game's own options are not taken into account: e.g. FRLG+'s *IV Calculation* and *EV Calculation* in the
  Key System menu change how the game computes stats, not the stored IVs and EVs the app reads.
- The grade measures stats only. Movesets, Abilities (but for Huge Power, Pure Power and Hustle) and the
  metagame are up to you.
