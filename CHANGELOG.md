# Changelog

Notable changes to Mazebloom. Versions follow the tags of this repository.

## 0.1.0-mvp

The first playable version: a small game that proves the core loop.

### The game

- Three levels: First Furrow (with a tutorial), Twin Burrows and Rockery.
- Four plants: Bramblet (a cheap wall that can grow into any attacker), Lancegrass (a line down its row
  and column), Coilvine (the ring of cells around it) and Gumweed (slows what passes).
- Four insects: Garden Ant, Rove Beetle, Shield Bug and Aphid.
- Two bonuses dragged onto the field: Bug Spray and Fire. Charges are scarce and refill from a jar as
  waves are cleared; they are never bought.
- The player builds the maze: a plant may never cut every way to the apple, the dotted trail shows the
  exact route the insects will walk, and nothing can be sold while insects are on the field.
- Calm between waves is untimed; calling a wave early pays a small bonus.
- Desktop (mouse and keyboard shortcuts) and phone (touch, portrait) layouts. Progress is saved in the
  browser.
- Everything on screen is drawn in code and every sound is synthesized. There are no asset files.

### Under the hood

- A deterministic, headless simulation at 60 ticks a second: the same level, seed and commands give the
  same game everywhere.
- Balance gates played by bots (`npm run balance`): building no maze loses or barely survives, a
  sensible maze wins with bites to spare, a late player still wins, walls alone and lazy builds lose.
  Builds found by two exploit hunts are registered and judged on every run.
- Unit tests on frozen fixtures, so a retune never costs a round of test repair, and a browser suite on
  desktop and phone profiles, run on macOS and in a Linux container.

### Known limits

- Difficulty is tuned by bots and has not been playtested by people. The sound has been measured, not
  heard, and the game has not been run on a real phone.
- A player who never builds a maze, buys during fights, calls waves early and drops each bonus at a
  well-chosen moment can scrape a win on the last two levels (7 and 9 to 10 of 20 bites left). On
  Rockery that survives timing errors of a quarter second. Left to any ordinary bonus habit, the same
  builds lose.
- A careful player ends the later waves with dew to spare, so the last waves are easier than the middle
  ones.
