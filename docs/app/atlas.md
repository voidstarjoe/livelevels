# The Atlas: how a species is judged

The Atlas lists every species of the game you play: what it is worth among the others, which two
stats are worth training, how strong its moves are. It works away from your computer too, once the app has
seen the game. This page explains where its numbers come from.
They are a guide: the app measures, the trainer decides.

How one Pokémon of yours is judged within its species: [grading.md](grading.md).

## Against what

- Everything is compared with **every final form of the same game** (214 in FRLG+ and Emerald, 346 in
  Pokémon White), at Lv.100. The same species can be judged differently in two games.
- A species that still evolves shows its own base stats, but is judged as its **final form**. With more
  than one (Eevee), *change* beside the form's name chooses which.
- A percentage says how many of those final forms it is above. In the bars, the line in the middle is 50%.
- Everyone is compared **at its best**: IVs of 31, 252 EVs in each of its two stats to train, and the
  nature that suits them (the one with the best grade among those that raise one of the two and don't
  lower the attack it uses).

## Hits and Resists

- **Hits**: how strong its strongest move is, that is

      power × accuracy × 1.5 if the move is of its own type × Atk or SpA at Lv.100

- **Resists**: how much damage it stands, the average of two places: HP × Def (physical moves) and
  HP × SpD (special moves). Its types are not counted.

Which moves count: the ones learned by level (its earlier stages' too), by TM or HM and from the
people who teach them (tutors). Egg moves don't: a wild Pokémon can't have them. Then:

- a move that takes two turns counts half;
- **recoil is taken off**: Double-Edge gives back a third of the damage, so it counts two thirds;
- moves that hit several times count their average number of hits;
- Return counts 102, its power at the highest friendship;
- moves that need a condition or work once (Dream Eater, Focus Punch, Explosion, Overheat…), those with
  fixed damage and Hidden Power are listed, but not ranked.

## Stats and moves that don't match

A note under the base stats tells when a species hits much less, or much more, than its attacking
stats promise: Venusaur's SpA has no strong special move in FRLG+, and Petal Dance in White. It compares
two places among the final forms: its higher attacking stat (Atk or SpA) against the higher one of each
of them, and its hit, both before any training. The note shows when they are at least 25 points apart and one of them is 60% or more. The percentage it
writes is the one of the stat's own bar, which compares SpA with SpA: Venusaur's is 80% there in FRLG+.

## The two stats to train

They are decided first, comparing the species before any training (IVs of 31, no EVs, a neutral nature):
what a species is at its best depends on what it trains. Once everyone is trained the two sides can come
close, or turn round: the card then says that it can do both.

252 EVs in each. The **first** feeds its better side:

- it hits better than it resists: the stat its strongest move uses, Atk or SpA (with 252 EVs there);
- it resists better, and more than half of the final forms: the stat where a point makes it resist most.
  A point of Def or SpD counts half, because it works against half of the attacks.

The **second**:

- after an attack: Spe, if it is its highest stat after the attack; otherwise HP;
- after a defense: its attack, if it hits harder than half of the final forms; otherwise Spe, if it is its
  highest stat; otherwise the next stat that makes it resist.

Two equal defenses (Hariyama in Gen 3) count as one stat and share its EVs.

Some notes come with it: when the choice hangs on a TM or a tutor, when a specimen could do better on the
other attacking side (and whether better IVs are enough or it takes a nature), when its strength may be its support moves, which this analysis doesn't measure.

**Special cases.** A stat that does nothing for a species is left out: Shedinja (always 1 HP), Ditto
(Transform copies everything but the HP), Wobbuffet (no attack of its own). Huge Power, Pure Power and
Hustle count in the Atk; other Abilities only give a warning (Truant, Wonder Guard, Slow Start, Defeatist).

## IVs and natures

- **How much a point counts**: from 1 (its lowest base stat) to 2 (its highest), twice that for the first
  stat to train. Of the two attacking stats only the one it attacks with counts. For a species that trains to resist, HP,
  Def and SpD go from 1 to 2 by how much a point there makes it resist, not by the base stat.
- **The EVs are in**: every specimen is taken with 252 EVs in each of the two stats to train, because a
  nature adds or takes a tenth of those points too.
- **The attacking side** is the specimen's own: Atk or SpA, whichever hits harder with its IVs and nature
  (and with the EVs, if attack is one of the two stats). What counts is the strength of that hit (stat × best move),
  on the same scale for every specimen of the species, whichever side it comes from.
- **Natures**: for each one, how many specimens of the species it beats with average IVs, among all the
  possible ones (every IV from 0 to 31, 25 natures, all equally likely).

## Moves

For the species at its best. The strongest is 100, the others in proportion; under it, the place among the final forms that
learn the same move.

The code is in `gui/resources/js/lib/species.js`.
