/**
 * Tiny DOM helpers. The HUD is rendered every frame, so every write goes through a setter that
 * remembers the last value and touches the DOM only when it changes.
 */

import { fitScale } from './format.ts'

type Child = Node | string | null | undefined | false

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue
    node.append(child)
  }
  return node
}

export function button(className: string, ...children: Child[]): HTMLButtonElement {
  const node = el('button', className, ...children)
  node.type = 'button'
  return node
}

/** Sets the text of `node`, which must hold nothing but text. */
export function textSetter(node: HTMLElement): (value: string) => void {
  let last: string | undefined
  return (value) => {
    if (value === last) return
    last = value
    node.textContent = value
  }
}

export function classSetter(node: Element, name: string): (on: boolean) => void {
  let last: boolean | undefined
  return (on) => {
    if (on === last) return
    last = on
    node.classList.toggle(name, on)
  }
}

/** Sets an attribute, or removes it for null. */
export function attrSetter(node: Element, name: string): (value: string | null) => void {
  let last: string | null | undefined
  return (value) => {
    if (value === last) return
    last = value
    if (value === null) node.removeAttribute(name)
    else node.setAttribute(name, value)
  }
}

/** Sets a style property or a CSS custom property. */
export function styleSetter(node: HTMLElement | SVGElement, name: string): (value: string) => void {
  let last: string | undefined
  return (value) => {
    if (value === last) return
    last = value
    node.style.setProperty(name, value)
  }
}

/** Shows or hides with the `hidden` attribute (hud.css makes it win over any display rule). */
export function hiddenSetter(node: HTMLElement): (hidden: boolean) => void {
  let last: boolean | undefined
  return (hidden) => {
    if (hidden === last) return
    last = hidden
    node.hidden = hidden
  }
}

export function disabledSetter(node: HTMLButtonElement): (disabled: boolean) => void {
  let last: boolean | undefined
  return (disabled) => {
    if (disabled === last) return
    last = disabled
    node.disabled = disabled
  }
}

/**
 * The attribute on <html> by which the shell passes on the player's Motion setting: 'reduced' or 'full'
 * overrides the system's preference; absent (or 'system') follows it. hud.css reads it too.
 */
export const MOTION_ATTRIBUTE = 'data-motion'

/** True when the player asked for less motion, in the settings or the system's: no pulsing, no count-up. */
export function reducedMotion(): boolean {
  const chosen = typeof document === 'object' ? document.documentElement.getAttribute(MOTION_ATTRIBUTE) : null
  if (chosen === 'reduced') return true
  if (chosen === 'full') return false
  if (typeof matchMedia !== 'function') return false
  // asked every frame by the dew counter, so the query object is made once
  motionQuery ??= matchMedia('(prefers-reduced-motion: reduce)')
  return motionQuery.matches
}
let motionQuery: MediaQueryList | null = null

/** Plays a one-shot animation that restarts cleanly if it is already running. Skipped for reduced motion. */
export function playOnce(
  node: Element,
  keyframes: Keyframe[],
  durationMs: number,
  easing = 'ease-out',
): void {
  if (reducedMotion() || typeof node.animate !== 'function') return
  node.animate(keyframes, { duration: durationMs, easing })
}

/** Lets a square icon canvas follow its CSS box instead of the fixed size it was created with. */
export function fluid<T extends HTMLCanvasElement>(canvas: T): T {
  canvas.style.width = ''
  canvas.style.height = ''
  return canvas
}

export function decorative<T extends Element>(node: T): T {
  node.setAttribute('aria-hidden', 'true')
  return node
}

/**
 * A plant's or a bonus's name, drawn at its own size unless it is too wide for its box (fitNames). The
 * text sits in an inner span, and only that span is drawn smaller: the name's own font-size sets its
 * line-height and the room it keeps for two lines, so a fitted name moves no bar (hud.css).
 */
export interface FitName {
  root: HTMLElement
  text: HTMLElement
  set(value: string): void
}

export function fitName(className: string): FitName {
  const text = el('span', 'mb-fit')
  return { root: el('span', className, text), text, set: textSetter(text) }
}

/**
 * Fits each name to its box at the size fitScale gives. All are put back at their own size first, then
 * measured, then written, so the lot costs two layouts whatever their number. A name that is not laid
 * out (hidden, or put away under the docked sheet) has no width and keeps its own size; it is fitted on
 * the next pass that finds it shown. Called when a name, the layout or the font changes, never per frame.
 */
export function fitNames(names: Iterable<FitName>): void {
  const list = [...names]
  for (const name of list) name.text.style.fontSize = ''
  const scales = list.map((name) => fitScale(name.root.scrollWidth, name.root.clientWidth))
  list.forEach((name, i) => {
    const scale = scales[i]!
    name.text.style.fontSize = scale === 1 ? '' : `${scale}em`
  })
}
