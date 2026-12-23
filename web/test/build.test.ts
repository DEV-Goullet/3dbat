// Tests des murs supprimés, coupés, ouverts, ajoutés et raccordés : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project, Room } from '../src/types'
import { endpoints, makeSurface } from '../src/geometry'
import { wallFrames, wallPieces } from '../src/arch'
import { roomMetrics } from '../src/metres'
import { addNiche, addOpening, editTarget } from '../src/edit'
import { addAcross, addWall, closeRooms, detach, duplicateWall, openPart, removePart, removeWall, snapPart, strayWalls, suggestPart } from '../src/build'
import { demoProject } from '../src/demo'
import { tidyWalls } from '../src/tidy'
import { connect, dragWall, nextReach, wallTarget } from '../src/walls'

const near = (a: number, b: number, tol = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} au lieu de ${b}`)
type XZ = [number, number]
const rot = (deg: number) => { const t = (deg * Math.PI) / 180; return (x: number, z: number): XZ => [x * Math.cos(t) - z * Math.sin(t), x * Math.sin(t) + z * Math.cos(t)] }
function room(id: string, c: XZ[]): Room {
  const q = c.map(([x, z]) => ({ x, z }))
  return { id, name: id, walls: q.map((a, i) => ({ ...makeSurface('wall', a, q[(i + 1) % q.length], 2.5), id: `${id}${i}` })), doors: [], windows: [], openings: [], objects: [], floors: [{ id: id + 'f', category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], polygon: c.map(([x, z]) => [x, 0, z]) }] }
}
const wrap = (rooms: Room[]): Project => ({ format: 'bat3d', version: 1, id: 't', name: 't', createdAt: '', niches: [], rooms })
/** Séjour de 5 m (S) et, derrière une cloison de 10 cm, deux pièces : D à gauche (2 m), G à droite. */
function flat(deg = 0) {
  const R = rot(deg)
  return wrap([room('S', [R(0, 0), R(5, 0), R(5, 4), R(0, 4)]), room('D', [R(0, 4.1), R(2, 4.1), R(2, 6), R(0, 6)]), room('G', [R(2.1, 4.1), R(5, 4.1), R(5, 6), R(2.1, 6)])])
}
const area = (p: Project, id: string) => roomMetrics(p.rooms.find((r) => r.id === id)!).floorArea!
const W = (p: Project, id: string) => wallFrames(p).find((f) => f.w.id === id)!
const T = (p: Project, id: string) => { const t = wallTarget(p, id); assert.ok(t); return t }
const ok = (d: { ok: boolean; why?: string }) => assert.ok(d.ok, d.why)

for (const deg of [0, 33, 180, 271]) test(`partie de mur supprimée : le séjour s'ouvre sur la pièce de derrière (${deg}°)`, () => {
  const p = flat(deg), g0 = area(p, 'G')
  // S2 va de droite à gauche : la partie devant D est à la fin
  const part = suggestPart(p, 'S2', 4)
  near(part.s0, 3); near(part.s1, 5)
  const r = removePart(p, 'S2', part.s0, part.s1)
  ok(r)
  near(W(p, 'S2').L, 3)
  assert.ok(!p.rooms[1].walls.some((w) => w.id === 'D0'), 'la face de D part aussi')
  near(area(p, 'S'), 20 + 0.1); near(area(p, 'D'), 3.8 + 0.1); near(area(p, 'G'), g0)
  near(roomMetrics(p.rooms[0]).perimeter, 18.05 - 2)
  // le mur extérieur de gauche est continu : les deux côtés se rejoignent à travers la cloison
  const a = W(p, 'S3'), b = W(p, 'D3')
  assert.ok(Math.min(Math.hypot(a.a.x - b.b.x, a.a.z - b.b.z), Math.hypot(a.b.x - b.a.x, a.b.z - b.a.z)) < 1e-6)
  assert.ok(!wallPieces(p).some((x) => x.wallId === 'S2' && x.s1 > 3.01))
})

test('mur entier supprimé avec ce qu’il porte ; les autres murs restent', () => {
  const p = flat()
  addOpening(p, 'S2', 1.5, 'door'); addNiche(p, 'G0', 2); addOpening(p, 'S0', 2, 'window')
  p.equipments = [{ id: 'e', layer: 'elec', type: 'socket', x: 1, z: 4, h: 0.3 }, { id: 'k', layer: 'elec', type: 'socket', x: 1, z: 0, h: 0.3 }]
  p.networks = [{ id: 'n', layer: 'elec', type: 'x', name: '', points: [{ x: 1, z: 4, eq: 'e' }] }]
  const r = removeWall(p, 'S2')
  ok(r); assert.ok(r.ok && r.id === null)
  assert.deepEqual(r.ok && r.gone, { ops: 1, eqs: 1 })
  assert.deepEqual(p.equipments.map((e) => e.id), ['k']); assert.equal(p.networks[0].points[0].eq, undefined); assert.equal(p.niches!.length, 0)
  assert.equal(p.rooms[0].windows.length, 1); assert.equal(p.rooms[0].walls.length, 3)
  assert.equal(p.rooms.length, 3)
})

test('une porte à cheval sur la limite bloque la coupe et rien ne change', () => {
  const p = flat(); addOpening(p, 'S2', 3, 'door')
  const s = JSON.stringify(p)
  assert.equal(removePart(p, 'S2', 3, 5).ok, false)
  assert.equal(detach(p, 'S2', 3, 5).ok, false)
  assert.equal(JSON.stringify(p), s)
})

test('passage et claustra à la place d’une partie du mur', () => {
  const p = flat(20), r = openPart(p, 'S2', 3, 5, true)
  ok(r)
  const id = (r as { id: string }).id, t = editTarget(p, id)!
  assert.equal(t.name, 'Claustra'); near(t.rect.s1 - t.rect.s0, 2, 1e-3); assert.ok(p.openingProps![id].posts! >= 3)
  near(area(p, 'S'), 20)
})

test('partie détachée : elle bouge seule', () => {
  const p = flat(), r = detach(p, 'S2', 3, 5)
  ok(r)
  assert.equal(p.rooms[0].walls.length, 5)
  const g = dragWall(p, T(p, (r as { id: string }).id), 'm', 0.4, 0)
  assert.equal(g.limit, null)
  near(area(p, 'S'), 20 + 0.8, 0.05); near(area(p, 'D'), 3.8 - 0.8, 0.05); near(W(p, 'S2').L, 3)
})

test('limite accrochée à la cloison de derrière', () => {
  const p = flat()
  near(snapPart(p, 'S2', 2.96, 0.08), 3); near(snapPart(p, 'S2', 1.234, 0.05), 1.23)
})

test('petit mur de travers dans un coin : il disparaît et le coin se referme', () => {
  const p = wrap([room('S', [[0, 0], [5, 0], [5, 3.93], [4.94, 4], [0, 4]])])
  assert.deepEqual(strayWalls(p), ['S2'])
  assert.equal(tidyWalls(p), 1)
  assert.equal(p.rooms[0].walls.length, 4); near(area(p, 'S'), 20); near(W(p, 'S1').L, 4); near(W(p, 'S3').L, 5)
})

test('décrochement de 6 cm supprimé : le mur redevient droit ; un vrai poteau de 25 cm reste', () => {
  const p = wrap([room('S', [[0, 0], [5, 0], [5, 4], [2, 4], [2, 4.06], [0, 4.06]])])
  assert.equal(tidyWalls(p), 1)
  near(W(p, 'S2').a.z, 4); near(W(p, 'S4').a.z, 4); near(area(p, 'S'), 20)
  const q = wrap([room('S', [[0, 0], [5, 0], [5, 4], [2, 4], [2, 4.25], [0, 4.25]])])
  assert.equal(tidyWalls(q), 0)
  assert.ok(removeWall(q, 'S3').ok); near(area(q, 'S'), 20, 0.51)
})

for (const deg of [0, 47]) test(`cloison ajoutée d'un mur à l'autre : la pièce est partagée (${deg}°)`, () => {
  const p = flat(deg), R = rot(deg), P = (x: number, z: number) => { const [a, b] = R(x, z); return { x: a, z: b } }
  addOpening(p, 'S0', 4, 'window')
  const ids = addWall(p, P(3, 0), P(3, 4))
  assert.equal(ids.length, 1)
  assert.equal(wallPieces(p).filter((x) => x.wallId === ids[0]).length, 1)
  assert.deepEqual(closeRooms(p), ['S 2'])
  assert.equal(p.rooms.length, 4)
  const n = p.rooms.find((r) => r.name === 'S 2')!, all = [area(p, 'S'), area(p, n.id)].sort((a, b) => a - b)
  near(all[0], 1.95 * 4); near(all[1], 2.95 * 4)
  assert.equal(p.rooms[0].windows.length + n.windows.length, 1)
  assert.equal(n.windows.length, 1)
  const shared = wallPieces(p).filter((x) => !x.ext && (x.wallId === ids[0] || n.walls.some((w) => w.id === x.wallId)) && Math.abs(x.L - 4) < 0.01)
  assert.equal(shared.length, 1); near(shared[0].t, 0.1)
  for (const r of [p.rooms[0], n]) for (const w of r.walls) for (const e of endpoints(w)) assert.ok(r.floors[0].polygon!.some((v) => Math.hypot(v[0] - e.x, v[2] - e.z) < 1e-6), 'les murs suivent le sol')
  assert.equal(closeRooms(p).length, 0)
})

test('cloison en L qui ferme un angle', () => {
  const p = flat()
  addWall(p, { x: 1.5, z: 0 }, { x: 1.5, z: 1.5 }); assert.equal(closeRooms(p).length, 0)
  addWall(p, { x: 1.5, z: 1.5 }, { x: 0, z: 1.5 }); assert.equal(closeRooms(p).length, 1)
  const n = p.rooms.find((r) => r.name === 'S 2')!
  near(area(p, n.id), 1.45 * 1.45); assert.equal(n.walls.length, 4); near(area(p, 'S'), 20 - 1.55 * 1.55)
})

test('cloison libre : comptée des deux côtés, étirée jusqu’au mur d’en face, puis la pièce se ferme', () => {
  const p = flat(), id = addAcross(p, 'S0', 2.5)!
  assert.ok(W(p, id).w.free); near(W(p, id).L, 1.2)
  near(roomMetrics(p.rooms[0]).perimeter, 18 + 2.4)
  const t = T(p, id), e = nextReach(p, t, 1) ? 1 : 0
  near(nextReach(p, t, e)!.d, 2.8); assert.equal(nextReach(p, t, e ? 0 : 1), null)
  const g = dragWall(p, t, e ? 'e1' : 'e0', 2.77, 0.05); assert.match(g.label ?? '', /Raccordé/)
  near(W(p, id).L, 4)
  assert.equal(closeRooms(p).length, 1); assert.equal(p.rooms.length, 4)
})

test('mur raccourci par une suppression, puis raccordé de nouveau', () => {
  const p = flat(); ok(removePart(p, 'S2', 2.2, 5))
  const t = T(p, 'S2'), r = nextReach(p, t, 1)!
  near(r.d, 0.7)
  assert.equal(connect(p, t, 1).limit, null)
  near(W(p, 'S2').L, 2.9); assert.equal(nextReach(p, T(p, 'S2'), 1), null)
  assert.match(dragWall(p, T(p, 'S2'), 'e1', 2.08, 0.05).label ?? '', /Raccordé/); near(W(p, 'S2').L, 5)
})

test('deux murs libres se rejoignent dans l’angle', () => {
  const p = flat(), [a] = addWall(p, { x: 1, z: 1 }, { x: 2.5, z: 1 }), [b] = addWall(p, { x: 3, z: 1.5 }, { x: 3, z: 3 })
  connect(p, T(p, a), 1)
  near(W(p, a).b.x, 3); near(W(p, b).a.z, 1)
})

test('suites au hasard : pas d’erreur, surfaces et murs toujours valables', () => {
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  for (let k = 0; k < 250; k++) {
    const p = flat(k * 7)
    for (let i = 0; i < 6; i++) {
      const fs = wallFrames(p); if (!fs.length) break
      const f = fs[Math.floor(rnd() * fs.length)], a = rnd() * f.L, b = rnd() * f.L, o = Math.floor(rnd() * 8), lo = Math.min(a, b), hi = Math.max(a, b)
      if (o === 0) removeWall(p, f.w.id)
      else if (o === 1) removePart(p, f.w.id, lo, hi)
      else if (o === 2) openPart(p, f.w.id, lo, hi, rnd() > 0.5)
      else if (o === 3) detach(p, f.w.id, lo, hi)
      else if (o === 4) { addAcross(p, f.w.id, a); closeRooms(p) }
      else if (o === 5) { const g = fs[Math.floor(rnd() * fs.length)]; addWall(p, f.a, g.b); closeRooms(p) }
      else if (o === 6) { connect(p, T(p, f.w.id), rnd() > 0.5 ? 1 : 0); closeRooms(p) }
      else { dragWall(p, T(p, f.w.id), 'm', rnd() - 0.5, 0.05); tidyWalls(p) }
      const ids = p.rooms.flatMap((r) => r.walls.map((w) => w.id)), m = `${k}/${i} geste ${o}`
      assert.equal(new Set(ids).size, ids.length, `${m} identifiants uniques`)
      for (const r of p.rooms) { for (const w of r.walls) assert.ok([...w.transform, w.width].every(Number.isFinite) && w.width > 0, `${m} mur`); const A = roomMetrics(r).floorArea; assert.ok(A !== null && A > 0.05, `${m} surface ${A}`) }
      assert.ok(p.rooms.reduce((x, r) => x + roomMetrics(r).floorArea!, 0) < 40, `${m} surface totale`)
      wallPieces(p)
    }
  }
})

test('scan brut : la partie supprimée emporte les petits murs parasites de son coin', () => {
  const p = wrap([room('S', [[0, 0], [5, 0], [5, 4], [0.07, 4], [0, 3.94]]), room('D', [[0, 4.1], [2, 4.1], [2, 6], [0, 6]]), room('G', [[2.1, 4.1], [5, 4.1], [5, 6], [2.1, 6]])])
  const part = suggestPart(p, 'S2', 4)
  ok(removePart(p, 'S2', part.s0, part.s1))
  assert.equal(p.rooms[0].walls.length, 4); assert.equal(p.rooms[1].walls.length, 3)
  near(area(p, 'S'), 20.1); near(W(p, 'S4').L, 4.05)
})

test('dupliquer un mur : copie parallèle, même hauteur, mêmes ouvertures, sans toucher à l’original', () => {
  const p = demoProject(), before = JSON.stringify(p.rooms), f = wallFrames(p).filter((k) => !k.w.free).map((k) => k.w.id)
  let n = 0
  for (const id of f) {
    const q: Project = JSON.parse(JSON.stringify(p)), o = wallFrames(q).find((k) => k.w.id === id)!, c = duplicateWall(q, id)
    if (!c) continue
    n++
    const k = wallFrames(q).find((x) => x.w.id === c)!
    assert.ok(k.w.free); assert.equal(k.i, o.i); assert.ok(Math.abs(k.h - o.h) < 1e-9)
    assert.ok(Math.abs(k.u.x * o.u.z - k.u.z * o.u.x) < 1e-6)
    assert.ok(Math.abs(k.L - o.L) < 0.3 || k.L < o.L, `${k.L} pour ${o.L}`)
    // le reste du plan est intact
    for (const r of q.rooms) r.walls = r.walls.filter((w) => w.id !== c)
    const old = new Set(p.rooms.flatMap((r) => [...r.doors, ...r.windows, ...r.openings].map((x) => x.id)))
    for (const r of q.rooms) for (const kk of ['doors', 'windows', 'openings'] as const) r[kk] = r[kk].filter((x) => old.has(x.id))
    assert.equal(JSON.stringify(q.rooms), before)
  }
  assert.ok(n > f.length * 0.7, `${n} sur ${f.length}`)
})

test('dupliquer deux fois : la seconde copie ne se pose pas sur la première', () => {
  const p = demoProject(), id = wallFrames(p).filter((k) => !k.w.free).sort((a, b) => b.L - a.L)[0].w.id
  const a = duplicateWall(p, id)!, b = duplicateWall(p, id)!, F = wallFrames(p), A = F.find((k) => k.w.id === a)!, B = F.find((k) => k.w.id === b)!
  assert.ok(Math.abs((B.a.x - A.a.x) * A.n.x + (B.a.z - A.a.z) * A.n.z) > 0.3)
})
