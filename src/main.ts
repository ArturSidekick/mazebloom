/**
 * Boot: find the page's canvas and HUD root, build the game and start the one animation loop.
 */
import { createAudio } from './audio/engine.ts'
import { createApp } from './game/app.ts'
import { createRenderer } from './render/renderer.ts'
import { createHud } from './ui/hud.ts'

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#field')
  const uiRoot = document.querySelector<HTMLElement>('#ui')
  if (!canvas || !uiRoot) throw new Error('missing #field or #ui')

  const app = createApp({
    window,
    canvas,
    uiRoot,
    createHud,
    renderer: createRenderer(canvas),
    audio: createAudio(),
  })
  window.__game = app.hook

  // One loop for everything. The browser stops calling it while the tab is hidden.
  const loop = (now: number): void => {
    app.frame(now)
    requestAnimationFrame(loop)
  }
  app.frame(performance.now())
  document.documentElement.dataset.ready = '1'
  requestAnimationFrame(loop)
}

boot()
