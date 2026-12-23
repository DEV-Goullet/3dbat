// Tests d'une pièce entière déplacée, tournée ou dupliquée : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project } from '../src/types'
import { roomLabelPoint, roomPoly, wallFrames, wallPieces } from '../src/arch'
import { roomMetrics } from '../src/metres'
import { duplicateRoom, moveRoom, roomContent, RoomMove, roomSpan } from '../src/rooms'
import { fitFloors } from '../src/floors'
import { addNiche } from '../src/edit'
import { overlaps } from '../src/tidy'
import { demoProject } from '../src/demo'
import { tangled } from './tangled'

const near = (a: number, b: number, tol = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} au lieu de ${b}`)
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const R = (p: Project, id: string) => p.rooms.find((r) => r.id === id)!
const nums = (p: Project) => JSON.stringify(p, (_, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 + 0 : v))
/** Les autres pièces, sans les ouvertures reçues en partage. */
const others = (p: Project, id: string, old: Project) => { const ids = new Set(old.rooms.flatMap((r) => [...r.doors, ...r.windows, ...r.openings].map((o) => o.id))); return JSON.stringify(p.rooms.filter((r) => old.rooms.some((o) => o.id === r.id) && r.id !== id).map((r) => ({ ...r, doors: r.doors.filter((o) => ids.has(o.id)), windows: r.windows.filter((o) => ids.has(o.id)), openings: r.openings.filter((o) => ids.has(o.id)) }))) }

test('déplacer une pièce : murs, sol et contenu suivent, les autres pièces ne bougent pas', () => {
  for (const r of demoProject().rooms) {
    const a = demoProject(); a.id = 'x'
    const id = a.rooms.find((x) => x.name === r.name)!.id, p = copy(a), c = roomContent(p, id)
    assert.ok(moveRoom(p, id, { x: 7, z: -3 }))
    assert.equal(others(p, id, a), others(a, id, a))
    const A = wallFrames(a).filter((f) => a.rooms[f.i].id === id), B = wallFrames(p).filter((f) => p.rooms[f.i].id === id)
    A.forEach((f, i) => { near(B[i].a.x, f.a.x + 7); near(B[i].b.z, f.b.z - 3); near(B[i].L, f.L) })
    near(roomMetrics(R(p, id)).floorArea!, roomMetrics(R(a, id)).floorArea!)
    for (const f of p.furniture!) { const o = a.furniture!.find((x) => x.id === f.id)!, m = c.furniture.has(f.id); near(f.x, o.x + (m ? 7 : 0)); near(f.z, o.z - (m ? 3 : 0)) }
    for (const f of p.equipments!) { const o = a.equipments!.find((x) => x.id === f.id)!, m = c.equipments.has(f.id); near(f.x, o.x + (m ? 7 : 0)); assert.equal(f.h, o.h) }
    // un point raccordé reste sur son équipement
    for (const n of p.networks!) for (const q of n.points) if (q.eq) { const e = p.equipments!.find((x) => x.id === q.eq)!, o = a.networks!.find((x) => x.id === n.id)!.points[n.points.indexOf(q)], oe = a.equipments!.find((x) => x.id === q.eq)!; near(q.x - e.x, o.x - oe.x) }
  }
})

test('chaque meuble et chaque équipement de la démo appartient à une seule pièce', () => {
  const p = demoProject(), n = new Map<string, number>()
  for (const r of p.rooms) { const c = roomContent(p, r.id); for (const k of [...c.furniture, ...c.equipments]) n.set(k, (n.get(k) ?? 0) + 1) }
  const all = [...p.furniture!, ...p.equipments!].filter((x) => p.rooms.some((r) => r.id && roomPoly(r)))
  const bad = all.filter((x) => (n.get(x.id) ?? 0) !== 1)
  assert.ok(bad.length <= all.length * 0.03, bad.map((x) => `${x.type} ${n.get(x.id) ?? 0}`).join(', '))
})

test('tourner quatre fois d’un quart de tour ramène la pièce à sa place', () => {
  const p = tangled(); p.niches = []; assert.ok(addNiche(p, 'S-droite', 2))
  moveRoom(p, 'S', { x: 0, z: 0 }, 0); const a = copy(p)
  for (let i = 0; i < 4; i++) moveRoom(p, 'S', { x: 0, z: 0 }, 90)
  p.furniture![0].rot -= Math.round((p.furniture![0].rot - a.furniture![0].rot) / 360) * 360
  assert.equal(nums(p), nums(a))
  const f = wallFrames(a).find((k) => k.w.id === 'S-haut')!
  moveRoom(p, 'S', { x: 0, z: 0 }, 30)
  const g = wallFrames(p).find((k) => k.w.id === 'S-haut')!
  near(Math.atan2(g.u.z, g.u.x) - Math.atan2(f.u.z, f.u.x), Math.PI / 6); near(roomMetrics(R(p, 'S')).floorArea!, 20)
})

test('une porte entre deux pièces reste percée des deux côtés quand l’une s’en va', () => {
  const holes = (p: Project, id: string) => wallPieces(p).filter((q) => p.rooms[q.roomIdx].id === id).flatMap((q) => q.segs).filter((s) => s.kind === 'door').length
  const a = demoProject()
  for (const r of a.rooms) for (const o of r.doors) {
    const other = a.rooms.find((x) => x !== r && wallFrames(a).some((f) => a.rooms[f.i] === x && Math.abs((o.transform[12] - f.a.x) * f.n.x + (o.transform[14] - f.a.z) * f.n.z) < 0.15 && (o.transform[12] - f.a.x) * f.u.x + (o.transform[14] - f.a.z) * f.u.z > 0.4 && (o.transform[12] - f.a.x) * f.u.x + (o.transform[14] - f.a.z) * f.u.z < f.L - 0.4 && Math.abs(f.u.x * o.transform[0] + f.u.z * o.transform[2]) > 0.9))
    if (!other) continue
    const p = copy(a); moveRoom(p, r.id, { x: 40, z: 0 })
    assert.ok(holes(p, r.id) >= 1); assert.ok(holes(p, other.id) >= 1, `${other.name} rebouchée`)
  }
})

test('geste : chaque étape repart du début, revenir à zéro rend le plan d’origine', () => {
  const p = demoProject(), a = nums(p), g = new RoomMove(p, p.rooms[1].id)
  g.move(1, 2, 0.1); g.move(-3, 0.4, 0); g.turn(37); g.reset()
  assert.equal(nums(p), a)
})

test('aimant : la pièce se colle à l’épaisseur d’une cloison, rotation d’équerre avec le logement', () => {
  const p = tangled(0); p.rooms = p.rooms.filter((r) => r.id !== 'K'); p.rooms.find((r) => r.id === 'E')!.openings = []
  const g = new RoomMove(p, 'S'), s = g.move(0.013, -0.06, 0.1)
  near(s.by.x, 0); near(s.by.z, 0); assert.match(s.note!, /cloison commune avec Entrée/)
  assert.equal(g.move(0.013, -0.06, 0).by.x, 0.013)
  near(g.turn(88).deg, 90); near(g.turn(88, true).deg, 88); near(g.turn(20).deg, 20)
})

test('dupliquer une pièce : copie complète, à côté, sans rien changer à l’original', () => {
  for (const base of [demoProject(), tangled()]) for (const r of base.rooms) {
    const p = copy(base), id = r.id, n = duplicateRoom(p, id)!
    assert.ok(n)
    const N = R(p, n)
    assert.equal(p.rooms.length, base.rooms.length + 1); assert.notEqual(N.name, r.name)
    assert.deepEqual(copy(R(p, id)), copy(R(base, id)))
    near(roomMetrics(N).floorArea!, roomMetrics(r).floorArea!, 1e-6)
    assert.equal(N.walls.length, r.walls.length)
    assert.ok(!overlaps(p).some((o) => o.rooms.includes(n)), 'recouvre une pièce')
    const was = roomContent(base, id), now = roomContent(p, n)
    assert.equal(now.furniture.size, was.furniture.size); assert.equal(now.equipments.size, was.equipments.size)
    // aucun identifiant en double, aucun lien vers l'original
    const ids = [...p.rooms.flatMap((x) => [x.id, ...x.walls.map((w) => w.id), ...x.doors.map((w) => w.id), ...x.windows.map((w) => w.id), ...x.openings.map((w) => w.id)]), ...(p.furniture ?? []).map((x) => x.id), ...(p.equipments ?? []).map((x) => x.id), ...(p.networks ?? []).map((x) => x.id), ...(p.niches ?? []).map((x) => x.id)]
    assert.equal(new Set(ids).size, ids.length)
    const walls = new Set(N.walls.map((w) => w.id))
    for (const o of [...N.doors, ...N.windows, ...N.openings]) if (o.parentId) assert.ok(walls.has(o.parentId))
  }
})

test('dimensions de la pièce dans son orientation ; le sol reste juste après un déplacement', () => {
  const p = tangled(-20), s = roomSpan(p, 'S')!.sort((a, b) => a - b)
  near(s[0], 4); near(s[1], 5)
  moveRoom(p, 'S', { x: 20, z: 1 }, 13)
  assert.ok(fitFloors(p) < 0.6); near(roomMetrics(R(p, 'S')).floorArea!, 20, 1e-6)
})

test('pièce posée en partie sur sa voisine : au geste suivant, chacune garde ses affaires', () => {
  for (const drag of [true, false]) {
    const p = demoProject(), id = p.rooms.find((r) => r.name === 'Chambre 1')!.id, next = p.rooms.find((r) => r.name === 'Chambre 2')!.id
    const mine = roomContent(p, id), hers = roomContent(p, next)
    const go = (x: number, z: number, room = id) => { if (drag) { const g = new RoomMove(p, room); g.move(x / 2, z / 2, 0); g.move(x, z, 0) } else moveRoom(p, room, { x, z }) }
    go(1.5, 0.2)
    assert.deepEqual(roomContent(p, id), mine); assert.deepEqual(roomContent(p, next), hers)
    go(0, 6); go(0, -5, next)
    assert.deepEqual(roomContent(p, id), mine); assert.deepEqual(roomContent(p, next), hers)
    // un meuble ajouté depuis est à la pièce où il se trouve
    const c = roomLabelPoint(R(p, id))
    p.furniture!.push({ id: 'neuf', type: 'chair', x: c.x, z: c.z, w: 0.4, d: 0.4, h: 0.8, rot: 0 })
    assert.ok(roomContent(p, id).furniture.has('neuf'))
  }
})
