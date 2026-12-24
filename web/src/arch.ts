// Modèle architectural : murs épais découpés en tronçons (mur plein, porte, fenêtre, passage).
// Le scan donne les faces intérieures des pièces ; l'épaisseur est ajoutée vers l'extérieur,
// et les cloisons communes à deux pièces ne sont comptées qu'une fois.
import type { LayerKind, Project, Room, Surface, French } from './types'
import { defaultSettings } from './types'
import { endpoints, center, axisX, type P2 } from './geometry'

/** Couleur de l'élément sélectionné, la même sur le plan et en 3D. */
export const SEL_COLOR = '#F08C00'
/** Les circuits électriques sont déjà orange ou rouges : leur sélection est bleue pour ressortir. */
export const selColorOf = (layer: LayerKind) => (layer === 'elec' ? '#0A84FF' : SEL_COLOR)

export type SegKind = 'wall' | 'door' | 'window' | 'opening'

export interface OpeningInfo {
  id: string
  kind: 'door' | 'window' | 'opening'
  s0: number
  s1: number
  y0: number
  y1: number
  /** l'ouverture appartient à la pièce de ce mur (sinon à la pièce voisine) */
  inside: boolean
  surf: Surface
}

export interface Seg {
  kind: SegKind; s0: number; s1: number; op?: OpeningInfo
  /** porte déjà dessinée ailleurs (scannée depuis deux pièces) : ici, seul le passage reste percé ; id de la porte dessinée */
  dup?: string
}

export interface WallPiece {
  wallId: string
  roomIdx: number
  /** cloison commune : la pièce de l'autre côté */
  other?: number
  /** cloison commune : hauteur du mur côté pièce, puis de l'autre côté */
  hs?: [number, number]
  ext: boolean
  /** origine (s = 0) sur la face intérieure, axe u, normale n vers l'extérieur de la pièce */
  a: P2
  u: P2
  n: P2
  L: number
  s0: number
  s1: number
  off0: number
  off1: number
  h: number
  t: number
  segs: Seg[]
}

export interface WallFrame {
  i: number
  w: Surface
  a: P2
  b: P2
  u: P2
  n: P2
  L: number
  h: number
}

const dot = (a: P2, b: P2) => a.x * b.x + a.z * b.z
const sub = (a: P2, b: P2): P2 => ({ x: a.x - b.x, z: a.z - b.z })
export const at = (pc: { a: P2; u: P2; n: P2 }, s: number, off: number): P2 => ({
  x: pc.a.x + pc.u.x * s + pc.n.x * off,
  z: pc.a.z + pc.u.z * s + pc.n.z * off,
})

export function settingsOf(p: Project) {
  return { ...defaultSettings, ...p.settings }
}

/** Niveau du sol fini : bas des murs le plus bas. */
export function floorLevel(p: Project) {
  const ys = p.rooms.flatMap((r) => r.walls.map((w) => w.transform[13] - w.height / 2))
  return ys.length ? Math.min(...ys) : 0
}

export function pointInPoly(pt: P2, poly: number[][]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][2], xj = poly[j][0], zj = poly[j][2]
    if ((zi > pt.z) !== (zj > pt.z) && pt.x < ((xj - xi) * (pt.z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

export function roomPoly(r: Room): number[][] | null {
  const f = r.floors.find((f) => f.polygon && f.polygon.length >= 3)
  if (f?.polygon) return f.polygon
  const walls = r.walls.filter((w) => !w.free)
  if (walls.length < 3) return null
  return walls.map((w) => { const [a] = endpoints(w); return [a.x, 0, a.z] })
}

export function polyCentroid(poly: number[][]): P2 {
  let A = 0, cx = 0, cz = 0
  for (let i = 0; i < poly.length; i++) {
    const [x0, , z0] = poly[i], [x1, , z1] = poly[(i + 1) % poly.length]
    const c = x0 * z1 - x1 * z0
    A += c; cx += (x0 + x1) * c; cz += (z0 + z1) * c
  }
  if (Math.abs(A) < 1e-9) {
    return { x: poly.reduce((s, q) => s + q[0], 0) / poly.length, z: poly.reduce((s, q) => s + q[2], 0) / poly.length }
  }
  return { x: cx / (3 * A), z: cz / (3 * A) }
}

/** Point d'étiquette d'une pièce : centroïde s'il est dedans, sinon un point intérieur. */
export function roomLabelPoint(r: Room): P2 {
  const poly = roomPoly(r)
  if (!poly) return { x: 0, z: 0 }
  const c = polyCentroid(poly)
  if (pointInPoly(c, poly)) return c
  let best = c, bd = -1
  const xs = poly.map((q) => q[0]), zs = poly.map((q) => q[2])
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) {
    const q = { x: x0 + ((x1 - x0) * i) / 12, z: z0 + ((z1 - z0) * j) / 12 }
    if (!pointInPoly(q, poly)) continue
    const d = Math.min(...poly.map((v) => Math.hypot(v[0] - q.x, v[2] - q.z)))
    if (d > bd) { bd = d; best = q }
  }
  return best
}

export function wallFrames(p: Project): WallFrame[] {
  const out: WallFrame[] = []
  p.rooms.forEach((r, i) => {
    const poly = roomPoly(r)
    const rc = poly ? polyCentroid(poly) : { x: 0, z: 0 }
    for (const w of r.walls) {
      const [a, b] = endpoints(w)
      const L = Math.hypot(b.x - a.x, b.z - a.z)
      if (L < 0.01) continue
      const u = { x: (b.x - a.x) / L, z: (b.z - a.z) / L }
      let n = { x: -u.z, z: u.x }
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }
      const probe = { x: mid.x - n.x * 0.05, z: mid.z - n.z * 0.05 }
      const probe2 = { x: mid.x + n.x * 0.05, z: mid.z + n.z * 0.05 }
      let flip: boolean
      if (poly && pointInPoly(probe, poly) !== pointInPoly(probe2, poly)) flip = pointInPoly(probe2, poly)
      else flip = dot(sub(rc, mid), n) > 0
      if (flip) n = { x: -n.x, z: -n.z }
      out.push({ i, w, a, b, u, n, L, h: w.height })
    }
  })
  return out
}

interface OpRaw { surf: Surface; kind: 'door' | 'window' | 'opening'; roomIdx: number }

function allOpenings(p: Project): OpRaw[] {
  const out: OpRaw[] = []
  p.rooms.forEach((r, roomIdx) => {
    r.doors.forEach((surf) => out.push({ surf, kind: 'door', roomIdx }))
    r.windows.forEach((surf) => out.push({ surf, kind: 'window', roomIdx }))
    r.openings.forEach((surf) => out.push({ surf, kind: 'opening', roomIdx }))
  })
  return out
}

let cacheKey = ''
let cacheVal: WallPiece[] = []

export function wallPieces(p: Project): WallPiece[] {
  const key = JSON.stringify([p.rooms, p.settings, p.wallThickness, p.openingProps])
  if (key === cacheKey) return cacheVal
  const s = settingsOf(p)
  const fy = floorLevel(p)
  const frames = wallFrames(p)
  const ops = allOpenings(p)
  const polys = p.rooms.map(roomPoly)
  const tOf = (id: string) => p.wallThickness?.[id]
  const pieces: WallPiece[] = []

  frames.forEach((f, fi) => {
    const free = !!f.w.free
    const shared: { s0: number; s1: number; g: number; own: boolean; other: WallFrame }[] = []
    frames.forEach((g2, gi) => {
      if (g2.i === f.i || free || g2.w.free) return
      if (Math.abs(dot(g2.u, f.u)) < 0.995) return
      if (dot(g2.n, f.n) > -0.9) return
      const da = dot(sub(g2.a, f.a), f.n), db = dot(sub(g2.b, f.a), f.n)
      if (Math.abs(da - db) > 0.06) return
      const g = (da + db) / 2
      if (g < -0.06 || g > 0.6) return
      const sa = dot(sub(g2.a, f.a), f.u), sb = dot(sub(g2.b, f.a), f.u)
      const lo = Math.max(0, Math.min(sa, sb)), hi = Math.min(f.L, Math.max(sa, sb))
      if (hi - lo < 0.05) return
      shared.push({ s0: lo, s1: hi, g: Math.max(0, g), own: fi < gi, other: g2 })
    })
    shared.sort((x, y) => x.s0 - y.s0)
    // intervalles extérieurs = [0, L] moins l'union des intervalles communs
    const ext: [number, number][] = []
    let cur = 0
    for (const sh of shared) {
      if (sh.s0 > cur + 0.02) ext.push([cur, sh.s0])
      cur = Math.max(cur, sh.s1)
    }
    if (f.L > cur + 0.02) ext.push([cur, f.L])

    const make = (s0: number, s1: number, off0: number, off1: number, isExt: boolean, gap: number, h = f.h, other?: WallFrame) => {
      const pc: WallPiece = { wallId: f.w.id, roomIdx: f.i, ...(other && { other: other.i, hs: [f.h, other.h] as [number, number] }), ext: isExt, a: f.a, u: f.u, n: f.n, L: f.L, s0, s1, off0, off1, h, t: off1 - off0, segs: [] }
      // prolongement aux angles saillants pour fermer le coin
      if (isExt) {
        const r = p.rooms[f.i]
        const cornerExt = (pt: P2, sign: number) => {
          for (const w of r.walls) {
            if (w.id === f.w.id || w.free) continue
            const [wa, wb] = endpoints(w)
            const near = Math.hypot(wa.x - pt.x, wa.z - pt.z) < 0.05 ? wb : Math.hypot(wb.x - pt.x, wb.z - pt.z) < 0.05 ? wa : null
            if (!near) continue
            const d = sub(near, pt)
            const l = Math.hypot(d.x, d.z) || 1
            if (Math.abs(dot(d, f.u)) / l > 0.99) continue
            if (dot(d, f.n) >= 0) continue // angle rentrant
            // le coin se ferme sur l'épaisseur du mur voisin, qui peut différer
            const t = tOf(w.id) ?? s.wallExt ?? 0.2
            const probe = { x: pt.x + f.u.x * sign * t / 2 + f.n.x * off1 / 2, z: pt.z + f.u.z * sign * t / 2 + f.n.z * off1 / 2 }
            if (polys.some((pl, k) => k !== f.i && pl && pointInPoly(probe, pl))) continue
            return t
          }
          return 0
        }
        if (s0 < 0.01) pc.s0 = -cornerExt(f.a, -1)
        if (s1 > f.L - 0.01) pc.s1 = f.L + cornerExt(f.b, 1)
      }
      // ouvertures portées par ce tronçon
      const found: OpeningInfo[] = []
      for (const o of ops) {
        const ax = axisX(o.surf)
        if (Math.abs(ax.x * f.u.x + ax.z * f.u.z) < 0.98) continue
        const c = center(o.surf)
        const d = dot(sub({ x: c.x, z: c.z }, f.a), f.n)
        if (d < -0.3 || d > Math.max(gap, isExt ? off1 : 0) + 0.3) continue
        const sc = dot(sub({ x: c.x, z: c.z }, f.a), f.u)
        const lo = Math.max(s0, sc - o.surf.width / 2), hi = Math.min(s1, sc + o.surf.width / 2)
        if (hi - lo < 0.05) continue
        const y0 = c.y - o.surf.height / 2 - fy
        found.push({ id: o.surf.id, kind: o.kind, s0: lo, s1: hi, y0, y1: y0 + o.surf.height, inside: o.roomIdx === f.i, surf: o.surf })
      }
      found.sort((x, y) => x.s0 - y.s0)
      const merged: OpeningInfo[] = []
      for (const o of found) {
        const last = merged[merged.length - 1]
        if (last && o.s0 < last.s1 - 0.02) {
          const ov = Math.min(last.s1, o.s1) - Math.max(last.s0, o.s0)
          if (ov > 0.5 * Math.min(last.s1 - last.s0, o.s1 - o.s0)) {
            if (!last.inside && o.inside) { o.s0 = Math.min(o.s0, last.s0); o.s1 = Math.max(o.s1, last.s1); merged[merged.length - 1] = o }
            else { last.s1 = Math.max(last.s1, o.s1) }
            continue
          }
          o.s0 = last.s1
          if (o.s1 - o.s0 < 0.05) continue
        }
        merged.push(o)
      }
      let c = pc.s0
      for (const o of merged) {
        if (o.s0 > c + 0.005) pc.segs.push({ kind: 'wall', s0: c, s1: o.s0 })
        pc.segs.push({ kind: o.kind, s0: o.s0, s1: o.s1, op: o })
        c = o.s1
      }
      if (pc.s1 > c + 0.005) pc.segs.push({ kind: 'wall', s0: c, s1: pc.s1 })
      pieces.push(pc)
    }

    if (free) { const t = tOf(f.w.id) ?? s.wallInt ?? 0.1; make(0, f.L, -t / 2, t / 2, false, t / 2); return }
    const tExt = tOf(f.w.id) ?? s.wallExt ?? 0.2
    for (const [a0, a1] of ext) make(a0, a1, 0, tExt, true, 0)
    for (const sh of shared) {
      if (!sh.own) continue
      const t = tOf(f.w.id) ?? tOf(sh.other.w.id) ?? Math.max(s.wallInt ?? 0.1, sh.g)
      const c = sh.g / 2
      make(sh.s0, sh.s1, c - t / 2, c + t / 2, false, sh.g, Math.max(f.h, sh.other.h), sh.other)
    }
  })
  oneLeafPerDoor(p, pieces)
  cacheKey = key
  cacheVal = pieces
  return pieces
}

/** Deux ouvertures au même endroit : même direction à peu près, l'une devant l'autre. */
export function samePlace(a: Surface, b: Surface) {
  const u = axisX(a), v = axisX(b), c = center(a), q = center(b), dx = q.x - c.x, dz = q.z - c.z
  if (Math.abs(u.x * v.x + u.z * v.z) < 0.9 || Math.abs(-dx * u.z + dz * u.x) > 0.7) return false
  const m = dx * u.x + dz * u.z
  const ov = Math.min(a.width / 2, m + b.width / 2) - Math.max(-a.width / 2, m - b.width / 2)
  const oy = Math.min(c.y + a.height / 2, q.y + b.height / 2) - Math.max(c.y - a.height / 2, q.y - b.height / 2)
  return ov > 0.5 * Math.min(a.width, b.width) && oy > 0.5 * Math.min(a.height, b.height)
}

/** Une porte scannée depuis deux pièces, ou percée dans deux murs trop écartés pour être réunis, n'a qu'un seul battant. */
function oneLeafPerDoor(p: Project, pieces: WallPiece[]) {
  const doors = pieces.flatMap((pc) => pc.segs.filter((sg) => sg.kind === 'door').map((sg) => ({ pc, sg, op: sg.op! })))
  const rank = (d: (typeof doors)[number]) => {
    const pr = p.openingProps?.[d.op.id]
    return (pr?.hinge !== undefined || pr?.out !== undefined ? 8 : 0) + (d.pc.ext ? 0 : 4) + (d.op.inside ? 2 : 0) + Math.min(1, (d.sg.s1 - d.sg.s0) / d.op.surf.width)
  }
  const kept: typeof doors = []
  for (const d of [...doors].sort((a, b) => rank(b) - rank(a))) {
    const k = kept.find((x) => x.op.id === d.op.id || samePlace(x.op.surf, d.op.surf))
    if (k) d.sg.dup = k.op.id; else kept.push(d)
  }
}

export function segQuad(pc: WallPiece, s0: number, s1: number, off0 = pc.off0, off1 = pc.off1): P2[] {
  return [at(pc, s0, off0), at(pc, s1, off0), at(pc, s1, off1), at(pc, s0, off1)]
}

export interface Collider { c: P2; u: P2; hw: number; hd: number }

/** Rectangles infranchissables (murs et allèges de fenêtres). */
export function wallColliders(p: Project, keep: (pc: WallPiece) => boolean = () => true): Collider[] {
  const out: Collider[] = []
  for (const pc of wallPieces(p)) if (keep(pc)) for (const sg of pc.segs) {
    if (sg.kind === 'door' || sg.kind === 'opening') continue
    const sm = (sg.s0 + sg.s1) / 2, om = (pc.off0 + pc.off1) / 2
    out.push({ c: at(pc, sm, om), u: pc.u, hw: (sg.s1 - sg.s0) / 2, hd: (pc.off1 - pc.off0) / 2 })
  }
  return out
}

/** Emprise globale du bâti (murs épais compris). */
export function archBounds(p: Project) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
  const add = (q: P2) => { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z) }
  for (const pc of wallPieces(p)) segQuad(pc, pc.s0, pc.s1).forEach(add)
  for (const f of p.furniture ?? []) add(f)
  if (!isFinite(minX)) return { minX: -5, minZ: -5, maxX: 5, maxZ: 5 }
  return { minX, minZ, maxX, maxZ }
}

/** Mur le plus proche d'un point : renvoie la pièce, le mur et l'abscisse. */
export function nearestWall(p: Project, pt: P2, maxDist = 0.6) {
  let best: { f: WallFrame; s: number; d: number } | null = null
  for (const f of wallFrames(p)) {
    const s = Math.max(0, Math.min(f.L, dot(sub(pt, f.a), f.u)))
    const q = { x: f.a.x + f.u.x * s, z: f.a.z + f.u.z * s }
    const d = Math.hypot(q.x - pt.x, q.z - pt.z)
    if (d < maxDist && (!best || d < best.d)) best = { f, s, d }
  }
  return best
}

export interface NicheCut { id: string; s0: number; s1: number; y0: number; y1: number; side: 0 | 1; d: number }

/** Niches qui creusent ce tronçon de mur (côté off0 ou off1). */
export function nichesOnPiece(p: Project, pc: WallPiece): NicheCut[] {
  if (!p.niches?.length) return []
  const frames = wallFrames(p)
  const out: NicheCut[] = []
  for (const n of p.niches) {
    const f = frames.find((x) => x.w.id === n.wallId)
    if (!f) continue
    const P = { x: f.a.x + f.u.x * n.s, z: f.a.z + f.u.z * n.s }
    if (Math.abs(f.u.x * pc.u.x + f.u.z * pc.u.z) < 0.98) continue
    const sp = dot(sub(P, pc.a), pc.u), dp = dot(sub(P, pc.a), pc.n)
    const side = Math.abs(dp - pc.off0) < 0.08 ? 0 : Math.abs(dp - pc.off1) < 0.08 ? 1 : -1
    if (side < 0) continue
    const s0 = Math.max(pc.s0, sp - n.w / 2), s1 = Math.min(pc.s1, sp + n.w / 2)
    if (s1 - s0 < 0.02) continue
    out.push({ id: n.id, s0, s1, y0: n.b, y1: n.b + n.h, side: side as 0 | 1, d: Math.min(n.d, pc.t - 0.02) })
  }
  return out
}

// ---- Cadres des portes et fenêtres ----

/** Place du cadre dans l'épaisseur du mur : axe et demi-épaisseur. Au milieu du mur, ou en retrait de la face côté pièce. */
export function frameIn(p: Project, op: OpeningInfo, pc: WallPiece): { mid: number; half: number; set: boolean } {
  const r = p.openingProps?.[op.id]?.reveal, half = Math.min(0.035, pc.t / 2)
  if (!r) return { mid: (pc.off0 + pc.off1) / 2, half, set: false }
  const mid = op.inside ? pc.off0 + r + half : pc.off1 - r - half
  return { mid: Math.min(pc.off1 - half, Math.max(pc.off0 + half, mid)), half, set: true }
}

/** Plan des gonds : au ras du mur du côté où la porte s'ouvre, ou au cadre quand il est en retrait. */
export function hingeOff(p: Project, op: OpeningInfo, pc: WallPiece, intoInside: boolean): number {
  const f = frameIn(p, op, pc)
  if (f.set || frenchOf(p, op.id)) return intoInside ? f.mid - f.half : f.mid + f.half
  return intoInside ? pc.off0 : pc.off1
}

/** Règle le retrait du cadre (m) et épaissit le mur s'il ne le contient pas. 0 : cadre au milieu du mur. */
export function setReveal(p: Project, opId: string, reveal: number) {
  const all = (p.openingProps ??= {})
  if (reveal <= 0) { if (all[opId]) delete all[opId].reveal; return }
  all[opId] = { ...all[opId], reveal }
  for (const pc of wallPieces(p)) if (pc.segs.some((sg) => sg.op?.id === opId) && pc.t < reveal + 0.07) p.wallThickness = { ...p.wallThickness, [pc.wallId]: Math.round((reveal + 0.07) * 100) / 100 }
}

// ---- Sens d'ouverture des portes ----

export const CIRCULATION = /couloir|dégagement|degagement|entrée|entree|hall|palier|circulation|corridor/i

/** La porte s'ouvre-t-elle du côté de la face intérieure du tronçon (pièce pc.roomIdx) ? */
export function doorIntoInside(p: Project, op: OpeningInfo, pc: WallPiece): boolean {
  const props = p.openingProps?.[op.id]
  if (props?.out !== undefined) return op.inside !== props.out
  // Par défaut, une porte entre une circulation et une pièce s'ouvre dans la pièce.
  if (!pc.ext) {
    const a = p.rooms[pc.roomIdx]
    const mid = at(pc, (op.s0 + op.s1) / 2, pc.off1 + 0.15)
    const b = p.rooms.find((r, k) => { if (k === pc.roomIdx) return false; const pl = roomPoly(r); return !!pl && pointInPoly(mid, pl) })
    if (a && b) {
      const ca = CIRCULATION.test(a.name), cb = CIRCULATION.test(b.name)
      if (ca && !cb) return false
      if (cb && !ca) return true
    }
  }
  return op.inside
}

/** Battants d'une porte ouverts à l'équerre : gond H, bout du battant ouvert E, bout fermé J. Deux pour une porte-fenêtre. */
export function doorLeaves(p: Project, op: OpeningInfo, pc: WallPiece, s0: number, s1: number): { H: P2; E: P2; J: P2; w: number }[] {
  const intoInside = doorIntoInside(p, op, pc), off = hingeOff(p, op, pc, intoInside), dir = intoInside ? -1 : 1
  const leaf = (from: number, to: number) => {
    const H = at(pc, from, off), w = Math.abs(to - from)
    return { H, E: { x: H.x + pc.n.x * dir * w, z: H.z + pc.n.z * dir * w }, J: at(pc, to, off), w }
  }
  if (frenchOf(p, op.id)) { const m = (s0 + s1) / 2; return [leaf(s0, m), leaf(s1, m)] }
  return [p.openingProps?.[op.id]?.hinge === 'end' ? leaf(s1, s0) : leaf(s0, s1)]
}

// ---- Porte-fenêtre à deux vantaux ----

export const FRENCH: French = { panel: 0.85, transom: 0, bars: 1 }
export const frenchOf = (p: Project, id: string): French | null => p.openingProps?.[id]?.french ?? null

export interface Pane { s0: number; s1: number; y0: number; y1: number }
export interface FrenchLeaf { s0: number; s1: number; rails: Pane[]; bars: Pane[]; panels: Pane[]; glass: Pane }
export interface FrenchParts { frame: Pane[]; leaves: [FrenchLeaf, FrenchLeaf]; transom: Pane[] }

/** Dessin d'une porte-fenêtre de largeur w et de hauteur h, vue de face, depuis son angle bas : partagé par la 3D, les coupes et les élévations. */
export function frenchParts(w: number, h: number, f: French): FrenchParts {
  const D = Math.min(0.05, w * 0.05), M = Math.min(0.08, w * 0.07), low = Math.min(0.1, h * 0.06), mid = w / 2
  const tr = f.transom > 0 ? Math.max(0, Math.min(f.transom, h - 1.2)) : 0, open = tr > 0.15, top = open ? h - tr : h - D
  const box = (s0: number, s1: number, y0: number, y1: number): Pane => ({ s0, s1, y0, y1 })
  const frame = [box(0, D, 0, h), box(w - D, w, 0, h), box(D, w - D, h - D, h)]
  const transom: Pane[] = []
  if (open) {
    frame.push(box(D, w - D, top, top + D), box(mid - D / 2, mid + D / 2, top + D, h - D))
    transom.push(box(D, mid - D / 2, top + D, h - D), box(mid + D / 2, w - D, top + D, h - D))
  }
  const leaf = (s0: number, s1: number): FrenchLeaf => {
    const a = s0 + M, b = s1 - M, gt = top - M, gb = Math.min(Math.max(low, f.panel), Math.max(low, gt - 0.3))
    const glass = box(a, b, gb, gt), rails = [box(s0, a, 0.01, top), box(b, s1, 0.01, top), box(a, b, gt, top)], panels: Pane[] = []
    if (gb - low < 0.25) rails.push(box(a, b, 0.01, gb))
    else {
      // deux panneaux moulurés sous le vitrage, un seul quand le soubassement est bas
      const pt = gb - M, cut = pt - low > 0.45 ? low + (pt - low) * 0.68 : pt
      rails.push(box(a, b, 0.01, low), box(a, b, pt, gb))
      panels.push(box(a, b, low, cut))
      if (cut < pt) { rails.push(box(a, b, cut, cut + M)); panels.push(box(a, b, cut + M, pt)) }
    }
    const n = Math.max(0, Math.min(6, Math.round(f.bars)))
    const bars = Array.from({ length: n }, (_, i) => { const y = gb + ((gt - gb) * (i + 1)) / (n + 1); return box(a, b, y - 0.0125, y + 0.0125) })
    return { s0, s1, rails, bars, panels, glass }
  }
  return { frame, leaves: [leaf(D, mid), leaf(mid, w - D)], transom }
}

/** Claustra (baie libre garnie de poteaux bois) : nombre de poteaux et hauteur du muret, ou null. */
export function claustraOf(p: Project, id: string): { posts: number; base: number } | null {
  const pr = p.openingProps?.[id]
  return pr?.posts ? { posts: Math.max(1, Math.round(pr.posts)), base: Math.max(0, pr.base ?? 0) } : null
}

/** Position (abscisse sur le mur) et largeur des poteaux d'une claustra, répartis avec des vides égaux. */
export function claustraPosts(s0: number, s1: number, n: number): { s: number; w: number }[] {
  const w = Math.min(0.14, ((s1 - s0) / n) * 0.6)
  const gap = (s1 - s0 - n * w) / (n + 1)
  return Array.from({ length: n }, (_, i) => ({ s: s0 + gap * (i + 1) + w * i + w / 2, w }))
}

/** Meubles posés dans le débattement d'une porte ou d'une baie (des deux côtés du mur). */
export function doorBlockers(p: Project): { furn: string; op: string }[] {
  const out: { furn: string; op: string }[] = []
  const furn = (p.furniture ?? []).filter((f) => (f.y ?? 0) < 1 && f.type !== 'rug' && f.type !== 'mezzanine')
  for (const pc of wallPieces(p)) for (const sg of pc.segs) {
    if (sg.kind !== 'door' && sg.kind !== 'opening') continue
    if (sg.op && claustraOf(p, sg.op.id)) continue
    const w = sg.kind === 'opening' ? 0.5 : Math.min(0.9, (sg.s1 - sg.s0) / (sg.op && frenchOf(p, sg.op.id) ? 2 : 1))
    for (const f of furn) {
      const th = (f.rot * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th)
      const inF = (q: P2) => {
        const dx = q.x - f.x, dz = q.z - f.z
        return Math.abs(dx * c + dz * s) < f.w / 2 && Math.abs(-dx * s + dz * c) < f.d / 2
      }
      let hit = false
      for (let i = 0; i <= 6 && !hit; i++) for (let j = 0; j <= 6 && !hit; j++) {
        const sAlong = sg.s0 + 0.05 + ((sg.s1 - sg.s0 - 0.1) * i) / 6
        for (const off of [pc.off0 - 0.02 - (w * j) / 6, pc.off1 + 0.02 + (w * j) / 6]) if (inF(at(pc, sAlong, off))) { hit = true; break }
      }
      if (hit) out.push({ furn: f.id, op: sg.op!.id })
    }
  }
  return out
}
