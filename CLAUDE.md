# Mazebloom

An original top-down, maze-building tower defense for the web. Insects walk from burrows toward one apple;
the player's plants both attack and block, so the player builds the maze. One-off bonuses (bug spray, fire)
are dragged onto the field. Desktop mouse and mobile touch, one codebase.

Claude is the code owner and long-term maintainer. This file records the decisions that future sessions
must keep. Change a decision only deliberately, and update this file in the same commit.

## Commands

```bash
npm run dev          # dev server (http://localhost:5173)
npm run check        # typecheck + lint + unit tests + production build  (run before every commit)
npm run e2e          # Playwright: desktop + mobile, against the dev server (CI uses the production build)
npm run balance      # headless balance gates for every level (before every commit; CI runs it)
npm run balance:search   # the search round: tries to beat the registered builds (about an hour a level)
npm run perf         # the frame budget: production build, phone profile, CPU throttled 4x, alone
npm run format       # prettier --write
node scripts/shot.ts --url http://localhost:5173/ --out <file.png> [--mobile] [--eval "<js>"]   # screenshot
scripts/e2e-linux.sh [playwright args]   # the browser suite in a Linux container, by CI's recipe
```

`npm run balance` takes seconds and runs before every commit and in CI. `npm run balance:search` runs
before a release tag and after any data change that moves play; it is not in CI. It takes about an
hour per level on one core, so run one process per level side by side
(`npm run balance:search -- --level <id>`, output to a file) and read that each ends with "The registry
holds". Anything a search finds that beats the registry is registered in `src/bot/builds.ts` and judged
from then on.

`npm run perf` (`e2e/perf.spec.ts`) times the game's frame callback on the phone profile with the CPU
throttled 4x: twenty sighted plants and a crowd of forty ants on a fixture level, ten seconds at
speed 1; the callback's 95th percentile must be under 16 ms and none over 50 ms. The gaps between frames
and the frames the browser missed are printed beside it, not judged. It does not measure finish line 4.
The callback only queues the canvas's draw calls; the headless browser rasterises the canvas afterwards,
in software, and that time is not in the number. Measured with the raster on the same profile, Rockery's
last wave with the sensible build takes 15.6 to 16.6 ms at the 95th percentile, the same as `v0.2.0`:
at the edge of the 16 ms line, with at most about 1 ms to spare before the screen's 16.7 ms beat. The
perf scene takes about 21 ms. Finish line 4 is to be measured at stage D on what the browser presents:
the frames presented and the gaps between them, the raster included. `npm run perf` builds the game and
drives `dist/` on the phone project with one worker (it stops if anything already holds its port), so
run it alone on the developer's machine (nothing else busy, no balance search beside it) after any
change to the sim's hot path or the renderer, and before a release tag. It is not in CI and
`npm run e2e` lists it as skipped: a frame time taken beside other workers is not a measurement.

CI runs on Linux, where the system fonts are wider than on a Mac: run `scripts/e2e-linux.sh` before
pushing a HUD change (it needs only Docker). No HUD height may depend on where text wraps. Player-facing
text in `src/data` (names, blurbs, notes) counts as a HUD change: a new or reworded blurb must fit the
hint strip's two lines at 360 x 640 in the platform's font on the Mac and on Linux (the blurb test in
`e2e/hud.spec.ts`).

Use `E2E_PORT=<port>` when several runs share the machine. Stop servers you started by pid
(`kill "$(cat file.pid)"`); `pkill` is blocked here. Vite allows one dev server per project folder:
start a second one with `--bypass-lock` (the Playwright config already does).

Review pages for development live in `dev/` (`/dev/gallery.html` art, `/dev/sounds.html` sound board).
The dev server serves them as they are. A build includes them only with `DEV_PAGES=1`, which the e2e
run sets; a release build (`npm run build`) never ships them.

## Stack (decided)

- TypeScript 7 (strict, `erasableSyntaxOnly`, `verbatimModuleSyntax`, imports end in `.ts`), Vite 8,
  Canvas 2D. **No runtime dependencies** and no game engine.
- Vitest for unit tests (co-located `*.test.ts`), Playwright for end-to-end and screenshots, oxlint,
  Prettier. `typescript-eslint` does not support TS 7, which is why the linter is oxlint.
- All art is vector shapes drawn in code; all audio is synthesized with Web Audio. **No asset files**, so
  nothing is licensed from anyone.
- Built with a relative base (`./`), so `dist/` runs from any static host or app wrapper.

## Architecture

```
src/sim/     deterministic, headless simulation. types.ts is the contract; index.ts is the public API
             and its header comment is the rules specification.
src/data/    plants (with their tiers), insects, bonuses, rules, levels as plain data in human units
             (seconds, cells). defs.ts bundles them as DEFS, the definitions the shipping game plays by.
             levels.ts also holds AREAS and TAUGHT. tiers.ts derives tiers 2 and 3 of the MVP
             attackers from tier 1 (MVP_TIER_RULES); the other plants' tiers are written by hand.
             Its lint (lintTiers) runs on every plant's tiers in tiers.test.ts; gate L judges those of
             each level's tray. campaign.ts holds validateCampaign and validateRelease.
src/bot/     headless bots and balance gates. Runs in Node.
src/render/  canvas renderer. camera.ts (grid <-> screen), palette.ts (every colour), art/ (sprites).
src/audio/   synthesized sound.
src/ui/      DOM + CSS HUD and screens.
src/game/    the shell: loop, input, controller, tutorial, saves. Wires everything together.
e2e/         Playwright tests.   scripts/  dev tools.   dev/  review pages (not shipped).
```

Hard rules:

1. **The sim is deterministic and headless.** `src/sim`, `src/data`, `src/bot` never touch the DOM, Node
   APIs, the clock or `Math.random` (`tsconfig.sim.json` type-checks them with no DOM and no Node types).
   Only `+ - * /`, `Math.sqrt/floor/min/max` and the seeded `Rng`. Same level + seed + commands on the
   same ticks must give the same result everywhere. Fixed step: 60 ticks per second.
2. **Presentation reads, commands write.** Render, audio and UI read the `World` and listen to
   `world.events`. The only way to change a world is a `Command` passed to `step()`.
3. **Depend on contracts, not internals.** Outside `src/sim`, import the sim from `sim/index.ts`,
   `types.ts`, `constants.ts`, `grid.ts`, `rng.ts` only. The shell talks to the renderer through
   `render/types.ts` and to audio through `audio/types.ts`.
4. **All drawing goes through the camera.** The board is transposed on portrait screens; never multiply
   by the cell size yourself.
5. **All colours come from `render/palette.ts`** (CSS variables in `src/ui` mirror it).
6. **Data changes must pass the balance gates** (`npm run balance`, and `npm run balance:search` when
   the change moves play). On every level: the strongest build that never bends the trail loses or
   barely survives (the maze must matter), a sensible maze wins with bites to spare but not untouched, a
   late or slightly weaker player still wins, no-plant, wall-only and lazy builds lose, and a maze of one
   attacker kind keeps fewer bites than the mixed build (judged without bonuses). "No maze" means no
   plant on a cell of the default trail, not "no walls": attackers standing in the lane shift the trail
   without lengthening it, which is a maze of zero extra length (moved one cell off the trail the same
   attackers lose), and the registered frugal mazes do more for less dew. Adversary builds found by
   search or by an exploit hunt are registered in `src/bot/builds.ts` and judged from then on. A no-maze
   adversary is judged twice: played by policy (shopping in calm or mid-wave, with a tail rush, under
   every bonus policy) it is held to the level's tight limit; played as found, with bonus drops on the
   exact tick a search chose, it must stay below what a sensible maze keeps. Both must end well behind
   the sensible maze. The stars are gated too: the sensible maze's window ends at `crispBites - 1`
   and Crisp can be earned (by a bonus policy or a registered `crisp` build); the Dare can be earned (the
   level's `dare` build wins holding it, also at 1.05 x insect hp: D3) and is not free (neither the
   sensible build nor a late player with greedy bonuses holds it: D4a). Every sample with hand-timed
   drops carries the game it played as found (a `found` record, won or lost), and a unit test (the
   stale-sample alarm in `gates.test.ts`) holds it to that game, so a data change that moves play
   re-times or re-records its samples in the same edit. No tier step pays more per dew than tier 1 (L),
   and a run stays inside its work budget (T). What the gates only measure (the cheapest known flawless
   game) is printed as a note, not judged.
7. **Worlds play by injected definitions.** A `World` carries `defs` (plants, insects, bonuses, rules) and
   the sim, the shell, the renderer and the audio read numbers from `world.defs`, never from `src/data`
   or a constant (`AudioEngine.onEvents(events, defs)` is handed the world's; the HUD model carries what
   the HUD draws). `createWorld` defaults to the shipping `DEFS`. Only places with no world may import
   `src/data`: `game/app.ts` (it wires the campaign), the dev review pages and the menu's insect
   portrait. What the shell and `validateCampaign` both need of a level (`arrivalStops`,
   `levelContents`, `arrivalKey`, `levelLabel`) is in the sim, and `AREAS` and `TAUGHT` are in
   `src/data/levels.ts` beside `LEVELS`, so `app.ts` hands them to the shell as arguments. Sprites and
   attack animations are per species; an attack's sound follows its shape.
8. **Tests do not pin shipping numbers.** Rule tests and mechanic tests (unit and browser) run on the
   frozen `src/sim/fixtures.ts` (`TEST_DEFS`, `TEST_LEVELS`); in the browser a fixture level is started
   through `window.__game.startLevel(levelDef, { defs })`; a practice level shows arrival cards only
   with `{ cards: true }`, and a mechanic spec stands in a save with `window.__game.putSave(...)`
   without naming a campaign level. Tests about the campaign itself derive every
   expectation from `LEVELS` and `DEFS`. Only the balance gates and the soak test may depend on the
   data. A retune must never cost a round of test repair. The `isolation.test.ts` guards in `src/sim`,
   `src/game` and `src/render` enforce rules 7 and 8: each lists its campaign tests and its places with
   no world, one reason apiece. The only literals about a shipping level that tests may hold are the
   First Furrow facts the tutorial points at.

## Game design (decided)

- **Pillar: your defenders are your walls.** Each attacker is defined by the SHAPE it covers (a line, a
  ring, an aura), so where it stands matters more than what it costs. A longer maze is not automatically
  better: coverage pays, raw length does not.
- **The maze rule:** a plant may never cut every way from an entrance, or from a walking insect, to the
  apple. Insects follow a flow field (4-connected), keeping their heading when they can, else N, E, S, W,
  so the previewed trail is exactly the route they take.
- **Roots hold (anti-juggling):** nothing can be sold while insects are on the field, and a mid-wave plant
  may not lengthen the way of an insect already walking or still due from its burrow. The maze is shaped
  in calm and reinforced during the fight. Selling a plant in the calm it was placed returns 100% (free
  undo), otherwise 75%. A grow or an upgrade made in this calm on an older plant is taken back in full
  by one press (Undo), and the plant stays; a second press is a sale.
- **Calm is untimed.** The player calls each wave. Rushing (calling early) pays a small bonus.
- **Bonuses are scarce and never bought:** fixed starting charges, plus a jar that refills per cleared
  wave (not per kill, which would reward whoever is already winning).
- **Look:** one kitchen-garden bed seen from above like a board game. Straw ground, ink outlines, leafy
  plants. Plants are faceless and radially symmetric with a silhouette that hints at their range shape.
  Insects are ink bodies with one accent colour each. Only the apple has eyes. **Red means danger only.**
  Nothing is signalled by colour alone.
- **Feel budget:** inputs answer within 100 ms; a placed plant pops (0.7 -> 1.15 -> 1.0 in 180 ms); a bite
  shakes the screen and takes a visible chunk; pitch climbs along a streak. Honour
  `prefers-reduced-motion`.
- **Reading a fight:** insects walk in stable lanes across the trail (render only; the sim position is the
  cell centre line), small species draw on top, and a health bar shows only for a moment after a blow. An
  attack animation strikes on the frame the damage lands. No status effect fills over a whole body: gum
  trails a strand from under it, spray beads circle it, and the marks on it are the limp notch (a piece
  missing from the rear of the shell), a burr hooked at the shoulder, counted by its hooks, and fire's
  flames, which stream back across a burning bug. Screen shake moves by whole device pixels and never
  while paused.

## Roadmap

### Phase 1: MVP (`v0.1.0-mvp`)

Three levels (First Furrow, Twin Burrows, Rockery), four plants (Bramblet, Lancegrass, Coilvine, Gumweed),
four insects (Garden Ant, Rove Beetle, Shield Bug, Aphid), two bonuses (Bug Spray, Fire), a tutorial on
level 1, saves, desktop and phone layouts, balance gates and an end-to-end suite.

Balance debts the MVP carries (two exploit hunts found them). The balance pass of slice 0 (`v0.2.0`)
measured each and paid none: every lever moves play, so each owes a full exploit hunt, new `found`
records and a search round. The three levels pass every gate without them. They stay listed for the
next balance pass of area 1, and each is measured, not guessed:

- **No-maze with hand-timed bonuses.** A searched attackers-only list with mid-wave buying, a tail rush
  and four hand-timed drops keeps 7 bites on Twin Burrows and 9 to 10 on Rockery (the sensible maze
  keeps 16 on both for far less dew). Played by any bonus policy the same lists lose. It is not a
  tick-exact trick: with every drop moved at random by up to 15 ticks (a quarter second), two Rockery
  scripts still win 9 times in 9 (median 9 bites), one even at 30 ticks; the Twin Burrows script falls
  to a median of 6. First lever: a longer `rootingSeconds`, which stays 2 for now. Measured in slice 0:
  at 4 s the best known no-maze game falls from 10 to 4 bites on Rockery and loses on Twin Burrows; but
  the hunt under 4 s was stopped at 38 of 122 searches, so 4 is not yet proven, and it also changes
  how reinforcing in a fight feels (a plant bought mid-wave works 4 s later).
- **Late dew piles up, now load-bearing.** On Twin Burrows the sensible build banks 122 dew before the
  last wave, and the Crisp star costs only that: one more Lancegrass in the last calm keeps 20 bites on
  42 of 74 cells (the registered `crisp` build is exactly that). The sensible build's window (16 bites)
  rests on its last Coilvine standing on the median cell of the 75 it could take. Accepted for `v0.2.0`.
  Cheap mazes win: on Twin Burrows and Rockery the dare builds earn all three stars with greedy bonuses
  (Rockery 20 bites for 425 dew, Twin Burrows 18 for 410), and hoarded bonuses dropped by forecast in
  the last wave are worth about 300 dew of plants. Paid in the next balance pass of area 1, together
  with the rooting study, since both owe the same hunt.
  G7's purse slack is at its floor (Twin Burrows 30, Rockery 30), so a cut there comes with the next
  area's numbers.
- **Crowds on long mazes.** Rockery's last waves send 70 and 78 insects; a long winning maze holds 58 to
  68 at once (the gate reads 44 of 45 on the registered build, 40 on Twin Burrows). Capping a wave at
  45 insects holds by construction.
- **An hp cliff.** Builds pass at 1.10 x insect hp and collapse at 1.12 x (a Garden Ant goes from three
  Lancegrass thrusts to four). The dare builds are the thinnest: at 1.12 x the Twin Burrows one loses in
  wave 3, so a 12% hp retune breaks that Dare before any other build.

### Phase 2: the full game (`v1.0.0`)

Scope (decided):

- **8 plants:** the MVP four plus Scatterpod (mortar), Hitchburr (burrs: the one plant raw length pays
  for), Arrowleaf (sniper), Duskbloom (finisher). Attackers have up to three tiers, defined in data.
- **11 insects:** the MVP four plus Leafcutter Ant (wilts a plant), Hawk Moth (flies a straight previewed
  line), Nurse Ant (heals), Stink Bug (wilts on death), Field Slug (slime speeds followers), and two
  bosses, Rhinoceros Beetle and Stem Mother. Abilities are data, not code per species.
- **5 bonuses:** Bug Spray, Fire, Watering Can (mud), Compost Tea (haste), Bird Whistle (one heavy strike).
- **20 levels in 4 areas of 5,** each with its own tray, tier cap and arrivals, at most two new cards at
  one stop (First Furrow lists six arrivals; its tutorial teaches four of them). One new terrain: paving
  (walkable, not buildable).
- **Three stars per level:** Win, Crisp (bites left), Dare (one data-defined challenge per level, proven
  earnable by a bot). Stars are counted, never spent. An area opens at a star total and three wins in
  the area before; inside an area two levels are open at once (a level is open when at most one level
  before it in its area is unwon). The goals and the cracked-star warnings show only once the save has
  seen the stars card (after a first win), and never on an attempt that starts with a tutorial, also
  after Skip (a player can win Twin Burrows first), so a tutorial never shows a Dare breaking.
- **Endless mode** on cleared maps: a generated level with seeded waves of growing strength.
- Settings, music, save migration, offline play (PWA), error overlay.

Progress. Phase 2 is built in seven slices (0 to 6), each one commit and one tag. **Slice 0, the core,
is `v0.2.0`:** tiers and the `upgrade` command, the undo, paving, the stat counters, a wave's hp scale,
the full level format, stars and Dares on the three MVP levels, save v2 with the migration of v1,
settings, the Field guide and arrival cards. Upgrading and paving are proven on fixture levels; no
campaign level offers them until slice 3 (the three MVP levels cap tiers at 1). **Slice 1, four
plants, is `v0.3.0`:** the `shot` and `burr` attacks (line of sight, splash with a cap, limp, burrs that
wear and hop) and Scatterpod, Hitchburr, Arrowleaf and Duskbloom, in the data at three tiers, drawn,
sounded, worded in the HUD and played by the bots, with the frame budget's test and `npm run perf`.
No new content reaches a player yet: no campaign level offers the new plants until slice 3, so the three
MVP levels play exactly as in `v0.2.0`, game for game (a few things on them look different: see the
CHANGELOG); the plants play on fixture levels (the browser suite) and are shown on the dev review pages.
**Slice 2, ground insects and three bonuses, is `v0.4.0`:** abilities as data (`unslowable`, `snip`,
`stench`, `heal`, `dash`), wilt, bosses and three bonus effects (`mud`, `haste`, `strike`), with the
Leafcutter Ant, Nurse Ant, Stink Bug and Rhinoceros Beetle and the Watering Can, Compost Tea and Bird
Whistle in the data, drawn (scissors, the droop and its timer ring, rails, the dotted stench ring, the
heal threads, mud, droplets, the ring round the bug a strike would take or the boss the HUD names),
sounded (the charge's rumble is the one looping sound), in the HUD (boss bars in the Call slab, trait
badges, the aim of a bonus) and played by the bots (drops W, T and B). Again no new content reaches a
player: no level fields them until slice 3, and the three MVP levels play exactly as in `v0.3.0`, game
for game; they play on fixture levels (the browser suite) and are shown on the dev review pages.
Decisions of slice 2 that later slices keep: `validateDefs` refuses an insect speed or a dash speed of
30 cells a second or more, so a snipper never leaves or skips a cell before it looks (slice 4's slime
must hold the bound for the speed times the slime factor); the snip race is accepted (a plant placed
beside a ready snipper on the very tick it crosses into its next cell is marked but not cut, for that
one tick); and a bonus's hint text is its blurb alone, while the words of what it must be dropped on
belong to the HUD (`TrayBonus.aim`). Next: slice 3, nine new levels (twelve in areas 1 to 3, opening
areas 2 and 3) and the gates H, M, P and A.

Release finish line. `v1.0.0` is tagged only when every line is true and checked by a command:

1. Every level passes the balance gates, including the no-maze gate, and survived an exploit hunt.
2. Every level is won through the real shell by its bot build with the same result as the headless game
   (soak test), on the desktop and the phone profile.
3. The end-to-end suite passes on Chromium desktop and phone, and a smoke subset on WebKit and Firefox.
4. A frame on a 4x CPU-throttled phone profile with the largest wave stays under 16 ms at the 95th
   percentile; no frame after level load is longer than 50 ms.
5. A v1 save loads into v2 with nothing lost; a corrupt save never breaks the game.
6. The built game runs offline after the first visit and from any sub-path (`base: './'`).
7. No console errors or warnings in any test; an uncaught error shows the error overlay, not a dead page.
8. Keyboard-only play works on desktop; reduced motion is honoured; no rule is signalled by colour alone;
   every tap target is at least 44 px.
9. The production JavaScript is under 250 kB gzipped and the repo holds no asset files.
10. README, LICENSE, CHANGELOG and this file describe the game as shipped.

Cut order when time or quality runs short (first to go first): endless mode, music, Hawk Moth, the fourth
area (leaving 15 levels), tier-3 perks, Field Slug and Stem Mother. Cut content rather than ship a level
that fails a gate. `main` stays shippable: tag after each stage (`v0.2.0`, `v0.3.0`, ...).

Stages: (A) contract v2, then sim v2, art, sound and the HUD in parallel; (B) renderer, bots, shell;
(C) level design by area with a balance lead and an exploit hunter; (D) playtest, performance, offline;
(E) multi-lens code review with adversarial verification, fixes, docs.

Publishing: the owner approved a public GitHub Pages site (December 2026). It is deployed by hand from a
release tag (`gh workflow run pages.yml -f ref=<tag>`, never on a push) and shows `v0.3.0` (each move,
from `v0.1.0-mvp` to `v0.2.0` and then to `v0.3.0`, had the owner's go-ahead, December 2026). Moving it to a newer release, another host and
any store listing each need the owner's go-ahead.

## Originality (hard rule)

This is a genre piece with its own names, art, levels and numbers. Borrow generic genre mechanics only.
Never look up or mirror a specific existing game's roster, characters, level layouts or look, and never
add signature elements of other games (no sun-economy flower, no pea-shooting plant, and so on).

## Conventions

- Code style: Prettier (no semicolons, single quotes, width 110). Named exports. Small pure functions.
  Comments explain why, not what.
- Tests sit next to the code they test. Every sim rule has a test; every bug fix gets a regression test.
- Every number a blurb or a note names has a claim in `src/data/text.test.ts`, which reads that number
  from the data: a retune cannot leave the text behind. A number word that states no number of the data
  ("hits one bug at a time") is listed there among the figures, with its reason.
- Commits: imperative subject under 72 characters, a body when the why is not obvious. Work on `main`
  for now; tag releases (`v0.1.0-mvp`, ...).
- Never commit secrets, personal details, absolute local paths, or screenshots from playtests.
- Publishing always needs the owner's explicit go-ahead: a new release on the Pages site, another host,
  a store.
