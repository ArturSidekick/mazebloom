/**
 * The game shell: it wires the HUD, the renderer, the audio and one level session together, runs the
 * single requestAnimationFrame loop, and owns the states
 *
 *   menu -> playing <-> paused -> result -> menu / next level / replay
 *
 * with the sheets and cards that lie over them: arrival cards (cards.ts), the Field guide and the
 * settings (settings.ts), each over the menu or over the pause sheet, and a card the player asked for.
 *
 * Presentation reads, commands write: nothing here changes a world except by queueing a Command.
 *
 * This is the one shell file that may import src/data (hard rule 7): it hands the campaign (LEVELS,
 * AREAS, TAUGHT) and the shipping DEFS to the headless modules as arguments.
 */
import type { AudioEngine, SoundId } from '../audio/types.ts'
import { DEFS } from '../data/defs.ts'
import { AREAS, LEVELS, levelById, TAUGHT } from '../data/levels.ts'
import { cellCentreToScreen, gridToScreen, type Camera } from '../render/camera.ts'
import type { Renderer, ViewState } from '../render/types.ts'
import { checkCall, dareStatus, evaluateStars, levelLabel, plantById } from '../sim/index.ts'
import type { Arrival, Command, GameDefs, LevelDef } from '../sim/types.ts'
import { MOTION_ATTRIBUTE } from '../ui/dom.ts'
import { nextSpeed, starDelay, SPEEDS } from '../ui/format.ts'
import type { ArrivalCard, Hud, HudHandlers, MotionSetting, Screen, StarSet } from '../ui/types.ts'
import {
  atMenu,
  cardOnScreen,
  closeCard,
  levelEnded,
  openReference,
  pressCall,
  raiseStarsAtWin,
  raiseStop,
  startAttempt,
  type CardOnScreen,
  type Cards,
} from './cards.ts'
import { fitField } from './fit.ts'
import type { GameHook, GameState, StartOptions } from './hook.ts'
import { createInput, type Input } from './input.ts'
import { reasonText } from './reasons.ts'
import {
  browserStorage,
  loadSave,
  markSeen,
  nextLevel,
  readSave,
  recordWin,
  starsOf,
  starTotal,
  writeSave,
  type SaveData,
  type StorageLike,
} from './save.ts'
import {
  alsoCard,
  arrivalCard,
  arrivalOf,
  bugsLeft,
  guideView,
  insectAlive,
  markedInsect,
  menuView,
  NO_STARS,
  openAreas,
  playScreen,
  selectionCard,
  selectionOf,
  starsKnown,
  upgradePreview,
  type ResultMeta,
  type UiState,
} from './screen.ts'
import { createSession, type Outcome, type Session } from './session.ts'
import {
  closeSheet,
  eraseProgress,
  motionReduced,
  openSheet,
  pressReset,
  setMotion,
  setMuted,
  setSoundVolume,
  setStartSpeed,
  settingsView,
  type SheetChange,
  type SheetState,
} from './settings.ts'
import { tutorialFor } from './tutorial.ts'

const MAX_PIXEL_RATIO = 3
/** A window that has been out of focus this long pauses the game (a hidden tab pauses at once). */
const BLUR_PAUSE_MS = 1500
/** Longest stretch of real time one frame may stand for. */
const MAX_FRAME_SECONDS = 0.25
/**
 * Each star of a result rings a whole tone above the one before: steps 0, 1 and 2 of the game's scale
 * (1, 1.122462, 1.259921; audio/scale.ts, which the shell does not import).
 */
const STAR_PITCH_STEP = 2 ** (2 / 12)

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

/** What the level in play was started from and with, kept for Replay and Restart. */
interface Started {
  level: string | LevelDef
  defs: GameDefs | undefined
  practice: boolean
  /** The tutorial choice it was started with (undefined: decided by the save). */
  tutorial: boolean | undefined
  /** The cards choice it was started with (undefined: the default). */
  cards: boolean | undefined
}

/** The Field guide or the settings, over the level select or over the pause sheet. */
interface Overlay {
  kind: 'guide' | 'settings'
  over: 'menu' | 'paused'
}

/**
 * A card the player asked for: an entry of the guide, or the selected plant. Its Back leads to what lies
 * under it (the guide, or the field), which is whatever the screen shows once it is gone.
 */
interface Asked {
  card: ArrivalCard
}

export function createApp(parts: AppParts): App {
  const win = parts.window
  const doc = win.document
  const { renderer, audio, canvas } = parts
  const storage = parts.storage === undefined ? browserStorage() : parts.storage

  let save: SaveData = loadSave(storage, LEVELS, DEFS, TAUGHT)

  let session: Session | null = null
  let started: Started | null = null
  let resultMeta: ResultMeta | null = null
  /** The speed the next level starts at: the settings' starting speed, then whatever was played last. */
  let speed = save.settings.speed
  let lastFrame: number | null = null
  /** When the window lost focus during a level, or null. Only a level in play is paused by it. */
  let blurredAt: number | null = null
  /** Levels started so far, restarts included: the HUD treats each one as a fresh start. */
  let attempts = 0
  let sized = ''
  /** Which arrival card is up and what the attempt owes (cards.ts). */
  let cards: Cards = atMenu(save)
  let overlay: Overlay | null = null
  let asked: Asked | null = null
  /** The settings sheet's arming of Reset progress. */
  let sheet: SheetState = openSheet()
  /** The level the player last left for the level select, which it focuses while that level is unwon. */
  let cameFrom: string | null = null
  /** The stars the save held for the level in play when it started (none for practice). */
  let heldBefore: StarSet = NO_STARS
  /** What the running tutorial taught has been marked seen. */
  let tutorialMarked = false
  /** The card key the last frame showed, so a card that comes up rings once. */
  let cardShown: string | null = null
  /** The result sheet of this attempt has been shown (its stars rang). */
  let resultRang = false
  /** Sounds due at a time of the performance clock: the stars filling on the result sheet. */
  let due: { at: number; id: SoundId; pitch: number }[] = []
  /** The boss the HUD last named (HudHandlers.markBoss), or -1: rung on the field while it lives. */
  let markedBoss = -1
  /**
   * The sound was suspended because something came to lie over a fight (holdsFight): the sim stands still
   * behind it, so must a charge's rumble.
   */
  let holdQuiet = false

  const motion = win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null
  const systemReduced = (): boolean => motion?.matches === true
  const reducedMotion = (): boolean => motionReduced(save.settings.motion, systemReduced())
  const now = (): number => win.performance.now()

  function persist(): void {
    writeSave(storage, save)
  }

  /** The player's motion choice on the page root, where the HUD and its CSS read it (ui/dom.ts). */
  function applyMotion(): void {
    const root = doc.documentElement
    if (save.settings.motion === 'system') root.removeAttribute(MOTION_ATTRIBUTE)
    else root.setAttribute(MOTION_ATTRIBUTE, save.settings.motion)
  }

  /** Sound and motion as the save says. */
  function applySettings(): void {
    audio.setMuted(save.settings.muted)
    audio.setSoundVolume(save.settings.soundVolume)
    applyMotion()
  }

  applySettings()

  // --- states ----------------------------------------------------------------------------------------

  /** The cards module's card, when it is to be seen now. */
  function shownCard(): CardOnScreen | null {
    const on = cardOnScreen(cards)
    if (!on) return null
    if (on.over === 'field') {
      if (!session) return null
      // the `stars` card waits, like the result sheet it comes before, for the last bite to be seen
      if (cards.up?.why === 'stars' && !session.resultShown) return null
    }
    return on
  }

  /** Something lies over the field and the game stands still behind it. */
  function held(): boolean {
    return asked !== null || overlay !== null || shownCard()?.over === 'field'
  }

  /** The session while the player can act on it: not paused, not over, nothing lying over it. */
  function live(): Session | null {
    return session && !session.clock.paused && !session.outcome && !held() ? session : null
  }

  /**
   * A card or a sheet lies over a wave being fought. The sim stands still behind it (held), but a looping
   * sound would not: a Rhinoceros Beetle's rumble would run on behind the selection's card, or behind the
   * card of a stop a rush brought up. Not in calm, where nothing loops and a card's own chime and taps
   * must be heard; not once the level is over, when the audio has ended its loops by itself.
   */
  function holdsFight(): boolean {
    return session !== null && !session.outcome && session.world.phase === 'wave' && held()
  }

  /**
   * Suspends the sound when a hold over a fight begins and resumes it when the hold ends, unless the game
   * is paused by then (the pause has its own suspend, and Resume brings the sound back). While suspended
   * play() does nothing: a tap for opening such a hold is lost, and the tap for closing one is played
   * after this has run.
   */
  function syncHold(): void {
    const want = holdsFight()
    if (want === holdQuiet) return
    holdQuiet = want
    const paused = session?.clock.paused === true
    if (want && !paused) audio.suspend()
    else if (!want && !paused) audio.resume()
  }

  function setPaused(paused: boolean): void {
    if (!session || session.outcome || session.clock.paused === paused) return
    session.clock.paused = paused
    input.reset()
    if (paused) {
      audio.suspend()
      return
    }
    // a card over the fight keeps it quiet until it closes (syncHold)
    if (!holdQuiet) audio.resume()
    // The paused sheet focused its Resume button and is hidden only on the next frame: let go of it now,
    // or a Space pressed in between belongs to that button and the wave is not called.
    const focused = doc.activeElement as HTMLElement | null
    if (focused && parts.uiRoot.contains(focused) && typeof focused.blur === 'function') focused.blur()
  }

  function togglePause(): void {
    // a card or a sheet over the field is closed with its own button, not by pausing under it
    if (!session || held()) return
    setPaused(!session.clock.paused)
  }

  function tutorialDone(id: string): boolean {
    return save.tutorial[id] === true || Object.hasOwn(save.levels, id)
  }

  function onOutcome(s: Session, practice: boolean, outcome: Outcome): void {
    const meta = (patch: Partial<ResultMeta>): ResultMeta => ({
      newBest: false,
      nextLevelId: null,
      before: heldBefore,
      starsTotal: starTotal(save, LEVELS),
      starsMax: LEVELS.length * 3,
      opened: null,
      ...patch,
    })
    // practice counts for nothing: its id may be a campaign level's, its numbers are not
    if (!outcome.won || practice) {
      cards = levelEnded(cards)
      resultMeta = meta({})
      return
    }
    const level = s.level
    const openBefore = openAreas(LEVELS, AREAS, save)
    const recorded = recordWin(save, level, evaluateStars(s.world), outcome.bitesLeft)
    save = recorded.save
    persist()
    const opened = openAreas(LEVELS, AREAS, save).find((name) => !openBefore.includes(name)) ?? null
    cards = raiseStarsAtWin(cards, save)
    resultMeta = meta({
      newBest: recorded.newBest,
      nextLevelId: nextLevel(save, LEVELS, AREAS, level.id),
      opened,
    })
  }

  /** After ticks have run (a frame or the hook's advance): what the save learns from them. */
  function afterSim(): void {
    const s = session
    if (!s || !started || started.practice || tutorialMarked || !s.tutorialEnded()) return
    // the tutorial's doing, not a card's: marked whatever `cards` says (hook.ts, StartOptions.cards)
    tutorialMarked = true
    save = markSeen(save, s.taught)
    save = { ...save, tutorial: { ...save.tutorial, [s.level.id]: true } }
    persist()
  }

  function startLevel(from: string | LevelDef, options: StartOptions = {}): boolean {
    const level = typeof from === 'string' ? levelById(from) : from
    if (!level) return false
    const practice = typeof from !== 'string' || options.defs !== undefined
    const defs = options.defs ?? DEFS
    const hasTutorial = tutorialFor(level.id) !== null
    const tutorial = options.tutorial ?? (!practice && hasTutorial && !tutorialDone(level.id))
    const taught = tutorial && hasTutorial && Object.hasOwn(TAUGHT, level.id) ? TAUGHT[level.id]! : []
    const seed = options.seed ?? 1 + Math.floor(Math.random() * 0x7fffffff)
    let created: Session | null = null
    // made before anything else changes: a level that does not load (it throws) leaves the game as it was
    const next = createSession(
      level,
      { seed, tutorial, taught, speed, defs },
      {
        renderer,
        audio,
        onOutcome: (outcome) => {
          if (created) onOutcome(created, practice, outcome)
        },
      },
    )
    created = next
    session = next
    audio.reset()
    started = { level: from, defs: options.defs, practice, tutorial: options.tutorial, cards: options.cards }
    cards = startAttempt({ level, defs, save, practice, cards: options.cards, taught })
    heldBefore = practice ? NO_STARS : starsOf(save, level.id)
    resultMeta = null
    overlay = null
    asked = null
    sheet = closeSheet()
    tutorialMarked = false
    resultRang = false
    due = []
    markedBoss = -1
    holdQuiet = false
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

  /** Leaves whatever is on screen for a fresh level select. */
  function toMenu(): void {
    if (session && started && !started.practice) cameFrom = session.level.id
    session = null
    started = null
    resultMeta = null
    overlay = null
    asked = null
    blurredAt = null
    due = []
    markedBoss = -1
    holdQuiet = false
    cards = atMenu(save)
    input.reset()
    audio.reset()
    audio.resume()
  }

  function setSpeed(next: number): void {
    speed = (SPEEDS as readonly number[]).includes(next) ? next : 1
    if (session) session.clock.speed = speed
  }

  /** A change made on the settings sheet (or the sound button): kept, and the sheet disarmed. */
  function change(result: SheetChange): void {
    sheet = result.sheet
    if (result.save === save) return
    save = result.save
    persist()
  }

  function toggleMute(): void {
    change(setMuted(save, !save.settings.muted))
    audio.setMuted(save.settings.muted)
  }

  /** Reset progress, second press: both keys gone, every setting back, a fresh level select. */
  function eraseEverything(): void {
    save = eraseProgress(storage)
    session = null
    started = null
    resultMeta = null
    overlay = null
    asked = null
    cameFrom = null
    blurredAt = null
    due = []
    markedBoss = -1
    holdQuiet = false
    sheet = closeSheet()
    speed = save.settings.speed
    applySettings()
    cards = atMenu(save)
    input.reset()
    audio.reset()
    audio.resume()
  }

  function pressCallNow(): void {
    const s = live()
    if (!s) return
    const pressed = pressCall(cards, s.world.phase, s.world.wave, checkCall(s.world))
    cards = pressed.cards
    // a call whose stop still owes cards is held: they come up first, and it is sent when they close
    if (pressed.send) s.command({ type: 'call' })
  }

  /** What the save and the attempt tell the screen builders. */
  function facts(): Pick<UiState, 'seen' | 'fresh' | 'tutorial'> {
    return { seen: save.seen, fresh: cards.attempt?.fresh ?? [], tutorial: session?.hasTutorial ?? false }
  }

  /**
   * The docked sheet reports a press of a switched-off control: no command is sent, and the control's
   * note is said instead (ui/types.ts, HudHandlers.grow). Returns true when the press may go on.
   */
  function allowed(enabled: boolean, note: string, s: Session, fallback: string | null): boolean {
    if (enabled) return true
    const text = note || fallback
    if (text) s.say(text, 'warn')
    audio.play('error')
    return false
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
      pressCallNow()
    },
    grow(plantId, into) {
      const s = live()
      const plant = s ? plantById(s.world, plantId) : null
      if (!s || !plant) return
      const option = selectionOf(s.world, plant, facts(), { x: 0, y: 0, cell: 0 }).grow.find(
        (g) => g.into === into,
      )
      if (option && !allowed(option.enabled, option.note, s, null)) return
      s.command({ type: 'grow', x: plant.x, y: plant.y, into })
    },
    upgrade(plantId) {
      const s = live()
      const plant = s ? plantById(s.world, plantId) : null
      if (!s || !plant) return
      const offer = selectionOf(s.world, plant, facts(), { x: 0, y: 0, cell: 0 }).upgrade
      if (!offer) return
      if (!allowed(offer.enabled, offer.note, s, null)) return
      s.command({ type: 'upgrade', x: plant.x, y: plant.y })
    },
    previewUpgrade() {
      // The added cells show whenever an upgrade is on offer (ViewState.upgradePreview); a hover adds
      // nothing the renderer can draw yet.
    },
    markBoss(insectId) {
      // a desktop extra: the ring is dropped by itself once that boss is gone (frame)
      const world = session && !session.outcome ? session.world : null
      markedBoss =
        world && typeof insectId === 'number' && Number.isInteger(insectId) && insectAlive(world, insectId)
          ? insectId
          : -1
    },
    sell(plantId) {
      const s = live()
      const plant = s ? plantById(s.world, plantId) : null
      if (!s || !plant) return
      const sell = selectionOf(s.world, plant, facts(), { x: 0, y: 0, cell: 0 }).sell
      if (!allowed(sell.enabled, sell.note, s, reasonText('sell', 'wave'))) return
      s.command({ type: 'sell', x: plant.x, y: plant.y })
    },
    deselect() {
      session?.select(-1)
    },
    setSpeed(next) {
      audio.play('tap')
      setSpeed(next)
    },
    togglePause() {
      togglePause()
      // after the switch: audio is silent while paused, so this is heard on the way back only
      audio.play('tap')
    },
    toggleMute() {
      toggleMute()
      audio.play('tap')
    },
    restart() {
      if (session && started) {
        startLevel(started.level, {
          seed: session.seed,
          tutorial: started.tutorial,
          defs: started.defs,
          cards: started.cards,
        })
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
      if (started?.tutorial) started.tutorial = false
      afterSim()
    },
    dismissArrival() {
      if (asked) {
        asked = null
      } else {
        const closed = closeCard(cards, save)
        cards = closed.cards
        if (closed.save !== save) {
          save = closed.save
          persist()
        }
        if (closed.sendCall) session?.command({ type: 'call' })
      }
      // after the sound is back from a hold over a fight, or the tap would not be heard
      syncHold()
      audio.play('tap')
    },
    inspect(ref) {
      audio.play('tap')
      const arrival: Arrival = arrivalOf(ref)
      if (overlay?.kind === 'guide') {
        asked = { card: arrivalCard(arrival, defsNow(), 'reference') }
      } else if (cardOnScreen(cards)) {
        cards = openReference(cards, arrival)
      }
    },
    inspectSelection() {
      const s = live()
      const plant = s && s.selected >= 0 ? plantById(s.world, s.selected) : null
      if (!s || !plant) return
      asked = { card: selectionCard(selectionOf(s.world, plant, facts(), { x: 0, y: 0, cell: 0 })) }
      // Mid-wave the card holds the fight and its sound: the tap is then lost, as it must be (one played
      // just before the suspend would only be heard when the card closes).
      syncHold()
      audio.play('tap')
    },
    openGuide() {
      audio.play('tap')
      openOverlay('guide')
    },
    closeGuide() {
      audio.play('tap')
      overlay = null
      asked = null
    },
    openSettings() {
      audio.play('tap')
      openOverlay('settings')
      sheet = openSheet()
    },
    closeSettings() {
      audio.play('tap')
      overlay = null
      sheet = closeSheet()
    },
    setSoundVolume(volume) {
      change(setSoundVolume(save, volume))
      audio.setSoundVolume(save.settings.soundVolume)
    },
    setMotion(choice: MotionSetting) {
      change(setMotion(save, choice))
      applyMotion()
    },
    setDefaultSpeed(next) {
      change(setStartSpeed(save, next))
      // the next level starts at it; the one in play keeps its own
      speed = save.settings.speed
      audio.play('tap')
    },
    resetProgress() {
      audio.play('tap')
      const pressed = pressReset(sheet, now())
      sheet = pressed.sheet
      if (pressed.clear) eraseEverything()
    },
  }

  /** The guide or the settings: over the pause sheet in a level (which pauses it), else over the menu. */
  function openOverlay(kind: Overlay['kind']): void {
    if (session && !session.outcome) {
      setPaused(true)
      overlay = { kind, over: 'paused' }
    } else if (!session) {
      overlay = { kind, over: 'menu' }
    }
  }

  /**
   * Every press is answered on the spot, not on the next frame: a sheet that a press closed must not
   * stay on screen, pressable, for one more frame after the game has left it.
   */
  function answered(raw: HudHandlers): HudHandlers {
    const out = {} as Record<string, unknown>
    for (const [name, run] of Object.entries(raw) as [string, (...args: unknown[]) => void][]) {
      out[name] = (...args: unknown[]) => {
        run(...args)
        syncHold()
        if (hudReady) hud.render(buildScreen(camera()))
      }
    }
    return out as unknown as HudHandlers
  }

  let hudReady = false
  const hud = parts.createHud(parts.uiRoot, answered(handlers))
  hudReady = true

  function camera(): Camera | null {
    if (!session) return null
    return fitField(session.world.cols, session.world.rows, hud.fieldRect(), session.hasTutorial)
  }

  const input: Input = createInput(win, {
    session: live,
    camera,
    isOverUi: (x, y) => hud.isOverUi(x, y),
    marksDare: () => starsKnown(facts()),
    uiRoot: parts.uiRoot,
    unlockAudio: () => audio.unlock(),
    play: (id) => audio.play(id),
    keys: {
      call: () => pressCallNow(),
      togglePause,
      cycleSpeed: () => setSpeed(nextSpeed(session?.clock.speed ?? speed)),
      toggleMute,
      escape: () => {
        if (!session?.clock.paused || held()) return false
        setPaused(false)
        return true
      },
    },
  })

  // --- the screen ------------------------------------------------------------------------------------

  /** The definitions what is on screen is worded from: the level's, or the shipping ones on the menu. */
  function defsNow(): GameDefs {
    return session?.world.defs ?? DEFS
  }

  function uiState(s: Session, cam: Camera | null): UiState {
    const selected = s.selected >= 0 ? plantById(s.world, s.selected) : null
    const shown = selected !== null && cam !== null && !s.clock.paused && !held()
    return {
      armed: s.armed,
      selected: s.selected,
      // no anchor while paused or under a card: the panel would show through (it is back afterwards)
      selectionAnchor: shown ? { ...cellCentreToScreen(cam, selected.cell), cell: cam.cell } : null,
      speed: s.clock.speed,
      paused: s.clock.paused,
      muted: save.settings.muted,
      toast: s.toast,
      caption: s.caption(),
      attempt: attempts,
      label: started?.practice ? '' : levelLabel(LEVELS, s.level.id),
      fresh: cards.attempt?.fresh ?? [],
      seen: save.seen,
      tutorial: s.hasTutorial,
      have: started?.practice ? NO_STARS : starsOf(save, s.level.id),
      ghostOnField: input.view().ghost !== null,
    }
  }

  /**
   * The one place the screen is decided, for the HUD, the test hook and the input gate alike. A card
   * the player asked for lies over everything; then the guide or the settings; then the cards of a stop
   * or the `stars` card; then the level's own sheets.
   */
  function buildScreen(cam: Camera | null = null): Screen {
    const s = session
    const menu = () => menuView(LEVELS, AREAS, DEFS, save, cameFrom)
    const field = () => (s ? playScreen(s.world, uiState(s, cam), null) : null)
    const hudNow = () => {
      const screen = field()
      return screen && screen.screen !== 'menu' && 'hud' in screen ? screen.hud : null
    }
    if (asked) {
      const hudBehind = s ? hudNow() : null
      return hudBehind
        ? {
            screen: 'arrival',
            over: 'field',
            hud: hudBehind,
            menu: null,
            card: asked.card,
            index: 0,
            count: 1,
            mode: 'reference',
          }
        : {
            screen: 'arrival',
            over: 'menu',
            hud: null,
            menu: menu(),
            card: asked.card,
            index: 0,
            count: 1,
            mode: 'reference',
          }
    }
    if (overlay) {
      const hudBehind = overlay.over === 'paused' && s ? hudNow() : null
      if (overlay.kind === 'guide') {
        return { screen: 'guide', guide: guideView(save.seen, defsNow()), over: overlay.over, hud: hudBehind }
      }
      const settings = settingsView(save, sheet, now(), systemReduced())
      return { screen: 'settings', settings, over: overlay.over, hud: hudBehind }
    }
    const on = shownCard()
    if (on) {
      const defs = on.over === 'field' ? defsNow() : DEFS
      const card =
        on.item.kind === 'one' ? arrivalCard(on.item.arrival, defs, on.mode) : alsoCard(on.item.entries, defs)
      const place = { card, index: on.index, count: on.count, mode: on.mode }
      if (on.over === 'field' && s)
        return { screen: 'arrival', over: 'field', hud: hudNow()!, menu: null, ...place }
      return { screen: 'arrival', over: 'menu', hud: null, menu: menu(), ...place }
    }
    if (!s) return { screen: 'menu', ...menu() }
    const result = s.resultShown && cards.up === null && cards.reference === null ? resultMeta : null
    return playScreen(s.world, uiState(s, cam), result)
  }

  /** The sounds of what has just come on screen: a card opening, the stars of a result filling. */
  function sounds(screen: Screen, at: number): void {
    const key =
      screen.screen === 'arrival' && screen.mode === 'new' ? `${screen.index}|${screen.card.key}` : null
    if (key !== null && key !== cardShown) audio.play('arrival')
    cardShown = key
    if (screen.screen === 'result' && !resultRang) {
      resultRang = true
      const result = screen.result
      if (result.won) {
        const fresh = [result.stars.win, result.stars.crisp, result.stars.dare].filter(
          (s) => s.earned && !s.before,
        )
        fresh.forEach((_, i) => due.push({ at: at + starDelay(i), id: 'star', pitch: STAR_PITCH_STEP ** i }))
        if (result.opened) due.push({ at: at + starDelay(fresh.length), id: 'areaOpen', pitch: 1 })
      }
    }
    const ready = due.filter((sound) => sound.at <= at)
    if (ready.length === 0) return
    due = due.filter((sound) => sound.at > at)
    for (const sound of ready) audio.play(sound.id, { pitch: sound.pitch })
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
    const panel = s.selected >= 0 && !s.clock.paused && !held()
    const view: ViewState = {
      camera: cam,
      time: s.time,
      paused: s.clock.paused || held(),
      reducedMotion: reducedMotion(),
      ghost: pointer.ghost,
      touch: pointer.touch,
      pointer: pointer.pointer,
      selectedPlant: s.selected,
      markedInsect: markedInsect(world, pointer.ghost, markedBoss),
      upgradePreview: panel ? upgradePreview(world, s.selected, facts()) : null,
      hintCells: s.hints(),
      // in calm the trail is the whole point; in a fight it only matters while a plant is in hand
      showTrail: world.phase === 'calm' || (world.phase === 'wave' && s.armed?.kind === 'plant'),
      dewAnchor: hud.dewAnchor(),
    }
    renderer.draw(world, view, dt)
  }

  function frame(at: number): void {
    const dt = lastFrame === null ? 0 : Math.min(Math.max(0, (at - lastFrame) / 1000), MAX_FRAME_SECONDS)
    lastFrame = at
    if (session && blurredAt !== null && at - blurredAt > BLUR_PAUSE_MS) {
      blurredAt = null
      setPaused(true)
    }
    fitCanvas()
    let cam: Camera | null = null
    if (session) {
      session.frame(dt, reducedMotion(), held())
      afterSim()
      // The cards of a stop come up on a frame, never inside advance(): the first frame that finds the
      // level standing in calm at a stop whose cards are owed.
      const s = session
      if (!s.outcome && !s.clock.paused && !overlay && !asked)
        cards = raiseStop(cards, s.world.phase, s.world.wave)
      // before the sounds of this frame: a card that came up over a fight opens silent, not late
      syncHold()
      // the boss the HUD named is rung only while it lives, and never once the level is over
      if (markedBoss >= 0 && (s.outcome || !insectAlive(s.world, markedBoss))) markedBoss = -1
      cam = camera()
      if (cam) draw(s, cam, dt)
    }
    const screen = buildScreen(cam)
    sounds(screen, now())
    hud.render(screen)
  }

  // --- the window ------------------------------------------------------------------------------------

  doc.addEventListener('visibilitychange', () => {
    // the first frame back must not stand for the time spent away
    lastFrame = null
    if (doc.hidden) {
      setPaused(true)
      audio.suspend()
    } else if (!session?.clock.paused && !holdQuiet) {
      audio.resume()
    }
  })
  win.addEventListener('blur', () => {
    // on the menu or a result sheet there is nothing to pause; startLevel forgets any older blur
    if (live()) blurredAt = now()
  })
  win.addEventListener('focus', () => {
    blurredAt = null
  })
  if (motion && typeof motion.addEventListener === 'function') {
    // 'system' follows the system as it changes; the HUD reads the media query itself
    motion.addEventListener('change', applyMotion)
  }

  // --- the test hook ---------------------------------------------------------------------------------

  function state(): GameState {
    const screen = buildScreen(camera())
    const card = screen.screen === 'arrival' ? screen.card.key : null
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
        stats: null,
        stars: null,
        dare: null,
        charges: {},
        jar: 0,
        routes: [],
        armed: null,
        selected: null,
        ghost: null,
        hints: [],
        speed,
        paused: false,
        muted: save.settings.muted,
        toast: null,
        caption: null,
        hint: null,
        card,
        result: null,
      }
    }
    const world = s.world
    const ghost = input.view().ghost
    const hud =
      screen.screen === 'menu' || screen.screen === 'guide' || screen.screen === 'settings'
        ? null
        : screen.hud
    const hint = hud?.hint ?? null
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
      plants: world.plants.map((p) => ({
        id: p.id,
        kind: p.kind,
        tier: p.tier,
        x: p.x,
        y: p.y,
        rooting: p.rooting,
        spentNow: p.spentNow,
      })),
      insects: world.insects.length,
      bugsLeft: bugsLeft(world),
      kills: world.stats.kills,
      stats: JSON.parse(JSON.stringify(world.stats)) as GameState['stats'],
      stars: evaluateStars(world),
      dare: dareStatus(world),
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
      muted: save.settings.muted,
      toast: s.toast?.text ?? null,
      caption: s.caption()?.text ?? null,
      hint: hint ? `${hint.title}: ${hint.text}` : null,
      card,
      result:
        screen.screen === 'result'
          ? {
              won: screen.result.won,
              bitesLeft: screen.result.bitesLeft,
              newBest: screen.result.newBest,
              nextLevelId: screen.result.nextLevelId,
              stars: evaluateStars(world),
            }
          : null,
    }
  }

  const hook: GameHook = {
    state,
    startLevel,
    toMenu,
    command(command: Command) {
      session?.command(command)
    },
    advance(ticks) {
      const run = session ? session.advance(Math.max(0, Math.floor(ticks))) : 0
      afterSim()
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
    putSave(raw) {
      save = readSave(raw, LEVELS, DEFS, TAUGHT)
      persist()
      speed = save.settings.speed
      applySettings()
      toMenu()
      cameFrom = null
      sheet = closeSheet()
      hud.render(buildScreen())
    },
    // the second press of Reset progress without the presses (save.md): an attempt in play is dropped too
    resetSave() {
      eraseEverything()
      hud.render(buildScreen())
    },
  }

  return { hook, frame }
}
