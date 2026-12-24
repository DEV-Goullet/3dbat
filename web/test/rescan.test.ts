// Tests des pièces ajoutées ou refaites sur l'iPhone dans un projet déjà retouché : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project } from '../src/types'
import { demoProject } from '../src/demo'
import { center } from '../src/geometry'
import { moveRoom } from '../src/rooms'
import { markReceived, mergeDetails, mergeRooms, recoverRooms } from '../src/rescan'

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} au lieu de ${b}`)
const T1 = '2026-12-23T10:00:00Z', T2 = '2026-12-24T10:00:00Z'

/** Le projet de l'iPhone avec toutes ses pièces, et celui de la WebApp avant l'ajout de la dernière. */
function pair() {
  const phone = demoProject(), last = phone.rooms[phone.rooms.length - 1]
  const web = copy(phone)
  web.rooms = web.rooms.filter((r) => r.id !== last.id)
  web.furniture = []
  markReceived(web)
  phone.rooms.find((r) => r.id === last.id)!.scannedAt = T1
  return { phone, web, last: copy(last) }
}
const spots = (p: Project, id: string) => p.rooms.find((r) => r.id === id)!.walls.map((w) => center(w))

test('une pièce ajoutée rejoint le plan retouché, une seule fois', () => {
  const { phone, web, last } = pair()
  web.rooms[0].name = 'Salon retouché'
  const before = copy(web.rooms)
  assert.deepEqual(mergeRooms(web, copy(phone)).added, [last.name])
  assert.deepEqual(web.rooms.slice(0, -1), before)
  assert.equal(web.rooms.at(-1)!.id, last.id)
  assert.deepEqual(mergeRooms(web, copy(phone)), { added: [], redone: [] })
})

test('une pièce supprimée ou découpée dans la WebApp ne revient pas', () => {
  const { phone, web, last } = pair()
  mergeRooms(web, copy(phone))
  web.rooms = web.rooms.filter((r) => r.id !== last.id).slice(1)
  const n = web.rooms.length
  assert.deepEqual(mergeRooms(web, copy(phone)), { added: [], redone: [] })
  assert.equal(web.rooms.length, n)
  // projet reçu avant cette version : aucune trace des pièces reçues, aucune date
  const old = copy(web); delete old.receivedRooms
  const plain = copy(phone); for (const r of plain.rooms) delete r.scannedAt
  assert.deepEqual(mergeRooms(old, plain), { added: [], redone: [] })
})

test('plan déplacé et tourné dans la WebApp : la pièce ajoutée suit', () => {
  const { phone, web, last } = pair()
  const about = { x: 2, z: 1 }
  for (const r of web.rooms) moveRoom(web, r.id, { x: 5, z: -2 }, 30, about)
  const wanted = copy(phone); moveRoom(wanted, last.id, { x: 5, z: -2 }, 30, about)
  mergeRooms(web, copy(phone))
  const a = spots(web, last.id), b = spots(wanted, last.id)
  a.forEach((q, i) => { near(q.x, b[i].x, 1e-3); near(q.z, b[i].z, 1e-3) })
})

test('pièce replacée sur l’iPhone : ses équipements la suivent, le nom reste celui de la WebApp', () => {
  const phone = demoProject(), web = copy(phone)
  markReceived(web)
  const room = phone.rooms[1]
  web.rooms[1].name = 'Mon nom'
  moveRoom(phone, room.id, { x: 0, z: 9 }, 0)
  room.scannedAt = T2
  const eq = copy(web.equipments!)
  assert.deepEqual(mergeRooms(web, copy(phone)).redone, ['Mon nom'])
  spots(web, room.id).forEach((q, i) => near(q.z, spots(phone, room.id)[i].z, 1e-6))
  assert.equal(web.rooms[1].name, 'Mon nom')
  assert.ok(web.equipments!.some((e, i) => Math.abs(e.z - eq[i].z - 9) < 1e-6))
})

test('pièce refaite : nouvelle géométrie, niches des murs disparus retirées', () => {
  const phone = demoProject(), web = copy(phone)
  markReceived(web)
  const room = phone.rooms[0], lost = room.walls[0].id
  web.niches = [{ id: 'n1', wallId: lost, s: 1, w: 0.5, h: 0.5, b: 1, d: 0.2 }, { id: 'n2', wallId: room.walls[1].id, s: 1, w: 0.5, h: 0.5, b: 1, d: 0.2 }] as Project['niches']
  room.walls[0].id = 'nouveau'; room.walls[0].width += 0.4
  room.scannedAt = T2
  assert.equal(mergeRooms(web, copy(phone)).redone.length, 1)
  assert.equal(web.rooms[0].walls[0].id, 'nouveau')
  assert.deepEqual(web.niches!.map((n) => n.id), ['n2'])
})

test('pièce ignorée par une ancienne version de la page : elle arrive au prochain envoi, sans refaire le scan', () => {
  const { phone, web, last } = pair()
  delete web.receivedRooms
  web.rooms[0].name = 'Salon retouché'
  assert.deepEqual(mergeRooms(web, copy(phone)).added, [last.name])
  assert.equal(web.rooms[0].name, 'Salon retouché')
})

test('un envoi en retard ne ramène pas une ancienne position', () => {
  const { phone, web, last } = pair(), late = copy(phone)
  const room = phone.rooms.find((r) => r.id === last.id)!
  room.scannedAt = T2
  moveRoom(phone, last.id, { x: 0, z: 9 }, 0)
  mergeRooms(web, copy(phone))
  const placed = spots(web, last.id)
  assert.deepEqual(mergeRooms(web, late), { added: [], redone: [] })
  assert.deepEqual(spots(web, last.id), placed)
})

test('deux appareils : la pièce reçue par un seul est reprise, une pièce supprimée ne revient pas', () => {
  const { phone, web, last } = pair(), other = copy(web)
  mergeRooms(web, copy(phone))
  assert.equal(recoverRooms(other, web), true)
  assert.ok(other.rooms.some((r) => r.id === last.id))
  other.rooms = other.rooms.filter((r) => r.id !== last.id)
  assert.equal(recoverRooms(other, web), false)
  assert.equal(other.rooms.length, web.rooms.length - 1)
})

test('embrasure, épaisseur et niche mesurées sur l’iPhone : reçues une fois, sans revenir', () => {
  const web = demoProject(); markReceived(web)
  const phone = copy(web), win = phone.rooms[0].windows[0].id, wall = phone.rooms[0].walls[0].id
  phone.openingProps = { ...phone.openingProps, [win]: { reveal: 0.42 }, inconnue: { reveal: 0.3 } }
  phone.wallThickness = { [wall]: 0.62 }
  phone.niches = [...(phone.niches ?? []), { id: 'neuve', wallId: wall, s: 1, w: 0.5, h: 0.5, b: 1, d: 0.3 }]
  web.openingProps = { ...web.openingProps, [win]: { outside: true } }
  const got = mergeDetails(web, copy(phone))
  assert.deepEqual([got.niches.map((n) => n.id), got.reveals], [['neuve'], 1])
  assert.deepEqual(web.openingProps![win], { outside: true, reveal: 0.42 })
  assert.equal(web.openingProps!.inconnue, undefined)
  assert.equal(web.wallThickness![wall], 0.62)
  // retirées ici, elles ne reviennent pas
  web.niches = web.niches!.filter((n) => n.id !== 'neuve')
  delete web.openingProps![win].reveal
  delete web.wallThickness![wall]
  const again = mergeDetails(web, copy(phone))
  assert.deepEqual([again.niches, again.reveals, web.wallThickness![wall]], [[], 0, undefined])
  // une mesure refaite est reçue
  phone.openingProps[win] = { reveal: 0.5 }
  assert.equal(mergeDetails(web, copy(phone)).reveals, 1)
  assert.equal(web.openingProps![win].reveal, 0.5)
})
