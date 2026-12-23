// Tests des murs déplacés, allongés ou pivotés : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project, Room } from '../src/types'
import { endpoints, makeSurface } from '../src/geometry'
import { wallFrames, wallPieces } from '../src/arch'
import { roomMetrics } from '../src/metres'
import { addNiche, addOpening, editTarget, flipHinge, flipSide, surfaceOf } from '../src/edit'
import { applyWall, dragWall, lengthen, resetWall, setWallDim, STILL, straighten, wallDims, wallTarget, type WallHandle } from '../src/walls'

const near = (a: number, b: number, tol = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} au lieu de ${b}`)
type XZ = [number, number]
function room(id: string, c: XZ[]): Room {
  const q = c.map(([x, z]) => ({ x, z }))
  return { id, name: id, walls: q.map((a, i) => ({ ...makeSurface('wall', a, q[(i + 1) % q.length], 2.5), id: `${id}${i}` })), doors: [], windows: [], openings: [], objects: [], floors: [{ id: id + 'f', category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], polygon: c.map(([x, z]) => [x, 0, z]) }] }
}
const rot = (deg: number) => { const t = (deg * Math.PI) / 180; return (x: number, z: number): XZ => [x * Math.cos(t) - z * Math.sin(t), x * Math.sin(t) + z * Math.cos(t)] }
/** Deux pièces de 4 × 3 m et une cloison de 10 cm (murs A1 et B3). */
function flat(deg = 0): Project {
  const R = rot(deg)
  return { format: 'bat3d', version: 1, id: 't', name: 't', createdAt: '', niches: [], rooms: [room('A', [R(0, 0), R(4, 0), R(4, 3), R(0, 3)]), room('B', [R(4.1, 0), R(8.1, 0), R(8.1, 3), R(4.1, 3)])] }
}
const T = (p: Project, id: string) => { const t = wallTarget(p, id); assert.ok(t); return t }
const area = (p: Project, i: number) => roomMetrics(p.rooms[i]).floorArea!
/** Chaque pièce reste fermée : le bout d'un mur touche le début du suivant, et le sol suit les murs. */
function closed(p: Project, m = '') {
  for (const r of p.rooms) r.walls.forEach((w, i) => {
    const b = endpoints(w)[1], a = endpoints(r.walls[(i + 1) % r.walls.length])[0]
    near(Math.hypot(a.x - b.x, a.z - b.z), 0, 1e-6, `${m} coin ${r.id}${i}`)
    assert.ok(r.floors[0].polygon!.some((v) => Math.hypot(v[0] - b.x, v[2] - b.z) < 1e-6), `${m} sol ${r.id}${i}`)
  })
}

for (const deg of [0, 33, 180, 271]) {
  test(`cloison commune déplacée, logement tourné de ${deg}°`, () => {
    const p = flat(deg), t = T(p, 'A1')
    assert.equal(t.faces.length, 2)
    near(wallDims(t).i!, 4); near(wallDims(t).o!, 4)
    const r = dragWall(p, t, 'm', 0.5, 0.05)
    assert.equal(r.limit, null)
    near(area(p, 0), 13.5); near(area(p, 1), 10.5); closed(p)
    assert.equal(wallPieces(p).filter((x) => !x.ext).length, 1, 'toujours une seule cloison')
    near(wallPieces(p).find((x) => !x.ext)!.t, 0.1)
    resetWall(p, t); near(area(p, 0), 12)
    setWallDim(p, t, 'o', 3.2); near(area(p, 1), 9.6); near(wallDims(T(p, 'A1')).o!, 3.2)
  })
}

test('portes, niches et appareillages suivent la cloison', () => {
  const p = flat(20), d = addOpening(p, 'A1', 1.5, 'door')!, n = addNiche(p, 'A2', 1)!
  const f = wallFrames(p).find((x) => x.w.id === 'A1')!
  const e = { id: 'e', layer: 'elec' as const, type: 'socket', x: f.a.x + f.u.x * 0.5, z: f.a.z + f.u.z * 0.5, h: 0.3 }
  p.equipments = [e]; p.networks = [{ id: 'n', layer: 'elec', type: 'x', name: '', points: [{ x: e.x, z: e.z, eq: 'e' }, { x: 0, z: 1 }] }]
  const o0 = surfaceOf(p, d)!.transform, was = [o0[12], o0[14]], ns = p.niches![0]
  const nw = () => { const g = wallFrames(p).find((x) => x.w.id === 'A2')!; return [g.a.x + g.u.x * p.niches![0].s, g.a.z + g.u.z * p.niches![0].s] }
  const n0 = nw()
  assert.ok(ns)
  assert.equal(dragWall(p, T(p, 'A1'), 'm', -0.4, 0).limit, null)
  const o1 = surfaceOf(p, d)!.transform
  near(Math.hypot(o1[12] - was[0], o1[14] - was[1]), 0.4)
  near(Math.hypot(p.equipments![0].x - e.x, p.equipments![0].z - e.z), 0.4)
  near(p.networks![0].points[0].x, p.equipments![0].x); near(p.networks![0].points[1].x, 0)
  const n1 = nw(); near(n1[0], n0[0]); near(n1[1], n0[1])
  assert.ok(editTarget(p, d) && editTarget(p, n))
})

test('blocage : porte du mur voisin, mur trop court', () => {
  const p = flat(); addOpening(p, 'A0', 3.4, 'window')
  const r = dragWall(p, T(p, 'A1'), 'm', -3, 0)
  assert.match(r.limit!, /^Bloqué par une fenêtre \(\d+ cm\)$/); near(r.pose.d, -0.05, 0.4)
  closed(p)
  const q = flat(), s = dragWall(q, T(q, 'A1'), 'm', -9, 0)
  assert.match(s.limit!, /trop court/); closed(q); assert.ok(area(q, 0) > 0)
})

for (const deg of [0, 37]) test(`mur de travers redressé, ${deg}°`, () => {
  const p = flat(deg), t = T(p, 'A1')
  dragWall(p, t, 'r1', (17 * Math.PI) / 180, 0); closed(p)
  const u = T(p, 'A1')
  near(wallDims(u).a!, 17, 1e-6)
  const r = straighten(p, u)
  assert.equal(r.limit, null); assert.equal(wallDims(T(p, 'A1')).a, null); closed(p)
  // tirer à la main : l'équerre accroche
  resetWall(p, u)
  assert.equal(dragWall(p, u, 'r1', u.skew + 0.02, 0).label, 'D’équerre')
  assert.equal(wallDims(T(p, 'A1')).a, null)
  resetWall(p, u); setWallDim(p, u, 'a', 5); near(wallDims(T(p, 'A1')).a!, 5)
})

test('un seul côté de travers : redressé, il se réunit avec l’autre face', () => {
  const p = flat()
  // seule la face de A est de travers, comme un scan imprécis
  p.rooms[0] = room('A', [[0, 0], [4.35, 0], [3.4, 3], [0, 3]])
  const t = T(p, 'A1')
  assert.equal(t.faces.length, 1); assert.ok(Math.abs(t.skew) > 0.25)
  assert.equal(straighten(p, t).limit, null); closed(p)
  assert.equal(T(p, 'A1').faces.length, 2)
  assert.equal(wallPieces(p).filter((x) => !x.ext).length, 1)
})

test('longueur : un bout fermé emmène le mur voisin, un bout libre s’allonge seul', () => {
  const p = flat()
  lengthen(p, T(p, 'A0'), 1, 0.3); near(area(p, 0), 12.9); near(area(p, 1), 11.1); closed(p)
  const q = flat(); q.rooms[0].walls.push({ ...makeSurface('wall', { x: 2, z: 1 }, { x: 3, z: 1 }, 2.5), id: 'L' })
  setWallDim(q, T(q, 'L'), 'w', 1.4, 1)
  const [a, b] = endpoints(q.rooms[0].walls.find((w) => w.id === 'L')!)
  near(a.x, 2); near(b.x, 3.4); near(area(q, 0), 12)
})

test('mur aligné avec son voisin : un retour ferme le décalage', () => {
  const p = flat()
  p.rooms = [room('A', [[0, 0], [2, 0], [4, 0], [4, 3], [0, 3]])]
  const t = T(p, 'A1'), r = dragWall(p, t, 'm', 0.5, 0)
  assert.equal(r.limit, null)
  assert.equal(p.rooms[0].walls.length, 6); closed(p); near(area(p, 0), 13)
  assert.equal(applyWall(p, t, STILL), null); assert.equal(p.rooms[0].walls.length, 5)
})

test('porte scannée des deux côtés : un seul battant, même si les murs ne sont pas réunis', () => {
  const p = flat()
  p.rooms[0] = room('A', [[0, 0], [4.2, 0], [3.7, 3], [0, 3]])
  const f = wallFrames(p).find((x) => x.w.id === 'A1')!
  const a = addOpening(p, 'A1', 1.5, 'door')!, b = 'pB'
  p.rooms[1].doors.push({ ...makeSurface('door', { x: 4.1, z: 1.9 }, { x: 4.1, z: 1.07 }, 2.04), id: b })
  assert.ok(f)
  const doors = () => wallPieces(p).flatMap((x) => x.segs).filter((g) => g.kind === 'door')
  assert.ok(doors().length >= 2); assert.equal(doors().filter((g) => !g.dup).length, 1)
  const main = doors().find((g) => !g.dup)!.op!.id, copy = main === a ? b : a
  flipHinge(p, copy); assert.equal(p.openingProps![main].hinge, 'end')
  flipSide(p, copy); const o = p.openingProps![main].out; flipSide(p, main); assert.equal(p.openingProps![main].out, !o)
  assert.equal(doors().filter((g) => !g.dup).length, 1)
})

test('1 500 gestes au hasard : les pièces restent fermées', () => {
  let seed = 11
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  let p = flat(12); addOpening(p, 'A1', 1.5, 'door'); addOpening(p, 'A0', 2, 'window'); addNiche(p, 'B1', 1)
  const start = JSON.stringify(p), hs: WallHandle[] = ['m', 'm', 'r0', 'r1', 'e0', 'e1', 'h']
  for (let i = 0; i < 1500; i++) {
    if (i % 25 === 0) p = JSON.parse(start)
    const ids = ['A0', 'A1', 'A2', 'A3', 'B0', 'B1', 'B2', 'B3'], id = ids[Math.floor(rnd() * 8)], h = hs[Math.floor(rnd() * hs.length)]
    const before = JSON.stringify(p.rooms), t = T(p, id)
    dragWall(p, t, h, h[0] === 'r' ? (rnd() - 0.5) * 1.2 : (rnd() - 0.5) * 2.5, rnd() < 0.5 ? 0 : 0.05)
    closed(p, `geste ${i} ${h} ${id}`)
    for (const r of p.rooms) for (const w of r.walls) assert.ok(w.width > 0.05 && w.height > 0.25, `geste ${i}`)
    if (i % 7 === 0) { resetWall(p, t); assert.equal(JSON.stringify(p.rooms), before) }
  }
})
