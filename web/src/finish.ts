// Textures procédurales des finitions (vue 3D « après travaux »), à l'échelle : 1 unité de texture = 1 m.
import * as THREE from 'three'

const cache = new Map<string, THREE.Texture>()

function rnd(seed: number) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}

function canvas(px: number) {
  const c = document.createElement('canvas')
  c.width = c.height = px
  return [c, c.getContext('2d')!] as const
}

/** Lames de bois : tons de base, largeur de lame (m), longueur (m), taille du motif (m). */
function planks(base: [number, number, number], spread: number, plankW: number, plankL: number, size: number, seed: number) {
  const px = 512
  const [c, g] = canvas(px)
  const k = px / size
  const r = rnd(seed)
  const rows = Math.round(size / plankW)
  for (let row = 0; row < rows; row++) {
    let x = -r() * plankL
    while (x < size) {
      const v = (r() - 0.5) * spread
      const col = base.map((b) => Math.max(0, Math.min(255, Math.round(b + v + (r() - 0.5) * 6))))
      g.fillStyle = `rgb(${col.join(',')})`
      g.fillRect(x * k, row * plankW * k, plankL * k, plankW * k)
      // veinage
      g.strokeStyle = `rgba(80,50,20,${0.05 + r() * 0.06})`
      g.lineWidth = 1
      for (let i = 0; i < 5; i++) {
        const y = (row * plankW + r() * plankW) * k
        g.beginPath(); g.moveTo(x * k, y)
        g.bezierCurveTo((x + plankL * 0.3) * k, y + (r() - 0.5) * 6, (x + plankL * 0.7) * k, y + (r() - 0.5) * 6, (x + plankL) * k, y)
        g.stroke()
      }
      g.fillStyle = 'rgba(60,40,20,0.35)'
      g.fillRect(x * k, row * plankW * k, 1.5, plankW * k)
      x += plankL
    }
    g.fillStyle = 'rgba(60,40,20,0.3)'
    g.fillRect(0, row * plankW * k, px, 1.5)
  }
  return c
}

function tiles(tile: number, size: number, color: string, joint: string, jointPx: number, vary: number, seed: number) {
  const px = 512
  const [c, g] = canvas(px)
  const k = px / size
  const r = rnd(seed)
  g.fillStyle = joint
  g.fillRect(0, 0, px, px)
  const n = Math.round(size / tile)
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    g.fillStyle = color
    g.globalAlpha = 1
    g.fillRect(i * tile * k + jointPx / 2, j * tile * k + jointPx / 2, tile * k - jointPx, tile * k - jointPx)
    g.fillStyle = r() > 0.5 ? '#fff' : '#000'
    g.globalAlpha = r() * vary
    g.fillRect(i * tile * k + jointPx / 2, j * tile * k + jointPx / 2, tile * k - jointPx, tile * k - jointPx)
    g.globalAlpha = 0.12
    g.fillStyle = '#fff'
    g.fillRect(i * tile * k + jointPx / 2, j * tile * k + jointPx / 2, tile * k - jointPx, (tile * k - jointPx) * 0.18)
  }
  g.globalAlpha = 1
  return c
}

const DEFS: Record<string, () => { c: HTMLCanvasElement; size: number }> = {
  'floor.laminate': () => ({ c: planks([205, 170, 128], 26, 0.19, 1.28, 1.52, 3), size: 1.52 }),
  'floor.parquet': () => ({ c: planks([150, 98, 58], 30, 0.14, 0.9, 1.68, 7), size: 1.68 }),
  'floor.vinyl': () => ({ c: planks([186, 176, 160], 18, 0.18, 1.22, 1.44, 11), size: 1.44 }),
  'floor.tile': () => ({ c: tiles(0.6, 1.2, '#d9d6cf', '#a8a49b', 3, 0.05, 5), size: 1.2 }),
  'tile.wall': () => ({ c: tiles(0.2, 1.2, '#eef3f3', '#c7d0d0', 2.5, 0.04, 9), size: 1.2 }),
}

export function finishTexture(key: string): THREE.Texture | null {
  if (cache.has(key)) return cache.get(key)!
  const def = DEFS[key]
  if (!def) return null
  const { c, size } = def()
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(1 / size, 1 / size)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  cache.set(key, t)
  return t
}
