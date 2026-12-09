// Temporary boot screen: proves the build, canvas and test pipeline. Replaced by the real game boot.
const canvas = document.querySelector<HTMLCanvasElement>('#field')
if (!canvas) throw new Error('missing #field canvas')
const ctx = canvas.getContext('2d')
if (!ctx) throw new Error('2D canvas is not available')

function draw(): void {
  if (!canvas || !ctx) return
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  canvas.width = Math.round(w * dpr)
  canvas.height = Math.round(h * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = '#2f5d3a'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#f6f1e1'
  ctx.font = '600 20px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('Garden is growing…', w / 2, h / 2)
  document.documentElement.dataset.ready = '1'
}

window.addEventListener('resize', draw)
draw()
