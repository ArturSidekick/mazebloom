# Mazebloom

A top-down, maze-building tower defense for the browser. Insects crawl out of their burrows toward your
apple. Your plants are both your weapons and your walls, so every plant you set down bends the trail the
insects must walk. Bug spray and fire are there for the moments the maze is not enough.

Plays with a mouse or with touch. No installs, no accounts, no tracking.

**Play it in your browser: https://artursidekick.github.io/mazebloom/**

> Status: MVP (`v0.1.0-mvp`). Three levels, four plants, four insects and two bonuses, with a tutorial
> on the first level. The full game (twenty levels, stars, more of everything) is in development. See
> the [changelog](CHANGELOG.md).

## Run it

```bash
npm install
npm run dev        # then open http://localhost:5173
```

Needs Node 22 or newer.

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

## Develop

```bash
npm run check      # typecheck, lint, unit tests, production build
npm run e2e        # browser tests, desktop and mobile
npm run balance    # headless balance gates for every level
```

The simulation is deterministic and runs headless, so levels are balanced by bots before a human ever
plays them. See [CLAUDE.md](CLAUDE.md) for the architecture and the design decisions.

Everything on screen is drawn in code and every sound is synthesized: the repository contains no image
or audio assets.

## License

[MIT](LICENSE)
