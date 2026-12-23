// Tests des déplacements de plusieurs éléments à la fois : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Equipment, Furniture, Project, Room } from '../src/types'
import { makeSurface } from '../src/geometry'
import { duplicateGroup, groupBox, groupNames, GroupMove, inBand, removeGroup, turnGroup } from '../src/group'

const near = (a: number, b: number, tol = 1e-3, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} au lieu de ${b}`)
function room(c: [number, number][]): Room {
  const q = c.map(([x, z]) => ({ x, z }))
  return { id: 'A', name: 'A', walls: q.map((a, i) => ({ ...makeSurface('wall', a, q[(i + 1) % q.length], 2.5), id: `A${i}` })), doors: [], windows: [], openings: [], objects: [], floors: [{ id: 'f', category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], polygon: c.map(([x, z]) => [x, 0, z]) }] } as unknown as Room
}
const F = (id: string, type: string, x: number, z: number, w = 0.45, d = 0.5, h = 0.9, rot = 0): Furniture => ({ id, type, x, z, w, d, h, rot })
const E = (id: string, type: string, x: number, z: number, h: number): Equipment => ({ id, layer: 'elec', type, x, z, h })
/** Pièce de 6 × 5 m : une table et deux chaises au milieu, une prise sur le mur du haut. */
const salon = (): Project => ({ format: 'bat3d', version: 1, id: 't', name: 't', createdAt: '', niches: [], rooms: [room([[0, 0], [6, 0], [6, 5], [0, 5]])], equipments: [E('p', 'socket', 3, 0, 0.3)], furniture: [F('t', 'dining_table', 3, 2.5, 1.6, 0.9, 0.75), F('a', 'chair', 2.6, 1.9), F('b', 'chair', 3.4, 3.1, 0.45, 0.5, 0.9, 180)], networks: [{ id: 'n', layer: 'elec', type: 'power', name: 'Prises', points: [{ x: 3, z: 0, eq: 'p' }, { x: 1, z: 1 }] }] } as unknown as Project)
const ids = ['t', 'a', 'b'], at = (p: Project, id: string) => { const f = p.furniture!.find((x) => x.id === id)!; return [f.x, f.z] }

test('le groupe se déplace d’un bloc et revient exactement à sa place', () => {
  const p = salon(), was = JSON.stringify(p), g = new GroupMove(p, ids)
  g.move(0.7, -0.4, 0)
  for (const [id, x, z] of [['t', 3.7, 2.1], ['a', 3.3, 1.5], ['b', 4.1, 2.7]] as const) { near(at(p, id)[0], x); near(at(p, id)[1], z) }
  g.reset()
  assert.equal(JSON.stringify(p), was)
})
test('près d’un mur, le bord du groupe s’y aligne sans changer les écarts', () => {
  const p = salon(), g = new GroupMove(p, ids), r = g.move(2.17, 0, 0.06)
  near(at(p, 't')[0] + 0.8, 6); near(at(p, 't')[0] - at(p, 'a')[0], 0.4)
  assert.equal(r.note, 'contre le mur')
})
test('un mur arrête tout le groupe', () => {
  const p = salon(), g = new GroupMove(p, ids)
  g.move(9, 0, 0, 'solid')
  near(at(p, 't')[0], 5.2, 0.01); near(at(p, 't')[0] - at(p, 'a')[0], 0.4); near(at(p, 'b')[0] - at(p, 't')[0], 0.4)
})
test('une prise murale reste sur son mur, son tracé la suit', () => {
  const p = salon(), g = new GroupMove(p, ['p', 'a'])
  g.move(0.8, 0.1, 0)
  const e = p.equipments![0]
  near(e.x, 3.8); near(e.z, 0); near(e.h, 0.3)
  near(p.networks![0].points[0].x, 3.8); near(p.networks![0].points[1].x, 1)
  g.reset(); near(e.x, 3)
})
test('un tracé choisi emmène ses points libres', () => {
  const p = salon()
  new GroupMove(p, ['n', 'a']).move(0.5, 0.5, 0)
  near(p.networks![0].points[0].x, 3); near(p.networks![0].points[1].x, 1.5)
})
test('un quart de tour garde le centre du groupe ; quatre le remettent en place', () => {
  const p = salon(), b = groupBox(p, ids)!, was = ids.map((id) => at(p, id))
  assert.ok(turnGroup(p, ids, 90))
  const c = groupBox(p, ids)!
  near(c.x0 + c.x1, b.x0 + b.x1); near(c.x1 - c.x0, b.z1 - b.z0)
  for (let k = 0; k < 3; k++) turnGroup(p, ids, 90)
  ids.forEach((id, i) => { near(at(p, id)[0], was[i][0]); near(at(p, id)[1], was[i][1]) })
  assert.equal(turnGroup(p, [...ids, 'p'], 90), false)
})
test('dupliquer : la copie du tracé suit la copie de la prise ; supprimer détache les points', () => {
  const p = salon(), l = duplicateGroup(p, ['p', 'n', 't'])
  assert.equal(l.length, 3)
  const n = p.networks![1]
  assert.equal(n.points[0].eq, p.equipments![1].id)
  near(n.points[0].x, 3.3); near(p.networks![0].points[0].x, 3)
  removeGroup(p, ['p', 't'])
  assert.equal(p.networks![0].points[0].eq, undefined)
  assert.equal(p.furniture!.some((f) => f.id === 't'), false)
})
test('cadre tracé : seulement ce qui est visible et dedans', () => {
  const p = salon()
  assert.deepEqual(inBand(p, { x: 4, z: 4 }, { x: 2, z: 1 }, () => true, true).sort(), ['a', 'b', 't'])
  assert.deepEqual(inBand(p, { x: 2, z: -1 }, { x: 4, z: 1 }, () => false, true), [])
  assert.equal(groupNames(p, ids), 'Table à manger, 2 × Chaise')
})
