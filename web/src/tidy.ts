// Remettre d'aplomb un plan emmêlé (sans affichage) : pièces scannées deux fois au même endroit,
// et coins où le scan a laissé plusieurs petits murs.
import clip, { type MultiPolygon, type Ring } from 'polygon-clipping'
import type { Project, Surface } from './types'
import { dist, polygonArea, type P2 } from './geometry'
import { pointInPoly, roomPoly, samePlace, wallFrames, type WallFrame } from './arch'
import { absorb, strayWalls } from './build'
import { add, applyWall, connect, cross, dot, nextReach, opsOn, setWall, STILL, sub, wallTarget } from './walls'

const KINDS = ['doors', 'windows', 'openings'] as const
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))
export const ringOf = (P: number[][]): Ring => P.map((v) => [v[0], v[2]])
export const areaOf = (r: Ring) => polygonArea(r.map((v) => [v[0], 0, v[1]]))
export const total = (m: MultiPolygon) => m.reduce((s, q) => s + areaOf(q[0]) - q.slice(1).reduce((a, h) => a + areaOf(h), 0), 0)
/** Opération sur des contours, au dixième de millimètre ; en cas de contours presque confondus, un second essai les décale d'un rien. */
export function op(k: 'intersection' | 'difference' | 'union', a: Ring, ...b: Ring[]): MultiPolygon {
  for (const j of [0, 1, 2, 3]) {
    const put = (r: Ring, n: number): [Ring] => [r.map(([x, z]) => [Math.round(x * 1e4) / 1e4 + j * n * 1.7e-5, Math.round(z * 1e4) / 1e4 + j * n * 2.3e-5])]
    try { return clip[k](put(a, 0), ...b.map((r, i) => put(r, i + 1))) } catch { /* essai suivant */ }
  }
  return []
}
/** Bandes de largeur 2d posées sur le contour : avec lui, elles l'élargissent de d. */
const rim = (r: Ring, d: number): Ring[] => r.flatMap((a, i): Ring[] => {
  const b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (L < 1e-4) return []
  const ux = ((b[0] - a[0]) / L) * d, uz = ((b[1] - a[1]) / L) * d
  return [[[a[0] - ux - uz, a[1] - uz + ux], [b[0] + ux - uz, b[1] + uz + ux], [b[0] + ux + uz, b[1] + uz - ux], [a[0] - ux + uz, a[1] - uz - ux]]]
})

// ---------- Pièces qui se recouvrent ----------

/** Deux pièces dont les sols se recouvrent. rooms[0] : celle qui a le plus de raisons de garder la zone. */
export interface Overlap { rooms: [string, string]; names: [string, string]; area: number }

export function overlaps(p: Project): Overlap[] {
  const out: Overlap[] = []
  for (let i = 0; i < p.rooms.length; i++) for (let j = i + 1; j < p.rooms.length; j++) {
    const a = roomPoly(p.rooms[i]), b = roomPoly(p.rooms[j])
    if (!a || !b) continue
    const area = total(op('intersection', ringOf(a), ringOf(b)))
    if (area < 0.3) continue
    // celle dont un mur sépare déjà la zone du reste de l'autre pièce la garde de préférence
    const [x, y] = border(p, i, j) >= border(p, j, i) ? [i, j] : [j, i]
    out.push({ rooms: [p.rooms[x].id, p.rooms[y].id], names: [p.rooms[x].name, p.rooms[y].name], area })
  }
  return out
}

/** Sol de `other` une fois la zone laissée à `owner`. */
function rest(p: Project, owner: number, other: number): Ring | null {
  const O = ringOf(roomPoly(p.rooms[owner])!), K = ringOf(roomPoly(p.rooms[other])!)
  // la marge évite de garder un liseré quand les deux scans diffèrent de quelques centimètres
  const left = op('difference', K, O, ...rim(O, 0.07)).sort((a, b) => areaOf(b[0]) - areaOf(a[0]))[0]?.[0]
  if (!left || areaOf(left) < 0.5) return null
  const onEdge = ([x, z]: [number, number]): [number, number] => {
    let best: [number, number] = [x, z], bd = 0.11
    O.forEach((a, i) => {
      const b = O[(i + 1) % O.length], ex = b[0] - a[0], ez = b[1] - a[1], k = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)))
      const q: [number, number] = [a[0] + ex * k, a[1] + ez * k], d = Math.hypot(q[0] - x, q[1] - z)
      if (d < bd) { bd = d; best = q }
    })
    return best
  }
  const ring = left.slice(0, -1).map((v) => onEdge(v as [number, number]))
  // sommets confondus ou alignés
  const tidy = ring.filter((v, i) => { const n = ring[(i + 1) % ring.length]; return Math.hypot(v[0] - n[0], v[1] - n[1]) > 0.02 })
  const out = tidy.filter((v, i) => { const a = tidy[(i + tidy.length - 1) % tidy.length], b = tidy[(i + 1) % tidy.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return Math.abs((b[0] - a[0]) * (v[1] - a[1]) - (b[1] - a[1]) * (v[0] - a[0])) / L > 0.004 })
  return out.length >= 3 ? out : null
}

/** Part de la nouvelle limite entre les deux pièces où un mur existe déjà (m). */
function border(p: Project, owner: number, other: number): number {
  const K = rest(p, owner, other), O = ringOf(roomPoly(p.rooms[owner])!)
  if (!K) return -1
  const near = (q: P2, r: Ring) => r.some((a, i) => { const b = r[(i + 1) % r.length]; return away(q, { x: a[0], z: a[1] }, { x: b[0], z: b[1] }) < 0.05 })
  let n = 0
  const frames = wallFrames(p).filter((f) => f.i === owner || f.i === other)
  K.forEach((a, i) => {
    const b = K[(i + 1) % K.length], L = Math.hypot(b[0] - a[0], b[1] - a[1])
    for (let s = 0.05; s < L; s += 0.1) {
      const q = { x: a[0] + ((b[0] - a[0]) * s) / L, z: a[1] + ((b[1] - a[1]) * s) / L }
      if (near(q, O) && frames.some((f) => away(q, f.a, f.b) < 0.12 && Math.abs(cross(f.u, { x: (b[0] - a[0]) / L, z: (b[1] - a[1]) / L })) < 0.2)) n += 0.1
    }
  })
  return n
}
function away(q: P2, a: P2, b: P2) {
  const e = sub(b, a), k = Math.max(0, Math.min(1, dot(sub(q, a), e) / (dot(e, e) || 1)))
  return dist(q, add(a, e, k))
}

/** Laisse la zone commune à une seule pièce : l'autre s'arrête à la limite, et les murs en double disparaissent. */
export function giveZone(p: Project, ownerId: string, otherId: string): boolean {
  const oi = p.rooms.findIndex((r) => r.id === ownerId), ki = p.rooms.findIndex((r) => r.id === otherId)
  if (oi < 0 || ki < 0 || !roomPoly(p.rooms[oi]) || !roomPoly(p.rooms[ki])) return false
  const ring = rest(p, oi, ki)
  if (!ring) return false
  const O = p.rooms[oi], K = p.rooms[ki], frames = wallFrames(p), mine = frames.filter((f) => f.i === ki), theirs = frames.filter((f) => f.i === oi)
  const edges = ring.map((a, i) => { const b = ring[(i + 1) % ring.length]; return { a: { x: a[0], z: a[1] }, b: { x: b[0], z: b[1] } } })
  const zone = roomPoly(O)!, inZone = (q: P2) => pointInPoly(q, zone) || zone.some((v, i) => { const w = zone[(i + 1) % zone.length]; return away(q, { x: v[0], z: v[2] }, { x: w[0], z: w[2] }) < 0.1 })
  /** ce point du mur borde encore la pièce réduite */
  const borders = (q: P2, u: P2) => edges.some((e) => { const L = dist(e.a, e.b); return L > 0.05 && Math.abs(cross(sub(e.b, e.a), u)) / L < 0.2 && away(q, e.a, e.b) < 0.13 })
  const ops = mine.map((f) => opsOn(K, f).map((x) => x.o))
  const give = (o: Surface, wall: string) => { for (const k of KINDS) if (K[k].includes(o)) { K[k] = K[k].filter((x) => x !== o); O[k].push(o); o.parentId = wall } }
  const drop = (o: Surface) => { for (const k of KINDS) K[k] = K[k].filter((x) => x !== o); if (p.openingProps) delete p.openingProps[o.id] }
  const widen = (x: Surface, o: Surface) => { if (x.category === 'opening' && o.category === 'opening' && o.width > x.width + 0.02) { x.transform = [...o.transform]; x.width = o.width; x.height = o.height } }
  mine.forEach((f, i) => {
    // ce que ce mur borde encore de la pièce réduite
    let lo = Infinity, hi = -Infinity
    for (let k = 0, n = Math.max(2, Math.ceil(f.L / 0.02)); k <= n; k++) {
      const x = (f.L * k) / n, q = add(f.a, f.u, x)
      if (!inZone(q) || (!f.w.free && borders(q, f.u))) { lo = Math.min(lo, x); hi = Math.max(hi, x) }
    }
    if (lo < 0.12) lo = 0
    if (hi > f.L - 0.12) hi = f.L
    const twin = theirs.find((g) => Math.abs(cross(g.u, f.u)) < 0.15 && Math.abs(dot(sub(add(f.a, f.u, f.L / 2), g.a), g.n)) < 0.15 && [f.a, f.b].map((q) => dot(sub(q, g.a), g.u)).some((_, __, s) => Math.min(g.L, Math.max(...s)) - Math.max(0, Math.min(...s)) > 0.3 * Math.min(f.L, g.L)))
    if (hi - lo < Math.min(0.2, f.L * 0.5)) {
      K.walls = K.walls.filter((w) => w !== f.w)
      if (twin) {
        for (const o of ops[i]) { const x = KINDS.flatMap((k) => O[k]).find((q) => samePlace(q, o)); if (!x) give(o, twin.w.id); else { widen(x, o); drop(o) } }
        for (const k of ['wallInfo', 'wallThickness'] as const) { const m = p[k] as Record<string, unknown> | undefined; if (m?.[f.w.id] !== undefined) { m[twin.w.id] ??= m[f.w.id]; delete m[f.w.id] } }
        for (const n of p.niches ?? []) if (n.wallId === f.w.id) { n.s = dot(sub(add(f.a, f.u, n.s), twin.a), twin.u); n.wallId = twin.w.id }
      } else { O.walls.push(f.w); for (const o of ops[i]) give(o, f.w.id) }
      return
    }
    // le bout qui dépasse dans l'autre pièce : coupé s'il y est déjà dessiné, sinon laissé à cette pièce
    for (const [a, b] of [[0, lo], [hi, f.L]]) if (b - a > 0.1) {
      const m = add(f.a, f.u, (a + b) / 2)
      if (!theirs.some((g) => Math.abs(cross(g.u, f.u)) < 0.15 && away(m, g.a, g.b) < 0.15)) { const w = copy(f.w); w.id = crypto.randomUUID(); setWall(w, add(f.a, f.u, a), add(f.a, f.u, b)); O.walls.push(w) }
    }
    if (lo > 0 || hi < f.L) { setWall(f.w, add(f.a, f.u, lo), add(f.a, f.u, hi)); for (const n of p.niches ?? []) if (n.wallId === f.w.id) n.s -= lo }
    // même passage vu des deux côtés : la même largeur de chaque côté
    if (twin) for (const o of ops[i]) {
      const x = O.openings.find((q) => samePlace(q, o))
      if (x) { widen(o, x); widen(x, o) }
    }
  })
  const fl = K.floors.find((x) => x.polygon && x.polygon.length >= 3), y = fl?.polygon?.[0][1] ?? 0
  if (fl) fl.polygon = ring.map(([x, z]) => [x, y, z])
  // le mur de la limite rejoint celui qu'il manquait de quelques centimètres
  for (const id of O.walls.map((w) => w.id)) for (const e of [0, 1] as const) {
    const t = wallTarget(p, id, true)
    if (!t || !t.faces.some((x) => x.f.i === ki)) continue
    const d = nextReach(p, t, e)
    if (d && !d.also && d.d < 0.35) connect(p, t, e)
  }
  return true
}

// ---------- Petits murs d'un coin ----------

const SMALL = 0.35
const LINK = 0.15
interface Tip { f: WallFrame; e: 0 | 1 }
const at = (t: Tip) => (t.e ? t.f.b : t.f.a)

/** Groupes de petits murs qui se touchent, avec les bouts des vrais murs qu'ils relient. */
function clusters(p: Project): { room: number; small: WallFrame[]; tips: Tip[] }[] {
  const frames = wallFrames(p).filter((f) => !f.w.free), stray = new Set(strayWalls(p)), out: { room: number; small: WallFrame[]; tips: Tip[] }[] = []
  p.rooms.forEach((r, room) => {
    const own = frames.filter((f) => f.i === room), small = own.filter((f) => f.L < SMALL && !opsOn(r, f).length), left = new Set(small)
    const meet = (a: WallFrame, b: WallFrame) => Math.min(away(a.a, b.a, b.b), away(a.b, b.a, b.b), away(b.a, a.a, a.b), away(b.b, a.a, a.b)) < 0.06
    for (const s of small) {
      if (!left.delete(s)) continue
      const g = [s]
      for (let i = 0; i < g.length; i++) for (const k of [...left]) if (meet(g[i], k)) { left.delete(k); g.push(k) }
      if (!g.some((k) => stray.has(k.w.id))) continue
      const tips = own.filter((f) => !g.includes(f)).flatMap((f) => ([0, 1] as const).flatMap((e): (Tip & { d: number })[] => { const d = Math.min(...g.flatMap((k) => [dist(k.a, e ? f.b : f.a), dist(k.b, e ? f.b : f.a)])); return d < LINK ? [{ f, e, d }] : [] }))
      out.push({ room, small: g, tips })
    }
  })
  return out
}

/** Remplace un groupe de petits murs par un coin franc, sans jamais laisser plus de murs qu'avant. */
function solve(p: Project, c: { room: number; small: WallFrame[]; tips: Tip[] }): boolean {
  const r = p.rooms[c.room], ids = new Set(c.small.map((f) => f.w.id)), save = copy(p)
  if ((p.niches ?? []).some((n) => ids.has(n.wallId))) return false
  const back = () => { for (const k of ['rooms', 'niches', 'equipments', 'networks', 'furniture'] as const) if (save[k]) Object.assign(p, { [k]: save[k] }); return false }
  if (c.tips.length < 2) {
    // un bout de mur isolé ne relie rien ; un groupe qui finit dans le vide reste tel quel
    if (c.small.length > 1) return false
    r.walls = r.walls.filter((w) => !ids.has(w.id))
    return true
  }
  // les deux bouts les plus éloignés l'un de l'autre sont ceux que le groupe relie
  let A = c.tips[0], B = c.tips[1], far = -1
  for (const x of c.tips) for (const y of c.tips) if (x.f !== y.f && dist(at(x), at(y)) > far) { far = dist(at(x), at(y)); A = x; B = y }
  if (far < 0) return false
  const fits = (t: Tip, X: P2) => { const s = dot(sub(X, t.f.a), t.f.u); return (t.e ? s : t.f.L - s) > 0.1 && opsOn(r, t.f).every((o) => (t.e ? o.s + o.o.width / 2 <= s + 0.02 : o.s - o.o.width / 2 >= s - 0.02)) }
  const put = (t: Tip, X: P2) => { const w = r.walls.find((k) => k.id === t.f.w.id)!; for (const n of p.niches ?? []) if (n.wallId === w.id && !t.e) n.s += dot(sub(t.f.a, X), t.f.u); setWall(w, t.e ? t.f.a : X, t.e ? X : t.f.b) }
  const old = [...c.small.flatMap((f) => [f.a, f.b]), at(A), at(B)]
  /** sommets du sol le long du groupe : remplacés par le nouveau tracé, dans l'ordre du contour */
  const floor = (path: P2[]) => { for (const fl of r.floors) if (fl.polygon) {
    const P = fl.polygon, n = P.length, hit = P.map((v) => old.some((q) => Math.hypot(v[0] - q.x, v[2] - q.z) < 0.09)), from = hit.findIndex((h, i) => h && !hit[(i + n - 1) % n])
    if (from < 0) continue
    const seq = P.map((_, i) => (from + i) % n), last = Math.max(...seq.map((i, k) => (hit[i] ? k : -1))), keep = seq.slice(last + 1).map((i) => P[i])
    // le reste du contour arrive par le premier point : on oriente le tracé dans ce sens
    const prev = P[(from + n - 1) % n], d = (q: P2) => Math.hypot(prev[0] - q.x, prev[2] - q.z), way = d(path[0]) <= d(path[path.length - 1]) ? path : [...path].reverse()
    if (keep.length + way.length >= 3) fl.polygon = [...way.map((q) => [q.x, P[0][1], q.z]), ...keep]
  } }
  const den = cross(A.f.u, B.f.u)
  r.walls = r.walls.filter((w) => !ids.has(w.id))
  if (Math.abs(den) > 0.17) {
    const X = add(A.f.a, A.f.u, cross(sub(B.f.a, A.f.a), B.f.u) / den)
    if (dist(X, at(A)) > 0.6 || dist(X, at(B)) > 0.6 || !fits(A, X) || !fits(B, X)) return back()
    put(A, X); put(B, X); floor([X])
    return true
  }
  // deux murs parallèles : alignés s'ils le sont presque, sinon reliés par un seul retour d'équerre
  if (dot(A.f.n, B.f.n) < 0) return back()
  const [Q, M] = A.f.L >= B.f.L ? [A, B] : [B, A], d = dot(sub(at(Q), at(M)), M.f.n)
  if (Math.abs(d) <= 0.12) {
    const t = wallTarget(p, M.f.w.id, true)
    if (!t || (Math.abs(d) > 1e-4 && applyWall(p, t, { ...STILL, d }))) return back()
    const room = p.rooms[c.room], m = wallFrames(p).find((f) => f.w.id === M.f.w.id)!, X = at(Q), s = dot(sub(X, m.a), m.u)
    if ((M.e ? s : m.L - s) < 0.1) return back()
    if (!M.e) for (const n of p.niches ?? []) if (n.wallId === m.w.id) n.s -= s
    setWall(room.walls.find((w) => w.id === m.w.id)!, M.e ? m.a : add(m.a, m.u, s), M.e ? add(m.a, m.u, s) : m.b)
    old.push(M.e ? m.b : m.a)
    for (const fl of room.floors) if (fl.polygon) { let done = false; const out = fl.polygon.flatMap((v) => (!old.some((q) => Math.hypot(v[0] - q.x, v[2] - q.z) < 0.09) ? [v] : done ? [] : ((done = true), [[X.x, v[1], X.z]]))); if (out.length >= 3) fl.polygon = out }
    return true
  }
  if (Math.abs(d) > 0.6 || c.small.length < 2) return back()
  // le retour se place du côté qui change le moins la surface
  const mid = c.small.reduce((s, f) => s + f.L * dot(sub(add(f.a, f.u, f.L / 2), at(M)), M.f.n), 0) / c.small.reduce((s, f) => s + f.L, 0)
  const [S, T] = Math.abs(mid) < Math.abs(mid - d) ? [Q, M] : [M, Q], corner = add(at(T), T.f.u, dot(sub(at(S), at(T)), T.f.u))
  if (!fits(T, corner) || dist(corner, at(T)) > 0.6) return back()
  put(T, corner)
  const w = copy(c.small[0].w)
  w.height = Math.max(...c.small.map((f) => f.h)); w.transform[13] = c.small[0].w.transform[13] + (w.height - c.small[0].w.height) / 2
  setWall(w, at(S), corner)
  r.walls.push(w); floor([at(S), corner])
  return true
}

/** Simplifie le coin auquel appartient ce petit mur ; renvoie le nombre de murs en moins. */
export function tidyCorner(p: Project, id: string): number {
  const c = clusters(p).find((x) => x.small.some((f) => f.w.id === id)), n = count(p)
  return c && solve(p, c) ? n - count(p) : 0
}
const count = (p: Project) => p.rooms.reduce((s, r) => s + r.walls.length, 0)
const essay = (p: Project) => copy({ ...p, scan: undefined, photos: undefined }) as Project

/** Nettoie tous les coins ; un nettoyage n'ajoute jamais de mur. Renvoie le nombre de murs en moins. */
export function tidyWalls(p: Project): number {
  const start = count(p)
  for (let pass = 0; pass < 6; pass++) {
    const n = count(p)
    for (const c of clusters(p)) { const k = count(p); if (solve(p, c) && count(p) < k) break }
    if (count(p) >= n) {
      // un petit mur isolé que le regroupement n'a pas su traiter
      for (const id of strayWalls(p)) { const q = essay(p), ids = new Set(q.rooms.flatMap((r) => r.walls.map((w) => w.id))); if (absorb(q, id, true) && count(q) < n && q.rooms.every((r) => r.walls.every((w) => ids.has(w.id)))) { absorb(p, id, true); break } }
    }
    if (count(p) >= n) break
  }
  return start - count(p)
}

/** Ce petit mur fait partie d'un coin qu'on peut simplifier. */
export const canTidy = (p: Project, id: string) => { const f = wallFrames(p).find((x) => x.w.id === id); return !!f && f.L < SMALL && tidyCorner(essay(p), id) > 0 }
