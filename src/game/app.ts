/**
 * The game shell: it wires the HUD, the renderer, the audio and one level session together, runs the
 * single requestAnimationFrame loop, and owns the states
 *
 *   menu -> playing <-> paused -> result -> menu / next level / replay
 *
 * Presentation reads, commands write: nothing here changes a world except by queueing a Command.
 */
import type { AudioEngine } from '../audio/types.ts'
import { DEFS } from '../data/defs.ts'
import { LEVELS, levelById } from '../data/levels.ts'
import { cellCentreToScreen, gridToScreen, type Camera } from '../render/camera.ts'
import type { Renderer, ViewState } from '../render/types.ts'
import { plantById } from '../sim/index.ts'
import type { Command, GameDefs, LevelDef } from '../sim/types.ts'
import { nextSpeed, SPEEDS } from '../ui/format.ts'
import type { Hud, HudHandlers, Screen } from '../ui/types.ts'
import { fitField } from './fit.ts'
import type { GameHook, GameState, StartOptions } from './hook.ts'
import { createInput, type Input } from './input.ts'
import {
  browserStorage,
  clearSave,
  defaultSave,
  loadSave,
  recordWin,
  writeSave,
  type SaveData,
  type StorageLike,
} from './save.ts'
import { bugsLeft, menuScreen, playScreen, type ResultMeta, type UiState } from './screen.ts'
import { createSession, type Outcome, type Session } from './session.ts'

const MAX_PIXEL_RATIO = 3
/** A window that has been out of focus this long pauses the game (a hidden tab pauses at once). */
const BLUR_PAUSE_MS = 1500
/** Longest stretch of real time one frame may stand for. */
const MAX_FRAME_SECONDS = 0.25

const LEVEL_IDS = LEVELS.map((level) => level.id)
const TUTORIAL_LEVEL = LEVEL_IDS[0]

export interface AppParts {
  window: Window
  canvas: HTMLCanvasElement
  uiRoot: HTMLElement
  createHud(root: HTMLElement, handlers: HudHandlers): Hud
  renderer: Renderer
  audio: AudioEngine
  /** Where progress is kept. Defaults to the browser's localStorage, when there is one. */
  storage?: StorageLike | null
}

export interface App {
  hook: GameHook
  /** Runs one frame by hand (the loop calls this). */
  frame(now: number): void
}

export function createApp(parts: AppParts): App {
  const win = parts.window
  const doc = win.document
  const { renderer, audio, canvas } = parts
  const storage = parts.storage === undefined ? browserStorage() : parts.storage

  let save: SaveData = loadSave(storage, LEVEL_IDS)
  audio.setMuted(save.muted)

  let session: Session | null = null
  /** What the level in play was started from, kept for Replay and Restart. */
  let started: { level: string | LevelDef; defs: GameDefs | undefined; practice: boolean } | null = null
  /** The tutorial choice the level was started with (undefined: decided by the save), kept for Replay. */
  let askedTutorial: boolean | undefined
  let resultMeta: ResultMeta | null = null
  let speed = 1
  let lastFrame: number | null = null
  /** When the window lost focus during a level, or null. Only a level in play is paused by it. */
  let blurredAt: number | null = null
  /** Levels started so far, restarts included: the HUD treats each one as a fresh start. */
  let attempts = 0
  let sized = ''

  const motion = win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null
  const reducedMotion = (): boolean => motion?.matches === true

  function persist(): void {
    writeSave(storage, save)
  }

  // --- states ----------------------------------------------------------------------------------------

  /** The session while the player can act on it: not paused, not over. */
  function live(): Session | null {
    return session && !session.clock.paused && !session.outcome ? session : null
  }

  function setPaused(paused: boolean): void {
    if (!session || session.outcome || session.clock.paused === paused) return
    session.clock.paused = paused
    input.reset()
    if (paused) {
      audio.suspend()
      return
    }
    audio.resume()
    // The paused sheet focused its Resume button and is hidden only on the next frame: let go of it now,
    // or a Space pressed in between belongs to that button and the wave is not called.
    const focused = doc.activeElement as HTMLElement | null
    if (focused && parts.uiRoot.contains(focused) && typeof focused.blur === 'function') focused.blur()
  }

  function onOutcome(level: string, practice: boolean, outcome: Outcome): void {
    const index = LEVEL_IDS.indexOf(level)
    // practice counts for nothing: its id may be a campaign level's, its numbers are not
    if (!outcome.won || practice) {
      resultMeta = { newBest: false, nextLevelId: null }
      return
    }
    const recorded = recordWin(save, LEVEL_IDS, level, outcome.bitesLeft)
    save = recorded.save
    if (level === TUTORIAL_LEVEL) save = { ...save, tutorialDone: true }
    persist()
    resultMeta = { newBest: recorded.newBest, nextLevelId: LEVEL_IDS[index + 1] ?? null }
  }

  function startLevel(from: string | LevelDef, options: StartOptions = {}): boolean {
    const level = typeof from === 'string' ? levelById(from) : from
    if (!level) return false
    const practice = typeof from !== 'string' || options.defs !== undefined
    const tutorial = options.tutorial ?? (!practice && level.id === TUTORIAL_LEVEL && !save.tutorialDone)
    const seed = options.seed ?? 1 + Math.floor(Math.random() * 0x7fffffff)
    // made before anything else changes: a level that does not load (it throws) leaves the game as it was
    session = createSession(
      level,
      { seed, tutorial, speed, defs: options.defs ?? DEFS },
      { renderer, audio, onOutcome: (outcome) => onOutcome(level.id, practice, outcome) },
    )
    started = { level: from, defs: options.defs, practice }
    askedTutorial = options.tutorial
    resultMeta = null
    attempts += 1
    // a blur from before the level (on the menu, or in the last one) is not this level's business
    blurredAt = null
    input.reset()
    audio.resume()
    // Lay the HUD out now: the field rectangle (and so the camera) must be right before the first
    // frame is drawn and before a test asks where a cell is.
    hud.render(buildScreen())
    return true
  }

  function toMenu(): void {
    session = null
    started = null
    resultMeta = null
    blurredAt = null
    input.reset()
    audio.resume()
  }

  function setSpeed(next: number): void {
    speed = (SPEEDS as readonly number[]).includes(next) ? next : 1
    if (session) session.clock.speed = speed
  }

  function toggleMute(): void {
    save = { ...save, muted: !save.muted }
    audio.setMuted(save.muted)
    persist()
  }

  function send(command: Command): void {
    live()?.command(command)
  }

  // --- the HUD ---------------------------------------------------------------------------------------

  const handlers: HudHandlers = {
    startLevel(id) {
      audio.play('tap')
      startLevel(id)
    },
    pressPlant(plant, event) {
      input.pressItem({ kind: 'plant', plant }, event)
    },
    pressBonus(bonus, event) {
      input.pressItem({ kind: 'bonus', bonus }, event)
    },
    call() {
      send({ type: 'call' })
    },
    grow(plantId, into) {
      const plant = session ? plantById(session.world, plantId) : null
      if (plant) send({ type: 'grow', x: plant.x, y: plant.y, into })
    },
    sell(plantId) {
      const plant = session ? plantById(session.world, plantId) : null
      if (plant) send({ type: 'sell', x: plant.x, y: plant.y })
    },
    deselect() {
      session?.select(-1)
    },
    setSpeed(next) {
      audio.play('tap')
      setSpeed(next)
    },
    togglePause() {
      if (session) setPaused(!session.clock.paused)
      // after the switch: audio is silent while paused, so this is heard on the way back only
      audio.play('tap')
    },
    toggleMute() {
      toggleMute()
      audio.play('tap')
    },
    restart() {
      if (session && started) {
        startLevel(started.level, { seed: session.seed, tutorial: askedTutorial, defs: started.defs })
      }
    },
    toMenu() {
      toMenu()
    },
    nextLevel() {
      if (resultMeta?.nextLevelId) startLevel(resultMeta.nextLevelId)
    },
    skipTutorial() {
      session?.skipTutorial()
      // skipping is a clear "I know this": do not bring it back on the next attempt
      if (askedTutorial) askedTutorial = false
      if (!save.tutorialDone && !started?.practice) {
        save = { ...save, tutorialDone: true }
        persist()
      }
    },
  }

  const hud = parts.createHud(parts.uiRoot, handlers)

  function camera(): Camera | null {
    if (!session) return null
    return fitField(session.world.cols, session.world.rows, hud.fieldRect(), session.hasTutorial)
  }

  const input: Input = createInput(win, {
    session: live,
    camera,
    isOverUi: (x, y) => hud.isOverUi(x, y),
    uiRoot: parts.uiRoot,
    unlockAudio: () => audio.unlock(),
    play: (id) => audio.play(id),
    keys: {
      call: () => send({ type: 'call' }),
      togglePause: () => {
        if (session) setPaused(!session.clock.paused)
      },
      cycleSpeed: () => setSpeed(nextSpeed(speed)),
      toggleMute,
      escape: () => {
        if (!session?.clock.paused) return false
        setPaused(false)
        return true
      },
    },
  })

  function uiState(s: Session, cam: Camera | null): UiState {
    const selected = s.selected >= 0 ? plantById(s.world, s.selected) : null
    return {
      armed: s.armed,
      selected: s.selected,
      // no anchor while paused: the panel would show through under the paused sheet (it is back on Resume)
      selectionAnchor:
        selected && cam && !s.clock.paused
          ? { ...cellCentreToScreen(cam, selected.cell), cell: cam.cell }
          : null,
      speed: s.clock.speed,
      paused: s.clock.paused,
      muted: save.muted,
      toast: s.toast,
      caption: s.caption(),
      attempt: attempts,
    }
  }

  function buildScreen(cam: Camera | null = null): Screen {
    if (!session) return menuScreen(LEVELS, save)
    return playScreen(session.world, uiState(session, cam), session.resultShown ? resultMeta : null)
  }

  // --- the frame -------------------------------------------------------------------------------------

  function fitCanvas(): void {
    const width = canvas.clientWidth || win.innerWidth
    const height = canvas.clientHeight || win.innerHeight
    const ratio = Math.min(win.devicePixelRatio || 1, MAX_PIXEL_RATIO)
    const key = `${width}x${height}@${ratio}`
    if (key === sized) return
    sized = key
    renderer.resize(width, height, ratio)
  }

  function draw(s: Session, cam: Camera, dt: number): void {
    const pointer = input.view()
    const world = s.world
    const view: ViewState = {
      camera: cam,
      time: s.time,
      paused: s.clock.paused,
      reducedMotion: reducedMotion(),
      ghost: pointer.ghost,
      touch: pointer.touch,
      pointer: pointer.pointer,
      selectedPlant: s.selected,
      hintCells: s.hints(),
      // in calm the trail is the whole point; in a fight it only matters while a plant is in hand
      showTrail: world.phase === 'calm' || (world.phase === 'wave' && s.armed?.kind === 'plant'),
      dewAnchor: hud.dewAnchor(),
    }
    renderer.draw(world, view, dt)
  }

  function frame(now: number): void {
    const dt = lastFrame === null ? 0 : Math.min(Math.max(0, (now - lastFrame) / 1000), MAX_FRAME_SECONDS)
    lastFrame = now
    if (session && blurredAt !== null && now - blurredAt > BLUR_PAUSE_MS) {
      blurredAt = null
      setPaused(true)
    }
    fitCanvas()
    if (!session) {
      hud.render(buildScreen())
      return
    }
    session.frame(dt, reducedMotion())
    const cam = camera()
    if (cam) draw(session, cam, dt)
    hud.render(buildScreen(cam))
  }

  // --- the window ------------------------------------------------------------------------------------

  doc.addEventListener('visibilitychange', () => {
    // the first frame back must not stand for the time spent away
    lastFrame = null
    if (doc.hidden) {
      setPaused(true)
      audio.suspend()
    } else if (!session?.clock.paused) {
      audio.resume()
    }
  })
  win.addEventListener('blur', () => {
    // on the menu or a result sheet there is nothing to pause; startLevel forgets any older blur
    if (live()) blurredAt = win.performance.now()
  })
  win.addEventListener('focus', () => {
    blurredAt = null
  })

  // --- the test hook ---------------------------------------------------------------------------------

  function state(): GameState {
    const screen = buildScreen(camera())
    const s = session
    if (!s) {
      return {
        screen: screen.screen,
        level: null,
        practice: false,
        seed: null,
        phase: null,
        tick: 0,
        dew: 0,
        bites: 0,
        maxBites: 0,
        wave: 0,
        waveCount: 0,
        spawningDone: false,
        plants: [],
        insects: 0,
        bugsLeft: 0,
        kills: 0,
        charges: {},
        jar: 0,
        routes: [],
        armed: null,
        selected: null,
        ghost: null,
        hints: [],
        speed,
        paused: false,
        muted: save.muted,
        toast: null,
        caption: null,
        result: null,
      }
    }
    const world = s.world
    const ghost = input.view().ghost
    return {
      screen: screen.screen,
      level: s.level.id,
      practice: started?.practice ?? false,
      seed: s.seed,
      phase: world.phase,
      tick: world.tick,
      dew: world.dew,
      bites: world.bites,
      maxBites: s.level.appleBites,
      wave: world.wave,
      waveCount: s.level.waves.length,
      spawningDone: world.spawningDone,
      plants: world.plants.map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, rooting: p.rooting })),
      insects: world.insects.length,
      bugsLeft: bugsLeft(world),
      kills: world.stats.kills,
      charges: { ...world.charges },
      jar: world.jar,
      routes: world.routes.map((route) => route.length - 1),
      armed: s.armed ? (s.armed.kind === 'plant' ? s.armed.plant : s.armed.bonus) : null,
      selected: s.selected >= 0 ? s.selected : null,
      ghost: ghost
        ? {
            x: ghost.x,
            y: ghost.y,
            ok: ghost.kind === 'plant' && ghost.grow ? ghost.growOk : ghost.check.ok,
            reason: ghost.kind === 'plant' && ghost.grow ? null : ghost.check.reason,
            grow: ghost.kind === 'plant' && ghost.grow,
          }
        : null,
      hints: s.hints().map((cell) => ({ x: cell % world.cols, y: Math.floor(cell / world.cols) })),
      speed: s.clock.speed,
      paused: s.clock.paused,
      muted: save.muted,
      toast: s.toast?.text ?? null,
      caption: s.caption()?.text ?? null,
      result:
        screen.screen === 'result'
          ? {
              won: screen.result.won,
              bitesLeft: screen.result.bitesLeft,
              newBest: screen.result.newBest,
              nextLevelId: screen.result.nextLevelId,
            }
          : null,
    }
  }

  const hook: GameHook = {
    state,
    startLevel,
    toMenu,
    command(command) {
      session?.command(command)
    },
    advance(ticks) {
      const run = session ? session.advance(Math.max(0, Math.floor(ticks))) : 0
      // show the jump at once instead of a frame later
      if (session) hud.render(buildScreen(camera()))
      return run
    },
    cellPoint(x, y) {
      const cam = camera()
      return cam ? gridToScreen(cam, x + 0.5, y + 0.5) : null
    },
    setSpeed,
    setPaused,
    save: () => JSON.parse(JSON.stringify(save)) as SaveData,
    resetSave() {
      clearSave(storage)
      save = defaultSave()
      audio.setMuted(false)
    },
  }

  return { hook, frame }
}
