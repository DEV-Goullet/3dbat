// Plusieurs éléments choisis ensemble : les déplacer d'un bloc, les tourner, les dupliquer, les supprimer.
// Calculs purs, sans affichage. Les murs, les ouvertures et les coupes n'en font pas partie : ils se corrigent un par un.
import type { Equipment, Furniture, LayerKind, Network, Photo, Project } from './types'
import { eqDef, NET_SOURCES } from './types'
import type { P2 } from './geometry'
import { dist, snapToWall } from './geometry'
import { pointInPoly, roomPoly, wallFrames } from './arch'
import { furnCorners, furnDef } from './furniture'
import { applyBox, boxOf, furnAxes, holdIn, marksFor, norm, type FurnBox, type Walls } from './furnedit'
import { frameAt, growManifold, halfWidth, moveEquipment, placeEquipment, placeOf, slideOff } from './plumbing'

export type GroupKind = 'furn' | 'eq' | 'net' | 'photo'
export function groupKind(p: Project, id: string): GroupKind | null {
  return p.furniture?.some((f) => f.id === id) ? 'furn' : p.equipments?.some((e) => e.id === id) ? 'eq' : p.networks?.some((n) => n.id === id) ? 'net' : p.photos?.some((x) => x.id === id) ? 'photo' : null
}
const pick = <T extends { id: string }>(l: T[] | undefined, ids: string[]) => (l ?? []).filter((x) => ids.includes(x.id))

/** Rectangle du plan qui contient tout le groupe. */
export function groupBox(p: Project, ids: string[]): { x0: number; z0: number; x1: number; z1: number } | null {
  const q: P2[] = [...pick(p.furniture, ids).flatMap(furnCorners), ...pick(p.equipments, ids), ...pick(p.photos, ids), ...pick(p.networks, ids).flatMap((n) => n.points)]
  if (!q.length) return null
  return { x0: Math.min(...q.map((c) => c.x)), z0: Math.min(...q.map((c) => c.z)), x1: Math.max(...q.map((c) => c.x)), z1: Math.max(...q.map((c) => c.z)) }
}

/** Éléments visibles dont le centre est dans le cadre tracé (un tracé doit y être en entier). */
export function inBand(p: Project, a: P2, b: P2, shown: (l: LayerKind) => boolean, furniture: boolean): string[] {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), z0 = Math.min(a.z, b.z), z1 = Math.max(a.z, b.z)
  const ok = (q: P2) => q.x >= x0 && q.x <= x1 && q.z >= z0 && q.z <= z1
  return [
    ...(furniture ? (p.furniture ?? []).filter(ok) : []),
    ...(p.equipments ?? []).filter((e) => shown(e.layer) && ok(e)),
    ...(p.networks ?? []).filter((n) => shown(n.layer) && n.points.length > 0 && n.points.every(ok)),
    ...(p.photos ?? []).filter(ok),
  ].map((x) => x.id)
}

/** « 4 × Chaise, Table à manger ». */
export function groupNames(p: Project, ids: string[]): string {
  const n = new Map<string, number>()
  const add = (s: string) => n.set(s, (n.get(s) ?? 0) + 1)
  for (const f of pick(p.furniture, ids)) add(f.label || furnDef(f.type).label)
  for (const e of pick(p.equipments, ids)) add((eqDef(e.type)?.label ?? 'Équipement').replace(/ \(.*\)/, ''))
  for (const x of pick(p.networks, ids)) add(x.name)
  for (const x of pick(p.photos, ids)) add(x.caption || 'Photo')
  return [...n].map(([s, k]) => (k > 1 ? `${k} × ${s}` : s)).join(', ')
}

export interface GroupStep { by: P2; note?: string }

/** Déplacement d'un bloc : tout part de la position de départ, l'écart entre les éléments ne change pas. */
export class GroupMove {
  private furn: { f: Furniture; b: FurnBox }[]
  private eqs: { e: Equipment; x: number; z: number; h: number; wall: boolean }[]
  private pts: { q: P2; x: number; z: number }[]
  private photos: { q: Photo; x: number; z: number }[]
  /** le projet sans les meubles du groupe : ils ne s'aimantent pas les uns aux autres */
  private rest: Project
  private last: GroupStep = { by: { x: 0, z: 0 } }

  constructor(private p: Project, readonly ids: string[]) {
    this.furn = pick(p.furniture, ids).map((f) => ({ f, b: boxOf(f) }))
    this.eqs = pick(p.equipments, ids).map((e) => ({ e, x: e.x, z: e.z, h: e.h, wall: placeOf(p, e) === 'wall' }))
    // un point raccordé suit son équipement ; les autres se déplacent avec le tracé
    this.pts = pick(p.networks, ids).flatMap((n) => n.points.filter((q) => !q.eq).map((q) => ({ q, x: q.x, z: q.z })))
    this.photos = pick(p.photos, ids).map((q) => ({ q, x: q.x, z: q.z }))
    this.rest = { ...p, furniture: (p.furniture ?? []).filter((f) => !ids.includes(f.id)) }
  }

  /** tol : distance d'aimantation (0 : aucune). walls : voir furnedit.ts. */
  move(dx: number, dz: number, tol: number, walls: Walls = 'open'): GroupStep {
    let by = { x: Math.round(dx * 1000) / 1000, z: Math.round(dz * 1000) / 1000 }, note: string | undefined
    if (tol > 0) {
      const s = this.snap(by, tol)
      if (s) { by = s.by; note = s.note }
    }
    const held = this.hold(by, walls)
    if (!held) return { ...this.last, note: 'bloqué par un mur' } // aucune place ici : le groupe reste où il était
    if (held.stopped) note = 'contre le mur'
    this.put(held.by)
    return (this.last = { by: held.by, note })
  }
  reset() { this.put({ x: 0, z: 0 }) }

  private put(by: P2) {
    const still = !by.x && !by.z
    for (const { f, b } of this.furn) applyBox(f, { ...b, x: b.x + by.x, z: b.z + by.z })
    for (const { q, x, z } of [...this.pts, ...this.photos]) { q.x = x + by.x; q.z = z + by.z }
    for (const { e, x, z, h, wall } of this.eqs) {
      e.h = h
      moveEquipment(this.p, e, { x, z })
      if (still) continue
      // ce qui était posé sur un mur y reste tant qu'il en est proche
      const to = { x: x + by.x, z: z + by.z }
      placeEquipment(this.p, e, (wall && snapToWall(this.p, to)) || to)
    }
  }

  /** Aimante un bord du groupe sur un mur ou un voisin, puis un second à l'équerre du premier. */
  private snap(by: P2, tol: number): GroupStep | null {
    const l: { x: number; z: number; d: number; note: string }[] = []
    for (const { f, b } of this.furn) {
      if (f.type === 'rug' || f.type === 'mezzanine') continue
      const n = { ...b, x: b.x + by.x, z: b.z + by.z }, { u, v } = furnAxes(n.rot), m = marksFor(this.rest, f, n)
      for (const [marks, k, half] of [[m.s, u, n.w / 2], [m.t, v, n.d / 2]] as const) for (const c of marks) for (const e of [-half, half]) {
        const d = c.at - e
        if (Math.abs(d) <= tol) l.push({ x: k.x * d, z: k.z * d, d: Math.abs(d), note: c.label })
      }
    }
    if (!l.length) return null
    l.sort((a, b) => a.d - b.d)
    const one = l[0], dir = one.d > 1e-9 ? { x: one.x / one.d, z: one.z / one.d } : null
    const two = dir && l.find((c) => c.d > 1e-9 && Math.abs((c.x * dir.x + c.z * dir.z) / c.d) < 0.05)
    return { by: { x: by.x + one.x + (two ? two.x : 0), z: by.z + one.z + (two ? two.z : 0) }, note: one.note }
  }

  /** Retient tout le groupe quand l'un des meubles touche un mur ; null si aucune place ne convient. */
  private hold(by: P2, walls: Walls): { by: P2; stopped: boolean } | null {
    if (walls === 'open') return { by, stopped: false }
    const at = { ...by }
    for (let k = 0; k < 8; k++) {
      let worst: P2 | null = null, far = 1e-6
      for (const { b } of this.furn) {
        const x = b.x + at.x, z = b.z + at.z, g = { ...b, x, z }
        holdIn(this.p, b, g, walls)
        const d = Math.hypot(g.x - x, g.z - z)
        if (d > far) { far = d; worst = { x: g.x - x, z: g.z - z } }
      }
      if (!worst) return { by: at, stopped: k > 0 }
      at.x += worst.x; at.z += worst.z
    }
    return null
  }
}

/** Tourne des meubles d'un bloc autour de leur centre. Sans effet si le groupe contient autre chose que des meubles. */
export const canTurn = (p: Project, ids: string[]) => ids.length > 0 && ids.every((id) => groupKind(p, id) === 'furn')
export function turnGroup(p: Project, ids: string[], deg: number): boolean {
  const box = groupBox(p, ids)
  if (!box || !canTurn(p, ids)) return false
  const cx = (box.x0 + box.x1) / 2, cz = (box.z0 + box.z1) / 2, a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  for (const f of pick(p.furniture, ids)) {
    const x = f.x - cx, z = f.z - cz
    f.x = cx + x * c - z * s
    f.z = cz + x * s + z * c
    f.rot = norm(f.rot + deg)
  }
  return true
}

/** « Prises (copie) », puis « Prises (copie 2) ». */
function copyName(p: Project, name: string): string {
  const base = name.replace(/ \(copie(?: \d+)?\)$/, ''), used = new Set((p.networks ?? []).map((n) => n.name))
  let s = `${base} (copie)`
  for (let k = 2; used.has(s); k++) s = `${base} (copie ${k})`
  return s
}
/** Copie d'un tracé. Il suit les équipements copiés (twin) et part de la même source ; ses autres points sont libres. */
function copyNet(p: Project, n: Network, twin: Map<string, string>): Network {
  const src = NET_SOURCES[n.type], root = src?.end ? n.points.length - 1 : 0
  const home = src && (p.equipments ?? []).find((e) => src.types.includes(e.type) && (e.id === n.points[root]?.eq || dist(e, n.points[root]) < 0.05))
  return {
    ...n, id: crypto.randomUUID(), name: copyName(p, n.name),
    points: n.points.map(({ eq: tied, ...q }, i) => { const t = tied && twin.get(tied); return t ? { ...q, eq: t } : i === root && home ? { ...q, eq: home.id } : q }),
  }
}
/** Un tracé décalé dont la source ne bouge pas : son premier tronçon garde sa direction. */
function straightStart(n: Network, was: Network) {
  const P = n.points, W = was.points, end = NET_SOURCES[n.type]?.end, k = (i: number) => (end ? P.length - 1 - i : i)
  if (P.length < 3 || !P[k(0)].eq || dist(P[k(0)], W[k(0)]) > 1e-6 || P[k(1)].eq) return
  const a = W[k(0)], b = W[k(1)], c = W[k(2)], L = dist(a, b), M = dist(b, c)
  if (L < 0.05 || M < 0.05 || Math.abs(((b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)) / L / M) > 0.1) return
  const u = { x: (b.x - a.x) / L, z: (b.z - a.z) / L }, q = P[k(1)], s = (q.x - a.x) * u.x + (q.z - a.z) * u.z
  q.x = a.x + u.x * s; q.z = a.z + u.z * s
}

/** Copie les meubles, équipements et tracés à côté des originaux. Les photos ne sont pas copiées. Rend les copies. */
export function duplicateGroup(p: Project, ids: string[]): string[] {
  const twin = new Map<string, string>(), id = (old: string) => { const n = crypto.randomUUID(); twin.set(old, n); return n }
  const fu = pick(p.furniture, ids).map((f) => ({ ...f, id: id(f.id) }))
  const eq = pick(p.equipments, ids).map((e) => ({ ...e, id: id(e.id) }))
  const from = pick(p.networks, ids), ne: Network[] = []
  if (fu.length) p.furniture = [...p.furniture!, ...fu]
  if (eq.length) p.equipments = [...p.equipments!, ...eq]
  for (const n of from) { const c = copyNet(p, n, twin); ne.push(c); p.networks = [...p.networks!, c] }
  const out = [...twin.values(), ...ne.map((n) => n.id)]
  new GroupMove(p, out).move(0.3, 0.3, 0)
  ne.forEach((n, i) => { straightStart(n, from[i]); growManifold(p, n) })
  return out
}

/** Copie un seul élément juste à côté de lui. far : la place manquait, la copie est sur un autre mur ou contre l'original. */
export function duplicateOne(p: Project, id: string): { id: string; far: boolean } | null {
  const e = p.equipments?.find((x) => x.id === id)
  if (!e) { const c = duplicateGroup(p, [id])[0]; return c ? { id: c, far: false } : null }
  const c: Equipment = { ...e, id: crypto.randomUUID() }, s = spotNear(p, e)
  p.equipments = [...p.equipments!, c]
  placeEquipment(p, c, s.q)
  return { id: c.id, far: s.far }
}
/** Place libre la plus proche : sur le même mur à la même hauteur, sinon sur un mur de la même pièce ; hors des murs, dans la pièce. */
function spotNear(p: Project, e: Equipment): { q: P2; far: boolean } {
  const half = halfWidth(e), step = Math.max(0.25, 2 * half + 0.05), clear = (q: P2, d: number) => (p.equipments ?? []).every((o) => dist(o, q) > d)
  const on = placeOf(p, e) === 'wall' ? frameAt(p, e, 0.25) : null
  if (on) {
    const { f, s } = on, off = (e.x - f.a.x) * f.n.x + (e.z - f.a.z) * f.n.z
    const fits = (q: P2) => dist(slideOff(p, q, e.h, half), q) < 0.01
    for (const gap of [step, Math.max(0.12, 2 * half + 0.01)]) for (let k = 1; k * gap < f.L; k++) for (const v of [s + k * gap, s - k * gap]) {
      const q = { x: f.a.x + f.u.x * v + f.n.x * off, z: f.a.z + f.u.z * v + f.n.z * off }
      if (v >= half + 0.02 && v <= f.L - half - 0.02 && clear(q, gap - 0.02) && fits(q)) return { q, far: false }
    }
    let best: P2 | null = null, bd = Infinity
    for (const g of wallFrames(p)) if (g.i === f.i && g.w.id !== f.w.id) for (let v = half + 0.1; v <= g.L - half - 0.1; v += 0.05) {
      const q = { x: g.a.x + g.u.x * v, z: g.a.z + g.u.z * v }, d = dist(q, e)
      if (d < bd && clear(q, step - 0.02) && fits(q)) { bd = d; best = q }
    }
    return { q: best ?? { x: e.x + f.u.x * 0.1, z: e.z + f.u.z * 0.1 }, far: true }
  }
  const home = p.rooms.map(roomPoly).find((o) => o && pointInPoly(e, o))
  for (const r of [0.3, 0.45, 0.6, 0.9, 1.2]) for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4, q = { x: e.x + r * Math.cos(a), z: e.z + r * Math.sin(a) }
    if (clear(q, 0.25) && (!home || pointInPoly(q, home)) && !frameAt(p, q, 0.13)) return { q, far: false }
  }
  return { q: { x: e.x + 0.15, z: e.z + 0.15 }, far: true }
}

/** Retire ces éléments ; les tracés qui restent gardent leurs points, détachés de l'équipement retiré. */
export function removeGroup(p: Project, ids: string[]) {
  const gone = new Set(ids), keep = (x: { id: string }) => !gone.has(x.id)
  p.equipments = (p.equipments ?? []).filter(keep)
  p.networks = (p.networks ?? []).filter(keep)
  p.furniture = (p.furniture ?? []).filter(keep)
  if (p.photos) p.photos = p.photos.filter(keep)
  for (const n of p.networks) for (const pt of n.points) if (pt.eq && gone.has(pt.eq)) delete pt.eq
}
