/**
 * Tiny DOM helpers. The HUD is rendered every frame, so every write goes through a setter that
 * remembers the last value and touches the DOM only when it changes.
 */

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

/** True when the player asked the system for less motion: no pulsing, no count-up. */
export function reducedMotion(): boolean {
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
