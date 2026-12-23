// Tests des sols scannés qui s'arrêtent avant les murs : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project, Room } from '../src/types'
import { makeSurface } from '../src/geometry'
import { roomPoly } from '../src/arch'
import { roomMetrics } from '../src/metres'
import { fitFloors } from '../src/floors'
import { overlaps } from '../src/tidy'
import { validateProject } from '../src/store'
import { demoProject } from '../src/demo'
import { tangled } from './tangled'

type XZ = [number, number]
const near = (a: number, b: number, tol: number, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} au lieu de ${b}`)
const rot = (deg: number) => { const t = (deg * Math.PI) / 180; return ([x, z]: XZ): XZ => [x * Math.cos(t) - z * Math.sin(t), x * Math.sin(t) + z * Math.cos(t)] }
/** Pièce dont les murs suivent `c` et dont le sol scanné suit `floor`. */
function room(id: string, deg: number, c: XZ[], floor: XZ[], skip: number[] = []): Room {
  const q = c.map(rot(deg)).map(([x, z]) => ({ x, z }))
  return {
    id, name: id, doors: [], windows: [], openings: [], objects: [],
    walls: q.map((a, i) => ({ ...makeSurface('wall', a, q[(i + 1) % q.length], 2.5), id: `${id}${i}` })).filter((_, i) => !skip.includes(i)),
    floors: [{ id: id + 'f', category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], polygon: floor.map(rot(deg)).map(([x, z]) => [x, 0, z]) }],
  }
}
const wrap = (rooms: Room[]): Project => ({ format: 'bat3d', version: 1, id: 't', name: 't', createdAt: '', niches: [], rooms })
const area = (p: Project, i = 0) => roomMetrics(p.rooms[i]).floorArea!
const BOX: XZ[] = [[0, 0], [5, 0], [5, 4], [0, 4]]

test('sol en retrait ou de travers : il rejoint les quatre murs, à tous les angles', () => {
  for (const deg of [0, 17, 37.8, 90, -52, 180]) {
    const p = wrap([room('A', deg, BOX, [[0.02, 0.18], [4.9, 0.05], [4.65, 3.95], [0.1, 3.8]])])
    assert.ok(fitFloors(p) > 1)
    near(area(p), 20, 0.01, `à ${deg}°`)
    assert.equal(roomPoly(p.rooms[0])!.length, 4)
    const once = JSON.stringify(p)
    assert.equal(fitFloors(p), 0); assert.equal(JSON.stringify(p), once)
  }
})

test('un sol juste ne change pas : démo et pièces dessinées', () => {
  const d = demoProject(), k = JSON.stringify(d)
  assert.equal(fitFloors(d), 0); assert.equal(JSON.stringify(d), k)
})

test('côté sans mur : le sol garde sa limite scannée', () => {
  const p = wrap([room('A', 25, BOX, [[0.1, 0.1], [4.6, 0.1], [4.6, 3.9], [0.1, 3.9]], [1])])
  fitFloors(p)
  near(area(p), 4.6 * 4, 0.02)
})

test('un placard ou une gaine devant le mur n’est pas compté comme sol', () => {
  // cloison à 40 cm du mur de droite
  const p = wrap([room('A', 10, BOX, [[0, 0], [4.6, 0], [4.6, 4], [0, 4]])])
  const [a, b] = ([[4.61, 0], [4.61, 4]] as XZ[]).map(rot(10))
  p.rooms[0].walls.push({ ...makeSurface('wall', { x: a[0], z: a[1] }, { x: b[0], z: b[1] }, 2.5), id: 'gaine' })
  fitFloors(p)
  near(area(p), 4.61 * 4, 0.03)
})

test('jamais de sol pris à la pièce voisine', () => {
  const p = wrap([room('A', 0, BOX, [[0.1, 0.1], [4.7, 0.1], [4.7, 3.9], [0.1, 3.9]]), room('B', 0, [[4.8, 0], [8, 0], [8, 4], [4.8, 4]], [[4.8, 0], [8, 0], [8, 4], [4.8, 4]])])
  fitFloors(p)
  near(area(p, 1), 12.8, 1e-6); near(area(p, 0), 4.8 * 4, 0.02)
  assert.equal(overlaps(p).length, 0)
})

test('plan emmêlé : la zone commune ne grandit pas', () => {
  const p = tangled(), was = overlaps(p)[0].area
  fitFloors(p)
  near(overlaps(p)[0].area, was, 0.02)
})

test('à l’ouverture, le sol est prolongé ; un sol illisible n’empêche pas d’ouvrir', () => {
  const p = validateProject(wrap([room('A', 5, BOX, [[0.1, 0.1], [4.9, 0.1], [4.9, 3.9], [0.1, 3.9]])]))
  near(area(p), 20, 0.01)
  const q = wrap([room('A', 5, BOX, BOX)])
  q.rooms[0].floors[0].polygon = [[0, 0, 0], [1, 0, 0], [NaN, 0, 1]]
  assert.ok(validateProject(q))
})
