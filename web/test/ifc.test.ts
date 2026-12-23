// Tests de l'export IFC (sols et pièces) : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project, Room } from '../src/types'
import { makeSurface } from '../src/geometry'
import { exportIFC } from '../src/exports'

function room(name: string, c: [number, number][]): Room {
  const q = c.map(([x, z]) => ({ x, z }))
  return { id: name, name, walls: q.map((a, i) => makeSurface('wall', a, q[(i + 1) % q.length], 2.5)), doors: [], windows: [], openings: [], objects: [], floors: [{ id: 'f', category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], polygon: c.map(([x, z]) => [x, 0, z]) }] }
}
const project = (rooms: Room[]): Project => ({ format: 'bat3d', version: 1, id: 't', name: 't', createdAt: '', rooms })
const count = (s: string, e: string) => s.split(`=${e}(`).length - 1

test('chaque pièce donne un sol et un espace, avec sa surface et sa hauteur', () => {
  // un rectangle et un L, tracés dans les deux sens
  const s = exportIFC(project([room('Séjour', [[0, 0], [4, 0], [4, 3], [0, 3]]), room('Cuisine', [[4.1, 0], [4.1, 3], [6, 3], [6, 1], [8, 1], [8, 0]])]))
  assert.equal(count(s, 'IFCSLAB'), 2)
  assert.equal(count(s, 'IFCSPACE'), 2)
  assert.match(s, /'NetFloorArea',\$,\$,12\.0000/)
  assert.match(s, /'NetFloorArea',\$,\$,7\.7000/)
  assert.match(s, /'Height',\$,\$,2\.5000/)
})
test('toutes les références du fichier existent', () => {
  const s = exportIFC(project([room('A', [[0, 0], [4, 0], [4, 3], [0, 3]])]))
  const ids = new Set([...s.matchAll(/^#(\d+)=/gm)].map((m) => m[1]))
  for (const m of s.matchAll(/#(\d+)/g)) assert.ok(ids.has(m[1]), `#${m[1]}`)
})
test('un projet sans pièce donne un fichier sans liste vide', () => {
  const s = exportIFC(project([]))
  assert.ok(!s.includes(',(),'))
})
