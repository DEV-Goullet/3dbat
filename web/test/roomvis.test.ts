// Tests des pièces masquées dans la 3D : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project, Room } from '../src/types'
import { makeSurface } from '../src/geometry'
import { wallColliders, wallPieces } from '../src/arch'
import { RoomVis } from '../src/roomvis'

function room(id: string, c: [number, number][]): Room {
  const q = c.map(([x, z]) => ({ x, z }))
  return { id, name: id, walls: q.map((a, i) => ({ ...makeSurface('wall', a, q[(i + 1) % q.length], 2.5), id: `${id}${i}` })), doors: [], windows: [], openings: [], objects: [], floors: [{ id: 'f' + id, category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], polygon: c.map(([x, z]) => [x, 0, z]) }] } as unknown as Room
}
/** Deux pièces de 4 × 3 m séparées par une cloison de 10 cm, une porte scannée depuis A, une fenêtre dans B. */
function deux(): Project {
  const A = room('A', [[0, 0], [4, 0], [4, 3], [0, 3]]), B = room('B', [[4.1, 0], [8.1, 0], [8.1, 3], [4.1, 3]])
  A.doors.push({ ...makeSurface('door', { x: 4, z: 1 }, { x: 4, z: 1.9 }, 2.1), id: 'porte', parentId: 'A1' })
  B.windows.push({ ...makeSurface('window', { x: 5, z: 0 }, { x: 6, z: 0 }, 1, 1), id: 'fenetre', parentId: 'B0' })
  return { format: 'bat3d', version: 1, id: 't', name: 't', createdAt: '', niches: [], rooms: [A, B],
    furniture: [{ id: 'lit', type: 'bed', x: 2, z: 1.5, w: 1.4, d: 1.9, h: 0.5, rot: 0 }, { id: 'table', type: 'dining_table', x: 6, z: 1.5, w: 1, d: 1, h: 0.75, rot: 0 }],
    equipments: [{ id: 'priseA', layer: 'elec', type: 'socket', x: 4, z: 0.5, h: 0.3 }, { id: 'priseB', layer: 'elec', type: 'socket', x: 4.1, z: 2.5, h: 0.3 }, { id: 'milieu', layer: 'elec', type: 'socket', x: 4.05, z: 2.2, h: 0.3 }],
    networks: [{ id: 'n', layer: 'elec', type: 'power', name: 'n', points: [{ x: 1, z: 1 }, { x: 7, z: 1 }] }, { id: 'nB', layer: 'elec', type: 'power', name: 'nB', points: [{ x: 6, z: 1 }, { x: 7, z: 1 }] }] } as unknown as Project
}

test('la cloison commune et sa porte restent visibles tant qu’une des deux pièces l’est', () => {
  const p = deux(), shared = wallPieces(p).filter((pc) => pc.other != null)
  assert.equal(shared.length, 1)
  for (const h of ['A', 'B']) {
    const v = new RoomVis(p, new Set([h]))
    assert.ok(v.piece(shared[0])); assert.ok(v.op('porte')); assert.ok(v.shows('A1')); assert.ok(v.shows('B3'))
  }
  const none = new RoomVis(p, new Set(['A', 'B']))
  assert.ok(!none.piece(shared[0])); assert.ok(!none.op('porte')); assert.ok(!none.shows('A1'))
})
test('masquer une pièce retire ses murs, ses fenêtres et son contenu, et rien d’autre', () => {
  const v = new RoomVis(deux(), new Set(['B']))
  for (const id of ['A', 'A0', 'A3', 'lit', 'priseA', 'milieu', 'n']) assert.ok(v.shows(id), id)
  for (const id of ['B', 'B0', 'B1', 'B2', 'fenetre', 'table', 'priseB', 'nB']) assert.ok(!v.shows(id), id)
})
test('un tuyau qui traverse deux pièces s’arrête à la cloison', () => {
  const [r, ...rest] = new RoomVis(deux(), new Set(['B'])).clip({ x: 1, z: 1 }, { x: 7, z: 1 })
  assert.equal(rest.length, 0); assert.equal(r[0], 0)
  const end = 1 + 6 * r[1]
  assert.ok(end >= 4.05 && end <= 4.35, `s'arrête à ${end}`)
  assert.deepEqual(new RoomVis(deux(), new Set()).clip({ x: 1, z: 1 }, { x: 7, z: 1 }), [[0, 1]])
})
test('le projet n’est jamais modifié, et la visite ne bute pas sur un mur masqué', () => {
  const p = deux(), was = JSON.stringify(p), v = new RoomVis(p, new Set(['B']))
  for (const id of ['A', 'B', 'porte', 'fenetre', 'lit', 'n']) v.shows(id)
  assert.ok(wallColliders(p, (pc) => v.piece(pc)).length < wallColliders(p).length)
  assert.equal(JSON.stringify(p), was)
})
test('à côté d’une pièce haute masquée, la cloison s’arrête au plafond de la pièce visible', () => {
  const p = deux()
  p.rooms[0].walls = p.rooms[0].walls.map((w) => ({ ...w, height: 5, transform: w.transform.map((v, i) => (i === 13 ? 2.5 : v)) }))
  const pc = wallPieces(p).find((x) => x.other != null)!
  assert.equal(new RoomVis(p, new Set(['A'])).top(pc), 2.5)
  assert.equal(new RoomVis(p, new Set(['B'])).top(pc), 5)
  assert.equal(new RoomVis(p, new Set()).top(pc), 5)
})
test('un câble qui monte dans une cloison haute s’arrête au plafond de la pièce visible', () => {
  const p = deux()
  p.rooms[0].walls = p.rooms[0].walls.map((w) => ({ ...w, height: 5 }))
  const [r, ...rest] = new RoomVis(p, new Set(['A'])).clip({ x: 4.05, y: 0, z: 1 }, { x: 4.05, y: 5, z: 1 })
  assert.equal(rest.length, 0); assert.ok(Math.abs(r[1] * 5 - 2.5) < 0.1)
})
test('un câble qui longe la cloison dans la pièce masquée ne laisse pas de bout isolé', () => {
  const v = new RoomVis(deux(), new Set(['B']))
  assert.deepEqual(v.clip({ x: 4.24, y: 2.4, z: 0.5 }, { x: 4.24, y: 2.4, z: 2.5 }), [])
  assert.ok(v.inWall(-0.1, 1), 'dans le mur extérieur de la pièce visible')
  assert.ok(!v.inWall(8.3, 1), 'dehors, contre la pièce masquée')
})
