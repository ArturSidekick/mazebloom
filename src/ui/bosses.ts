/**
 * The boss bars: the health of each boss on the field, on the Call button (types.ts, the layout budget).
 *
 * They take no room of their own. While the button reads 'fighting' (it does nothing then) they stand
 * in its slab, in the line the wave's chips take in calm; while a rush is on offer they shrink to a
 * strip along its top edge, the bar alone with the icon at its head. Two bars at most, then "+N".
 *
 * The layer is not inside the button: a button cannot hold anything focusable, and the button is
 * disabled exactly while the bars are in its slab. It is a sibling on the same grid area of the tray, as
 * high as the button in every layout (hud.css), so it lies over the button without moving anything.
 *
 * A bar is never pressed. With a mouse, pointing at it rings the boss on the field, and so does the
 * keyboard focus on it (HudHandlers.markBoss): a desktop extra that a touch never reports. As a strip
 * the bars take no pointer events at all, so a press there is a press of the Rush button beneath; the
 * tray reports the pointer by where it is (pointAt).
 */
import { insectIcon, traitIcon } from '../render/art/index.ts'
import { attrSetter, decorative, el, fluid, hiddenSetter, playOnce, styleSetter, textSetter } from './dom.ts'
import {
  bossBarTraits,
  bossesMoreLabel,
  bossesMoreText,
  bossName,
  bossPercent,
  bossValueText,
  listKey,
  type BossPlace,
  type StripFit,
} from './format.ts'
import type { BossBar, HudHandlers } from './types.ts'

interface BossView {
  root: HTMLElement
  update(bar: BossBar): void
}

/** The parts of a bar that decide its structure; a bar is made again only when they change. */
function barKey(bar: BossBar): string {
  return `${bar.insectId}:${bar.kind}:${bar.traits.join('+')}`
}

function bossView(bar: BossBar): BossView {
  const name = el('span', 'mb-boss__name')
  const traits = el(
    'span',
    'mb-boss__traits',
    ...bossBarTraits(bar.traits).map((trait) => fluid(traitIcon(trait, 12))),
  )
  const state = el('span', 'mb-boss__state')
  const fill = el('span', 'mb-boss__fill')
  const root = el(
    'div',
    'mb-boss',
    decorative(el('span', 'mb-boss__icon', fluid(insectIcon(bar.kind, 20)))),
    decorative(
      el(
        'span',
        'mb-boss__body',
        el('span', 'mb-boss__head', name, traits, state),
        el('span', 'mb-boss__track', fill),
      ),
    ),
  )
  root.dataset.insect = String(bar.insectId)
  root.dataset.kind = bar.kind
  // read and pointed at, never pressed: a meter the keyboard can reach
  root.tabIndex = 0
  root.setAttribute('role', 'meter')
  root.setAttribute('aria-valuemin', '0')
  root.setAttribute('aria-valuemax', '100')
  const setName = textSetter(name)
  const setState = textSetter(state)
  const setStateHidden = hiddenSetter(state)
  const setFill = styleSetter(fill, 'width')
  const setNow = attrSetter(root, 'aria-valuenow')
  const setText = attrSetter(root, 'aria-valuetext')
  const setLabel = attrSetter(root, 'aria-label')
  return {
    root,
    update(b) {
      setName(b.name)
      setState(b.state)
      setStateHidden(b.state === '')
      const now = bossPercent(b.hp)
      setFill(`${now}%`)
      setNow(String(now))
      setText(bossValueText(b))
      setLabel(bossName(b))
    },
  }
}

/**
 * Puts `nodes` in `host` in this order, moving only what must move: a bar that stays where it was is not
 * taken out and put back, so it keeps the keyboard focus when another boss comes or goes.
 */
function arrange(host: HTMLElement, nodes: readonly HTMLElement[]): void {
  const wanted = new Set<Element>(nodes)
  // a snapshot: the live list shrinks as children leave it
  for (const child of Array.from(host.children)) if (!wanted.has(child)) child.remove()
  nodes.forEach((node, i) => {
    const there = host.children[i] ?? null
    if (there !== node) host.insertBefore(node, there)
  })
}

export interface Bosses {
  root: HTMLElement
  /**
   * Shows `bars` where `place` says (null: nowhere), with `more` counted in "+N". `lineTop` is where the
   * slab's line of chips starts, in CSS pixels from the top of the button's box: the bars take that
   * line, so the title stands where it stands in calm. `strip` is where they lie as a strip (stripFit).
   */
  update(bars: readonly BossBar[], more: number, place: BossPlace, lineTop: number, strip: StripFit): void
  /** The pointer moved to this viewport point (a mouse or a pen), or left the tray (null). */
  pointAt(point: { x: number; y: number } | null): void
}

export function createBosses(handlers: HudHandlers): Bosses {
  const more = el('span', 'mb-bosses__more mb-num')
  more.setAttribute('role', 'img')
  const line = el('div', 'mb-bosses__line')
  const root = el('div', 'mb-bosses', line)
  root.setAttribute('role', 'group')
  root.setAttribute('aria-label', 'Bosses')
  root.hidden = true

  const setHidden = hiddenSetter(root)
  const setPlace = attrSetter(root, 'data-place')
  const setLineTop = styleSetter(root, '--line-top')
  const setStripTop = styleSetter(root, '--strip-top')
  // hud.css draws the two sizes of format.ts (STRIP_SIZES): 14 px, or 10 px where the room is short
  const setStripSize = attrSetter(root, 'data-strip')
  const setMore = textSetter(more)
  const setMoreLabel = attrSetter(more, 'aria-label')
  const setMoreHidden = hiddenSetter(more)

  const views = new Map<number, { key: string; view: BossView }>()
  let listShown = '\u0000'

  // The boss the field rings: the one under the pointer, else the one with the keyboard focus. The
  // shell is told only when that changes.
  let hovered: number | null = null
  let focused: number | null = null
  let told: number | null = null
  function tell(): void {
    const marked = hovered ?? focused
    if (marked === told) return
    told = marked
    handlers.markBoss(marked)
  }

  function make(bar: BossBar): BossView {
    const view = bossView(bar)
    const id = bar.insectId
    view.root.addEventListener('focus', () => {
      // a mouse press focuses the bar too; only a keyboard focus is a way of pointing
      if (!view.root.matches(':focus-visible')) return
      focused = id
      tell()
    })
    view.root.addEventListener('blur', (event) => {
      if (focused !== id) return
      focused = null
      // Tab from one bar to the next: the next one's focus tells, so the ring moves without a gap
      const next = event.relatedTarget
      if (next instanceof HTMLElement && next.classList.contains('mb-boss') && root.contains(next)) return
      tell()
    })
    // a new bar is a new boss: it grows in (dom.ts: not under reduced motion)
    playOnce(
      view.root,
      [
        { opacity: 0, transform: 'scaleX(0.4)' },
        { opacity: 1, transform: 'scaleX(1)' },
      ],
      220,
    )
    return view
  }

  return {
    root,
    update(bars, count, place, lineTop, strip) {
      const shown = place === null ? [] : bars.slice(0, 2)
      setHidden(shown.length === 0)
      setPlace(place)
      setLineTop(`${lineTop}px`)
      setStripTop(`${strip.top}px`)
      setStripSize(strip.height < 14 ? 'small' : null)
      const key = listKey(shown.map(barKey))
      if (key !== listShown) {
        listShown = key
        const keep = new Set(shown.map((bar) => bar.insectId))
        // deleting the entry in hand is safe while a Map is walked
        for (const id of views.keys()) {
          if (!keep.has(id)) views.delete(id)
        }
        for (const bar of shown) {
          const entry = views.get(bar.insectId)
          if (!entry || entry.key !== barKey(bar)) {
            views.set(bar.insectId, { key: barKey(bar), view: make(bar) })
          }
        }
        arrange(line, [...shown.map((bar) => views.get(bar.insectId)!.view.root), more])
        // a bar that went away takes its pointing with it (a removed node sends no blur)
        if (hovered !== null && !keep.has(hovered)) hovered = null
        if (focused !== null && !keep.has(focused)) focused = null
        tell()
      }
      for (const bar of shown) views.get(bar.insectId)!.view.update(bar)
      const extra = shown.length > 0 ? count : 0
      setMore(bossesMoreText(extra))
      setMoreLabel(extra > 0 ? bossesMoreLabel(extra) : null)
      setMoreHidden(extra <= 0)
    },
    pointAt(point) {
      let next: number | null = null
      if (point && !root.hidden) {
        for (const [id, { view }] of views) {
          const r = view.root.getBoundingClientRect()
          if (point.x >= r.left && point.x <= r.right && point.y >= r.top && point.y <= r.bottom) next = id
        }
      }
      if (next === hovered) return
      hovered = next
      tell()
    },
  }
}
