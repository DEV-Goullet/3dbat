// Carte de planéité indicative : écarts du maillage LiDAR par rapport au plan moyen de chaque mur et de chaque sol.
import * as THREE from 'three'
import type { Project } from './types'
import type { Mesh } from './mesh'
import { wallFrames, floorLevel, roomPoly, pointInPoly } from './arch'

export interface FlatSurface {
  kind: 'wall' | 'floor'
  room: string
  /** longueur du mur (m) ou surface du sol (m²) */
  size: number
  /** plus grand creux et plus grande bosse (m, creux négatif) */
  min: number
  max: number
  /** pente du sol en % (sols seulement) */
  slope?: number
  /** point visé et position de caméra pour montrer la surface */
  focus: { at: [number, number, number]; from: [number, number, number] }
  cells: { quad: [number, number, number][]; dev: number }[]
}

const CELL = 0.15
const NEAR = 0.05 // points retenus à ± 5 cm de la surface
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1] }

/** Plan des moindres carrés v = c0 + c1·s + c2·t, sur les cases (s, t, v), avec rejet des cases aberrantes. */
function fitPlane(pts: [number, number, number][]): [number, number, number] {
  let use = pts
  let c: [number, number, number] = [0, 0, 0]
  for (let pass = 0; pass < 2; pass++) {
    let n = 0, ss = 0, tt = 0, st = 0, s1 = 0, t1 = 0, v1 = 0, sv = 0, tv = 0
    for (const [s, t, v] of use) { n++; s1 += s; t1 += t; v1 += v; ss += s * s; tt += t * t; st += s * t; sv += s * v; tv += t * v }
    if (n < 3) return [n ? v1 / n : 0, 0, 0]
    const M = [[n, s1, t1], [s1, ss, st], [t1, st, tt]], R = [v1, sv, tv]
    const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    const D = det(M)
    if (Math.abs(D) < 1e-12) { c = [v1 / n, 0, 0] } else {
      c = [0, 1, 2].map((k) => det(M.map((row, i) => row.map((x, j) => (j === k ? R[i] : x))))) .map((x) => x / D) as [number, number, number]
    }
    const keep = use.filter(([s, t, v]) => Math.abs(v - (c[0] + c[1] * s + c[2] * t)) < 0.025)
    if (keep.length < 3 || keep.length === use.length) break
    use = keep
  }
  return c
}

/** Analyse le maillage : une grille de cases de 15 cm par mur et par sol, écart au plan moyen. */
export function analyzeFlatness(p: Project, m: Mesh): FlatSurface[] {
  const fy = floorLevel(p)
  const V = m.positions
  const n = V.length / 3
  const out: FlatSurface[] = []

  for (const f of wallFrames(p)) {
    const r = p.rooms[f.i]
    const base = f.w.transform[13] - f.w.height / 2 - fy
    const ops = [...r.doors, ...r.windows, ...r.openings].map((o) => {
      const cx = o.transform[12], cz = o.transform[14]
      const sc = (cx - f.a.x) * f.u.x + (cz - f.a.z) * f.u.z
      const dd = (cx - f.a.x) * f.n.x + (cz - f.a.z) * f.n.z
      const y0 = o.transform[13] - o.height / 2 - fy
      return Math.abs(dd) < 0.6 ? [sc - o.width / 2 - 0.08, sc + o.width / 2 + 0.08, y0 - 0.08, y0 + o.height + 0.08] : null
    }).filter(Boolean) as number[][]
    const nx = Math.ceil(f.L / CELL), ny = Math.ceil(f.h / CELL)
    const grid = new Map<number, number[]>()
    for (let i = 0; i < n; i++) {
      const x = V[i * 3], y = V[i * 3 + 1] - fy - base, z = V[i * 3 + 2]
      const s = (x - f.a.x) * f.u.x + (z - f.a.z) * f.u.z
      if (s < 0.1 || s > f.L - 0.1 || y < 0.1 || y > f.h - 0.1) continue
      const d = (x - f.a.x) * f.n.x + (z - f.a.z) * f.n.z
      if (Math.abs(d) > NEAR) continue
      if (ops.some(([a, b, c, e]) => s > a && s < b && y + base > c && y + base < e)) continue
      const k = Math.floor(s / CELL) + Math.floor(y / CELL) * nx
      const arr = grid.get(k)
      if (arr) arr.push(d); else grid.set(k, [d])
    }
    const cells: [number, number, number, number][] = [] // ix, iy, s, y, avec d médian
    const pts: [number, number, number][] = []
    for (const [k, arr] of grid) {
      if (arr.length < 3) continue
      const ix = k % nx, iy = Math.floor(k / nx)
      const s = (ix + 0.5) * CELL, y = (iy + 0.5) * CELL, d = median(arr)
      cells.push([ix, iy, d, 0]); pts.push([s, y, d])
    }
    if (cells.length < 12 || ny < 1) continue
    const c = fitPlane(pts)
    // vue plongeante depuis le côté de la pièce, assez haut pour passer au-dessus du mur d'en face
    const cy = base + f.h / 2, back = Math.max(4.2, f.L * 0.9)
    const mid = { x: (f.a.x + f.b.x) / 2, z: (f.a.z + f.b.z) / 2 }
    const surf: FlatSurface = { kind: 'wall', room: r.name, size: f.L, min: 0, max: 0, cells: [], focus: { at: [mid.x, cy, mid.z], from: [mid.x - f.n.x * back, cy + back * 0.95, mid.z - f.n.z * back] } }
    const off = 0.012
    const P = (s: number, y: number): [number, number, number] => [f.a.x + f.u.x * s - f.n.x * off, base + y, f.a.z + f.u.z * s - f.n.z * off]
    for (const [ix, iy, d] of cells) {
      const s0 = ix * CELL, s1 = Math.min(f.L, s0 + CELL), y0 = iy * CELL, y1 = Math.min(f.h, y0 + CELL)
      // vers la pièce = bosse (d positif = derrière la face du mur = creux)
      const dev = -(d - (c[0] + c[1] * (s0 + s1) / 2 + c[2] * (y0 + y1) / 2))
      surf.min = Math.min(surf.min, dev); surf.max = Math.max(surf.max, dev)
      surf.cells.push({ quad: [P(s0, y0), P(s1, y0), P(s1, y1), P(s0, y1)], dev })
    }
    out.push(surf)
  }

  for (const r of p.rooms) {
    const poly = roomPoly(r)
    if (!poly) continue
    const base = Math.min(...r.walls.map((w) => w.transform[13] - w.height / 2)) - fy
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
    for (const q of poly) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]) }
    const nx = Math.ceil((x1 - x0) / CELL)
    const grid = new Map<number, number[]>()
    for (let i = 0; i < n; i++) {
      const x = V[i * 3], y = V[i * 3 + 1] - fy - base, z = V[i * 3 + 2]
      if (Math.abs(y) > NEAR || x < x0 || x > x1 || z < z0 || z > z1) continue
      if (!pointInPoly({ x, z }, poly)) continue
      const k = Math.floor((x - x0) / CELL) + Math.floor((z - z0) / CELL) * nx
      const arr = grid.get(k)
      if (arr) arr.push(y); else grid.set(k, [y])
    }
    const cells: [number, number, number][] = []
    const pts: [number, number, number][] = []
    for (const [k, arr] of grid) {
      if (arr.length < 3) continue
      const ix = k % nx, iz = Math.floor(k / nx)
      const cx = x0 + (ix + 0.5) * CELL, cz = z0 + (iz + 0.5) * CELL
      // case entière dans la pièce seulement (évite les bords de cloison)
      if (![[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].every(([a, b]) => pointInPoly({ x: cx + a * CELL, z: cz + b * CELL }, poly))) continue
      const y = median(arr)
      cells.push([ix, iz, y]); pts.push([cx, cz, y])
    }
    if (cells.length < 12) continue
    const c = fitPlane(pts)
    let area = 0
    for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[2] - b[0] * a[2] }
    const surf: FlatSurface = { kind: 'floor', room: r.name, size: Math.abs(area) / 2, min: 0, max: 0, slope: Math.hypot(c[1], c[2]) * 100, cells: [], focus: { at: [(x0 + x1) / 2, base, (z0 + z1) / 2], from: [(x0 + x1) / 2, base + Math.max(x1 - x0, z1 - z0) * 1.3 + 2, (z0 + z1) / 2 + 1.5] } }
    for (const [ix, iz, y] of cells) {
      const ax = x0 + ix * CELL, az = z0 + iz * CELL, bx = ax + CELL, bz = az + CELL
      const dev = y - (c[0] + c[1] * (ax + bx) / 2 + c[2] * (az + bz) / 2)
      surf.min = Math.min(surf.min, dev); surf.max = Math.max(surf.max, dev)
      const h = base + 0.012
      surf.cells.push({ quad: [[ax, h, az], [bx, h, az], [bx, h, bz], [ax, h, bz]], dev })
    }
    out.push(surf)
  }
  return out
}

/** Couleur d'un écart : bleu pour un creux, vert dans la tolérance, orange puis rouge pour une bosse. */
export function flatColor(dev: number): string {
  const mm = dev * 1000
  if (mm <= -10) return '#1E5AA8'
  if (mm <= -5) return '#6FA8DC'
  if (mm < 5) return '#5DBB63'
  if (mm < 10) return '#F0A33A'
  return '#D63B2F'
}

const RAMP: [number, string][] = [[-12, '#1E5AA8'], [-7, '#6FA8DC'], [-3, '#5DBB63'], [3, '#5DBB63'], [7, '#F0A33A'], [12, '#D63B2F']]
function rampColor(mm: number, c: THREE.Color) {
  if (mm <= RAMP[0][0]) return c.set(RAMP[0][1])
  for (let i = 1; i < RAMP.length; i++) if (mm <= RAMP[i][0]) {
    const [m0, c0] = RAMP[i - 1], [m1, c1] = RAMP[i]
    return c.set(c0).lerp(new THREE.Color(c1), (mm - m0) / (m1 - m0))
  }
  return c.set(RAMP[RAMP.length - 1][1])
}

/** Calque coloré : les coins des cases prennent la moyenne des cases voisines, pour un dégradé continu. */
export function flatnessObject(surfs: FlatSurface[]): THREE.Object3D {
  const pos: number[] = [], col: number[] = []
  const c = new THREE.Color()
  const key = (v: [number, number, number]) => v.map((x) => Math.round(x * 200)).join()
  for (const s of surfs) {
    const acc = new Map<string, [number, number]>()
    for (const cell of s.cells) for (const v of cell.quad) { const k = key(v), a = acc.get(k); if (a) { a[0] += cell.dev; a[1]++ } else acc.set(k, [cell.dev, 1]) }
    for (const cell of s.cells) {
      const [a, b, cc, d] = cell.quad
      for (const v of [a, b, cc, a, cc, d]) {
        const [sum, n] = acc.get(key(v))!
        const mm = (sum / n) * 1000
        rampColor(mm, c)
        const al = Math.min(0.92, 0.3 + Math.max(0, Math.abs(mm) - 3) * 0.12)
        pos.push(...v); col.push(c.r, c.g, c.b, al)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4))
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const mesh = new THREE.Mesh(g, mat)
  mesh.renderOrder = 2
  const grp = new THREE.Group()
  grp.add(mesh)
  grp.name = 'flatness'
  return grp
}

/** Maillage simulé pour la démo : quelques défauts réalistes et le bruit du capteur. */
export function demoFlatMesh(p: Project): Mesh {
  let seed = 7
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const noise = () => (rnd() + rnd() + rnd() - 1.5) * 0.006
  const fy = floorLevel(p)
  const pts: number[] = []
  const step = 0.05
  const bump = (x: number, y: number, cx: number, cy: number, r: number, a: number) => a * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (r * r))
  const done = new Set<string>()
  for (const f of wallFrames(p)) {
    const key = [f.a, f.b].map((q) => `${q.x.toFixed(2)},${q.z.toFixed(2)}`).sort().join(' ')
    if (done.has(key)) continue
    done.add(key)
    const r = p.rooms[f.i]
    const base = f.w.transform[13] - f.w.height / 2
    const ext = r.name === 'Salle de bain' && Math.abs(f.a.z - 7) < 0.01 && Math.abs(f.b.z - 7) < 0.01
    const sej = r.name === 'Séjour' && Math.abs(f.a.z) < 0.01 && Math.abs(f.b.z) < 0.01
    const bow = Math.abs(f.a.x - 10) < 0.01 && Math.abs(f.b.x - 10) < 0.01 && Math.min(f.a.z, f.b.z) < 0.01
    for (let s = 0.02; s < f.L; s += step) for (let y = 0.02; y < f.h; y += step) {
      let d = noise()
      if (ext) d -= bump(s, y, f.L * 0.3, 1.0, 0.45, 0.016) // bosse d'enduit humide en bas du mur
      if (sej) d += bump(s, y, 3.5, 1.4, 0.5, 0.013) // creux de reprise
      if (bow) d -= 0.009 * Math.sin(Math.PI * s / f.L) // cloison légèrement bombée
      pts.push(f.a.x + f.u.x * s + f.n.x * d, base + y, f.a.z + f.u.z * s + f.n.z * d)
    }
  }
  for (const r of p.rooms) {
    const poly = roomPoly(r)
    if (!poly) continue
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
    for (const q of poly) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]) }
    for (let x = x0 + 0.02; x < x1; x += step) for (let z = z0 + 0.02; z < z1; z += step) {
      if (!pointInPoly({ x, z }, poly)) continue
      let y = noise()
      if (r.name === 'Séjour') y -= bump(x, z, 2.2, 2.4, 0.9, 0.017) // affaissement de chape
      if (r.name === 'Cuisine') y += (x - 3.5) * 0.004 // pente de 0,4 %
      if (r.name === 'Couloir') y += bump(x, z, 11.5, 4.2, 0.35, 0.011)
      pts.push(x, fy + y, z)
    }
  }
  return { positions: new Float32Array(pts), indices: new Uint32Array(0) }
}

const mm = (v: number) => `${Math.round(Math.abs(v) * 1000)} mm`

/** Ce qui mérite une vérification (écart d'au moins 8 mm ou pente de sol d'au moins 0,3 %), du plus marqué au moins marqué. */
export function flatFindings(surfs: FlatSurface[]) {
  return surfs
    .map((s) => {
      const parts: string[] = []
      if (s.max >= 0.008) parts.push(`bosse de ${mm(s.max)}`)
      if (s.min <= -0.008) parts.push(`creux de ${mm(s.min)}`)
      if (s.kind === 'floor' && (s.slope ?? 0) >= 0.3) parts.push(`pente de ${(s.slope ?? 0).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`)
      const what = s.kind === 'floor' ? 'sol' : `mur de ${s.size.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} m`
      return { surf: s, score: Math.max(s.max, -s.min, s.kind === 'floor' ? (s.slope ?? 0) * 0.025 : 0), text: `${s.room} · ${what}`, detail: parts.join(', '), ok: !parts.length }
    })
    .filter((f) => !f.ok)
    .sort((a, b) => b.score - a.score)
}
