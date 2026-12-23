// Plusieurs éléments choisis ensemble : les déplacer d'un bloc, les tourner, les dupliquer, les supprimer.
// Calculs purs, sans affichage. Les murs, les ouvertures et les coupes n'en font pas partie : ils se corrigent un par un.
import type { Equipment, Furniture, LayerKind, Photo, Project } from './types'
import { eqDef } from './types'
import type { P2 } from './geometry'
import { snapToWall } from './geometry'
import { furnCorners, furnDef } from './furniture'
import { applyBox, boxOf, furnAxes, holdIn, marksFor, norm, type FurnBox, type Walls } from './furnedit'
import { moveEquipment, placeEquipment, placeOf } from './plumbing'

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

/** Copie les meubles, équipements et tracés à côté des originaux. Les photos ne sont pas copiées. Rend les copies. */
export function duplicateGroup(p: Project, ids: string[]): string[] {
  const twin = new Map<string, string>(), id = (old: string) => { const n = crypto.randomUUID(); twin.set(old, n); return n }
  const fu = pick(p.furniture, ids).map((f) => ({ ...f, id: id(f.id) }))
  const eq = pick(p.equipments, ids).map((e) => ({ ...e, id: id(e.id) }))
  const ne = pick(p.networks, ids).map((n) => ({
    ...n, id: id(n.id), name: `${n.name} (copie)`,
    points: n.points.map(({ eq: tied, ...q }) => { const t = tied && twin.get(tied); return t ? { ...q, eq: t } : q }),
  }))
  if (fu.length) p.furniture = [...p.furniture!, ...fu]
  if (eq.length) p.equipments = [...p.equipments!, ...eq]
  if (ne.length) p.networks = [...p.networks!, ...ne]
  const out = [...twin.values()]
  new GroupMove(p, out).move(0.3, 0.3, 0)
  return out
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
