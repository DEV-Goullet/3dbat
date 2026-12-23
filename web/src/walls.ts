// Déplacer, allonger ou faire pivoter un mur (sans affichage). Le format des projets ne change pas :
// chaque pièce garde ses murs, et tout ce qui touche le mur suit (l'autre face de la cloison,
// les murs voisins, le sol, les ouvertures, les niches, les appareillages).
import type { Furniture, Project, Room, Surface } from './types'
import { dist, endpoints, makeSurface, type P2 } from './geometry'
import { roomPoly, wallFrames, type WallFrame } from './arch'
import { wallTwins } from './wallinfo'
import { copiesOf, cutEnd } from './build'
import { furnCorners } from './furniture'

/** m : déplacement, r0 et r1 : pivoter en tirant ce bout, e0 et e1 : allonger, h : hauteur */
export type WallHandle = 'm' | 'r0' | 'r1' | 'e0' | 'e1' | 'h'
/** w : longueur, h : hauteur, a : travers en degrés, i et o : distance au mur d'en face de chaque côté */
export type WallDim = 'w' | 'h' | 'a' | 'i' | 'o'

/** Mouvement du mur depuis son état de départ. */
export interface WallPose {
  /** déplacement perpendiculaire (m) */
  d: number
  /** rotation vue du dessus (radians) autour du point d'abscisse `pivot` */
  ang: number
  pivot: number
  /** allongement de chaque bout (m) */
  e0: number
  e1: number
  /** variation de hauteur (m) */
  h: number
}
export const STILL: WallPose = { d: 0, ang: 0, pivot: 0, e0: 0, e1: 0, h: 0 }

const KEPT = ['niches', 'equipments', 'networks', 'furniture', 'openingProps', 'wallThickness', 'wallInfo'] as const
type Snap = Pick<Project, 'rooms' | (typeof KEPT)[number]>
interface Join { room: number; wall: string; end: 0 | 1; at: P2; u: P2 }
interface Face { f: WallFrame; ends: [Join[], Join[]] }

export interface WallTarget {
  id: string
  roomName: string
  f: WallFrame
  /** le mur et l'autre face de la cloison, d'un bout à l'autre */
  faces: Face[]
  base: Snap
  /** murs redessinés pendant le geste */
  walls: string[]
  /** écart avec l'orientation du logement (radians) */
  skew: number
  /** distance au mur d'en face, côté pièce et de l'autre côté */
  gap: { i: number | null; o: number | null }
  /** positions remarquables : déplacement qui aligne le mur sur un autre */
  aligns: { d: number; label: string }[]
  /** ce mur seul : les murs voisins gardent leur place et rien n'est ajouté pour refermer la pièce */
  alone: boolean
  /** plusieurs murs avancent ensemble */
  many?: boolean
  /** identifiants stables des retours de mur créés par un décalage */
  rid: string
}
export interface WallEdit { pose: WallPose; label: string | null; limit: string | null }

export const JOIN = 0.2
/** Choix de l'utilisateur, commun au plan et à la 3D : corriger le mur seul, ou avec ses voisins. */
export const wallMode = { alone: true }
const MIN_LEN = 0.1
export const dot = (a: P2, b: P2) => a.x * b.x + a.z * b.z
export const sub = (a: P2, b: P2): P2 => ({ x: a.x - b.x, z: a.z - b.z })
export const add = (a: P2, u: P2, k: number): P2 => ({ x: a.x + u.x * k, z: a.z + u.z * k })
export const cross = (a: P2, b: P2) => a.x * b.z - a.z * b.x
const turn = (v: P2, a: number): P2 => ({ x: v.x * Math.cos(a) - v.z * Math.sin(a), z: v.x * Math.sin(a) + v.z * Math.cos(a) })
const cm = (v: number) => Math.round(v * 100) / 100
const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
const wrap = (a: number, m: number) => a - m * Math.round(a / m)

/** Orientation du logement (radians, modulo un quart de tour) : celle que partage la plus grande longueur de murs. */
export function mainAxis(frames: WallFrame[], skip: Set<string> = new Set()): number | null {
  const q = Math.PI / 2, list = frames.filter((f) => !skip.has(f.w.id)).map((f) => ({ a: Math.atan2(f.u.z, f.u.x), L: f.L }))
  let best: number | null = null, bs = 0
  for (const x of list) {
    let L = 0, s = 0
    for (const y of list) { const e = wrap(y.a - x.a, q); if (Math.abs(e) < 0.035) { L += y.L; s += e * y.L } }
    if (L > bs + 1e-6) { bs = L; best = x.a + s / L }
  }
  return best
}

const opsOf = (r: Room) => [...r.doors, ...r.windows, ...r.openings]
/** Ouvertures percées dans cette face, avec leur abscisse. */
export function opsOn(r: Room, f: WallFrame): { o: Surface; s: number }[] {
  return opsOf(r).flatMap((o) => {
    const x = o.transform[12] - f.a.x, z = o.transform[14] - f.a.z, s = x * f.u.x + z * f.u.z
    const l = Math.hypot(o.transform[0], o.transform[2]) || 1
    if (Math.abs(o.transform[0] * f.u.x + o.transform[2] * f.u.z) / l < 0.96 || Math.abs(x * f.n.x + z * f.n.z) > 0.25 || s < -0.05 || s > f.L + 0.05) return []
    return [{ o, s }]
  })
}

/** État du projet avant un geste, et retour à cet état. */
export const takeBase = (p: Project): Snap => clone({ rooms: p.rooms, ...Object.fromEntries(KEPT.map((k) => [k, p[k]])) }) as Snap
export function putBase(p: Project, base: Snap) {
  const b = clone(base)
  p.rooms = b.rooms
  for (const k of KEPT) if (b[k] === undefined) delete p[k]; else (p as unknown as Record<string, unknown>)[k] = b[k]
}

/** mates : murs déplacés en même temps. faces : ceux qui avancent avec celui-ci ; near : tout le groupe, dont les coins restent fermés. */
export function wallTarget(p: Project, id: string, alone = false, mates?: { faces: string[]; near: Set<string> }): WallTarget | null {
  const frames = wallFrames(p), f = frames.find((x) => x.w.id === id)
  if (!f) return null
  const group = new Set([id, ...(mates?.faces ?? [])]), todo = [...group]
  while (todo.length) {
    const k = todo.pop()!
    for (const t of [...wallTwins(p, k), ...copiesOf(p, k)]) if (!group.has(t)) { group.add(t); todo.push(t) }
  }
  const faces = frames.filter((x) => group.has(x.w.id)).map((g): Face => {
    const near = (pt: P2) => {
      const l = frames.filter((k) => k.i === g.i && !group.has(k.w.id) && !!k.w.free === !!g.w.free && !(g.w.free && Math.abs(cross(k.u, g.u)) < 0.34)).flatMap((k): (Join & { e: number })[] => {
        const da = dist(k.a, pt), db = dist(k.b, pt), e = Math.min(da, db)
        return e < (alone && !mates?.near.has(k.w.id) ? 0.03 : JOIN) ? [{ room: k.i, wall: k.w.id, end: da <= db ? 0 : 1, at: da <= db ? k.a : k.b, u: k.u, e }] : []
      }).sort((a, b) => a.e - b.e)
      // un vrai coin l'emporte sur un mur qui passe seulement à côté
      return l.length && l[0].e < 0.02 ? l.filter((j) => j.e < 0.02) : l
    }
    return { f: g, ends: [near(g.a), near(g.b)] }
  })
  faces.sort((x, y) => Number(y.f.w.id === id) - Number(x.f.w.id === id))
  const axis = mainAxis(frames, group)
  const skew = axis === null ? 0 : wrap(axis - Math.atan2(f.u.z, f.u.x), Math.PI / 2)

  // mur d'en face, mesuré depuis le milieu ; côté extérieur, depuis l'autre face de la cloison
  const mid = add(f.a, f.u, f.L / 2)
  const facing = (from: P2, dir: P2, room: number | null) => {
    let best: number | null = null
    for (const k of frames) {
      if (group.has(k.w.id) || (room !== null && k.i !== room) || Math.abs(dot(k.u, f.u)) < 0.9) continue
      const den = cross(dir, k.u), t = cross(sub(k.a, from), k.u) / den, s = cross(sub(k.a, from), dir) / den
      if (t > 0.05 && s > -0.05 && s < k.L + 0.05 && (best === null || t < best)) best = t
    }
    return best
  }
  const other = faces.find((x) => dot(x.f.n, f.n) < -0.9 && dot(sub(mid, x.f.a), x.f.u) > 0 && dot(sub(mid, x.f.a), x.f.u) < x.f.L)
  const gap = {
    i: facing(mid, { x: -f.n.x, z: -f.n.z }, f.i),
    o: other ? facing(add(mid, f.n, dot(sub(other.f.a, mid), f.n)), f.n, other.f.i) : null,
  }
  const aligns: WallTarget['aligns'] = []
  for (const k of frames) {
    if (group.has(k.w.id) || Math.abs(dot(k.u, f.u)) < 0.9995 || dot(k.n, f.n) < 0) continue
    aligns.push({ d: dot(sub(k.a, f.a), f.n), label: `Aligné sur un mur (${p.rooms[k.i].name})` })
  }
  const rooms = new Set(faces.map((x) => x.f.i))
  return {
    id, roomName: p.rooms[f.i].name, f, faces, skew: Math.abs(skew) < 1e-4 ? 0 : skew, gap, aligns, alone, rid: crypto.randomUUID(), many: !!mates,
    base: takeBase(p),
    walls: frames.filter((k) => rooms.has(k.i)).map((k) => k.w.id),
  }
}

/** Pose un mur entre deux points en gardant sa hauteur et son sens. */
export function setWall(w: Surface, a: P2, b: P2) {
  const [oa, ob] = endpoints(w), L = dist(a, b)
  const ang = Math.atan2(b.z - a.z, b.x - a.x) - Math.atan2(ob.z - oa.z, ob.x - oa.x)
  spin(w, ang)
  w.transform[12] = (a.x + b.x) / 2; w.transform[14] = (a.z + b.z) / 2
  w.width = L
}
function spin(w: Surface, ang: number) {
  if (Math.abs(ang) < 1e-12) return
  for (const c of [0, 8]) { const v = turn({ x: w.transform[c], z: w.transform[c + 2] }, ang); w.transform[c] = v.x; w.transform[c + 2] = v.z }
}

/** Remet le projet dans l'état de départ du geste. */
export const resetWall = (p: Project, t: WallTarget) => putBase(p, t.base)

/** Écrit le mouvement dans le projet ; renvoie ce qui l'empêche (le projet est alors à l'état de départ). */
export function applyWall(p: Project, t: WallTarget, pose: WallPose): string | null {
  resetWall(p, t)
  const why = write(p, t, pose)
  if (why) resetWall(p, t)
  return why
}

/** Coin déplacé. keep : le sol garde aussi l'ancien sommet. r : portée. */
interface Corner { old: P2; now: P2; face?: P2; keep?: P2; r?: number }

function write(p: Project, t: WallTarget, pose: WallPose): string | null {
  const P = add(t.f.a, t.f.u, pose.pivot), N = t.f.n
  // mouvement d'ensemble : rotation autour du pivot, puis glissement
  const T = (q: P2): P2 => add(add(P, turn(sub(q, P), pose.ang), 1), N, pose.d)
  const moved = new Map<string, { room: number; a: P2; b: P2; old: WallFrame }>()
  const frames = wallFrames(p), frameOf = (id: string) => frames.find((x) => x.w.id === id)!
  const corners = new Map<number, Corner[]>()
  const corner = (room: number, c: Corner) => { const l = corners.get(room); if (l) l.push(c); else corners.set(room, [c]) }
  const links: { room: number; after: string; a: P2; b: P2; h: number; y: number; id: string }[] = []

  for (const fc of t.faces) {
    const g = frameOf(fc.f.w.id), u = turn(g.u, pose.ang), same = dot(g.u, t.f.u) > 0
    const ends = [T(g.a), T(g.b)] as [P2, P2]
    for (const e of [0, 1] as const) {
      const old = e ? g.b : g.a, far = e ? g.a : g.b, joins = fc.ends[e]
      // l'allongement ne concerne que les faces qui finissent au même endroit
      const k = same === (e === 0) ? 0 : 1, ext = k ? pose.e1 : pose.e0
      const tip = k ? t.f.b : t.f.a
      let turning = joins.filter((j) => Math.abs(cross(j.u, u)) > 0.34)
      // une face déjà fermée par un coin de sa pièce y reste
      if (ext && !turning.length && Math.abs(dot(sub(old, tip), t.f.u)) < 0.35) ends[e] = add(ends[e], u, e ? ext : -ext)
      if (turning.length) {
        // le coin glisse le long du mur voisin, qui garde sa direction
        const j = turning[0], den = cross(u, j.u), s = cross(sub(j.at, ends[e]), j.u) / den
        const hit = add(ends[e], u, s)
        if (dist(hit, ends[e]) <= 1 + Math.abs(pose.d)) ends[e] = hit
        else if (t.alone) turning = []
        else return 'Bloqué : le mur ne rejoindrait plus son voisin'
      }
      for (const j of joins) {
        const k2 = frameOf(j.wall)
        if (turning.includes(j)) {
          const m = moved.get(j.wall) ?? { room: j.room, a: k2.a, b: k2.b, old: k2 }
          const at = add(j.at, j.u, dot(sub(ends[e], j.at), j.u))
          if (j.end) m.b = at; else m.a = at
          moved.set(j.wall, m)
          if (!g.w.free) corner(j.room, { old: j.at, now: at })
        } else if (!turning.length && dist(ends[e], j.at) <= 0.03) {
          // écart infime : le voisin rejoint le coin
          const m = moved.get(j.wall) ?? { room: j.room, a: k2.a, b: k2.b, old: k2 }
          if (j.end) m.b = ends[e]; else m.a = ends[e]
          moved.set(j.wall, m)
          corner(j.room, { old: j.at, now: ends[e] })
        } else if (!turning.length) {
          // voisin dans le prolongement : il reste en place, un retour de mur ferme le décalage
          if (!t.alone) links.push({ room: g.i, after: e ? g.w.id : j.wall, a: e ? ends[e] : j.at, b: e ? j.at : ends[e], h: g.h, y: g.w.transform[13] - g.h / 2, id: `${t.rid}-${links.length}` })
          corner(g.i, { old, now: ends[e], face: far, keep: j.at })
        }
      }
      // bout libre : le sol fait un décrochement au lieu de se mettre de travers
      const mate = t.many && t.faces.some((x) => x !== fc && x.f.i === g.i && [x.f.a, x.f.b].some((q) => dist(q, old) < 0.03))
      if (!g.w.free) corner(g.i, t.alone && !joins.length && !mate ? { old, now: ends[e], face: far, keep: old, r: 0.05 } : { old, now: ends[e] })
    }
    if (dot(sub(ends[1], ends[0]), u) < MIN_LEN) return 'Bloqué : le mur serait trop court'
    moved.set(g.w.id, { room: g.i, a: ends[0], b: ends[1], old: g })
  }

  const faceIds = new Set(t.faces.map((x) => x.f.w.id))
  // les voisins ne doivent ni se retourner, ni perdre une ouverture
  for (const [id, m] of moved) {
    const isFace = faceIds.has(id), dir = isFace ? turn(m.old.u, pose.ang) : m.old.u
    const L = dot(sub(m.b, m.a), dir)
    // mur seul : un voisin qui ne peut pas suivre reste comme il est
    if (t.alone && !isFace && (L < Math.min(MIN_LEN, m.old.L * 0.9) || opsOn(p.rooms[m.room], m.old).some(({ o }) => { const s = dot(sub({ x: o.transform[12], z: o.transform[14] }, m.a), dir); return s < o.width / 2 - 0.001 || s + o.width / 2 > L + 0.001 }))) { moved.delete(id); continue }
    if (L < Math.min(MIN_LEN, m.old.L * 0.9)) return 'Bloqué : un mur voisin serait trop court'
    for (const { o } of opsOn(p.rooms[m.room], m.old)) {
      const c0 = { x: o.transform[12], z: o.transform[14] }, c = isFace ? T(c0) : c0
      const s = dot(sub(c, m.a), dir), s0 = dot(sub(c0, m.old.a), m.old.u)
      const over = Math.max(o.width / 2 - s, s + o.width / 2 - L), was = Math.max(o.width / 2 - s0, s0 + o.width / 2 - m.old.L)
      if (over > Math.max(0.001, was + (isFace ? 0.03 : 0.001))) return `Bloqué par ${o.category === 'door' ? 'une porte' : o.category === 'window' ? 'une fenêtre' : p.openingProps?.[o.id]?.posts ? 'une claustra' : 'une baie'} (${Math.round(o.width * 100)} cm)`
    }
  }

  // ---- écriture ----
  const niches = (p.niches ?? []).filter((n) => moved.has(n.wallId)).map((n) => { const m = moved.get(n.wallId)!, q = add(m.old.a, m.old.u, n.s); return { n, m, q: faceIds.has(n.wallId) ? T(q) : q } })
  for (const fc of t.faces) for (const { o } of opsOn(p.rooms[fc.f.i], fc.f)) {
    const c = T({ x: o.transform[12], z: o.transform[14] })
    spin(o, pose.ang); o.transform[12] = c.x; o.transform[14] = c.z
  }
  for (const m of moved.values()) setWall(m.old.w, m.a, m.b)
  for (const { n, m, q } of niches) n.s = dot(sub(q, m.a), { x: (m.b.x - m.a.x) / dist(m.a, m.b), z: (m.b.z - m.a.z) / dist(m.a, m.b) })
  for (const l of links) {
    const r = p.rooms[l.room], w = { ...makeSurface('wall', l.a, l.b, l.h, l.y), id: l.id }
    r.walls.splice(r.walls.findIndex((x) => x.id === l.after) + 1, 0, w)
  }
  if (pose.h) for (const fc of t.faces) { const w = p.rooms[fc.f.i].walls.find((x) => x.id === fc.f.w.id)!; w.height += pose.h; w.transform[13] += pose.h / 2 }

  // les cloisons libres qui touchent un mur déplacé s'allongent ou se raccourcissent avec lui
  for (const m of moved.values()) if (!m.old.w.free) for (const k of frames) {
    if (!k.w.free || k.i !== m.room || faceIds.has(k.w.id)) continue
    const nu = { x: (m.b.x - m.a.x) / dist(m.a, m.b), z: (m.b.z - m.a.z) / dist(m.a, m.b) }, den = cross(k.u, nu)
    if (Math.abs(den) < 0.34) continue
    const [a, b] = endpoints(k.w), hits = [a, b].map((q) => { const s = dot(sub(q, m.old.a), m.old.u); return Math.abs(dot(sub(q, m.old.a), m.old.n)) < 0.03 && s > -0.03 && s < m.old.L + 0.03 })
    if (hits[0] === hits[1]) continue
    const q = hits[0] ? a : b, now = add(q, k.u, cross(sub(m.a, q), nu) / den), A = hits[0] ? now : a, B = hits[0] ? b : now
    if (dot(sub(B, A), k.u) > MIN_LEN) setWall(k.w, A, B)
  }

  // sols : chaque sommet suit le coin de mur le plus proche
  for (const [ri, cs] of corners) for (const fl of p.rooms[ri].floors) {
    if (!fl.polygon) continue
    const out: number[][] = [], poly = fl.polygon
    const fixed = frames.filter((k) => k.i === ri).flatMap((k) => [k.a, k.b]).filter((q) => !cs.some((c) => dist(c.old, q) < 0.02))
    poly.forEach((v, i) => {
      const q = { x: v[0], z: v[2] }
      const near = cs.filter((c) => dist(c.old, q) < (c.r ?? 0.35)).sort((a, b) => dist(a.old, q) - dist(b.old, q) || Number(!!b.face) - Number(!!a.face))[0]
      const put = (r: P2) => out.push([r.x, v[1], r.z])
      if (near && fixed.some((k) => dist(k, q) < dist(near.old, q) - 1e-6)) out.push(v)
      else if (near?.face && near.keep) {
        const nx = poly[(i + 1) % poly.length], pv = poly[(i + poly.length - 1) % poly.length], d = sub(near.face, near.old), L = Math.hypot(d.x, d.z) || 1
        const side = (w: number[]) => { const e = { x: w[0] - v[0], z: w[2] - v[2] }; return dot(e, d) / L / (Math.hypot(e.x, e.z) || 1) }
        if (side(nx) > side(pv)) { put(near.keep); put(near.now) } else { put(near.now); put(near.keep) }
      } else if (near) put({ x: v[0] + near.now.x - near.old.x, z: v[2] + near.now.z - near.old.z })
      else {
        const fc = t.faces.find((x) => { const s = dot(sub(q, x.f.a), x.f.u); return x.f.i === ri && s > 0 && s < x.f.L && Math.abs(dot(sub(q, x.f.a), x.f.n)) < 0.15 })
        if (fc) put(T(q)); else out.push(v)
      }
    })
    fl.polygon = out
  }

  // meubles adossés au mur : ils avancent, reculent et tournent avec lui
  if (pose.d || pose.ang) for (const m of p.furniture ?? []) if (backed(t, m)) {
    const q = T(m)
    m.x = q.x; m.z = q.z; m.rot += (pose.ang * 180) / Math.PI
  }

  // appareillages et tracés posés sur le mur
  const onWall = (q: P2) => t.faces.some(({ f }) => { const s = dot(sub(q, f.a), f.u); return s > -0.02 && s < f.L + 0.02 && Math.abs(dot(sub(q, f.a), f.n)) < 0.12 })
  const eqs = new Map<string, P2>()
  for (const e of p.equipments ?? []) if (e.type !== 'light_ceiling' && onWall(e)) { const q = T(e); e.x = q.x; e.z = q.z; eqs.set(e.id, q) }
  for (const n of p.networks ?? []) for (const pt of n.points) {
    const q = pt.eq ? eqs.get(pt.eq) : onWall(pt) ? T(pt) : undefined
    if (q) { pt.x = q.x; pt.z = q.z }
  }
  return null
}

/** Le meuble a un côté contre une face de ce mur. */
export function backed(t: WallTarget, m: Furniture): boolean {
  if (m.type === 'rug' || m.type === 'mezzanine' || m.type === 'stairs') return false
  return t.faces.some(({ f }) => {
    const s = dot(sub(m, f.a), f.u)
    return s > 0 && s < f.L && furnCorners(m).filter((q) => { const d = -dot(sub(q, f.a), f.n); return d > -0.1 && d < 0.15 }).length > 1
  })
}

/** Mouvement demandé, ou le plus grand possible dans cette direction. */
export function tryWall(p: Project, t: WallTarget, pose: WallPose, label: string | null = null): WallEdit {
  let limit = applyWall(p, t, pose)
  if (!limit) return { pose, label, limit: null }
  let lo = 0, hi = 1
  const part = (k: number): WallPose => ({ ...pose, d: pose.d * k, ang: pose.ang * k, e0: pose.e0 * k, e1: pose.e1 * k, h: pose.h * k })
  for (let i = 0; i < 9; i++) { const k = (lo + hi) / 2, w = applyWall(p, t, part(k)); if (w) { hi = k; limit = w } else lo = k }
  applyWall(p, t, part(lo))
  return { pose: part(lo), label: null, limit }
}

/** Mur voisin perpendiculaire qui ferme ce bout : allonger le mur revient à le déplacer. */
function closing(t: WallTarget, e: 0 | 1) { return t.faces[0].ends[e].find((j) => Math.abs(cross(j.u, t.f.u)) > 0.34) }

/**
 * Tire une poignée. v : déplacement (m) le long de l'axe de la poignée, ou angle (radians) pour pivoter.
 * Sans accrochage, le pas est de 1 cm ou d'un demi-degré.
 */
export function dragWall(p: Project, t: WallTarget, h: WallHandle, v: number, tol: number): WallEdit {
  if (h === 'm') {
    const al = t.aligns.filter((x) => Math.abs(x.d - v) < tol).sort((a, b) => Math.abs(a.d - v) - Math.abs(b.d - v))[0]
    return tryWall(p, t, { ...STILL, d: al ? al.d : cm(v) }, al && Math.abs(al.d) > 1e-3 ? al.label : null)
  }
  if (h === 'r0' || h === 'r1') {
    const step = Math.PI / 4, k = v - t.skew, near = wrap(k, step), square = Math.abs(near) < 0.04
    const ang = square ? v - near : (Math.round((v * 180) / Math.PI * 2) / 2 / 180) * Math.PI
    return tryWall(p, t, { ...STILL, ang, pivot: h === 'r0' ? t.f.L : 0 }, square ? (Math.abs(wrap(ang - t.skew, Math.PI / 2)) < 1e-6 ? 'D’équerre' : 'À 45°') : null)
  }
  if (h === 'h') return tryWall(p, t, { ...STILL, h: Math.max(0.3, Math.min(8, cm(t.f.h + v))) - t.f.h })
  const e = h === 'e0' ? 0 : 1
  // un bout libre s'accroche au mur qu'il rencontre
  resetWall(p, t)
  const hit = closing(t, e) ? undefined : reaches(p, t, e).filter((x) => Math.abs(x.d - v) < Math.max(tol, 0.04)).sort((a, b) => Math.abs(a.d - v) - Math.abs(b.d - v))[0]
  if (hit && tol) return { ...lengthen(p, t, e, hit.d), label: `Raccordé (${hit.name})` }
  return lengthen(p, t, e, cm(t.f.L + v) - t.f.L)
}

export interface Reach { /** allongement nécessaire (m) */ d: number; name: string; /** mur à prolonger aussi jusqu'à l'angle */ also?: { id: string; end: 0 | 1; d: number } }
/** Murs que ce bout rencontre en s'allongeant tout droit, du plus proche au plus loin. */
export function reaches(p: Project, t: WallTarget, e: 0 | 1): Reach[] {
  const tip = e ? t.f.b : t.f.a, dir = e ? t.f.u : { x: -t.f.u.x, z: -t.f.u.z }, ids = new Set(t.faces.map((x) => x.f.w.id)), out: Reach[] = []
  const frames = wallFrames(p).filter((k) => !ids.has(k.w.id))
  for (const k of frames) {
    const den = cross(dir, k.u)
    if (Math.abs(den) < 0.34) continue
    const d = cross(sub(k.a, tip), k.u) / den, s = cross(sub(k.a, tip), dir) / den
    if (d < -t.f.L + MIN_LEN) continue
    const name = p.rooms[k.i].name
    if (s > -0.02 && s < k.L + 0.02) { out.push({ d, name }); continue }
    // les deux murs se rejoindraient dans l'angle : possible si l'autre a aussi un bout libre
    const end = s < 0 ? 0 : 1, gap = s < 0 ? -s : s - k.L, q = end ? k.b : k.a
    if (gap > 1.5 || frames.some((m) => m !== k && touches(m, q))) continue
    out.push({ d, name, also: { id: k.w.id, end, d: gap } })
  }
  return out.sort((a, b) => a.d - b.d)
}
/** Ce mur passe-t-il par ce point ? */
export function touches(k: WallFrame, q: P2, tol = 0.03) {
  const s = dot(sub(q, k.a), k.u)
  return s > -tol && s < k.L + tol && Math.abs(dot(sub(q, k.a), k.n)) < tol
}
/** Le premier mur que ce bout peut rejoindre ; null s'il touche déjà quelque chose. */
export function nextReach(p: Project, t: WallTarget, e: 0 | 1): Reach | null {
  if (t.faces[0].ends[e].length) return null
  const tip = e ? t.f.b : t.f.a
  if (wallFrames(p).some((k) => !t.faces.some((x) => x.f.w.id === k.w.id) && touches(k, tip))) return null
  const r = reaches(p, t, e).find((x) => x.d > 0.005 && x.d < 8 && !(x.also && Math.max(x.d, x.also.d) > 0.8 && !t.f.w.free))
  // un autre mur dans le même alignement avant l'arrivée : c'est un passage, on ne le ferme pas
  const dir = e ? t.f.u : { x: -t.f.u.x, z: -t.f.u.z }, ids = new Set(t.faces.map((x) => x.f.w.id))
  const pass = r && wallFrames(p).some((k) => !ids.has(k.w.id) && !k.w.free && Math.abs(dot(k.u, dir)) > 0.98 && [k.a, k.b].some((q) => { const s = dot(sub(q, tip), dir); return s > 0.3 && s < r.d - 0.05 && Math.abs(dot(sub(q, tip), t.f.n)) < 0.25 }))
  return r && !pass ? r : null
}
/** Étire ce bout jusqu'au mur qu'il vise (et l'autre mur jusqu'à l'angle s'il le faut). */
export function connect(p: Project, t: WallTarget, e: 0 | 1): WallEdit {
  const r = nextReach(p, t, e)
  if (!r) return { pose: STILL, label: null, limit: 'Ce bout touche déjà un mur' }
  const got = lengthen(p, t, e, r.d)
  if (got.limit || !r.also) return got
  const o = wallTarget(p, r.also.id, t.alone)
  if (o) lengthen(p, o, r.also.end, r.also.d)
  return got
}

/** Allonge un bout de dL mètres. Un bout fermé par un mur emmène ce mur. */
export function lengthen(p: Project, t: WallTarget, e: 0 | 1, dL: number): WallEdit {
  if (t.alone) return dL < 0 ? shorten(p, t, e, -dL) : grow(p, t, e, dL)
  const j = closing(t, e)
  if (!j) return tryWall(p, t, { ...STILL, [e ? 'e1' : 'e0']: dL })
  resetWall(p, t)
  const o = wallTarget(p, j.wall)!
  o.rid = t.rid
  const r = tryWall(p, o, { ...STILL, d: dL * dot(t.f.u, o.f.n) * (e ? 1 : -1) })
  return { ...r, pose: r.pose }
}

/** Raccourcit ce mur seul, des deux côtés de la cloison : ses voisins et le contour des pièces restent en place. */
function shorten(p: Project, t: WallTarget, e: 0 | 1, d: number): WallEdit {
  resetWall(p, t)
  const r = cutEnd(p, t.id, e, Math.min(d, t.f.L - MIN_LEN))
  return { pose: { ...STILL, [e ? 'e1' : 'e0']: -r.d }, label: r.eqs ? `${r.eqs} appareillage${r.eqs > 1 ? 's' : ''} retiré${r.eqs > 1 ? 's' : ''}` : null, limit: r.limit ?? (d > t.f.L - MIN_LEN + 1e-6 ? 'Bloqué : le mur serait trop court' : null) }
}
/** Allonge ce mur seul, au-delà du coin s'il en touche un. */
function grow(p: Project, t: WallTarget, e: 0 | 1, d: number): WallEdit {
  resetWall(p, t)
  const tip = e ? t.f.b : t.f.a, closed = !!closing(t, e), frames = wallFrames(p)
  if (d) for (const x of t.faces) {
    const same = dot(x.f.u, t.f.u) > 0, k = same ? e : ((1 - e) as 0 | 1), g = frames.find((q) => q.w.id === x.f.w.id)!
    if (Math.abs(dot(sub(k ? g.b : g.a, tip), t.f.u)) > 0.35 || (!closed && x.ends[k].some((j) => Math.abs(cross(j.u, g.u)) > 0.34))) continue
    setWall(g.w, k ? g.a : add(g.a, g.u, -d), k ? add(g.b, g.u, d) : g.b)
    if (!k) for (const n of p.niches ?? []) if (n.wallId === g.w.id) n.s += d
  }
  return { pose: { ...STILL, [e ? 'e1' : 'e0']: d }, label: closed && d ? 'Dépasse le coin' : null, limit: null }
}

/** Autres murs que le geste a déplacés (pas ceux qui changent seulement de longueur). */
export function carried(p: Project, t: WallTarget): WallFrame[] {
  const was = new Map(t.base.rooms.flatMap((r) => r.walls.map((w) => [w.id, w])))
  const own = new Set([t.id, ...wallTwins(p, t.id), ...copiesOf(p, t.id)])
  return wallFrames(p).filter((k) => {
    const w = was.get(k.w.id)
    if (own.has(k.w.id)) return false
    return !w || endpoints(w).some((q) => Math.abs(dot(sub(q, k.a), k.n)) > 0.005)
  })
}
/** Ce que le geste emporte, en clair : murs déplacés (une cloison compte une fois) et meubles adossés. */
export function carriedText(p: Project, t: WallTarget): string | null {
  const l = carried(p, t), n = l.filter((k, i) => !l.slice(0, i).some((o) => { const d = Math.abs(dot(sub(k.a, o.a), o.n)), m = dot(sub(add(k.a, k.u, k.L / 2), o.a), o.u); return Math.abs(cross(k.u, o.u)) < 0.05 && d < 0.6 && m > 0 && m < o.L })).length
  const old = new Map((t.base.furniture ?? []).map((m) => [m.id, m])), f = (p.furniture ?? []).filter((m) => { const o = old.get(m.id); return o && Math.hypot(o.x - m.x, o.z - m.z) > 0.005 }).length
  const s = [n ? `${n} autre${n > 1 ? 's' : ''} mur${n > 1 ? 's' : ''}` : '', f ? `${f} meuble${f > 1 ? 's' : ''}` : ''].filter(Boolean).join(' et ')
  return s ? `${s} avec lui` : null
}

/** Remet le mur dans l'orientation du logement, en gardant le bout ou le milieu qui tombe le mieux. */
export function straighten(p: Project, t: WallTarget): WallEdit {
  const { f, skew } = t
  if (!skew) return { pose: STILL, label: null, limit: null }
  const n = turn(f.n, skew), frames = wallFrames(p).filter((k) => !t.faces.some((x) => x.f.w.id === k.w.id))
  let best = f.L / 2, bd = 0.05
  for (const pivot of [f.L / 2, 0, f.L]) {
    const P = add(f.a, f.u, pivot)
    for (const k of frames) if (dot(k.n, n) > 0.9995) { const g = Math.abs(dot(sub(k.a, P), n)); if (g < bd - 1e-3) { bd = g; best = pivot } }
  }
  const first = tryWall(p, t, { ...STILL, ang: skew, pivot: best }, 'D’équerre')
  if (!first.limit) return first
  for (const pivot of [f.L / 2, 0, f.L]) { const r = tryWall(p, t, { ...STILL, ang: skew, pivot }, 'D’équerre'); if (!r.limit) return r }
  return tryWall(p, t, { ...STILL, ang: skew, pivot: best })
}

/** Peut-on remettre ce mur d'équerre ? (essai sur une copie) */
export function canStraighten(p: Project, t: WallTarget): boolean {
  if (wallDims(t).a === null) return false
  const q = { ...p, ...clone(t.base) } as Project
  return !straighten(q, t).limit
}

export function wallDims(t: WallTarget): Record<WallDim, number | null> {
  return { w: t.f.L, h: t.f.h, a: Math.abs(t.skew) < 0.0035 ? null : (Math.abs(t.skew) * 180) / Math.PI, ...t.gap }
}

/** Cote tapée : mètres, ou degrés pour l'angle. last : bout tiré en dernier, l'autre reste en place. */
export function setWallDim(p: Project, t: WallTarget, k: WallDim, v: number, last: 0 | 1 | null = null): WallEdit {
  if (k === 'w') {
    // de préférence le bout libre, sinon le dernier tiré
    const e = last ?? (!closing(t, 1) ? 1 : !closing(t, 0) ? 0 : 1)
    return lengthen(p, t, e, Math.max(MIN_LEN, v) - t.f.L)
  }
  if (k === 'h') return tryWall(p, t, { ...STILL, h: Math.max(0.3, Math.min(8, v)) - t.f.h })
  if (k === 'a') return tryWall(p, t, { ...STILL, ang: t.skew - Math.sign(t.skew || 1) * (Math.min(45, v) * Math.PI) / 180, pivot: last === 0 ? t.f.L : last === 1 ? 0 : t.f.L / 2 })
  const g = t.gap[k]
  if (g === null) return { pose: STILL, label: null, limit: null }
  return tryWall(p, t, { ...STILL, d: k === 'i' ? v - g : g - v })
}

/** Pièces dont le sol change avec ce mur. */
export const wallRooms = (p: Project, t: WallTarget) => [...new Set(t.faces.map((x) => x.f.i))].map((i) => p.rooms[i]).filter((r) => !!roomPoly(r))
