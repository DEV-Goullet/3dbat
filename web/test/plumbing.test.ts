// Tests des sorties d'évacuation, des pentes et des nourrices : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Equipment, Network, Project, Room } from '../src/types'
import { connectNetwork } from '../src/types'
import { makeSurface } from '../src/geometry'
import { addOpening } from '../src/edit'
import { wallPieces } from '../src/arch'
import { networkChecks, technicalBom } from '../src/metres'
import { drainIssues, drainRuns, growManifold, hasColumn, isWallOut, manifoldPlan, outsOf, outside, placeEquipment, setMount, wallSpot } from '../src/plumbing'

const near = (a: number, b: number, tol = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} au lieu de ${b}`)
type XZ = [number, number]
function room(id: string, c: XZ[]): Room {
  const q = c.map(([x, z]) => ({ x, z }))
  return { id, name: id, walls: q.map((a, i) => ({ ...makeSurface('wall', a, q[(i + 1) % q.length], 2.5), id: `${id}${i}` })), doors: [], windows: [], openings: [], objects: [], floors: [{ id: id + 'f', category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], polygon: c.map(([x, z]) => [x, 0, z]) }] }
}
/** Deux pièces de 4 × 3 m et une cloison de 10 cm. */
const flat = (): Project => ({ format: 'bat3d', version: 1, id: 't', name: 't', createdAt: '', niches: [], equipments: [], networks: [], rooms: [room('A', [[0, 0], [4, 0], [4, 3], [0, 3]]), room('B', [[4.1, 0], [8.1, 0], [8.1, 3], [4.1, 3]])] })
const eq = (p: Project, id: string, type: string, x: number, z: number, h: number, o: Partial<Equipment> = {}) => { const e: Equipment = { id, layer: 'plumb', type, x, z, h, ...o }; p.equipments!.push(e); return e }
const net = (p: Project, id: string, type: string, pts: [number, number, string?][], o: Partial<Network> = {}) => { const n: Network = { id, layer: 'plumb', type, name: id, points: pts.map(([x, z, e]) => (e ? { x, z, eq: e } : { x, z })), ...o }; p.networks!.push(n); return n }

test('ancienne sortie : reste au sol ; passe au mur puis revient', () => {
  const p = flat(), e = eq(p, 's', 'drain_out', 1, 0.5, -0.3)
  const n = net(p, 'n', 'drain', [[1, 2], [1, 0.5, 's']])
  assert.equal(isWallOut(e), false)
  assert.ok(setMount(p, e, 'wall'))
  near(e.z, 0); near(e.h, 0.1); near(n.points[1].z, 0, 1e-6, 'le tracé suit')
  assert.ok(outside(p, e) && hasColumn(p, e))
  e.column = false; assert.equal(hasColumn(p, e), false)
  setMount(p, e, 'floor'); near(e.h, -0.3)
  placeEquipment(p, e, { x: 2.2, z: 1.7 }); near(e.x, 2.2); near(e.z, 1.7)
  assert.equal(setMount({ ...p, rooms: [] }, e, 'wall'), false)
})

test('sortie sur une cloison : pas de colonne extérieure', () => {
  const p = flat(), e = eq(p, 's', 'drain_out', 4, 1.5, 0.1, { mount: 'wall' })
  assert.equal(outside(p, e), false)
  assert.equal(wallSpot(p, e)!.pc.ext, false)
})

test('une sortie murale évite les portes et les fenêtres basses', () => {
  const p = flat(), id = addOpening(p, 'A0', 2, 'door')!, e = eq(p, 's', 'drain_out', 0.5, 0, 0.1, { mount: 'wall' })
  const g = wallPieces(p).flatMap((x) => x.segs).find((x) => x.op?.id === id)!
  placeEquipment(p, e, { x: 2, z: 0.1 })
  const s = wallSpot(p, e)!.s
  assert.ok(s <= g.s0 - 0.079 || s >= g.s1 + 0.079, `${s}`)
  e.h = 2.3; placeEquipment(p, e, { x: 2, z: 0.1 }); near(e.x, 2, 1e-6, 'au-dessus de la porte')
})

test('pente : la hauteur de la sortie murale commande tout le tracé, branches comprises', () => {
  const p = flat()
  const s = eq(p, 's', 'drain_out', 0, 1, 0.1, { mount: 'wall' })
  eq(p, 'v', 'sink', 3, 0, 0.6); eq(p, 'd', 'shower', 1, 2.5, 0.1)
  const m = net(p, 'm', 'drain', [[3, 0, 'v'], [0, 0], [0, 1, 's']]), b = net(p, 'b', 'drain', [[1, 2.5, 'd'], [1, 0]])
  let r = drainRuns(p)
  near(r.get('m')!.y[2], 0.1); near(r.get('m')!.y[1], 0.12); near(r.get('m')!.y[0], 0.18)
  near(r.get('b')!.y[1], 0.14); near(r.get('b')!.y[0], 0.19)
  assert.equal(drainIssues(p, m).length, 0)
  assert.equal(drainIssues(p, b)[0].level, 'error', 'douche trop basse')
  s.h = 0.05; m.slope = 1; b.slope = 1
  r = drainRuns(p)
  near(r.get('b')!.y[0], 0.05 + 0.02 + 0.025)
  assert.equal(drainIssues(p, b).length, 0)
  m.slope = 2; b.slope = 3
  assert.ok(drainIssues(p, b).length)
  // au sol, le tuyau descend assez pour chaque appareil
  setMount(p, s, 'floor'); r = drainRuns(p)
  assert.ok(r.get('b')!.y[0] <= 0.1 + 1e-9); assert.equal(drainIssues(p, b).length, 0)
})

test('chute reliée à une sortie murale : les tracés vers la chute en tiennent compte', () => {
  const p = flat()
  eq(p, 's', 'drain_out', 0, 0, 0.1, { mount: 'wall' }); eq(p, 'c', 'stack', 2, 0, 0); eq(p, 'l', 'basin', 4, 0, 0.6)
  net(p, 'a', 'drain', [[4, 0, 'l'], [2, 0, 'c']]); net(p, 'k', 'drain', [[2, 0, 'c'], [0, 0, 's']])
  const r = drainRuns(p)
  near(r.get('a')!.y[1], 0.14); near(r.get('a')!.y[0], 0.18); assert.equal(r.get('a')!.out!.id, 's')
})

test('évacuation murale devant une porte : signalée', () => {
  const p = flat()
  addOpening(p, 'A0', 2, 'door')
  eq(p, 's', 'drain_out', 0.2, 0, 0.1, { mount: 'wall' }); eq(p, 'v', 'sink', 3.8, 0, 0.6)
  const n = net(p, 'n', 'drain', [[3.8, 0, 'v'], [0.2, 0, 's']])
  assert.ok(networkChecks(p, n).some((c) => c.level === 'error' && c.text.includes('porte')))
})

test('tracé sans sortie : signalé', () => {
  const p = flat(), n = net(p, 'n', 'drain', [[1, 1], [2, 1]])
  assert.equal(drainRuns(p).get('n')!.out, null)
  assert.ok(networkChecks(p, n).some((c) => c.text.includes('non raccordée')))
})

test('nourrice : arrivée à part, un départ par tube, aucun croisement au pied', () => {
  const p = flat()
  eq(p, 'w', 'water_in', 0, 2, 0.3); const m = eq(p, 'm', 'manifold_cold', 2, 0, 0.8, { outs: 4 })
  net(p, 'feed', 'cold', [[0, 2, 'w'], [0, 0], [2, 0, 'm']])
  for (const [id, x] of [['r1', 2.8], ['r2', 3.5], ['l1', 1.2]] as const) net(p, id, 'cold', [[2, 0, 'm'], [x, 0]])
  const q = manifoldPlan(p, m)
  assert.deepEqual([...q.feeds.keys()], ['feed']); assert.equal(q.slots.size, 3); assert.equal(q.outs, 4)
  assert.equal(new Set([...q.slots.values()].map((s) => s.off)).size, 3)
  const dir = Math.sign(q.u.x), r1 = q.slots.get('r1')!, r2 = q.slots.get('r2')!
  assert.ok(r1.off * dir > r2.off * dir, 'le plus court part du bout'); assert.ok(r1.level > r2.level, 'le plus long passe dessous')
  // tous pris : la nourrice s'agrandit
  net(p, 'r3', 'cold', [[2, 0, 'm'], [3.9, 0]]); assert.equal(growManifold(p, p.networks![4]), null)
  const n5 = net(p, 'r4', 'cold', [[2, 0, 'm'], [3.2, 0]]); assert.equal(growManifold(p, n5), 5); assert.equal(outsOf(m), 5)
  assert.ok(technicalBom(p).plumb.some((l) => l.item.includes('5 départs')))
})

test('un nouvel appareil se raccorde à la nourrice, pas au compteur', () => {
  const p = flat()
  eq(p, 'w', 'water_in', 3, 0, 0.3); eq(p, 'm', 'manifold_cold', 0, 0, 0.8)
  const n: Network = { id: 'n', layer: 'plumb', type: 'cold', name: 'n', points: [{ x: 2, z: 2 }, { x: 3, z: 1 }] }
  assert.equal(connectNetwork(p, n), 'linked')
  assert.ok(n.points.some((q) => q.eq === 'm') && !n.points.some((q) => q.eq === 'w'))
})
