// Supprimer, couper, ouvrir et ajouter des murs (sans affichage). Les pièces restent cohérentes :
// leur sol, leurs ouvertures et leurs appareillages suivent, et une cloison qui ferme une pièce la partage en deux.
import type { Project, Room, Surface } from './types'
import { dist, endpoints, makeSurface, polygonArea, type P2 } from './geometry'
import { floorLevel, pointInPoly, roomPoly, settingsOf, wallFrames, type WallFrame } from './arch'
import { applyWall, add, cross, dot, JOIN, mainAxis, opsOn, setWall, STILL, sub, touches, wallTarget } from './walls'

/** Ce qui est parti avec le mur. */
export interface Removed { ops: number; eqs: number }
export type Done = { ok: true; id: string | null; gone: Removed } | { ok: false; why: string }

const SMALL = 0.35
const MIN = 0.05
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const frame = (p: Project, id: string) => wallFrames(p).find((x) => x.w.id === id)
const KINDS = ['doors', 'windows', 'openings'] as const
const snap = (p: Project) => JSON.stringify(p)
function restore(p: Project, s: string) { const o = JSON.parse(s); for (const k of Object.keys(p)) if (!(k in o)) delete (p as unknown as Record<string, unknown>)[k]; Object.assign(p, o) }

/** Une pièce sans sol enregistré en reçoit un avant qu'on touche à ses murs. */
function ensureFloor(p: Project, r: Room) {
  if (r.floors.some((f) => f.polygon && f.polygon.length >= 3)) return
  const poly = roomPoly(r), y = floorLevel(p)
  if (poly) r.floors.push({ id: crypto.randomUUID(), category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, y, 0, 1], polygon: poly.map((q) => [q[0], y, q[2]]) })
}

function dropOps(p: Project, r: Room, ids: Set<string>) {
  for (const k of KINDS) r[k] = r[k].filter((o) => !ids.has(o.id))
  if (p.openingProps) for (const id of ids) delete p.openingProps[id]
}
function forget(p: Project, id: string) { if (p.wallThickness) delete p.wallThickness[id]; if (p.wallInfo) delete p.wallInfo[id] }

const NAMES = { door: 'Une porte', window: 'Une fenêtre', opening: 'Une baie' } as Record<string, string>
/** Ouverture à cheval sur cette abscisse. */
const across = (p: Project, f: WallFrame, s: number) => (s < MIN || s > f.L - MIN ? undefined : opsOn(p.rooms[f.i], f).find((x) => s > x.s - x.o.width / 2 + 0.02 && s < x.s + x.o.width / 2 - 0.02)?.o)

function markFloor(r: Room, f: WallFrame, s: number) {
  const q = add(f.a, f.u, s)
  for (const fl of r.floors) {
    const P = fl.polygon
    if (!P || P.some((v) => Math.hypot(v[0] - q.x, v[2] - q.z) < 0.01)) continue
    for (let i = 0; i < P.length; i++) {
      const v = P[i], w = P[(i + 1) % P.length], e = { x: w[0] - v[0], z: w[2] - v[2] }, L = Math.hypot(e.x, e.z)
      if (L < 0.02) continue
      const k = dot(sub(q, { x: v[0], z: v[2] }), e) / L / L
      if (k <= 0 || k >= 1 || Math.abs(cross(sub(q, { x: v[0], z: v[2] }), e)) / L > 0.12) continue
      fl.polygon = [...P.slice(0, i + 1), [v[0] + e.x * k, v[1], v[2] + e.z * k], ...P.slice(i + 1)]
      break
    }
  }
}

/** Retire l'intervalle [s0, s1] d'une seule face ; ce qui reste de part et d'autre devient un ou deux murs. */
function carve(p: Project, id: string, s0: number, s1: number, keep = false): string[] {
  const f = frame(p, id)!, r = p.rooms[f.i], cuts: [number, number][] = []
  if (s0 > MIN) cuts.push([0, s0])
  if (keep && s1 - s0 > MIN) cuts.push([Math.max(0, s0), Math.min(f.L, s1)])
  if (s1 < f.L - MIN) cuts.push([s1, f.L])
  const ops = opsOn(r, f), niches = (p.niches ?? []).filter((n) => n.wallId === id)
  const parts = cuts.map(([a, b], i) => {
    const w: Surface = { ...f.w, id: i ? crypto.randomUUID() : id, transform: [...f.w.transform] }
    setWall(w, add(f.a, f.u, a), add(f.a, f.u, b))
    if (i) { if (p.wallThickness?.[id] != null) p.wallThickness[w.id] = p.wallThickness[id]; if (p.wallInfo?.[id]) p.wallInfo[w.id] = JSON.parse(JSON.stringify(p.wallInfo[id])) }
    return { w, a, b }
  })
  // le sol a un sommet à chaque coupe : chaque partie pourra bouger seule
  for (const s of [s0, s1]) if (s > MIN && s < f.L - MIN) markFloor(r, f, s)
  const own = (s: number) => parts.find((x) => s >= x.a - 1e-6 && s <= x.b + 1e-6)
  dropOps(p, r, new Set(ops.filter((x) => !own(x.s)).map((x) => x.o.id)))
  for (const x of ops) { const k = own(x.s); if (k) x.o.parentId = k.w.id }
  const lost = new Set(niches.filter((n) => !own(n.s)))
  for (const n of niches) { const k = own(n.s); if (k) { n.wallId = k.w.id; n.s -= k.a } }
  if (lost.size) p.niches = p.niches!.filter((n) => !lost.has(n))
  r.walls.splice(r.walls.findIndex((w) => w.id === id), 1, ...parts.map((x) => x.w))
  if (!parts.length) forget(p, id)
  return parts.map((x) => x.w.id)
}

interface Facing { g: WallFrame; s0: number; s1: number; gap: number }
/** Autres faces de la cloison devant la portion [s0, s1], même un peu de travers. */
function facing(p: Project, f: WallFrame, s0: number, s1: number, least = 0.02): Facing[] {
  if (f.w.free) return []
  return wallFrames(p).flatMap((g) => {
    if (g.i === f.i || g.w.free || Math.abs(dot(g.u, f.u)) < 0.99 || dot(g.n, f.n) > -0.9) return []
    const da = dot(sub(g.a, f.a), f.n), db = dot(sub(g.b, f.a), f.n), gap = (da + db) / 2
    if (gap < -0.1 || gap > 0.6) return []
    const a = dot(sub(g.a, f.a), f.u), b = dot(sub(g.b, f.a), f.u), lo = Math.max(s0, Math.min(a, b)), hi = Math.min(s1, Math.max(a, b))
    return hi - lo < least ? [] : [{ g, s0: lo, s1: hi, gap: Math.max(0, gap) }]
  })
}

/** Le sol de la pièce avance de d sous la partie de mur retirée. */
function pushFloor(r: Room, f: WallFrame, s0: number, s1: number, d: number) {
  if (d < 0.005) return
  for (const fl of r.floors) {
    const P = fl.polygon
    if (!P || P.length < 3) continue
    for (let i = 0; i < P.length; i++) {
      const v = P[i], w = P[(i + 1) % P.length], S = (q: number[]) => dot(sub({ x: q[0], z: q[2] }, f.a), f.u), O = (q: number[]) => Math.abs(dot(sub({ x: q[0], z: q[2] }, f.a), f.n))
      if (O(v) > 0.12 || O(w) > 0.12) continue
      const a = S(v), b = S(w), lo = Math.max(s0, Math.min(a, b)), hi = Math.min(s1, Math.max(a, b))
      if (hi - lo < 0.05) continue
      const at = (s: number, off: number) => { const k = (s - a) / (b - a); return [v[0] + (w[0] - v[0]) * k + f.n.x * off, v[1], v[2] + (w[2] - v[2]) * k + f.n.z * off] }
      const [x, y] = a < b ? [lo, hi] : [hi, lo], add: number[][] = []
      if (Math.abs(x - a) > 0.01) add.push(at(x, 0))
      add.push(at(x, d), at(y, d))
      if (Math.abs(y - b) > 0.01) add.push(at(y, 0))
      fl.polygon = [...P.slice(0, i + 1), ...add, ...P.slice(i + 1)]
      break
    }
  }
}

/** Mur de la même pièce qui s'arrête à ce point, sans être dans la direction u. */
function cornerAt(p: Project, room: number, q: P2, u: P2) {
  let best: { k: WallFrame; end: 0 | 1 } | null = null, bd = 0.05
  for (const k of wallFrames(p)) {
    if (k.i !== room || k.w.free || Math.abs(cross(k.u, u)) < 0.5) continue
    for (const end of [0, 1] as const) { const d = dist(end ? k.b : k.a, q); if (d < bd) { bd = d; best = { k, end } } }
  }
  return best
}
/** Prolonge un mur de d au-delà de ce bout. */
const stretch = (c: { k: WallFrame; end: 0 | 1 }, d: number) => { const [a, b] = endpoints(c.k.w); if (c.end) setWall(c.k.w, a, add(b, c.k.u, d)); else setWall(c.k.w, add(a, c.k.u, -d), b) }

/** Appareillages posés sur la portion retirée. */
function dropEquipment(p: Project, f: WallFrame, s0: number, s1: number, gap: number) {
  const gone = new Set((p.equipments ?? []).filter((e) => {
    if (e.type === 'light_ceiling') return false
    const s = dot(sub(e, f.a), f.u), n = dot(sub(e, f.a), f.n)
    return s > s0 - 0.01 && s < s1 + 0.01 && n > -0.12 && n < gap + 0.12
  }).map((e) => e.id))
  if (!gone.size) return 0
  p.equipments = p.equipments!.filter((e) => !gone.has(e.id))
  for (const n of p.networks ?? []) for (const pt of n.points) if (pt.eq && gone.has(pt.eq)) delete pt.eq
  return gone.size
}

/** Supprime une partie de mur, des deux côtés de la cloison. Les deux pièces deviennent ouvertes l'une sur l'autre. */
export function removePart(p: Project, id: string, s0: number, s1: number): Done {
  const save = snap(p), r = takeOut(p, id, s0, s1)
  if (!r.ok) restore(p, save)
  return r
}
function takeOut(p: Project, id: string, s0: number, s1: number, bare = false): Done {
  let f = frame(p, id)
  if (!f) return { ok: false, why: 'Mur introuvable' }
  if (s0 < MIN) s0 = 0
  if (s1 > f.L - MIN) s1 = f.L
  if (s1 - s0 < (bare ? 0.001 : 0.02)) return { ok: false, why: 'Partie trop petite' }
  // les petits murs parasites des coins retirés partent avec : le coin est d'abord refermé
  // (sauf si on raccourcit seulement le mur : rien d'autre ne doit changer)
  const tips = [s0 === 0 ? f.a : null, s1 === f.L ? f.b : null], from = add(f.a, f.u, s0), to = add(f.a, f.u, s1)
  const ids = [id, ...facing(p, f, s0, s1).map((x) => x.g.w.id)]
  if (!bare) for (const k of strayWalls(p)) {
    const w = frame(p, k)
    if (w && !ids.includes(k) && tips.some((t) => t && ids.some((x) => { const g = frame(p, x); return g && g.i === w.i && [g.a, g.b].some((q) => dist(q, t) < 0.5 && (dist(q, w.a) < 0.03 || dist(q, w.b) < 0.03)) }))) absorb(p, k, true)
  }
  f = frame(p, id)
  if (!f) return { ok: false, why: 'Mur introuvable' }
  s0 = tips[0] ? 0 : dot(sub(from, f.a), f.u); s1 = tips[1] ? f.L : dot(sub(to, f.a), f.u)
  const L = f.L, faces = facing(p, f, s0, s1, bare ? 0.001 : 0.02).map((x) => {
    // au bout du mur, l'autre face part entière même si elle dépasse un peu
    const ga = dot(sub(x.g.a, f!.a), f!.u), gb = dot(sub(x.g.b, f!.a), f!.u), lo = Math.min(ga, gb), hi = Math.max(ga, gb)
    return { ...x, s0: s0 === 0 && lo < 0 && lo > -SMALL ? lo : x.s0, s1: s1 === L && hi > L && hi < L + SMALL ? hi : x.s1 }
  })
  for (const s of [s0, s1]) {
    const q = add(f.a, f.u, s), o = across(p, f, s) ?? faces.map((x) => across(p, x.g, dot(sub(q, x.g.a), x.g.u))).find((x) => x)
    if (o) return { ok: false, why: `${NAMES[o.category] ?? 'Une ouverture'} est à cheval sur la limite` }
  }
  const F = f
  const count = () => p.rooms.reduce((n, r) => n + r.doors.length + r.windows.length + r.openings.length, 0)
  const before = count(), depth = Math.max(0, ...faces.map((x) => x.gap)), eqs = dropEquipment(p, f, s0, s1, depth || (f.w.free ? 0.06 : 0))
  for (const x of [f, ...faces.map((x) => x.g)]) ensureFloor(p, p.rooms[x.i])
  // murs de côté : ils se rejoignent à travers l'épaisseur de la cloison retirée
  const joints: (() => void)[] = []
  for (const x of faces) for (const s of [x.s0, x.s1]) {
    const q = add(f!.a, f!.u, s), sg = dot(sub(q, x.g.a), x.g.u), onF = s < 0.05 ? f!.a : s > f!.L - 0.05 ? f!.b : null, onG = sg < 0.05 ? x.g.a : sg > x.g.L - 0.05 ? x.g.b : null
    const a = onF && cornerAt(p, F.i, onF, F.u), b = onG && cornerAt(p, x.g.i, onG, F.u)
    // le mur doit venir de sa pièce vers la cloison, pas la longer de l'autre côté
    const okA = a && dot(a.k.u, F.n) * (a.end ? 1 : -1) > 0, okB = b && dot(b.k.u, F.n) * (b.end ? 1 : -1) < 0
    if (okA && okB) joints.push(() => { stretch(a, x.gap / 2); stretch(b, x.gap / 2) })
    else if (okA) joints.push(() => stretch(a, x.gap))
    else if (okB) joints.push(() => stretch(b, x.gap))
  }
  const done = new Set<WallFrame>()
  for (const x of faces) {
    pushFloor(p.rooms[f.i], f, x.s0, x.s1, x.gap / 2)
    const a = dot(sub(add(f.a, f.u, x.s0), x.g.a), x.g.u), b = dot(sub(add(f.a, f.u, x.s1), x.g.a), x.g.u)
    pushFloor(p.rooms[x.g.i], x.g, Math.min(a, b), Math.max(a, b), x.gap / 2)
    if (!done.has(x.g)) { done.add(x.g); carve(p, x.g.w.id, Math.min(a, b), Math.max(a, b)) }
  }
  // le même mur enregistré une deuxième fois dans une autre pièce part aussi
  for (const k of copiesOf(p, id)) {
    const g = frame(p, k)
    if (!g || done.has(g)) continue
    // une copie plus longue garde ce qui dépasse, sauf un petit reste au bout
    const ga = dot(sub(g.a, f.a), f.u), gb = dot(sub(g.b, f.a), f.u), c0 = Math.min(ga, gb), c1 = Math.max(ga, gb)
    const x0 = s0 === 0 && c0 < 0 && c0 > -0.1 ? c0 : s0, x1 = s1 === L && c1 > L && c1 < L + 0.1 ? c1 : s1
    const a = dot(sub(add(f.a, f.u, x0), g.a), g.u), b = dot(sub(add(f.a, f.u, x1), g.a), g.u), lo = Math.max(0, Math.min(a, b)), hi = Math.min(g.L, Math.max(a, b))
    if (hi - lo > 0.001) { ensureFloor(p, p.rooms[g.i]); carve(p, k, lo, hi) }
  }
  const rest = carve(p, id, s0, s1)
  for (const j of joints) j()
  return { ok: true, id: rest[0] ?? null, gone: { ops: before - count(), eqs } }
}

/** Le même mur, vu du même côté, enregistré aussi dans une autre pièce (deux scans qui se recouvrent). */
export function copiesOf(p: Project, id: string): string[] {
  const f = frame(p, id)
  if (!f || f.w.free) return []
  return wallFrames(p).filter((g) => {
    if (g.i === f.i || g.w.free || dot(g.n, f.n) < 0.995) return false
    const da = dot(sub(g.a, f.a), f.n), db = dot(sub(g.b, f.a), f.n)
    if (Math.max(Math.abs(da), Math.abs(db)) > 0.08) return false
    const a = dot(sub(g.a, f.a), f.u), b = dot(sub(g.b, f.a), f.u)
    return Math.min(f.L, Math.max(a, b)) - Math.max(0, Math.min(a, b)) > 0.5 * Math.min(f.L, g.L)
  }).map((g) => g.w.id)
}

/** Raccourcit un bout de d mètres, sans dépasser une ouverture ; les autres murs ne bougent pas. */
export function cutEnd(p: Project, id: string, e: 0 | 1, d: number): { d: number; eqs: number; limit: string | null } {
  const f = frame(p, id)
  if (!f || d < 0.001) return { d: 0, eqs: 0, limit: null }
  let limit: string | null = null
  const range = () => (e ? [f.L - d, f.L] : [0, d])
  const copies = copiesOf(p, id).map((k) => frame(p, k)!), sides = [f, ...facing(p, f, ...(range() as [number, number]), 0.001).map((x) => x.g), ...copies]
  for (const g of sides) for (const { o } of opsOn(p.rooms[g.i], g)) {
    const s = dot(sub({ x: o.transform[12], z: o.transform[14] }, f.a), f.u), lo = s - o.width / 2, hi = s + o.width / 2, [a, b] = range()
    if (hi < a + 0.001 || lo > b - 0.001) continue
    d = Math.max(0, e ? f.L - hi : lo)
    limit = `Bloqué par ${o.category === 'door' ? 'une porte' : o.category === 'window' ? 'une fenêtre' : p.openingProps?.[o.id]?.posts ? 'une claustra' : 'une baie'} (${Math.round(o.width * 100)} cm)`
  }
  if (d < 0.001) return { d: 0, eqs: 0, limit }
  const [a, b] = range(), r = takeOut(p, id, a, b, true)
  return r.ok ? { d, eqs: r.gone.eqs, limit } : { d: 0, eqs: 0, limit: r.why }
}

/** Coupe le mur aux deux limites sans rien retirer ; renvoie la partie du milieu, qui se déplace alors seule. */
export function detach(p: Project, id: string, s0: number, s1: number): Done {
  const f = frame(p, id)
  if (!f) return { ok: false, why: 'Mur introuvable' }
  for (const s of [s0, s1]) { const o = across(p, f, s); if (o) return { ok: false, why: `${NAMES[o.category]} est à cheval sur la limite` } }
  const faces = facing(p, f, s0, s1).map((x) => { const a = dot(sub(add(f.a, f.u, s0), x.g.a), x.g.u), b = dot(sub(add(f.a, f.u, s1), x.g.a), x.g.u); return { id: x.g.w.id, g: x.g, a: Math.min(a, b), b: Math.max(a, b) } })
  for (const x of faces) for (const s of [x.a, x.b]) { const o = across(p, x.g, s); if (o) return { ok: false, why: `${NAMES[o.category]} est à cheval sur la limite` } }
  for (const x of faces) carve(p, x.id, x.a, x.b, true)
  const mid = add(f.a, f.u, (s0 + s1) / 2), ids = carve(p, id, s0, s1, true)
  return { ok: true, id: ids.find((k) => touches(frame(p, k)!, mid)) ?? ids[0], gone: { ops: 0, eqs: 0 } }
}

/** Remplace une partie du mur par un passage, ou par une claustra (poteaux sur un muret). */
export function openPart(p: Project, id: string, s0: number, s1: number, claustra: boolean): Done {
  const f = frame(p, id)
  if (!f) return { ok: false, why: 'Mur introuvable' }
  const w = s1 - s0
  if (w < 0.3) return { ok: false, why: 'Partie trop petite' }
  const sides = [{ f, a: s0, b: s1 }, ...facing(p, f, s0, s1).map((x) => { const a = dot(sub(add(f.a, f.u, s0), x.g.a), x.g.u), b = dot(sub(add(f.a, f.u, s1), x.g.a), x.g.u); return { f: x.g, a: Math.min(a, b), b: Math.max(a, b) } })]
  for (const x of sides) for (const s of [x.a, x.b]) { const o = across(p, x.f, s); if (o) return { ok: false, why: `${NAMES[o.category]} est à cheval sur la limite` } }
  let ops = 0
  for (const x of sides) { const inside = opsOn(p.rooms[x.f.i], x.f).filter((o) => o.s > x.a && o.s < x.b); ops += inside.length; dropOps(p, p.rooms[x.f.i], new Set(inside.map((o) => o.o.id))) }
  const eqs = dropEquipment(p, f, s0, s1, 0.2)
  const h = Math.max(0.3, f.h - 0.25), o = makeSurface('opening', add(f.a, f.u, s0), add(f.a, f.u, s1), h, floorLevel(p))
  o.parentId = id
  p.rooms[f.i].openings.push(o)
  if (claustra) (p.openingProps ??= {})[o.id] = { posts: clamp(Math.round(w / 0.4), 2, 12), base: 0.35 }
  return { ok: true, id: o.id, gone: { ops, eqs } }
}

/** Abscisses remarquables du mur : ses bouts, les cloisons qui le rencontrent, les bords des ouvertures. */
export function breaks(p: Project, id: string): { walls: number[]; all: number[] } {
  const f = frame(p, id)
  if (!f) return { walls: [], all: [] }
  const S = (q: P2) => dot(sub(q, f.a), f.u), w = [0, f.L]
  for (const x of facing(p, f, 0, f.L)) w.push(S(x.g.a), S(x.g.b))
  for (const k of wallFrames(p)) if (k.i === f.i && k.w.id !== id && Math.abs(cross(k.u, f.u)) > 0.34) for (const q of [k.a, k.b]) if (touches(f, q)) w.push(S(q))
  const tidy = (l: number[]) => l.filter((s) => s >= -1e-6 && s <= f.L + 1e-6).sort((a, b) => a - b).filter((s, i, t) => !i || s - t[i - 1] > 0.01)
  const ops = opsOn(p.rooms[f.i], f).flatMap((x) => [x.s - x.o.width / 2, x.s + x.o.width / 2])
  return { walls: tidy(w), all: tidy([...w, ...ops]) }
}

/** Partie proposée autour de l'endroit touché : jusqu'aux cloisons voisines, sinon un tronçon de mur. */
export function suggestPart(p: Project, id: string, s: number): { s0: number; s1: number } {
  const f = frame(p, id)!, b = breaks(p, id).walls
  const spans = b.slice(1).map((x, i) => ({ s0: b[i], s1: x })).filter((x) => x.s1 - x.s0 > 0.3 && x.s1 - x.s0 < f.L - 0.3)
  const hit = spans.sort((x, y) => Math.max(x.s0 - s, s - x.s1, 0) - Math.max(y.s0 - s, s - y.s1, 0))[0]
  const ops = opsOn(p.rooms[f.i], f).map((x) => ({ a: Math.max(0, x.s - x.o.width / 2), b: Math.min(f.L, x.s + x.o.width / 2) }))
  // une limite ne coupe jamais une porte ou une fenêtre : elle la prend entière
  const whole = (v: { s0: number; s1: number }) => ({ s0: Math.min(v.s0, ...ops.filter((o) => o.a < v.s0 && o.b > v.s0 + 0.02).map((o) => o.a)), s1: Math.max(v.s1, ...ops.filter((o) => o.b > v.s1 && o.a < v.s1 - 0.02).map((o) => o.b)) })
  if (hit) {
    // à côté d'une claustra déjà posée : ce qui reste du mur
    for (const x of opsOn(p.rooms[f.i], f)) if (p.openingProps?.[x.o.id]?.posts) {
      const a = x.s - x.o.width / 2, b = x.s + x.o.width / 2
      if (s >= b && b > hit.s0 && hit.s1 - b > 0.3) hit.s0 = b
      if (s <= a && a < hit.s1 && a - hit.s0 > 0.3) hit.s1 = a
    }
    return whole(hit)
  }
  // entre deux ouvertures : la portion pleine
  if (ops.length && !ops.some((o) => s > o.a && s < o.b)) {
    const v = { s0: Math.max(0, ...ops.filter((o) => o.b <= s).map((o) => o.b)), s1: Math.min(f.L, ...ops.filter((o) => o.a >= s).map((o) => o.a)) }
    if (v.s1 - v.s0 > 0.3) return v
  }
  const w = Math.min(f.L, Math.max(0.6, f.L / 2)), s0 = clamp(s - w / 2, 0, f.L - w)
  return whole({ s0, s1: s0 + w })
}

/** Limite tirée le long du mur : accrochée aux cloisons et aux ouvertures, sinon au centimètre. */
export function snapPart(p: Project, id: string, s: number, tol: number) {
  const f = frame(p, id)!, near = breaks(p, id).all.map((x) => ({ x, d: Math.abs(x - s) })).sort((a, b) => a.d - b.d)[0]
  return near && near.d < tol ? near.x : clamp(Math.round(s * 100) / 100, 0, f.L)
}

/** Petit mur du scan (retour de quelques centimètres) : le retire et referme le coin. */
export function absorb(p: Project, id: string, strict: boolean): boolean {
  const f = frame(p, id)
  if (!f || f.w.free || f.L > SMALL || opsOn(p.rooms[f.i], f).length) return false
  const r = p.rooms[f.i], all = wallFrames(p).filter((k) => k.i === f.i && !k.w.free && k.w.id !== id)
  const end = (q: P2) => all.flatMap((k) => ([0, 1] as const).map((e) => ({ k, e, d: dist(e ? k.b : k.a, q) }))).filter((x) => x.d < JOIN && x.k.L > f.L).sort((a, b) => a.d - b.d)[0]
  const A = end(f.a), B = end(f.b)
  if (!A || !B || A.k === B.k) return false
  const save = snap(p)
  const cut = () => { carve(p, id, 0, f.L); ensureFloor(p, r) }
  // sommets du sol le long du petit mur : réunis au nouveau coin
  const floors = (X: P2, from: P2[]) => { for (const fl of r.floors) if (fl.polygon) {
    let put = false
    const out = fl.polygon.flatMap((v) => { if (!from.some((q) => Math.hypot(v[0] - q.x, v[2] - q.z) < 0.06)) return [v]; if (put) return []; put = true; return [[X.x, v[1], X.z]] })
    if (out.length >= 3) fl.polygon = out
  } }
  const tip = (x: { k: WallFrame; e: 0 | 1 }) => (x.e ? x.k.b : x.k.a)
  const fits = (x: { k: WallFrame; e: 0 | 1 }, X: P2) => {
    const s = dot(sub(X, x.k.a), x.k.u)
    return (x.e ? s : x.k.L - s) > 0.1 && opsOn(r, x.k).every((o) => (x.e ? o.s + o.o.width / 2 <= s + 0.01 : o.s - o.o.width / 2 >= s - 0.01))
  }
  const den = cross(A.k.u, B.k.u)
  ensureFloor(p, r)
  if (Math.abs(den) > 0.17) {
    const X = add(A.k.a, A.k.u, cross(sub(B.k.a, A.k.a), B.k.u) / den)
    if (dist(X, tip(A)) > 0.6 || dist(X, tip(B)) > 0.6 || !fits(A, X) || !fits(B, X)) { restore(p, save); return false }
    const ta = tip(A), tb = tip(B)
    cut()
    for (const x of [A, B]) { const w = r.walls.find((k) => k.id === x.k.w.id)!; setWall(w, x.e ? x.k.a : X, x.e ? X : x.k.b); for (const n of p.niches ?? []) if (n.wallId === w.id && !x.e) n.s += dot(sub(x.k.a, X), x.k.u) }
    floors(X, [ta, tb, f.a, f.b])
    return true
  }
  // retour entre deux murs parallèles : le plus court s'aligne sur l'autre
  if (dot(A.k.n, B.k.n) < 0) return false
  const [K, M] = A.k.L >= B.k.L ? [A, B] : [B, A], d = dot(sub(K.k.a, M.k.a), M.k.n)
  if (strict && Math.abs(d) > 0.12) return false
  const tK = tip(K)
  cut()
  const t = wallTarget(p, M.k.w.id, true)
  if (!t || applyWall(p, t, { ...STILL, d })) { restore(p, save); return false }
  const m = frame(p, M.k.w.id)!, s = dot(sub(tK, m.a), m.u), now = add(m.a, m.u, s)
  if (!fits({ k: m, e: M.e }, now)) { restore(p, save); return false }
  const was = M.e ? m.b : m.a
  setWall(m.w, M.e ? m.a : now, M.e ? now : m.b)
  for (const n of p.niches ?? []) if (n.wallId === m.w.id && !M.e) n.s -= s
  floors(tK, [tK, was, f.a, f.b])
  return true
}

/** Supprime un mur entier. Un petit retour du scan disparaît et son coin se referme. */
export function removeWall(p: Project, id: string): Done {
  const f = frame(p, id)
  if (!f) {
    // un mur presque sans longueur n'a pas de repère : il s'efface simplement
    for (const r of p.rooms) r.walls = r.walls.filter((w) => w.id !== id)
    return { ok: true, id: null, gone: { ops: 0, eqs: 0 } }
  }
  if (absorb(p, id, false)) return { ok: true, id: null, gone: { ops: 0, eqs: 0 } }
  return removePart(p, id, 0, f.L)
}

/** Petits murs que le scan ajoute dans les coins : très courts, ou courts et de travers, sans ouverture. */
export function strayWalls(p: Project): string[] {
  const frames = wallFrames(p)
  return frames.filter((f) => {
    if (f.w.free || f.L > 0.3 || opsOn(p.rooms[f.i], f).length) return false
    if (f.L < 0.12) return true
    const big = frames.filter((k) => k.i === f.i && k.L > 0.8).sort((a, b) => b.L - a.L)[0]
    if (!big) return false
    const a = Math.abs(cross(big.u, f.u)), b = Math.abs(dot(big.u, f.u))
    return Math.min(a, b) > 0.07
  }).map((f) => f.w.id)
}

/** Ajoute un mur entre deux points. Un mur tracé à travers plusieurs pièces donne un mur dans chacune. */
export function addWall(p: Project, a: P2, b: P2): string[] {
  const L = dist(a, b)
  if (L < 0.1 || !p.rooms.length) return []
  const u = { x: (b.x - a.x) / L, z: (b.z - a.z) / L }, polys = p.rooms.map(roomPoly)
  const parts: { r: number; s0: number; s1: number }[] = []
  polys.forEach((P, r) => {
    if (!P) return
    const ts = [0, L]
    P.forEach((v, i) => {
      const w = P[(i + 1) % P.length], e = { x: w[0] - v[0], z: w[2] - v[2] }, q = sub({ x: v[0], z: v[2] }, a), den = cross(u, e)
      if (Math.abs(den) < 1e-6) return
      const t = cross(q, e) / den, k = cross(q, u) / den
      if (t > 0 && t < L && k >= 0 && k <= 1) ts.push(t)
    })
    ts.sort((x, y) => x - y)
    for (let i = 0; i + 1 < ts.length; i++) if (ts[i + 1] - ts[i] > 0.12 && pointInPoly(add(a, u, (ts[i] + ts[i + 1]) / 2), P)) parts.push({ r, s0: ts[i], s1: ts[i + 1] })
  })
  if (!parts.length) {
    // hors de toute pièce, ou sur la limite entre deux : rattaché à la plus proche
    const m = add(a, u, L / 2), d = (r: number) => Math.min(Infinity, ...(polys[r] ?? []).map((v, i, P) => { const w = P[(i + 1) % P.length], e = { x: w[0] - v[0], z: w[2] - v[2] }, k = clamp(((m.x - v[0]) * e.x + (m.z - v[2]) * e.z) / (e.x * e.x + e.z * e.z || 1), 0, 1); return Math.hypot(v[0] + e.x * k - m.x, v[2] + e.z * k - m.z) }))
    parts.push({ r: p.rooms.map((_, i) => i).sort((x, y) => d(x) - d(y))[0], s0: 0, s1: L })
  }
  const y = floorLevel(p)
  return parts.map(({ r, s0, s1 }) => {
    const room = p.rooms[r], hs = (room.walls.length ? room.walls : p.rooms.flatMap((x) => x.walls)).map((w) => w.height)
    const w: Surface = { ...makeSurface('wall', add(a, u, s0), add(a, u, s1), hs.length ? Math.max(...hs) : 2.5, y), free: true }
    ensureFloor(p, room)
    room.walls.push(w)
    return w.id
  })
}

/**
 * Copie d'un mur, parallèle et dans la même pièce : même hauteur, même composition, mêmes ouvertures.
 * La copie d'un mur extérieur est une cloison pleine. Rend null si la pièce n'a pas la place.
 */
export function duplicateWall(p: Project, id: string): string | null {
  const f = frame(p, id), poly = f && roomPoly(p.rooms[f.i])
  if (!f || !poly) return null
  const r = p.rooms[f.i], ext = !f.w.free && !facing(p, f, 0, f.L).length
  const near = wallFrames(p).filter((k) => k.i === f.i && Math.abs(cross(k.u, f.u)) < 0.1)
  // à 60 cm, puis 120… en sautant la place d'une copie précédente ; plus près dans une petite pièce
  const spots = [...[1, 2, 3, 4, 5, 6].map((k) => k * 0.6), 0.4, 0.3].flatMap((d) => (f.w.free ? [-d, d] : [-d])).filter((d) => {
    const m = add(add(f.a, f.u, f.L / 2), f.n, d)
    return pointInPoly(m, poly) && near.every((k) => { const s = dot(sub(m, k.a), k.u); return s < 0 || s > k.L || Math.abs(dot(sub(m, k.a), k.n)) > 0.24 })
  })
  if (!spots.length) return null
  const a = add(f.a, f.n, spots[0]), b = add(f.b, f.n, spots[0]), h = f.w.height, y = f.w.transform[13] - h / 2
  // la partie qui tient dans la pièce, celle du milieu
  const made = new Set(addWall(p, a, b)), parts = wallFrames(p).filter((k) => made.has(k.w.id))
  const main = parts.filter((k) => k.i === f.i).sort((x, z) => z.L - x.L)[0]
  for (const q of p.rooms) q.walls = q.walls.filter((w) => !made.has(w.id) || w.id === main?.w.id)
  if (!main) return null
  const w = main.w, off = spots[0]
  w.height = h; w.transform[13] = y + h / 2
  if (p.wallThickness?.[id] != null) p.wallThickness[w.id] = p.wallThickness[id]
  // la composition est la même ; les défauts relevés et les notes restent au mur d'origine
  const info = p.wallInfo?.[id]
  if (info) p.wallInfo![w.id] = JSON.parse(JSON.stringify({ layers: info.layers, bearing: 'no' }))
  if (!ext) for (const { o, s } of opsOn(r, f)) {
    const q = add(add(f.a, f.u, s), f.n, off), k = dot(sub(q, main.a), main.u)
    if (k - o.width / 2 < 0.02 || k + o.width / 2 > main.L - 0.02) continue
    const c: Surface = { ...o, id: crypto.randomUUID(), parentId: w.id, transform: [...o.transform] }
    c.transform[12] = q.x; c.transform[14] = q.z
    r[KINDS.find((x) => r[x].includes(o))!].push(c)
    const props = p.openingProps?.[o.id]
    if (props) { p.openingProps![c.id] = { ...props }; delete p.openingProps![c.id].outside }
  }
  return w.id
}

/** Cloison perpendiculaire partant du mur, à l'abscisse s, vers l'intérieur de la pièce. */
export function addAcross(p: Project, wallId: string, s: number): string | null {
  const f = frame(p, wallId)
  if (!f || f.w.free) return null
  const a = add(f.a, f.u, clamp(s, Math.min(0.1, f.L / 2), Math.max(f.L - 0.1, f.L / 2))), n = { x: -f.n.x, z: -f.n.z }
  let room = Infinity
  for (const k of wallFrames(p)) if (k.i === f.i && k !== f) {
    const den = cross(n, k.u)
    if (Math.abs(den) < 0.1) continue
    const t = cross(sub(k.a, a), k.u) / den, q = cross(sub(k.a, a), n) / den
    if (t > 0.05 && q > -0.02 && q < k.L + 0.02) room = Math.min(room, t)
  }
  return addWall(p, a, add(a, n, Math.max(0.2, Math.min(1.2, room - 0.6))))[0] ?? null
}

/** Partage en deux chaque pièce qu'une suite de cloisons libres traverse d'un bord à l'autre ; renvoie les noms des pièces créées. */
export function closeRooms(p: Project): string[] {
  const made: string[] = []
  for (let i = 0; i < p.rooms.length; i++) for (let guard = 0; guard < 8; guard++) { const n = divide(p, i); if (!n) break; made.push(n) }
  return made
}

function divide(p: Project, ri: number): string | null {
  const r = p.rooms[ri], frees = wallFrames(p).filter((f) => f.i === ri && f.w.free), P = roomPoly(r)
  if (!frees.length || !P) return null
  const V = P.map((v) => ({ x: v[0], z: v[2] })), n = V.length
  const edge = (q: P2) => { let best = -1, bd = 0.04; for (let i = 0; i < n; i++) { const a = V[i], b = V[(i + 1) % n], L = dist(a, b); if (L < 1e-6) continue; const u = { x: (b.x - a.x) / L, z: (b.z - a.z) / L }, s = clamp(dot(sub(q, a), u), 0, L), d = dist(add(a, u, s), q); if (d < bd) { bd = d; best = i } } return best }
  // suites de cloisons d'un bord de la pièce à l'autre
  const paths: { pts: P2[]; ws: WallFrame[] }[] = []
  const walk = (pts: P2[], ws: WallFrame[]) => {
    const q = pts[pts.length - 1]
    if (edge(q) >= 0) { paths.push({ pts, ws }); return }
    for (const f of frees) if (!ws.includes(f)) { if (dist(f.a, q) < 0.04) walk([...pts, f.b], [...ws, f]); else if (dist(f.b, q) < 0.04) walk([...pts, f.a], [...ws, f]) }
  }
  for (const f of frees) { if (edge(f.a) >= 0) walk([f.a, f.b], [f]); if (edge(f.b) >= 0) walk([f.b, f.a], [f]) }
  for (const path of paths) { const save = snap(p), name = divideBy(p, ri, V, path.pts, path.ws, edge); if (name) return name; restore(p, save) }
  return null
}

function divideBy(p: Project, ri: number, V: P2[], pts: P2[], ws: WallFrame[], edge: (q: P2) => number): string | null {
  const r = p.rooms[ri], n = V.length, S = pts[0], E = pts[pts.length - 1], i = edge(S), j = edge(E), ids = new Set(ws.map((f) => f.w.id))
  const t = p.wallThickness?.[ws[0].w.id] ?? settingsOf(p).wallInt ?? 0.1
  const inter = (a: P2, u: P2, b: P2, v: P2) => { const d = cross(u, v); return Math.abs(d) < 0.17 ? null : add(a, u, cross(sub(b, a), v) / d) }
  const dirOf = (a: P2, b: P2) => { const L = dist(a, b) || 1; return { x: (b.x - a.x) / L, z: (b.z - a.z) / L } }
  // contour de chaque côté, de S à E puis retour par la cloison décalée d'une demi-épaisseur
  const half = (from: P2, to: P2, ei: number, ej: number, line: P2[]) => {
    const L: P2[] = []
    if (ei !== ej || dist(V[ei], to) < dist(V[ei], from)) for (let k = (ei + 1) % n; ; k = (k + 1) % n) { L.push(V[k]); if (k === ej) break }
    const raw = [from, ...L, to, ...line.slice(1, -1).reverse()]
    if (raw.length < 3) return null
    let p0 = V[ei], p1 = V[(ej + 1) % n]
    while (L.length > 1 && dist(L[0], from) < t * 0.75) p0 = L.shift()!
    while (L.length > 1 && dist(L[L.length - 1], to) < t * 0.75) p1 = L.pop()!
    const poly3 = raw.map((q) => [q.x, 0, q.z]), u0 = dirOf(line[0], line[1]), m0 = add(line[0], u0, dist(line[0], line[1]) / 2), nn = { x: -u0.z, z: u0.x }
    const sg = pointInPoly(add(m0, nn, 0.02), poly3) ? 1 : pointInPoly(add(m0, nn, -0.02), poly3) ? -1 : 0
    if (!sg) return null
    const segs = line.slice(1).map((b, k) => { const u = dirOf(line[k], b); return { a: add(line[k], { x: -u.z, z: u.x }, (sg * t) / 2), u } })
    const eS = L.length ? dirOf(p0, L[0]) : dirOf(V[ei], V[(ei + 1) % n]), eE = L.length ? dirOf(L[L.length - 1], p1) : eS
    const q0 = inter(segs[0].a, segs[0].u, L[0] ?? from, eS), q1 = inter(segs[segs.length - 1].a, segs[segs.length - 1].u, L[L.length - 1] ?? to, eE)
    const mid = segs.slice(1).map((s, k) => inter(segs[k].a, segs[k].u, s.a, s.u))
    if (!q0 || !q1 || mid.some((q) => !q)) return null
    const face = [q0, ...(mid as P2[]), q1]
    return { face, poly: [q0, ...L, q1, ...(mid as P2[]).slice().reverse()] }
  }
  const h1 = half(S, E, i, j, pts), h2 = half(E, S, j, i, [...pts].reverse())
  if (!h1 || !h2) return null
  const areaOf = (q: P2[]) => polygonArea(q.map((v) => [v.x, 0, v.z]))
  if (areaOf(h1.poly) < 0.25 || areaOf(h2.poly) < 0.25) return null
  const [A, B] = areaOf(h1.poly) >= areaOf(h2.poly) ? [h1, h2] : [h2, h1]

  // murs de la pièce : coupés là où la cloison arrive
  for (const q of [S, E]) for (const f of wallFrames(p)) if (f.i === ri && !f.w.free && touches(f, q, 0.05)) {
    const s = dot(sub(q, f.a), f.u)
    if (s < 0.02 || s > f.L - 0.02) continue
    const o = opsOn(r, f).find((x) => Math.abs(x.s - s) < x.o.width / 2 + t / 2)
    if (o) return null
    if (s > MIN && s < f.L - MIN) carve(p, f.w.id, s, s, true)
  }
  const polyOf = (h: { poly: P2[] }) => h.poly.map((v) => [v.x, 0, v.z])
  const pa = polyOf(A), pb = polyOf(B)
  const away = (q: P2, Q: P2[]) => Math.min(...Q.map((v, k) => { const w = Q[(k + 1) % Q.length], L = dist(v, w); if (L < 1e-6) return dist(v, q); const u = dirOf(v, w); return dist(add(v, u, clamp(dot(sub(q, v), u), 0, L)), q) }))
  const inB = (q: P2) => (pointInPoly(q, pb) ? true : pointInPoly(q, pa) ? false : away(q, B.poly) < away(q, A.poly))
  const y = r.floors.find((f) => f.polygon)?.polygon?.[0]?.[1] ?? floorLevel(p)
  const room: Room = { ...r, id: crypto.randomUUID(), name: freshName(p, r.name), walls: [], doors: [], windows: [], openings: [], floors: [], objects: [] }
  // position de chaque mur jugée juste à l'intérieur de la pièce
  const frames = wallFrames(p).filter((f) => f.i === ri), sideOf = new Map<string, boolean>()
  for (const f of frames) if (!ids.has(f.w.id)) sideOf.set(f.w.id, inB(add(add(f.a, f.u, f.L / 2), f.n, f.w.free ? 0 : -0.05)))
  for (const f of frames) {
    if (f.w.free) continue
    const h = sideOf.get(f.w.id) ? B : A, ends = [f.a, f.b].map((q) => { const c = [h.face[0], h.face[h.face.length - 1]].find((k) => dist(k, q) < t && [S, E].some((x) => dist(x, q) < 0.03)); return c ?? q })
    if (dist(ends[0], f.a) + dist(ends[1], f.b) > 1e-9 && dot(sub(ends[1], ends[0]), f.u) > 0.02) { for (const m of p.niches ?? []) if (m.wallId === f.w.id) m.s -= dot(sub(ends[0], f.a), f.u); setWall(f.w, ends[0], ends[1]) }
  }
  // ouvertures de la cloison tracée : sur la face de la pièce d'origine
  const carried = new Set<string>()
  const face = (h: typeof A, keep: boolean) => ws.map((f) => {
    // le segment de face parallèle à cette cloison, du même côté
    const m = add(f.a, f.u, f.L / 2)
    let best = 0, bd = Infinity
    for (let k = 0; k + 1 < h.face.length; k++) { const c = { x: (h.face[k].x + h.face[k + 1].x) / 2, z: (h.face[k].z + h.face[k + 1].z) / 2 }, d = dist(c, m); if (d < bd) { bd = d; best = k } }
    const a = h.face[best], b = h.face[best + 1], w: Surface = { ...makeSurface('wall', a, b, f.h, f.w.transform[13] - f.h / 2), id: keep ? f.w.id : crypto.randomUUID() }
    if (keep) {
      const u = dirOf(a, b)
      for (const { o } of opsOn(r, f)) { carried.add(o.id); const q = add(a, u, dot(sub({ x: o.transform[12], z: o.transform[14] }, a), u)); o.transform[12] = q.x; o.transform[14] = q.z }
      for (const m2 of p.niches ?? []) if (m2.wallId === f.w.id) m2.s = dot(sub(add(f.a, f.u, m2.s), a), u)
    } else {
      if (p.wallThickness?.[f.w.id] != null) p.wallThickness[w.id] = p.wallThickness[f.w.id]
      const inf = p.wallInfo?.[f.w.id]
      if (inf) p.wallInfo![w.id] = { ...inf, layers: [...inf.layers].reverse() }
    }
    return w
  })
  const fa = face(A, true), fb = face(B, false)
  room.walls = [...r.walls.filter((w) => sideOf.get(w.id)), ...fb]
  r.walls = [...r.walls.filter((w) => !ids.has(w.id) && !sideOf.get(w.id)), ...fa]
  for (const k of KINDS) {
    const go = (o: Surface) => { if (carried.has(o.id)) return false; const f = frames.find((x) => !ids.has(x.w.id) && opsOn({ ...r, doors: [o], windows: [], openings: [] }, x).length); return f ? !!sideOf.get(f.w.id) : inB({ x: o.transform[12], z: o.transform[14] }) }
    room[k] = r[k].filter(go); r[k] = r[k].filter((o) => !room[k].includes(o))
  }
  room.objects = r.objects.filter((o) => inB({ x: o.transform[12], z: o.transform[14] })); r.objects = r.objects.filter((o) => !room.objects.includes(o))
  const floor = (h: typeof A): Surface => ({ id: crypto.randomUUID(), category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, y, 0, 1], polygon: h.poly.map((v) => [v.x, y, v.z]) })
  r.floors = [floor(A)]; room.floors = [floor(B)]
  if (p.works?.[r.id]) p.works[room.id] = JSON.parse(JSON.stringify(p.works[r.id]))
  p.rooms.splice(ri + 1, 0, room)
  return room.name
}

export function freshName(p: Project, name: string) {
  const base = name.replace(/ \d+$/, '')
  for (let k = 2; ; k++) if (!p.rooms.some((r) => r.name === `${base} ${k}`)) return `${base} ${k}`
}

/** Emprise de la cloison dans le repère du mur (le long de sa normale), pour montrer la partie choisie. */
export function partDepth(p: Project, id: string, s0: number, s1: number): [number, number] {
  const f = frame(p, id)
  if (!f) return [0, 0.1]
  const st = settingsOf(p), own = p.wallThickness?.[id]
  if (f.w.free) { const t = own ?? st.wallInt ?? 0.1; return [-t / 2, t / 2] }
  const g = facing(p, f, s0, s1).map((x) => x.gap)
  if (!g.length) return [0, own ?? st.wallExt ?? 0.2]
  const gap = Math.max(...g), t = own ?? Math.max(st.wallInt ?? 0.1, gap)
  return [gap / 2 - t / 2, gap / 2 + t / 2]
}

/**
 * Point d'un mur qu'on dessine : coins, murs proches, puis l'orientation du logement depuis le point précédent.
 * on : le point est posé sur un mur.
 */
export function snapWallPoint(p: Project, w: P2, prev: P2 | null, tol: number): { q: P2; on: boolean } {
  const frames = wallFrames(p)
  let best: P2 | null = null, bd = tol
  for (const f of frames) for (const c of [f.a, f.b]) { const d = dist(c, w); if (d < bd) { bd = d; best = c } }
  if (best && (!prev || dist(best, prev) > 0.05)) return { q: { ...best }, on: true }
  const cm = (v: number) => Math.round(v * 100) / 100
  if (prev) {
    const axis = mainAxis(frames) ?? 0, d = sub(w, prev), L = Math.hypot(d.x, d.z), q = Math.PI / 2, rel = Math.atan2(d.z, d.x) - axis, off = rel - q * Math.round(rel / q)
    if (L > 0.02 && Math.abs(off) < 0.12) {
      const a = axis + q * Math.round(rel / q), u = { x: Math.cos(a), z: Math.sin(a) }, len = dot(d, u)
      let hit: number | null = null
      for (const f of frames) {
        const den = cross(u, f.u)
        if (Math.abs(den) < 0.17) continue
        const s = cross(sub(f.a, prev), f.u) / den, k = cross(sub(f.a, prev), u) / den
        if (s > 0.05 && k > -0.02 && k < f.L + 0.02 && Math.abs(s - len) < tol * 1.5 && (hit === null || Math.abs(s - len) < Math.abs(hit - len))) hit = s
      }
      return { q: add(prev, u, hit ?? cm(len)), on: hit !== null }
    }
  }
  let on: P2 | null = null, od = tol
  for (const f of frames) {
    const s = dot(sub(w, f.a), f.u), d = Math.abs(dot(sub(w, f.a), f.n))
    if (s >= 0 && s <= f.L && d < od) { od = d; on = add(f.a, f.u, clamp(cm(s), 0, f.L)) }
  }
  return on ? { q: on, on: true } : { q: { x: cm(w.x), z: cm(w.z) }, on: false }
}
