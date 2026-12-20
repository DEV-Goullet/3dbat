// Découpe d'un scan « appartement entier en une seule pièce » en vraies pièces, à partir des cloisons scannées.
import type { Project, Room, Surface } from './types'
import { endpoints, makeSurface, type P2 } from './geometry'
import { roomPoly, pointInPoly, polyCentroid, wallFrames } from './arch'

const ZONE_FR: Record<string, string> = { bathroom: 'Salle de bain', bedroom: 'Chambre', diningRoom: 'Salle à manger', kitchen: 'Cuisine', livingRoom: 'Séjour' }
const OBJ_ROOM: Record<string, string> = { toilet: 'WC', bathtub: 'Salle de bain', sink: '', bed: 'Chambre', stove: 'Cuisine', refrigerator: 'Cuisine', oven: 'Cuisine', dishwasher: 'Cuisine', sofa: 'Séjour', television: 'Séjour', washerDryer: 'Buanderie' }

interface Seg { a: P2; b: P2 }
const sub = (a: P2, b: P2) => ({ x: a.x - b.x, z: a.z - b.z })
const cross = (a: P2, b: P2) => a.x * b.z - a.z * b.x
const len = (a: P2) => Math.hypot(a.x, a.z)

function segInter(p: Seg, q: Seg): { t: number; u: number } | null {
  const r = sub(p.b, p.a), s = sub(q.b, q.a)
  const d = cross(r, s)
  if (Math.abs(d) < 1e-9) return null
  const qp = sub(q.a, p.a)
  return { t: cross(qp, s) / d, u: cross(qp, r) / d }
}

function polyArea(poly: P2[]) {
  let A = 0
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; A += a.x * b.z - b.x * a.z }
  return A / 2
}

/** Faces fermées formées par les murs (en plan). */
export function wallFaces(segs: Seg[], ext = 0.4): P2[][] {
  // 1. prolonge chaque extrémité jusqu'au mur le plus proche (jusqu'à ext)
  const S = segs.map((s) => ({ a: { ...s.a }, b: { ...s.b } }))
  for (const s of S) {
    const L = len(sub(s.b, s.a))
    if (L < 0.05) continue
    for (const end of ['a', 'b'] as const) {
      const p = s[end], o = end === 'a' ? s.b : s.a
      const dir = { x: (p.x - o.x) / L, z: (p.z - o.z) / L }
      const ray: Seg = { a: p, b: { x: p.x + dir.x * ext, z: p.z + dir.z * ext } }
      let best = Infinity
      for (const q of S) {
        if (q === s) continue
        const it = segInter(ray, q)
        if (it && it.t > -0.01 && it.t <= 1 && it.u >= -0.02 && it.u <= 1.02) best = Math.min(best, Math.max(0, it.t))
      }
      if (best < Infinity) { p.x += dir.x * ext * best; p.z += dir.z * ext * best }
    }
  }
  // 2. coupe aux intersections, sommets fusionnés à 4 cm
  const nodes: P2[] = []
  const node = (p: P2) => {
    let i = nodes.findIndex((n) => Math.hypot(n.x - p.x, n.z - p.z) < 0.04)
    if (i < 0) { nodes.push({ ...p }); i = nodes.length - 1 }
    return i
  }
  const edges = new Set<string>()
  for (const s of S) {
    const ts = [0, 1]
    for (const q of S) {
      if (q === s) continue
      const it = segInter(s, q)
      if (it && it.t > 0 && it.t < 1 && it.u >= -0.001 && it.u <= 1.001) ts.push(it.t)
    }
    ts.sort((x, y) => x - y)
    for (let k = 0; k + 1 < ts.length; k++) {
      const p0 = { x: s.a.x + (s.b.x - s.a.x) * ts[k], z: s.a.z + (s.b.z - s.a.z) * ts[k] }
      const p1 = { x: s.a.x + (s.b.x - s.a.x) * ts[k + 1], z: s.a.z + (s.b.z - s.a.z) * ts[k + 1] }
      const i = node(p0), j = node(p1)
      if (i !== j) edges.add(i < j ? `${i},${j}` : `${j},${i}`)
    }
  }
  // 3. retire les bouts de murs qui ne ferment rien
  const adj = new Map<number, Set<number>>()
  for (const e of edges) {
    const [i, j] = e.split(',').map(Number)
    if (!adj.has(i)) adj.set(i, new Set())
    if (!adj.has(j)) adj.set(j, new Set())
    adj.get(i)!.add(j); adj.get(j)!.add(i)
  }
  let pruned = true
  while (pruned) {
    pruned = false
    for (const [i, set] of adj) if (set.size < 2) { for (const j of set) adj.get(j)?.delete(i); adj.delete(i); pruned = true }
  }
  // 4. parcours des faces (demi-arêtes, on tourne toujours au plus serré)
  const ang = (i: number, j: number) => Math.atan2(nodes[j].z - nodes[i].z, nodes[j].x - nodes[i].x)
  const used = new Set<string>()
  const faces: P2[][] = []
  for (const [i0, set] of adj) for (const j0 of set) {
    if (used.has(`${i0}>${j0}`)) continue
    const face: number[] = []
    let i = i0, j = j0, guard = 0
    while (!used.has(`${i}>${j}`) && guard++ < 500) {
      used.add(`${i}>${j}`)
      face.push(i)
      const back = ang(j, i)
      let best = -1, bestA = Infinity
      for (const k of adj.get(j) ?? []) {
        if (k === i && (adj.get(j)?.size ?? 0) > 1) continue
        let a = back - ang(j, k)
        while (a <= 1e-9) a += Math.PI * 2
        if (a < bestA) { bestA = a; best = k }
      }
      if (best < 0) break
      i = j; j = best
    }
    if (face.length >= 3) faces.push(face.map((k) => nodes[k]))
  }
  // l'orientation des faces intérieures est l'inverse de celle de la face extérieure
  const inner = faces.filter((f) => polyArea(f) < 0)
  const outer = faces.filter((f) => polyArea(f) > 0)
  return (inner.length >= outer.length ? inner : outer).filter((f) => Math.abs(polyArea(f)) > 0.01)
}

/** Simplifie un polygone : retire les sommets alignés. */
function simplify(poly: P2[]) {
  const out: P2[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[(i + poly.length - 1) % poly.length], b = poly[i], c = poly[(i + 1) % poly.length]
    const u = sub(b, a), v = sub(c, b)
    if (Math.abs(cross(u, v)) / ((len(u) || 1) * (len(v) || 1)) > 0.03) out.push(b)
  }
  return out
}

function distSeg(p: P2, a: P2, b: P2) {
  const ab = sub(b, a), L2 = ab.x * ab.x + ab.z * ab.z || 1
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.z - a.z) * ab.z) / L2))
  return Math.hypot(p.x - a.x - ab.x * t, p.z - a.z - ab.z * t)
}

/** Découpe une pièce en plusieurs. Renvoie le nombre de pièces créées (0 si impossible). */
export function splitRoom(p: Project, roomId: string): number {
  const ri = p.rooms.findIndex((r) => r.id === roomId)
  if (ri < 0) return 0
  const room = p.rooms[ri]
  const outline = roomPoly(room)
  const segs: Seg[] = room.walls.map((w) => { const [a, b] = endpoints(w); return { a, b } })
  let faces = wallFaces(segs).map((f) => simplify(f)).filter((f) => f.length >= 3)
  faces = faces.filter((f) => {
    const A = Math.abs(polyArea(f))
    if (A < 1.2) return false
    const c = polyCentroid(f.map((q) => [q.x, 0, q.z]))
    return !outline || pointInPoly(c, outline) || f.some((q) => pointInPoly(q, outline))
  })
  if (faces.length < 2) return 0
  const H = Math.max(...room.walls.map((w) => w.height))
  const y0 = Math.min(...room.walls.map((w) => w.transform[13] - w.height / 2))
  const fy = room.floors[0]?.polygon?.[0]?.[1] ?? y0
  const oldFrames = wallFrames(p).filter((f) => f.i === ri)

  const newRooms: Room[] = faces.map((f, k) => {
    const walls = f.map((a, i) => makeSurface('wall', a, f[(i + 1) % f.length], H, y0))
    const c = polyCentroid(f.map((q) => [q.x, 0, q.z]))
    const floor: Surface = {
      id: crypto.randomUUID(), category: 'floor', width: 0, height: 0, depth: 0,
      transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, c.x, fy, c.z, 1],
      polygon: f.map((q) => [q.x, fy, q.z]),
    }
    return { id: k === 0 ? room.id : crypto.randomUUID(), name: `Pièce ${k + 1}`, walls, doors: [], windows: [], openings: [], floors: [floor], objects: [], cornice: room.cornice ?? null }
  })
  const polyOf = (r: Room) => r.floors[0].polygon!

  // ouvertures : vers le mur le plus proche (parallèle)
  const nearestWall = (pt: P2, u?: P2) => {
    let best: { r: Room; w: Surface; d: number } | null = null
    for (const r of newRooms) for (const w of r.walls) {
      const [a, b] = endpoints(w)
      if (u) { const v = sub(b, a); if (Math.abs(cross(u, v)) / (len(v) || 1) > 0.2) continue }
      const d = distSeg(pt, a, b)
      if (!best || d < best.d - 0.01) best = { r, w, d }
    }
    return best
  }
  for (const kind of ['doors', 'windows', 'openings'] as const) for (const o of room[kind]) {
    const [a, b] = endpoints(o)
    const u = sub(b, a), L = len(u) || 1
    const nw = nearestWall({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, { x: u.x / L, z: u.z / L })
    const r = nw?.r ?? newRooms[0]
    if (nw) o.parentId = nw.w.id
    r[kind].push(o)
  }
  for (const ob of room.objects) {
    const pt = { x: ob.transform[12], z: ob.transform[14] }
    ;(newRooms.find((r) => pointInPoly(pt, polyOf(r))) ?? newRooms[0]).objects.push(ob)
  }
  // niches et épaisseurs propres : rattachées au nouveau mur qui passe au même endroit
  const remap = new Map<string, string>()
  for (const f of oldFrames) {
    const mid = { x: (f.a.x + f.b.x) / 2, z: (f.a.z + f.b.z) / 2 }
    const nw = nearestWall(mid, f.u)
    if (nw && nw.d < 0.15) remap.set(f.w.id, nw.w.id)
  }
  for (const n of p.niches ?? []) {
    const f = oldFrames.find((x) => x.w.id === n.wallId)
    if (!f) continue
    const pt = { x: f.a.x + f.u.x * n.s, z: f.a.z + f.u.z * n.s }
    const nw = nearestWall(pt, f.u)
    if (!nw) continue
    const [a, b] = endpoints(nw.w)
    const v = sub(b, a), L = len(v) || 1
    n.wallId = nw.w.id
    n.s = ((pt.x - a.x) * v.x + (pt.z - a.z) * v.z) / L
  }
  if (p.wallThickness) for (const [o, nId] of remap) if (p.wallThickness[o] != null) { p.wallThickness[nId] = p.wallThickness[o]; delete p.wallThickness[o] }

  // noms : zones repérées par l'iPhone, sinon d'après les objets
  const used = new Map<string, number>()
  for (const r of newRooms) {
    const poly = polyOf(r)
    const z = (p.zones ?? []).find((z) => pointInPoly({ x: z.center[0], z: z.center[2] }, poly))
    let name = z ? ZONE_FR[z.label] ?? '' : ''
    if (!name) for (const ob of r.objects) { const n = OBJ_ROOM[ob.category]; if (n) { name = n; break } }
    if (!name && r.objects.length === 0 && Math.abs(polyArea(poly.map((q) => ({ x: q[0], z: q[2] })))) < 3) name = 'Dégagement'
    if (!name) continue
    const k = (used.get(name) ?? 0) + 1
    used.set(name, k)
    r.name = name
  }
  for (const [name, k] of used) if (k > 1) { let i = 0; for (const r of newRooms) if (r.name === name) r.name = `${name} ${++i}` }
  let i = 0
  for (const r of newRooms) if (/^Pièce \d+$/.test(r.name)) r.name = `Pièce ${++i}`
  p.rooms.splice(ri, 1, ...newRooms)
  return newRooms.length
}
