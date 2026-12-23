// Tests des murs et des ouvertures dans un groupe : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project, Room } from '../src/types'
import { endpoints, makeSurface } from '../src/geometry'
import { roomMetrics } from '../src/metres'
import { addNiche, addOpening, surfaceOf } from '../src/edit'
import { groupNames, GroupMove, inBand, removeGroup } from '../src/group'
import { sameElement } from '../src/groupwalls'
import { wallFrames } from '../src/arch'
import { wallMode } from '../src/walls'

const near = (a: number, b: number, tol = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} au lieu de ${b}`)
type XZ = [number, number]
function room(id: string, c: XZ[]): Room {
  const q = c.map(([x, z]) => ({ x, z }))
  return { id, name: id, walls: q.map((a, i) => ({ ...makeSurface('wall', a, q[(i + 1) % q.length], 2.5), id: `${id}${i}` })), doors: [], windows: [], openings: [], objects: [], floors: [{ id: id + 'f', category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], polygon: c.map(([x, z]) => [x, 0, z]) }] } as unknown as Room
}
const rot = (deg: number) => { const t = (deg * Math.PI) / 180; return (x: number, z: number): XZ => [x * Math.cos(t) - z * Math.sin(t), x * Math.sin(t) + z * Math.cos(t)] }
/** Deux pièces de 4 × 3 m et une cloison de 10 cm (murs A1 et B3). */
function flat(deg = 0): Project {
  const R = rot(deg)
  return { format: 'bat3d', version: 1, id: 't', name: 't', createdAt: '', niches: [], furniture: [], equipments: [], networks: [], rooms: [room('A', [R(0, 0), R(4, 0), R(4, 3), R(0, 3)]), room('B', [R(4.1, 0), R(8.1, 0), R(8.1, 3), R(4.1, 3)])] } as unknown as Project
}
const area = (p: Project, i: number) => roomMetrics(p.rooms[i]).floorArea!
const spot = (p: Project, id: string) => { const t = surfaceOf(p, id)!.transform; return { x: t[12], z: t[14] } }
function closed(p: Project, m = '') {
  for (const r of p.rooms) r.walls.forEach((w, i) => {
    const b = endpoints(w)[1], a = endpoints(r.walls[(i + 1) % r.walls.length])[0]
    near(Math.hypot(a.x - b.x, a.z - b.z), 0, 1e-6, `${m} coin ${r.id}${i}`)
    assert.ok(r.floors[0].polygon!.some((v) => Math.hypot(v[0] - b.x, v[2] - b.z) < 1e-6), `${m} sol ${r.id}${i}`)
  })
}

for (const alone of [true, false]) for (const deg of [0, 33, 200]) test(`toute une pièce avec ses murs, logement tourné de ${deg}°, ${alone ? 'mur seul' : 'avec ses voisins'}`, () => {
  wallMode.alone = alone
  const p = flat(deg), R = rot(deg), d = addOpening(p, 'B0', 1, 'door')!, w = addOpening(p, 'B1', 1.5, 'window')!, n = addNiche(p, 'B2', 2)!
  p.equipments = [{ id: 'e', layer: 'elec', type: 'socket', x: R(6, 0)[0], z: R(6, 0)[1], h: 0.3 }]
  p.networks = [{ id: 'n', layer: 'elec', type: 'sockets16', name: 'N', points: [{ x: R(6, 0)[0], z: R(6, 0)[1], eq: 'e' }, { x: R(7, 0)[0], z: R(7, 0)[1] }, { x: R(1, 1)[0], z: R(1, 1)[1] }] }]
  p.furniture = [{ id: 'f', type: 'cabinet', x: R(6, 2.7)[0], z: R(6, 2.7)[1], w: 1, d: 0.6, h: 1, rot: deg + 180 }]
  const was = JSON.stringify(p), d0 = spot(p, d), w0 = spot(p, w), [x, z] = R(0.5, 0.4)
  const g = new GroupMove(p, ['B0', 'B1', 'B2', 'B3']), r = g.move(x, z, 0)
  assert.equal(r.stop, undefined, r.note)
  near(area(p, 1), 12, 1e-6, 'surface gardée'); closed(p)
  for (const [q, q0] of [[spot(p, d), d0], [spot(p, w), w0], [p.equipments[0], { x: R(6, 0)[0], z: R(6, 0)[1] }], [p.networks[0].points[1], { x: R(7, 0)[0], z: R(7, 0)[1] }], [p.furniture[0], { x: R(6, 2.7)[0], z: R(6, 2.7)[1] }]]) { near(q.x - q0.x, x, 2e-3); near(q.z - q0.z, z, 2e-3) }
  near(p.networks[0].points[2].x, R(1, 1)[0])
  const f = wallFrames(p).find((k) => k.w.id === 'B2')!, nn = p.niches!.find((k) => k.id === n)!
  const c = { x: f.a.x + f.u.x * nn.s, z: f.a.z + f.u.z * nn.s }, c0 = R(6.1, 3)
  near(c.x - c0[0], x, 2e-3); near(c.z - c0[1], z, 2e-3)
  g.move(0, 0, 0); g.reset()
  assert.equal(JSON.stringify(p), was)
  wallMode.alone = true
})
test('deux murs opposés avancent ensemble, la pièce garde sa taille et ses voisines s’adaptent', () => {
  const p = flat(), g = new GroupMove(p, ['A1', 'B1'])
  assert.equal(g.move(0.6, 0.2, 0).stop, undefined)
  near(area(p, 1), 12); near(area(p, 0), 4.6 * 3); closed(p)
})
test('mur coupé en deux dans le même alignement : le sol reste droit', () => {
  const p = flat(), r = p.rooms[0]
  const h = (x0: number, x1: number, id: string) => ({ ...makeSurface('wall', { x: x0, z: 0 }, { x: x1, z: 0 }, 2.5), id })
  r.walls.splice(0, 1, h(0, 1.5, 'A0'), h(1.5, 4, 'A9')); r.floors[0].polygon!.splice(1, 0, [1.5, 0, 0])
  new GroupMove(p, ['A0', 'A9']).move(0, -0.5, 0)
  near(area(p, 0), 14); closed(p); assert.equal(r.walls.length, 5)
})
test('une porte dont le mur reste en place glisse le long de lui, et s’arrête à son bout', () => {
  const p = flat(), d = addOpening(p, 'A0', 2, 'door')!, x0 = spot(p, d).x
  p.furniture = [{ id: 'f', type: 'chair', x: 2, z: 1.5, w: 0.5, d: 0.5, h: 0.9, rot: 0 }]
  const g = new GroupMove(p, [d, 'f'])
  g.move(0.5, 0.3, 0)
  near(spot(p, d).x, x0 + 0.5); near(spot(p, d).z, 0); near(p.furniture![0].x, 2.5); near(p.furniture![0].z, 1.8)
  const r = g.move(3, 0.3, 0)
  assert.ok(r.stop); near(spot(p, d).x + surfaceOf(p, d)!.width / 2, 4, 0.03); near(p.furniture![0].x - spot(p, d).x, 2 - x0, 1e-6, 'écart gardé')
})
test('une porte d’un mur voisin bloque ; choisie avec le mur, elle passe', () => {
  wallMode.alone = false
  const p = flat(), d = addOpening(p, 'A0', 3.4, 'door')!
  const r = new GroupMove(p, ['A1', 'A3']).move(-1, 0, 0)
  assert.ok(r.stop && /porte/.test(r.note!), r.note)
  const q = flat(), e = addOpening(q, 'A0', 3.4, 'door')!, x0 = spot(q, e).x
  assert.equal(new GroupMove(q, ['A1', 'A3', e]).move(-1, 0, 0).stop, undefined)
  near(spot(q, e).x, x0 - 1); closed(q); assert.ok(d)
  wallMode.alone = true
})
for (const alone of [true, false]) test(`un mur du groupe ne franchit ni une fenêtre ni le mur d’en face, ${alone ? 'mur seul' : 'avec ses voisins'}`, () => {
  wallMode.alone = alone
  const p = flat(), id = addOpening(p, 'B0', 1.5, 'window')!, x0 = spot(p, id).x, was = JSON.stringify(p), g = new GroupMove(p, ['A1', 'B3'])
  const r = g.move(1.5, 0, 0)
  assert.ok(r.stop); assert.match(r.note!, /^Bloqué/)
  assert.ok(r.by.x > 0.5 && r.by.x < 1, `arrêt au bord de la fenêtre (${r.by.x} m)`)
  near(spot(p, id).x, x0, 2e-3); if (!alone) closed(p)
  near(new GroupMove(p, ['A1', 'B3']).move(9, 0, 0).by.x, 0, 0.01)
  g.reset(); assert.equal(JSON.stringify(p), was)
  const q = flat(), h = new GroupMove(q, ['A1', 'B3']).move(6, 0, 0)
  assert.ok(h.stop && h.by.x > 3 && h.by.x <= 3.7 + 1e-6, `arrêt avant le mur d’en face (${h.by.x} m)`)
  wallMode.alone = true
})
test('tous les murs choisis : le logement avance d’un bloc, même avec un mur très court', () => {
  const p = flat(), id = addOpening(p, 'B1', 1.5, 'window')!, x0 = spot(p, id)
  p.rooms.push(room('C', [[0, 4], [0.2, 4], [0.2, 4.1], [0, 4.1]]))
  p.furniture = [{ id: 'f', type: 'sofa', x: 2, z: 1.5, w: 1, d: 0.8, h: 1, rot: 0 }]
  const was = JSON.stringify(p), g = new GroupMove(p, p.rooms.flatMap((r) => r.walls.map((w) => w.id))), r = g.move(1.2, -0.7, 0)
  assert.equal(r.stop, undefined, r.note)
  near(area(p, 0), 12); closed(p)
  near(spot(p, id).x - x0.x, 1.2); near(spot(p, id).z - x0.z, -0.7)
  near(p.furniture![0].x, 3.2, 1e-6)
  g.reset(); assert.equal(JSON.stringify(p), was)
})
test('un mur du groupe s’aligne sur un mur du logement', () => {
  const p = flat()
  p.rooms.push(room('C', [[0, 4], [4.5, 4], [4.5, 7], [0, 7]]))
  const r = new GroupMove(p, ['A1', 'A3']).move(0.47, 0, 0.06)
  near(r.by.x, 0.5); assert.match(r.note!, /Aligné/)
})
test('cadre, noms et suppression', () => {
  const p = flat(), d = addOpening(p, 'A1', 1.5, 'door')!
  const l = inBand(p, { x: -1, z: -1 }, { x: 4.5, z: 4 }, () => true, true)
  assert.equal(l.filter((id) => sameElement(p, 'A1').includes(id)).length, 1, 'une cloison ne compte qu’une fois')
  assert.ok(l.length <= 5 && new Set(l).size === l.length)
  assert.match(groupNames(p, ['A0', 'A1', d]), /2 × Mur, Porte/)
  removeGroup(p, ['A0', d])
  assert.ok(!surfaceOf(p, d) && !p.rooms[0].walls.some((w) => w.id === 'A0'))
})
