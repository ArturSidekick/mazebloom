# Changelog

Notable changes to Mazebloom. Versions follow the tags of this repository.

## 0.4.0

The third step of the full game: four new insects, one of them the first boss, and three new bonuses,
built on abilities written as data, the wilt and three new bonus effects. **No new content for a player
yet:** no level fields the new insects or offers the new bonuses until a later step adds the levels
that do, so the three levels play exactly as in 0.3.0, game for game. Two things on them sound
different (see Smaller changes). The web version is 0.3.0; 0.4.0 runs from the repository.

### The four insects (in the data, drawn and sounded; not yet on any level)

- **Leafcutter Ant** snips the attacker beside its trail. Before it leaves its burrow the plant it will
  cut wears a pair of scissors; once cut, the plant wilts: it droops in a dry straw-green, stops
  fighting, and a timer ring shows how long until it stands up again. Walls (Bramblets) never wilt.
- **Stink Bug** carries a dotted ring. When it dies, every attacker inside the ring wilts for a while,
  so where it is killed matters.
- **Nurse Ant** mends the three most hurt bugs around her; thin threads run from her to each bug she
  mends, never more than three.
- **Rhinoceros Beetle**, the first boss: armoured, never slowed, and it charges down any straight of
  four cells or more. The straights it will charge wear rails before it gets there, the field rumbles
  while it charges, a boss arrives with its own sound, and it falls with its own sound and a bigger
  burst. While a boss is on the field its health bar sits in the Call slab (two bars at most, and a
  count such as "+2" for the rest), the pause sheet lists the bosses alive, and the card of a level with
  a boss wears a Boss badge on the menu. Pointing at a boss's bar, or reaching it with the keyboard,
  rings that boss on the field.
- Every insect's traits (boss, snips, stench, heals, charges, never slowed, armoured) are shown as
  badges in words on its card and in the wave list, and a boss's on the pause sheet. A boss bar with
  room to spare shows them as glyphs beside the name; on a narrow phone the bar is the boss's picture,
  name and health; and while a rush is on offer the bars shrink to a strip on the Rush button, each the
  boss's picture and health alone.

### The three bonuses (in the data, drawn and sounded; not yet on any level)

- **Watering Can** turns a three-by-three patch to mud for a while. Most bugs wade through it at 30% of
  their speed; a boss that is never slowed does not.
- **Compost Tea**, dropped on a plant, makes it and its neighbours attack twice as fast for a while;
  they wear droplets and sway faster. A wilted plant it reaches springs upright at once. While it is
  aimed, a teal outline marks the plants in its ring that it could help; aimed where it would land, its
  shadow also shows which of them it would speed up and cure. Aimed where the drop would be refused (off
  a plant, where no plant in its ring could gain, in calm, or in the moment after another drop), it
  shows no droplets and no cure: at most that outline.
- **Bird Whistle** calls a blackbird onto the bug nearest the drop for one heavy peck, armour or not.
  While it is aimed, the bug it would take is ringed, also in the moment after another drop, before it
  can be blown: the ring is how the player aims it.
- While tea or the whistle is in hand, the description strip shows its blurb and, beside its name,
  what it must land on ("Drop it on a plant", "Drop it near a bug"); a refused drop says why ("No bug
  in reach", "Nothing there to speed up"). Bonuses take the keys Q, W, E, R and T.
- Eleven new sounds, measured against the MVP's blows: the snip, the stench, the charge's rumble and
  its stop, a boss arriving and falling, the can, the tea, the perk-up of a cured plant, the whistle
  and the peck. The rumble is the only sound that loops; it stops when the charge ends, the boss dies,
  the level ends or the player leaves it, and it holds while the game is paused or a card lies over the
  fight.

### Smaller changes (on the three levels too)

- A card that lies over a wave being fought holds the game's sound together with the fight: the card
  of a plant asked for in the middle of a wave (a tap on its picture), or the card of a stop that a
  rush brings up. Nothing plays behind it, a stop's card opens without its chime and the tap that
  opened a plant's card is not heard; the sound comes back as the card closes.
- Menu or Restart on the pause sheet cuts the sounds that were ringing when the game was paused, where
  before they could play out over the menu or the new attempt.

### Under the hood

- The simulation gains abilities as data (`unslowable`, `snip`, `stench`, `heal`, `dash`), the wilt,
  bosses, and the `mud`, `haste` and `strike` bonus effects, with their counters. `validateDefs`
  refuses an insect speed or a charge speed of 30 cells a second or more, so a snipping ant never
  leaves or skips a cell before it looks.
- The bots drop the new bonuses (the build notation gains W, T and B for drops), and every hand-timed
  sample still plays as in 0.3.0; their recorded hashes were taken again once, because the world's
  hash now covers the new state.
- The browser suite plays the new insects and bonuses on test levels, on desktop and phone: the
  scissors, the droop, its timer ring and the plant standing up again; a stench wilting the plants in
  its ring; a Nurse's threads reaching only the bugs she mends; the rails, the charge and the boss bar
  in the Call slab (and, on the desktop, reached with the keyboard); five bonuses, eight plants and two
  boss bars on a 360 x 640 phone; mud slowing a bug; tea curing a wilted plant and speeding a healthy
  one; the whistle's ring and peck; the strip's words for each bonus in hand; the rumble stopping when
  the player leaves a level by Menu or Restart, and holding behind a card.
- `npm run perf`, the frame budget, measured on the production build in the same scene as 0.3.0
  (twenty sighted plants against forty ants), four runs: 481 to 501 frames, 39 insects at the most,
  frame callback p50 1.1 to 1.3 ms, p95 1.9 to 2.2 ms, longest 4.9 to 13.7 ms; 106 to 125 frames missed
  in ten seconds, for the reasons 0.3.0 gives.
- The three levels were replayed with their sensible builds on 0.3.0 and on 0.4.0 and thirty frames
  compared, on the desktop and the phone: each level in its first calm and at four moments of its
  fights, paused, with reduced motion on. Identical to the pixel. These builds drop no bonus, so no
  spray cloud or fire is in any of those frames.

### Known limits

- The numbers of the four insects and three bonuses are first guesses, proven on test levels only: no
  balance gate has judged them on a real level yet.
- The new sounds have been measured against the MVP's blows (no louder, peakier or brighter), not
  heard by a person, and the new insects and bonuses have not been played on a real phone.
- The frame budget's scene holds none of the new insects or bonuses: what the threads, rings, rails,
  mud and droplets cost on a throttled phone is not measured yet.
- A plant set down beside a ready Leafcutter Ant on the very tick it steps into its next cell is marked
  but not cut, for that one tick. This is accepted.
- Everything listed under 0.3.0's known limits still stands.

## 0.3.0

The second step of the full game: four new plants, built on two new kinds of attack. **No new content
for a player yet:** no level offers the new plants until a later step adds the levels that do, so the
three levels play exactly as in 0.2.0, game for game. A few things on them look different (see Smaller
changes). The web version is 0.2.0; 0.3.0 runs from the repository.

### The four plants (in the data, drawn and sounded; not yet on any level)

- **Scatterpod**, a mortar: it lobs a pod over walls onto the fullest cell of its band (2 to 4.5 cells
  away, blind up close). The pod flies for a moment; a ring on the ground shows where it will burst, how
  wide, and with a seed pip for each bug it can hit (four, six at tier 3).
- **Hitchburr** sticks a burr on a passing bug. Every cell the bug walks then costs it, armour or not,
  until the burr wears off; the burr loses its hooks one by one as it wears, drops, and the bug can be
  burred again. At tier 3 a burr hops on to a nearby bug when its host dies. While a Hitchburr is aimed
  or selected the trail badge says how far its burrs last (such as "burrs last 16 of 23 cells") and
  specks mark the stretch, so the next Hitchburr goes where they stop.
- **Arrowleaf**, a sniper: one heavy dart at the toughest bug it can see, 3 to 5.5 cells away. Walls,
  plants and rocks block its view. A selected Arrowleaf hatches the cells it cannot see, and aiming a
  plant crosses out, before the tap, every cell it would take from a plant that needs a clear line.
- **Duskbloom**, a finisher: quick stings at the weakest bug in sight nearby. A bug under half health
  limps (an uneven gait and a notched shell) and takes double (triple at tier 3), shown as a larger
  number with a double tick.
- Each has three tiers, its own sprite at each tier, its stat lines in the selection and on its card,
  and its sounds (six new ones: the fling and the burst of a pod, a dart, a sting, a burr sticking and
  a burr hopping).

### Smaller changes (on the three levels too)

- A bug under half health limps: an uneven gait, and a notch cut in the rear of its shell. Nothing on
  the three levels strikes it harder for that yet.
- A selected or aimed Lancegrass hatches the cells of its reach that a rock or a plant hides. Aiming a
  plant on a Lancegrass's line crosses out, before the tap, the cells it would take, and rings that
  Lancegrass.
- The numbers over armoured bugs that land together spread out side by side instead of piling up on
  one spot.
- On a phone held sideways a card lies on its side too: the picture, the name and the tag on the left,
  the words on the right.
- The card of a selected plant (a tap on its picture) shows its numbers right after its blurb, ahead of
  the notes of its buttons.
- On the narrowest phones held sideways the tutorial's caption has slightly smaller type (13.5 px for
  14).

### Under the hood

- The simulation gains the `shot` attack (line of sight, a band with a hollow, three ways to pick a
  target, travel time, splash with a cap, a multiplier on limping bugs) and the `burr` attack (damage
  per cell entered, wear, drop and hop), with counters for shots fired and wasted and for burr damage.
  The cells a plant lights are the cells where it hits: one function answers both.
- The bots play all eight plants (the build notation gains S, H, A and D), and every hand-timed sample
  still plays as in 0.2.0; their recorded hashes were taken again once, because the world's hash now
  covers shots and burrs.
- The browser suite plays the new plants on test levels, on desktop and phone: a pod's flight, ring and
  capped burst; an Arrowleaf's sight stopping at a rock; the crosses of a wall aimed in front of it; a
  Duskbloom's blow on a limping bug; a burr wearing off and a second one sticking; the selection of
  each plant; eight plants in the tray of a 360 x 640 phone.
- `npm run perf`, the frame budget: on a phone profile with the CPU throttled four times, twenty
  sighted plants against a crowd of forty ants, every frame is timed for ten seconds. The 95th
  percentile must stay under 16 ms and no frame may take over 50 ms. Measured on the production build:
  over three runs, 480 to 512 frames, 39 insects at the most, frame callback p50 1.1 ms, p95 1.8 to
  2.0 ms, longest 6.4 to 9.0 ms. The time is the game's own frame callback. The gaps between frames are
  printed beside it and not judged: in the last run the browser drew 480 of about 600 frames (p95 gap
  33.4 ms). The callback only queues the canvas's draw calls; the headless browser rasterises the canvas
  after it, in software, and that is where the missed frames go (callback and raster together: p95
  about 21 ms in this scene). So the gate does not measure the frame a player sees; that is measured at
  a later step, on the frames the browser presents. Rockery's last wave, played by the sensible build,
  costs the same as in 0.2.0: callback and raster p95 15.6 to 16.6 ms (0.2.0: 15.9 to 16.1 ms), 5 to 7
  frames missed in ten seconds on both.

### Known limits

- The numbers of the four plants are first guesses, proven on test levels only: no balance gate has
  judged them on a real level yet.
- The new sounds have been measured against the MVP's blows (no louder, peakier or brighter), not
  heard by a person, and the new plants have not been played on a real phone.
- Arrowleaf and Duskbloom cost more to draw than Lancegrass: on the throttled phone profile, twenty of
  them with no bug on the field already miss frames (callback and raster p95 about 17.6 ms), where
  twenty Lancegrass on the same cells miss none (about 14.6 ms). They must get cheaper to draw
  before a level offers them in numbers.
- Everything listed under 0.2.0's known limits still stands.

## 0.2.0

The first step of the full game: the core every later level stands on, played on the MVP's three
levels. The web version stays the MVP for now; 0.2.0 runs from the repository.

### The game

- Three stars on every level: Win, Crisp (win with enough bites left) and a Dare (one challenge per
  level: at most two attackers on First Furrow, at most five on Twin Burrows, at most 450 dew on
  Rockery). The level select and the result sheet show them; once you have won a level the top bar
  shows the two open goals, and a cracked star warns before a move would break the Dare (never on a
  play-through that starts with the tutorial, even after Skip: the tutorial's own build may break it).
- Two unwon levels of an area are open at a time: on a new save Twin Burrows is open beside First
  Furrow, and a win opens the next.
- Undo: a grow (or, on later levels, an upgrade) made in this calm on an older plant comes back in full
  with one press, and the plant stays. Selling a plant set down in this calm still returns all its dew.
- Arrival cards introduce each plant, insect, bonus and rule the first time you meet it, at most two
  full cards at a time; the rest come as one short list. Everything you have met is in the Field guide,
  from the level select or the pause sheet.
- The pause sheet shows the Dare and the whole next wave. While a plant is in hand, a strip above the
  tray says what it does. The Call button keeps one line per burrow; a wave too big for it ends in
  "+N" and is listed in full on the pause sheet.
- Settings: sound volume, motion (system, full or reduced), starting speed, and Reset progress (press
  twice; it disarms after five seconds).
- Saves move to a new format. An MVP save is carried over on first load: every win becomes a Win star,
  and a Crisp star where its best result proves it (Dares are not granted); sound and the finished
  tutorial carry over. The old save is left in place.
- Plant names that are too wide for their card are drawn slightly smaller instead of being cut.

### Under the hood

- Plants have tiers in data (up to three), with an `upgrade` command and a cap per level; tiers 2 and 3
  of the MVP attackers are derived from tier 1 by one rule and linted so that no step pays more per dew
  than tier 1. Paving (walkable, not buildable), a per-wave hp scale and the stat counters the stars
  read are in the simulation. None of these reaches the three MVP levels yet (they cap tiers at 1 and
  have no paving); they are proven on test levels.
- The level format gains areas, a tier cap, Crisp, a Dare and arrivals, and the campaign is checked by
  its own rules (`validateCampaign`).
- New balance gates: the sensible maze ends below Crisp and Crisp can be earned; every Dare is earned by
  a registered build, also at 1.05 x insect hp, and is not free to the sensible build or a late player;
  tier steps are linted; each level's balance run has a work budget. Every adversary sample with
  hand-timed bonus drops carries the game it played, won or lost, and a test holds it to that game.
- `npm run balance:search`: a round of searches that tries to beat the registered builds (about an hour
  a level); it found nothing stronger on any of the three levels.
- The browser suite fails on a console warning as well as an error, and the bots' builds are replayed
  through the real game on desktop and phone with the same bites and the same stars as the headless
  game.

### Known limits

- Difficulty is still tuned by bots and has not been playtested by people. The sound has been measured,
  not heard, and the game has not been run on a real phone.
- On Twin Burrows the Crisp star costs only the dew a careful player has left over: one more Lancegrass
  in the last calm keeps every bite. Cheap mazes do well: on Twin Burrows and Rockery the small mazes
  that earn the Dare, helped by bonuses, earn all three stars at once.
- A build with no walls at all, but with attackers standing in the insects' lane, keeps 17 bites on
  Twin Burrows, one more than the sensible maze the level is tuned for. On Rockery the same idea,
  helped by bonuses, buying during fights and early calls, keeps every bite for about 1,000 dew. The
  balance counts that as a maze (the attackers bend the trail, and one cell aside the same plants
  lose), so it stands.
- A player who never builds a maze, buys during fights, calls waves early and drops each bonus at a
  well-chosen moment can still scrape a win on the last two levels (7 and 10 of 20 bites left).
  Left to any ordinary bonus habit, the same builds lose.
- In the bots' winning games Rockery's busiest moment has 44 insects on the field, just under the 45
  the balance aims for to keep a fight readable. The game itself sets no cap: a long maze on Rockery
  can hold 58 to 68 at once.
- The balance sits on an edge: insects with 10% more health change little, with 12% more most winning
  builds fall, the Dare builds first.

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
