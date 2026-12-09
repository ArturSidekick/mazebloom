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
npm run balance      # headless balance gates for every level (must pass before data changes land)
npm run format       # prettier --write
node scripts/shot.ts --url http://127.0.0.1:5173/ --out <file.png> [--mobile] [--eval "<js>"]   # screenshot
```

Use `E2E_PORT=<port>` when several runs share the machine. Stop servers you started by pid
(`kill "$(cat file.pid)"`); `pkill` is blocked here.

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
src/data/    plants, insects, bonuses, levels as plain data in human units (seconds, cells).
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
6. **Data changes must pass the balance gates** (`npm run balance`): on every level a sensible build wins,
   and no-plant, wall-only and lazy builds lose.

## Game design (decided)

- **Pillar: your defenders are your walls.** Each attacker is defined by the SHAPE it covers (a line, a
  ring, an aura), so where it stands matters more than what it costs. A longer maze is not automatically
  better: coverage pays, raw length does not.
- **The maze rule:** a plant may never cut every way from an entrance, or from a walking insect, to the
  apple. Insects follow a flow field (4-connected), keeping their heading when they can, else N, E, S, W,
  so the previewed trail is exactly the route they take.
- **Roots hold (anti-juggling):** nothing can be sold while insects are on the field, and a mid-wave plant
  may not lengthen the way of an insect already walking or still due from its burrow. The maze is shaped in calm and reinforced during
  the fight. Selling a plant in the calm it was placed returns 100% (free undo), otherwise 75%.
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

## Originality (hard rule)

This is a genre piece with its own names, art, levels and numbers. Borrow generic genre mechanics only.
Never look up or mirror a specific existing game's roster, characters, level layouts or look, and never
add signature elements of other games (no sun-economy flower, no pea-shooting plant, and so on).

## Conventions

- Code style: Prettier (no semicolons, single quotes, width 110). Named exports. Small pure functions.
  Comments explain why, not what.
- Tests sit next to the code they test. Every sim rule has a test; every bug fix gets a regression test.
- Commits: imperative subject under 72 characters, a body when the why is not obvious. Work on `main`
  for now; tag releases (`v0.1.0-mvp`, ...).
- Never commit secrets, personal details, absolute local paths, or screenshots from playtests.
- Publishing (a hosted page, a store) always needs the owner's explicit go-ahead.
