// Déplacer, tourner et dupliquer une pièce entière (sans affichage) : ses murs, ses ouvertures, son sol
// et tout ce qu'elle contient suivent d'un bloc. Les autres pièces ne bougent pas.
import type { Project, Room, Surface } from './types'
import { endpoints, type P2 } from './geometry'
import { pointInPoly, polyCentroid, roomPoly, samePlace, settingsOf, wallFrames, type WallFrame } from './arch'
import { freshName } from './build'
import { overlaps } from './tidy'
import { add, cross, dot, mainAxis, opsOn, sub } from './walls'
import { wallTwins } from './wallinfo'

const KINDS = ['doors', 'windows', 'openings'] as const
const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
const turn = (v: P2, a: number): P2 => ({ x: v.x * Math.cos(a) - v.z * Math.sin(a), z: v.x * Math.sin(a) + v.z * Math.cos(a) })
const norm = (d: number) => ((d % 360) + 360) % 360
const indexOf = (p: Project, id: string) => p.rooms.findIndex((r) => r.id === id)

/**
 * Pièce d'où vient chaque élément, tant qu'il reste où un déplacement de pièce l'a laissé : posée en partie sur sa
 * voisine, une pièce n'emporte pas au geste suivant ce qui n'est pas à elle.
 */
const NOWHERE = ''
const owner = new Map<string, string>()
const at = (key: string, q: P2) => `${key}@${q.x.toFixed(3)},${q.z.toFixed(3)}`
/** Retient que ces éléments sont à la pièce. Rend les entrées ajoutées. */
function own(p: Project, id: string, c: RoomContent): string[] {
  const l: string[] = []
  for (const f of p.furniture ?? []) if (c.furniture.has(f.id)) l.push(at(f.id, f))
  for (const e of p.equipments ?? []) if (c.equipments.has(e.id)) l.push(at(e.id, e))
  for (const e of p.photos ?? []) if (c.photos.has(e.id)) l.push(at(e.id, e))
  for (const n of p.networks ?? []) n.points.forEach((q, k) => { const key = `${n.id}/${k}`; if (c.points.has(key)) l.push(at(key, q)) })
  const added = l.filter((k) => !owner.has(k))
  for (const k of l) owner.set(k, id)
  return added
}
/** Avant qu'une pièce bouge : le contenu de chacune des autres lui reste, et ce qui n'est dans aucune (compteur dehors) aussi. */
function ownOthers(p: Project, id: string) {
  const all = p.rooms.map((r) => [r.id, roomContent(p, r.id)] as const), held = (k: keyof RoomContent, x: string) => all.some(([, c]) => c[k].has(x))
  const free = (k: 'furniture' | 'equipments' | 'photos') => new Set((p[k] ?? []).filter((x) => !held(k, x.id)).map((x) => x.id))
  own(p, NOWHERE, { furniture: free('furniture'), equipments: free('equipments'), photos: free('photos'), points: new Set((p.networks ?? []).flatMap((n) => n.points.flatMap((_, k) => (held('points', `${n.id}/${k}`) ? [] : [`${n.id}/${k}`])))) })
  for (const [r, c] of all) if (r !== id) own(p, r, c)
}

/** Ce qui se trouve dans la pièce, par identifiant. points : points de tracé, « tracé/rang ». */
export interface RoomContent { furniture: Set<string>; equipments: Set<string>; photos: Set<string>; points: Set<string> }
export function roomContent(p: Project, id: string): RoomContent {
  const other = (key: string, q: P2) => { const o = owner.get(at(key, q)); return o !== undefined && o !== id && (o === NOWHERE || indexOf(p, o) >= 0) }
  const i = indexOf(p, id), poly = i < 0 ? null : roomPoly(p.rooms[i]), own = wallFrames(p).filter((f) => f.i === i)
  // posé contre un mur : du côté de la pièce, ou dans la première moitié de la cloison
  const inside = (q: P2) => !!poly && (pointInPoly(q, poly) || own.some((f) => { const s = dot(sub(q, f.a), f.u), d = dot(sub(q, f.a), f.n); return s > -0.05 && s < f.L + 0.05 && d > -0.15 && d < 0.045 }))
  const ids = <T extends P2 & { id: string }>(l: T[] | undefined) => new Set((l ?? []).filter((x) => inside(x) && !other(x.id, x)).map((x) => x.id))
  const equipments = ids(p.equipments)
  // un point raccordé suit son équipement, les autres suivent la pièce où ils passent
  const points = new Set((p.networks ?? []).flatMap((n) => n.points.flatMap((q, k) => ((q.eq ? equipments.has(q.eq) : inside(q) && !other(`${n.id}/${k}`, q)) ? [`${n.id}/${k}`] : []))))
  return { furniture: ids(p.furniture), equipments, photos: ids(p.photos), points }
}

/** Milieu de la pièce : la pièce tourne autour de lui. */
export function roomPivot(r: Room): P2 | null { const q = roomPoly(r); return q && polyCentroid(q) }

/**
 * Les ouvertures d'une cloison commune ne sont parfois enregistrées que dans l'une des deux pièces.
 * Avant que les pièces se séparent, chacune reçoit la sienne : aucun des deux murs ne se rebouche.
 * Une fenêtre donne sur l'extérieur : elle ne passe pas dans le mur voisin.
 */
function shareOpenings(p: Project, i: number) {
  const frames = wallFrames(p)
  const give = (from: WallFrame, to: WallFrame) => {
    for (const k of ['doors', 'openings'] as const) for (const o of [...p.rooms[from.i][k]]) {
      if (!opsOn(p.rooms[from.i], from).some((x) => x.o === o)) continue
      const s = dot(sub({ x: o.transform[12], z: o.transform[14] }, to.a), to.u)
      if (s - o.width / 2 < -0.05 || s + o.width / 2 > to.L + 0.05 || KINDS.some((q) => p.rooms[to.i][q].some((x) => samePlace(x, o)))) continue
      const c: Surface = { ...clone(o), id: crypto.randomUUID(), parentId: to.w.id }, q = add(to.a, to.u, s)
      c.transform[12] = q.x; c.transform[14] = q.z
      p.rooms[to.i][k].push(c)
      const props = p.openingProps?.[o.id]
      if (props) p.openingProps![c.id] = { ...props }
    }
  }
  for (const f of frames) if (f.i === i) for (const t of wallTwins(p, f.w.id)) { const g = frames.find((x) => x.w.id === t)!; give(f, g); give(g, f) }
}

/** Applique T (glissement et rotation de `ang` radians) à la pièce et à son contenu. */
function carry(p: Project, r: Room, c: RoomContent, T: (q: P2) => P2, ang: number) {
  const move = (m: number[]) => {
    for (const k of [0, 4, 8]) { const v = turn({ x: m[k], z: m[k + 2] }, ang); m[k] = v.x; m[k + 2] = v.z }
    const q = T({ x: m[12], z: m[14] }); m[12] = q.x; m[14] = q.z
  }
  for (const s of [...r.walls, ...r.doors, ...r.windows, ...r.openings, ...r.objects]) move(s.transform)
  // le sol est écrit en coordonnées du plan : seuls ses sommets bougent
  for (const f of r.floors) if (f.polygon) f.polygon = f.polygon.map((v) => { const q = T({ x: v[0], z: v[2] }); return [q.x, v[1], q.z] })
  const to = (q: P2) => { const n = T(q); q.x = n.x; q.z = n.z }
  for (const f of p.furniture ?? []) if (c.furniture.has(f.id)) { to(f); if (ang) f.rot = norm(f.rot + (ang * 180) / Math.PI) }
  for (const e of p.equipments ?? []) if (c.equipments.has(e.id)) to(e)
  for (const e of p.photos ?? []) if (c.photos.has(e.id)) to(e)
  for (const n of p.networks ?? []) n.points.forEach((q, k) => { if (c.points.has(`${n.id}/${k}`)) to(q) })
}

/** Déplace la pièce de `by` (m) et la tourne de `deg` degrés autour de `about` (son milieu par défaut). */
export function moveRoom(p: Project, id: string, by: P2, deg = 0, about?: P2, held?: RoomContent): boolean {
  const i = indexOf(p, id), r = p.rooms[i], c0 = about ?? (r && roomPivot(r))
  if (!r || !c0) return false
  if (!by.x && !by.z && !deg) return true
  const content = held ?? roomContent(p, id), poly = roomPoly(r)!, a = (deg * Math.PI) / 180
  if (!held) ownOthers(p, id)
  shareOpenings(p, i)
  const T = (q: P2) => { const v = turn(sub(q, c0), a); return { x: c0.x + v.x + by.x, z: c0.z + v.z + by.z } }
  for (const z of p.zones ?? []) if (pointInPoly({ x: z.center[0], z: z.center[2] }, poly)) { const q = T({ x: z.center[0], z: z.center[2] }); z.center = [q.x, z.center[1], q.z] }
  carry(p, r, content, T, a)
  if (!held) own(p, id, content)
  return true
}

const KEPT = ['rooms', 'niches', 'equipments', 'networks', 'furniture', 'photos', 'openingProps', 'zones'] as const
export interface RoomStep { by: P2; deg: number; note?: string }

/** Geste continu sur une pièce : chaque étape repart de la position de départ. */
export class RoomMove {
  private base: Pick<Project, (typeof KEPT)[number]>
  private others: WallFrame[]
  private content: RoomContent
  private left: string[] = []
  readonly pivot: P2
  step: RoomStep = { by: { x: 0, z: 0 }, deg: 0 }

  constructor(private p: Project, readonly id: string) {
    const i = indexOf(p, id)
    this.base = clone(Object.fromEntries(KEPT.map((k) => [k, p[k]]))) as typeof this.base
    this.others = wallFrames(p).filter((f) => f.i !== i && !f.w.free)
    this.content = roomContent(p, id)
    ownOthers(p, id)
    this.pivot = roomPivot(p.rooms[i]) ?? { x: 0, z: 0 }
  }

  reset() {
    const b = clone(this.base)
    for (const k of KEPT) if (b[k] === undefined) delete this.p[k]; else (this.p as unknown as Record<string, unknown>)[k] = b[k]
  }
  private put(s: RoomStep) {
    this.reset()
    moveRoom(this.p, this.id, s.by, s.deg, this.pivot, this.content)
    // seule la dernière position compte
    for (const k of this.left) owner.delete(k)
    this.left = own(this.p, this.id, this.content)
    return (this.step = s)
  }

  /** tol : distance d'aimantation (m), 0 pour aucune. */
  move(dx: number, dz: number, tol: number): RoomStep {
    const r = (v: number) => Math.round(v * 1000) / 1000, by = { x: r(dx), z: r(dz) }
    this.put({ by, deg: 0 })
    const s = tol > 0 ? this.snap(tol) : null
    return s ? this.put({ by: { x: by.x + s.x, z: by.z + s.z }, deg: 0, note: s.note }) : this.step
  }
  /** Au demi-degré, accroché à l'orientation des autres pièces ; free : sans accrochage. */
  turn(deg: number, free = false): RoomStep {
    let v = Math.round(deg * 2) / 2, note: string | undefined
    if (!free) {
      this.reset()
      const own = mainAxis(wallFrames(this.p).filter((f) => this.p.rooms[f.i].id === this.id)), ref = mainAxis(this.others) ?? own
      if (own !== null && ref !== null) {
        const off = ((ref - own) * 180) / Math.PI, near = off + 90 * Math.round((deg - off) / 90)
        if (Math.abs(near - deg) < 3) { v = near; note = this.others.length ? 'd’équerre avec le logement' : 'd’équerre' }
      }
    }
    return this.put({ by: { x: 0, z: 0 }, deg: v, note })
  }

  /** Colle un mur contre celui d'une autre pièce (à l'épaisseur d'une cloison) ou l'aligne dessus, puis un second à l'équerre. */
  private snap(tol: number): (P2 & { note: string }) | null {
    const p = this.p, t = settingsOf(p).wallInt ?? 0.1, l: { v: P2; d: number; back: boolean; note: string }[] = []
    for (const f of wallFrames(p)) if (p.rooms[f.i].id === this.id && !f.w.free) for (const g of this.others) {
      if (Math.abs(cross(f.u, g.u)) > 0.012) continue
      const off = dot(sub(g.a, f.a), f.n), back = dot(f.n, g.n) < 0, name = p.rooms[g.i].name
      if (back) {
        const a = dot(sub(g.a, f.a), f.u), b = dot(sub(g.b, f.a), f.u)
        if (Math.min(f.L, Math.max(a, b)) - Math.max(0, Math.min(a, b)) < 0.2) continue
      }
      const d = back ? off - (p.wallThickness?.[f.w.id] ?? p.wallThickness?.[g.w.id] ?? t) : off
      if (Math.abs(d) <= tol) l.push({ v: { x: f.n.x * d, z: f.n.z * d }, d: Math.abs(d), back, note: back ? `cloison commune avec ${name}` : `aligné sur ${name}` })
    }
    // une cloison commune passe avant un simple alignement
    l.sort((x, y) => Number(y.back) - Number(x.back) || x.d - y.d)
    const one = l[0]
    if (!one) return null
    const two = l.find((k) => one.d > 1e-9 && k.d > 1e-9 && Math.abs(dot(k.v, one.v)) / k.d / one.d < 0.05)
    return { x: one.v.x + (two?.v.x ?? 0), z: one.v.z + (two?.v.z ?? 0), note: one.note }
  }
}

/** Copie la pièce et son contenu, posée à côté sans recouvrir une autre pièce. Rend l'identifiant de la copie. */
export function duplicateRoom(p: Project, id: string): string | null {
  const i = indexOf(p, id), r = p.rooms[i], poly = r && roomPoly(r)
  if (!r || !poly) return null
  const c = roomContent(p, id), twin = new Map<string, string>(), fresh = (old: string) => { const n = crypto.randomUUID(); twin.set(old, n); return n }
  // les ouvertures percées depuis la pièce voisine font partie de la copie ; l'original ne change pas
  const q = clone({ ...p, scan: undefined, photos: undefined }) as Project
  shareOpenings(q, i)
  const n: Room = { ...q.rooms[i], id: crypto.randomUUID(), name: freshName(p, r.name) }
  for (const k of ['walls', ...KINDS, 'floors', 'objects'] as const) for (const s of n[k]) s.id = fresh(s.id)
  for (const k of KINDS) for (const o of n[k]) if (o.parentId) o.parentId = twin.get(o.parentId) ?? null
  p.rooms.splice(i + 1, 0, n)
  const same = <T>(m: Record<string, T> | undefined, from: Record<string, T> | undefined) => { if (m && from) for (const [a, b] of twin) if (from[a] !== undefined) m[b] = clone(from[a]) }
  same(p.wallThickness, q.wallThickness); same(p.wallInfo, q.wallInfo)
  if (q.openingProps) same((p.openingProps ??= {}), q.openingProps)
  // les défauts relevés et les notes restent aux murs d'origine
  for (const w of n.walls) { const f = p.wallInfo?.[w.id]; if (f) { delete f.issues; delete f.state; delete f.notes } }
  if (p.works?.[id]) p.works[n.id] = clone(p.works[id])
  const niches = (p.niches ?? []).filter((x) => r.walls.some((w) => w.id === x.wallId))
  if (niches.length) p.niches = [...p.niches!, ...niches.map((x) => ({ ...x, id: fresh(x.id), wallId: twin.get(x.wallId)! }))]
  const fu = (p.furniture ?? []).filter((x) => c.furniture.has(x.id)).map((x) => ({ ...clone(x), id: twin.get(x.id) ?? fresh(x.id) }))
  const eq = (p.equipments ?? []).filter((x) => c.equipments.has(x.id)).map((x) => ({ ...clone(x), id: fresh(x.id) }))
  // un tracé qui sort de la pièce n'est pas copié : il resterait relié à rien
  const ne = (p.networks ?? []).filter((x) => x.points.length && x.points.every((_, k) => c.points.has(`${x.id}/${k}`))).map((x) => ({ ...clone(x), id: fresh(x.id), name: `${x.name} (copie)`, points: x.points.map((k) => (k.eq ? { ...k, eq: twin.get(k.eq)! } : { ...k })) }))
  if (fu.length) p.furniture = [...p.furniture!, ...fu]
  if (eq.length) p.equipments = [...p.equipments!, ...eq]
  if (ne.length) p.networks = [...p.networks!, ...ne]
  const mine: RoomContent = { furniture: new Set(fu.map((x) => x.id)), equipments: new Set(eq.map((x) => x.id)), photos: new Set(), points: new Set(ne.flatMap((x) => x.points.map((_, k) => `${x.id}/${k}`))) }
  // la place libre la plus proche, dans l'axe de la pièce
  const by = freePlace(p, n)
  carry(p, n, mine, (v) => ({ x: v.x + by.x, z: v.z + by.z }), 0)
  return n.id
}

function freePlace(p: Project, n: Room): P2 {
  const ni = p.rooms.indexOf(n), frames = wallFrames(p), own = frames.filter((f) => f.i === ni), a = mainAxis(own) ?? 0
  const axes = [0, 1, 2, 3].map((k) => ({ x: Math.cos(a + (k * Math.PI) / 2), z: Math.sin(a + (k * Math.PI) / 2) }))
  const pts = roomPoly(n)!.map((v) => ({ x: v[0], z: v[2] })), rest = p.rooms.filter((r) => r !== n).flatMap((r) => (roomPoly(r) ?? []).map((v) => ({ x: v[0], z: v[2] })).concat(r.walls.flatMap(endpoints)))
  const span = (l: P2[], u: P2) => { const s = l.map((q) => dot(q, u)); return [Math.min(...s), Math.max(...s)] }
  // rectangle de la copie, écarté d’au moins un mètre de tout ce qui existe
  const free = (by: P2) => {
    const at = pts.map((q) => add(q, by, 1)), grown = axes.slice(0, 2).map((u) => { const [x, y] = span(at, u); return [u, x - 1, y + 1] as const })
    if (rest.some((q) => grown.every(([u, x, y]) => dot(q, u) > x && dot(q, u) < y))) return false
    const t = { ...n, floors: [{ ...n.floors[0], polygon: at.map((q) => [q.x, 0, q.z]) }] }
    return !overlaps({ ...p, rooms: [t, ...p.rooms.filter((r) => r !== n)] } as Project).some((o) => o.rooms.includes(n.id))
  }
  for (let d = 0.5; d < 30; d += 0.5) for (const u of axes) { const by = { x: u.x * d, z: u.z * d }; if (free(by)) return by }
  return { x: 30, z: 0 }
}

/** Dimensions hors tout de la pièce, dans son orientation (m). */
export function roomSpan(p: Project, id: string): [number, number] | null {
  const i = indexOf(p, id), poly = i < 0 ? null : roomPoly(p.rooms[i]), a = mainAxis(wallFrames(p).filter((f) => f.i === i)) ?? 0
  if (!poly) return null
  return [0, Math.PI / 2].map((k) => { const s = poly.map((v) => v[0] * Math.cos(a + k) + v[2] * Math.sin(a + k)); return Math.max(...s) - Math.min(...s) }) as [number, number]
}
