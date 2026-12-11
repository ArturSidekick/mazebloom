# Mazebloom

A top-down, maze-building tower defense for the browser. Insects crawl out of their burrows toward your
apple. Your plants are both your weapons and your walls, so every plant you set down bends the trail the
insects must walk. Bug spray and fire are there for the moments the maze is not enough.

Plays with a mouse or with touch. No installs, no accounts, no tracking.

**Play it in your browser: https://artursidekick.github.io/mazebloom/** (the web version is `v0.3.0`).

> Status: 0.4.0, the third step of the full game. The same three levels, four plants, four insects and
> two bonuses as the MVP, with three stars per level, an Undo, settings, a Field guide and cards that
> introduce what is new. Four more plants (Scatterpod, Hitchburr, Arrowleaf, Duskbloom), four more
> insects (Leafcutter Ant, Nurse Ant, Stink Bug and a boss, the Rhinoceros Beetle) and three more
> bonuses (Watering Can, Compost Tea, Bird Whistle) are built, but no level offers them yet. The web
> version is 0.3.0; 0.4.0 runs from the repository. The full game (twenty levels in four areas, more of
> everything) is in development. See the [changelog](CHANGELOG.md).

## Run it

```bash
npm install
npm run dev        # then open http://localhost:5173
```

Needs Node 22.18 or newer, the first Node 22 that runs a TypeScript file without a flag (`npm run balance`
runs one). The test runner does not declare support for Node 23 or 25.

## How to play

- **Calm:** take your time. Pick a plant from the tray and place it on the soil. The dotted trail shows
  the exact route the insects will walk, and how many steps it is.
- **Call the wave** when you are ready. You cannot sell or re-route while insects are on the field, so
  shape the maze first.
- **Bramblet** is a cheap wall that can later grow into any attacker. **Lancegrass** stabs down its row
  and column. **Coilvine** lashes the cells around it. **Gumweed** slows whatever passes.
- **Drag a bonus** onto the field when things get tight: spray drifts over walls, fire races along the
  trail.
- Keep the apple from being eaten.
- **Changed your mind?** In the same calm, selling a plant you just set down returns all its dew, and
  **Undo** takes back a grow or an upgrade in full.

## Stars

Every level has three stars:

- **Win:** keep the apple to the end.
- **Crisp:** win with at least as many bites left as the level asks.
- **Dare:** win while keeping the level's one challenge, such as "at most two attackers" or "spend at
  most 450 dew". The pause sheet says what it is; once you have won a level, the top bar shows the goals
  and a cracked star warns before a move would break the Dare (not on a play-through that starts with
  the tutorial, even after Skip).

Stars are counted, never spent. Two unwon levels of an area are open at a time: win one and the next
opens. Later areas open at a star total and three wins in the area before. Plants gain upgrade tiers
on later levels; the three levels so far keep every plant at tier 1.

## Develop

```bash
npm run check      # typecheck, lint, unit tests, production build
npm run e2e        # browser tests, desktop and mobile
npm run balance    # headless balance gates for every level
npm run balance:search   # searches that try to beat the registered builds (about an hour a level)
npm run perf       # the frame budget on a throttled phone profile (run it alone)
```

The simulation is deterministic and runs headless, so levels are balanced by bots before a human ever
plays them. See [CLAUDE.md](CLAUDE.md) for the architecture and the design decisions.

Everything on screen is drawn in code and every sound is synthesized: the repository contains no image
or audio assets.

## License

[MIT](LICENSE)
