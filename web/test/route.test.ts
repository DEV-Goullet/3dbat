// Tests des équipements déplacés, de leurs limites et des tracés corrigés : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Equipment, Network, Project, Room } from '../src/types'
import { makeSurface } from '../src/geometry'
import { addOpening } from '../src/edit'
import { networkLength } from '../src/metres'
import { ceilingOver, placeEquipment, placeOf, setHeight, frameAt } from '../src/plumbing'
import { addPoint, dragPoint, dragSegment, grab, removePoint, resetRoute, setRunHeight, settle } from '../src/route'

const near = (a: number, b: number, tol = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} au lieu de ${b}`)
type XZ = [number, number]
function room(id: string, c: XZ[], h: number): Room {
  const q = c.map(([x, z]) => ({ x, z }))
  return { id, name: id, walls: q.map((a, i) => ({ ...makeSurface('wall', a, q[(i + 1) % q.length], h), id: `${id}${i}` })), doors: [], windows: [], openings: [], objects: [], floors: [{ id: id + 'f', category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], polygon: c.map(([x, z]) => [x, 0, z]) }] }
}
/** Une pièce de 4 × 3 m à 2,5 m de plafond, une autre à 2,8 m. */
const flat = (): Project => ({ format: 'bat3d', version: 1, id: 't', name: 't', createdAt: '', niches: [], equipments: [], networks: [], rooms: [room('A', [[0, 0], [4, 0], [4, 3], [0, 3]], 2.5), room('B', [[4.1, 0], [8.1, 0], [8.1, 3], [4.1, 3]], 2.8)] })
const eq = (p: Project, id: string, type: string, x: number, z: number, h: number, o: Partial<Equipment> = {}) => { const e: Equipment = { id, layer: 'elec', type, x, z, h, ...o }; p.equipments!.push(e); return e }
const net = (p: Project, id: string, type: string, pts: [number, number, string?][], layer: 'elec' | 'plumb' = 'elec') => { const n: Network = { id, layer, type, name: id, points: pts.map(([x, z, e]) => (e ? { x, z, eq: e } : { x, z })) }; p.networks!.push(n); return n }
const xz = (n: Network) => n.points.map((q) => [+q.x.toFixed(3), +q.z.toFixed(3)])

test('hauteurs : du sol au plafond, champ illisible ignoré', () => {
  const p = flat(), s = eq(p, 's', 'socket', 1, 0, 0.3)
  assert.match(setHeight(p, s, 9)!, /Plafond à 250/); near(s.h, 2.5)
  assert.ok(setHeight(p, s, -1)); near(s.h, 0)
  assert.equal(setHeight(p, s, 0.45), null); near(s.h, 0.45)
  setHeight(p, s, NaN); near(s.h, 0.45)
  const m = eq(p, 'm', 'manifold_cold', 1, 0, 1.1, { layer: 'plumb' })
  setHeight(p, m, 9); near(m.h, 2.4); setHeight(p, m, 0); near(m.h, 0.05)
})

test('où se tient un équipement', () => {
  const p = flat()
  assert.equal(placeOf(p, eq(p, 'a', 'socket', 1, 0, 0.3)), 'wall')
  assert.equal(placeOf(p, eq(p, 'b', 'sink', 2, 1.5, 0.6)), 'free')
  assert.equal(placeOf(p, eq(p, 'c', 'light_ceiling', 2, 0, 2.5)), 'ceiling')
  assert.equal(placeOf(p, eq(p, 'd', 'stack', 0, 0, 0)), 'column')
  near(frameAt(p, { x: 1, z: 0.05 })!.f.L, 4)
})

test('un point lumineux suit le plafond, une suspension garde sa hauteur', () => {
  const p = flat(), l = eq(p, 'l', 'light_ceiling', 2, 1.5, 2.5)
  placeEquipment(p, l, { x: 6, z: 1.5 }); near(ceilingOver(p, l), 2.8); near(l.h, 2.8)
  setHeight(p, l, 1.7); placeEquipment(p, l, { x: 2, z: 1.5 }); near(l.h, 1.7)
  setHeight(p, l, 2.7); placeEquipment(p, l, { x: 6, z: 1.5 }); placeEquipment(p, l, { x: 2, z: 1.5 }); assert.ok(l.h <= 2.5)
})

test("un interrupteur posé devant une porte se range à côté, une prise sous la fenêtre reste", () => {
  const p = flat(); addOpening(p, 'A0', 2, 'door')
  const s = eq(p, 's', 'switch', 0.5, 0, 1.1)
  placeEquipment(p, s, { x: 2, z: 0 }); assert.ok(Math.abs(s.x - 2) > 0.3, `${s.x}`); near(s.z, 0)
  const q = flat(); addOpening(q, 'A0', 2, 'window')
  const r = eq(q, 'r', 'socket', 0.5, 0, 0.3); placeEquipment(q, r, { x: 2, z: 0 }); near(r.x, 2)
})

test('déplacer un sommet : équerre, mur, raccord, libre, annuler', () => {
  const p = flat(), a = eq(p, 'a', 'panel', 0, 1, 1.3); eq(p, 'b', 'socket', 3, 3, 0.3)
  const n = net(p, 'n', 'sockets16', [[0, 1, a.id], [2, 1.4], [2, 2]]), g = grab(p, n)
  dragPoint(p, g, 1, { x: 2.03, z: 1.05 }, 0.12); assert.deepEqual(xz(n)[1], [2, 1])
  assert.equal(dragPoint(p, g, 2, { x: 2.9, z: 2.95 }, 0.12), 'Raccordé : Prise 16 A'); assert.equal(n.points[2].eq, 'b')
  assert.equal(dragPoint(p, g, 2, { x: 1.5, z: 2.95 }, 0.12), 'Dans le mur'); near(n.points[2].z, 3); assert.equal(n.points[2].eq, undefined)
  dragPoint(p, g, 1, { x: 2.03, z: 1.05 }, 0); assert.deepEqual(xz(n)[1], [2.03, 1.05])
  dragPoint(p, g, 0, { x: 1, z: 1.7 }, 0); assert.equal(n.points[0].eq, undefined, 'tirer un bout le détache')
  resetRoute(g); assert.deepEqual(xz(n), [[0, 1], [2, 1.4], [2, 2]]); assert.equal(n.points[0].eq, 'a')
})

test('décaler un tronçon garde les angles et les raccords', () => {
  const p = flat(), n = net(p, 'n', 'cold', [[1, 0.5], [1, 1.5], [3, 1.5], [3, 2.5]], 'plumb')
  dragSegment(p, grab(p, n), 1, { x: 0.3, z: 0.4 }, 0); assert.deepEqual(xz(n), [[1, 0.5], [1, 1.9], [3, 1.9], [3, 2.5]])
  eq(p, 's', 'sink', 1, 1, 0.6, { layer: 'plumb' })
  const m = net(p, 'm', 'hot', [[1, 1, 's'], [3, 1]], 'plumb')
  dragSegment(p, grab(p, m), 0, { x: 0, z: 0.5 }, 0)
  assert.deepEqual(xz(m), [[1, 1], [1, 1.5], [3, 1.5]]); assert.equal(m.points[0].eq, 's')
  assert.equal(dragSegment(p, grab(p, m), 1, { x: 0, z: 1.45 }, 0.1), 'Dans le mur'); near(m.points[2].z, 3)
})

test('les piquages suivent le tracé déplacé', () => {
  const p = flat(), n = net(p, 'n', 'drain', [[0.5, 1], [3.5, 1]], 'plumb'), t = net(p, 't', 'drain', [[2, 2.5], [2, 1]], 'plumb')
  const g = grab(p, n)
  dragSegment(p, g, 0, { x: 0, z: 0.4 }, 0); assert.deepEqual(xz(t), [[2, 2.5], [2, 1.4]])
  resetRoute(g); assert.deepEqual(xz(t)[1], [2, 1])
})

test('ajouter, retirer un point, sommets confondus', () => {
  const p = flat(), n = net(p, 'n', 'light', [[0, 1], [1, 1], [3, 1]])
  assert.equal(addPoint(n), 2); assert.deepEqual(xz(n)[2], [2, 1])
  assert.ok(removePoint(p, n, 1)); assert.deepEqual(xz(n), [[0, 1], [2, 1], [3, 1]])
  n.points[1] = { x: 3, z: 1.005 }; assert.equal(settle(p, n, 2).sel, 1); assert.equal(n.points.length, 2)
  assert.equal(removePoint(p, n, 0), false); assert.equal(n.points.length, 2)
})

test('hauteur de passage : limites et longueur', () => {
  const p = flat(); eq(p, 'a', 'panel', 0, 1, 1.3); eq(p, 's', 'socket', 3, 0, 0.3)
  const n = net(p, 'n', 'sockets16', [[0, 1, 'a'], [3, 1], [3, 0, 's']]), auto = networkLength(p, n).vertical
  assert.ok(setRunHeight(p, n, 9)); near(n.h!, 2.46)
  setRunHeight(p, n, 0.3); assert.ok(networkLength(p, n).vertical < auto)
  setRunHeight(p, n, null); assert.equal(n.h, undefined); near(networkLength(p, n).vertical, auto)
})
