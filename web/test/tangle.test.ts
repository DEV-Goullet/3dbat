// Tests sur un plan emmêlé : murs qui se touchent, murs en double, petits murs de coin : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project } from '../src/types'
import { wallFrames } from '../src/arch'
import { roomMetrics } from '../src/metres'
import { addOpening } from '../src/edit'
import { removeWall } from '../src/build'
import { carried, dragWall, nextReach, connect, wallTarget } from '../src/walls'
import { tangled } from './tangled'

const near = (a: number, b: number, tol = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} au lieu de ${b}`)
const T = (p: Project, id: string, alone = true) => { const t = wallTarget(p, id, alone); assert.ok(t); return t }
const L = (p: Project, id: string) => wallFrames(p).find((f) => f.w.id === id)!.L
const area = (p: Project, id: string) => roomMetrics(p.rooms.find((r) => r.id === id)!).floorArea!
/** Murs qui ne sont plus au même endroit. */
const changed = (a: Project, b: Project) => {
  const m = new Map(wallFrames(a).map((f) => [f.w.id, f])), n = new Map(wallFrames(b).map((f) => [f.w.id, f]))
  return [...new Set([...m.keys(), ...n.keys()])].filter((k) => { const f = m.get(k), g = n.get(k); return !f || !g || Math.hypot(f.a.x - g.a.x, f.a.z - g.a.z, f.b.x - g.b.x, f.b.z - g.b.z) > 1e-6 }).sort()
}

test('mur seul : raccourcir un côté du séjour ne touche ni le mur d’en face ni la surface', () => {
  for (const h of ['e0', 'e1'] as const) {
    const p = tangled(), t = T(p, 'S-gauche'), r = dragWall(p, t, h, -0.6, 0)
    assert.equal(r.limit, null); near(L(p, 'S-gauche'), 3.4)
    assert.deepEqual(changed(tangled(), p), ['S-gauche']); near(area(p, 'S'), 20); assert.equal(carried(p, t).length, 0)
    assert.deepEqual(p.furniture, tangled().furniture)
  }
})

test('avec ses voisins : le mur du bout suit et il est annoncé', () => {
  const p = tangled(), t = T(p, 'S-gauche', false)
  dragWall(p, t, 'e1', -0.6, 0)
  near(area(p, 'S'), 17); assert.deepEqual(carried(p, t).map((k) => k.w.id), ['S-haut'])
})

test('mur raccourci puis raccordé : il retrouve sa place, sans mur ajouté', () => {
  const p = tangled(), n = wallFrames(p).length
  dragWall(p, T(p, 'S-gauche'), 'e1', -0.6, 0)
  assert.ok(nextReach(p, T(p, 'S-gauche'), 1)); connect(p, T(p, 'S-gauche'), 1)
  near(L(p, 'S-gauche'), 4); assert.equal(wallFrames(p).length, n)
})

test('mur enregistré deux fois : les deux copies suivent, une porte arrête le geste', () => {
  const p = tangled(), a = dragWall(p, T(p, 'E-gauche'), 'e1', -0.3, 0)
  assert.equal(a.limit, null); near(L(p, 'E-gauche'), 1.6); near(L(p, 'K-double-gauche'), 1.6)
  const q = tangled(), b = dragWall(q, T(q, 'K-double-gauche'), 'e1', -0.8, 0)
  assert.match(b.limit ?? '', /porte/); near(L(q, 'E-gauche'), 1.45, 0.01); near(L(q, 'K-double-gauche'), 1.45, 0.01)
  const r = tangled()
  assert.ok(removeWall(r, 'E-gauche').ok); assert.ok(!wallFrames(r).some((f) => /E-gauche|K-double-gauche/.test(f.w.id)))
})

test('mur seul déplacé après avoir été décroché : rien n’est rebouché, le sol garde un contour droit', () => {
  const p = tangled(), n = wallFrames(p).length
  dragWall(p, T(p, 'S-gauche'), 'e1', -1, 0)
  const f0 = p.furniture![0], x0 = { x: f0.x, z: f0.z }, r = dragWall(p, T(p, 'S-gauche'), 'm', 0.5, 0)
  assert.equal(r.limit, null); assert.equal(wallFrames(p).length, n); near(area(p, 'S'), 21.5, 1e-3)
  near(Math.hypot(p.furniture![0].x - x0.x, p.furniture![0].z - x0.z), 0.5, 1e-6, 'le buffet suit')
})

test('500 gestes au hasard, mur seul : seul le mur tiré change de longueur, aucun mur n’apparaît', () => {
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const start = tangled(); addOpening(start, 'S-bas', 2, 'door')
  const s = JSON.stringify(start), ids = wallFrames(start).map((f) => f.w.id)
  let p = JSON.parse(s) as Project
  for (let i = 0; i < 500; i++) {
    if (i % 10 === 0) p = JSON.parse(s)
    const live = ids.filter((k) => wallFrames(p).some((f) => f.w.id === k)), id = live[Math.floor(rnd() * live.length)], h = (['e0', 'e1', 'm', 'r0'] as const)[Math.floor(rnd() * 4)]
    const was = JSON.parse(JSON.stringify(p)) as Project, doors = p.rooms.flatMap((r) => r.doors).length, t = T(p, id)
    dragWall(p, t, h, (rnd() - 0.5) * (h === 'r0' ? 0.6 : 1.6), 0.05)
    assert.equal(p.rooms.flatMap((r) => r.doors).length, doors, `geste ${i}`)
    for (const f of wallFrames(p)) assert.ok(Number.isFinite(f.L) && f.L > 0.04, `geste ${i} ${h} ${id}`)
    for (const r of p.rooms) assert.ok(roomMetrics(r).floorArea! > 1)
    if (h[0] === 'e' && id.startsWith('S-') && id !== 'S-bas') assert.deepEqual(changed(was, p).filter((k) => k !== id), [], `geste ${i} ${h} ${id}`)
  }
})
