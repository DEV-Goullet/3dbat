import type { Project, Room, Surface } from './types'

export interface P2 { x: number; z: number }

export const center = (s: { transform: number[] }) => ({ x: s.transform[12], y: s.transform[13], z: s.transform[14] })

export function axisX(s: { transform: number[] }) {
  const t = s.transform
  const l = Math.hypot(t[0], t[1], t[2]) || 1
  return { x: t[0] / l, y: t[1] / l, z: t[2] / l }
}

export function endpoints(s: Surface): [P2, P2] {
  const c = center(s)
  const a = axisX(s)
  const hw = s.width / 2
  return [
    { x: c.x - a.x * hw, z: c.z - a.z * hw },
    { x: c.x + a.x * hw, z: c.z + a.z * hw },
  ]
}

export const dist = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.z - b.z)

export function polylineLength(pts: P2[]) {
  let l = 0
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i])
  return l
}

export function polygonArea(poly: number[][]) {
  let s = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    s += a[0] * b[2] - b[0] * a[2]
  }
  return Math.abs(s) / 2
}

export function bounds(p: Project) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
  for (const r of p.rooms) for (const w of r.walls) for (const e of endpoints(w)) {
    minX = Math.min(minX, e.x); maxX = Math.max(maxX, e.x)
    minZ = Math.min(minZ, e.z); maxZ = Math.max(maxZ, e.z)
  }
  if (!isFinite(minX)) return { minX: -5, minZ: -5, maxX: 5, maxZ: 5 }
  return { minX, minZ, maxX, maxZ }
}

export function roomCenter(r: Room): P2 {
  if (!r.walls.length) return { x: 0, z: 0 }
  let x = 0, z = 0
  for (const w of r.walls) { const c = center(w); x += c.x; z += c.z }
  return { x: x / r.walls.length, z: z / r.walls.length }
}

export function ceilingHeight(p: Project) {
  const hs = p.rooms.flatMap((r) => r.walls.map((w) => w.height))
  return hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : 2.5
}

/** Projection d'un point sur le mur le plus proche (aimantation). */
export function snapToWall(p: Project, pt: P2, maxDist = 0.25): P2 | null {
  let best: P2 | null = null, bestD = maxDist
  for (const r of p.rooms) for (const w of r.walls) {
    const [a, b] = endpoints(w)
    const dx = b.x - a.x, dz = b.z - a.z
    const L2 = dx * dx + dz * dz || 1
    const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.z - a.z) * dz) / L2))
    const q = { x: a.x + t * dx, z: a.z + t * dz }
    const d = dist(q, pt)
    if (d < bestD) { bestD = d; best = q }
  }
  return best
}

// ---- Construction de murs (projet de démonstration) ----

export function makeSurface(category: Surface['category'], a: P2, b: P2, height: number, bottom = 0): Surface {
  const len = dist(a, b)
  const ux = (b.x - a.x) / (len || 1), uz = (b.z - a.z) / (len || 1)
  const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2
  // colonnes : x = axe du mur, y = haut, z = normale
  const transform = [ux, 0, uz, 0, 0, 1, 0, 0, -uz, 0, ux, 0, cx, bottom + height / 2, cz, 1]
  return { id: crypto.randomUUID(), category, width: len, height, depth: 0, transform }
}
