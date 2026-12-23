// Tests sur un plan emmêlé : murs qui se touchent, murs en double, petits murs de coin : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project } from '../src/types'
import { makeSurface } from '../src/geometry'
import { wallFrames } from '../src/arch'
import { roomMetrics } from '../src/metres'
import { addOpening } from '../src/edit'
import { removeWall, strayWalls } from '../src/build'
import { canTidy, giveZone, overlaps, tidyCorner, tidyWalls } from '../src/tidy'
import { carried, dragWall, nextReach, connect, wallTarget } from '../src/walls'
import { validateProject } from '../src/store'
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

test('copie partielle d’un mur plus long : seule la longueur du mur choisi est retirée', () => {
  const make = () => {
    const p = tangled(0)
    p.rooms[1].walls.push({ ...makeSurface('wall', { x: 2.5, z: 6 }, { x: 2.5, z: 6.43 }, 2.6), id: 'bout' })
    return p
  }
  const total = (p: Project) => wallFrames(p).filter((f) => f.i === 2 && Math.abs(f.u.x) < 0.1 && Math.abs(f.a.x - 2.5) < 0.05).reduce((s, f) => s + f.L, 0)
  const p = make(); near(total(p), 3); dragWall(p, T(p, 'bout'), 'e0', -0.3, 0); near(total(p), 2.7, 0.011)
  const q = make(); assert.ok(removeWall(q, 'bout').ok); near(total(q), 2.57, 0.011)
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

test('pièces qui se recouvrent : signalées, puis séparées sans rien perdre', () => {
  for (const deg of [0, -20, 33, 90, 211]) {
    const p = tangled(deg), [o, ...more] = overlaps(p)
    assert.equal(more.length, 0); assert.deepEqual(o.names, ['Entrée', 'Cuisine']); near(o.area, 2.5 * 1.9, 0.05)
    assert.ok(giveZone(p, o.rooms[0], o.rooms[1])); assert.equal(overlaps(p).length, 0)
    near(area(p, 'E'), 9.5, 0.03); near(area(p, 'K'), 7.5, 0.06); near(area(p, 'S'), 20)
    // les copies partent, la limite reste une cloison à deux faces, la porte est toujours là
    assert.deepEqual(p.rooms[2].walls.map((w) => w.id).sort(), ['K-bas', 'K-double-passage', 'K-droite', 'K-gauche'])
    assert.equal(T(p, 'E-passage').faces.length, 2)
    assert.deepEqual(p.rooms[1].doors.map((d) => d.id), ['porte'])
    // déplacer ce mur n'en laisse plus une copie sur place
    dragWall(p, T(p, 'E-gauche'), 'm', 0.3, 0); assert.ok(!wallFrames(p).some((f) => f.w.id === 'K-double-gauche'))
  }
})

test('la zone peut aussi revenir à l’autre pièce', () => {
  const p = tangled(), [o] = overlaps(p)
  assert.ok(giveZone(p, o.rooms[1], o.rooms[0])); assert.equal(overlaps(p).length, 0)
  near(area(p, 'K'), 12.25, 0.02); near(area(p, 'E'), 4.75, 0.1)
  assert.deepEqual(p.rooms.flatMap((r) => r.doors).length, 1); assert.ok(p.rooms.flatMap((r) => r.openings).length >= 1)
})

test('petits murs d’un coin : remplacés par un coin franc, jamais par de nouveaux petits murs', () => {
  for (const deg of [0, -20, 137]) {
    const p = tangled(deg), n = wallFrames(p).length, ids = new Set(wallFrames(p).map((f) => f.w.id)), a = area(p, 'E')
    assert.ok(strayWalls(p).length); assert.ok(canTidy(p, 'E-p2')); assert.equal(wallFrames(p).length, n, 'l’essai ne change rien')
    const k = tidyWalls(p)
    assert.equal(k, 3); assert.equal(wallFrames(p).length, n - 3); assert.equal(strayWalls(p).length, 0); assert.equal(tidyWalls(p), 0)
    assert.ok(wallFrames(p).every((f) => ids.has(f.w.id))); near(area(p, 'E'), a, 0.05)
    const q = tangled(deg); assert.equal(tidyCorner(q, 'E-p1'), 3)
  }
})

test('« Raccorder » ne traverse pas un passage', () => {
  const p = tangled(0), s = p.rooms[0]
  // cloison du bas ouverte au milieu : 2 m de mur, 1 m de passage, 2 m de mur
  removeWall(p, 'E-haut'); removeWall(p, 'K-double-haut')
  const w = s.walls.find((x) => x.id === 'S-bas')
  if (w) removeWall(p, 'S-bas')
  s.walls.push({ ...makeSurface('wall', { x: 5, z: 4 }, { x: 3, z: 4 }, 2.6), id: 'bas-1' }, { ...makeSurface('wall', { x: 2, z: 4 }, { x: 0, z: 4 }, 2.6), id: 'bas-2' })
  assert.equal(nextReach(p, T(p, 'bas-1'), 1), null); assert.equal(nextReach(p, T(p, 'bas-2'), 0), null)
})

test('ouverture d’un plan : une niche de 3 cm de haut disparaît des métrés, une vraie petite niche reste', () => {
  const n = (id: string, w: number, h: number, d: number) => ({ id, wallId: 'S-gauche', s: 1.5, w, h, b: 0.8, d })
  const p = validateProject({ ...tangled(), niches: [n('ratée', 0.51, 0.03, 0.03), n('mince', 0.05, 0.05, 0.02), n('vraie', 0.6, 0.4, 0.15)] })
  assert.deepEqual(p.niches!.map((x) => x.id), ['mince', 'vraie'])
  assert.deepEqual(validateProject(tangled()).niches, tangled().niches)
})
