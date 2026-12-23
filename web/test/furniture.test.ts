// Tests de la correction des meubles : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Furniture, Project, Room } from '../src/types'
import { makeSurface } from '../src/geometry'
import { ensureFurniture, furnCorners, seatsAround } from '../src/furniture'
import { applyBox, boxOf, depthSide, dragFace, isHung, liftFurn, moveFurn, setFurnDim, setFurnType, slideFurn, spinFurn, turnFurn } from '../src/furnedit'

const near = (a: number, b: number, tol = 1e-3, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} au lieu de ${b}`)
function room(c: [number, number][]): Room {
  const q = c.map(([x, z]) => ({ x, z }))
  return { id: 'A', name: 'A', walls: q.map((a, i) => ({ ...makeSurface('wall', a, q[(i + 1) % q.length], 2.5), id: `A${i}` })), doors: [], windows: [], openings: [], objects: [], floors: [{ id: 'f', category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], polygon: c.map(([x, z]) => [x, 0, z]) }] }
}
const F = (id: string, type: string, x: number, z: number, w: number, d: number, h: number, y?: number, rot = 0): Furniture => ({ id, type, x, z, w, d, h, rot, y })
/** Cuisine de 4 × 3 m, meubles contre le mur z = 0. */
const kitchen = (...furniture: Furniture[]): Project => ({ format: 'bat3d', version: 1, id: 't', name: 't', createdAt: '', niches: [], equipments: [], networks: [], furniture, rooms: [room([[0, 0], [4, 0], [4, 3], [0, 3]])] })
const span = (f: Furniture) => { const q = furnCorners(f); return { x0: Math.min(...q.map((c) => c.x)), x1: Math.max(...q.map((c) => c.x)), z0: Math.min(...q.map((c) => c.z)), z1: Math.max(...q.map((c) => c.z)) } }

test('tirer une face laisse la face opposée en place', () => {
  const f = F('a', 'wall_cabinet', 2, 0.18, 0.6, 0.36, 0.7, 1.45), p = kitchen(f), b = boxOf(f)
  applyBox(f, dragFace(p, f, b, 's1', 0.2, 0).box)
  near(f.w, 0.8); near(span(f).x0, 1.7)
  applyBox(f, dragFace(p, f, boxOf(f), 's0', -0.1, 0).box)
  near(f.w, 0.9); near(span(f).x1, 2.5)
  applyBox(f, dragFace(p, f, boxOf(f), 'y0', -0.5, 0).box)
  near(f.y!, 0.95); near(f.y! + f.h, 2.15)
  applyBox(f, dragFace(p, f, boxOf(f), 'd', 0.24, 0).box)
  near(f.d, 0.6); near(span(f).z0, 0)
})
test('le bas s\'arrête au sol, le haut au plafond, la largeur à sa taille minimale', () => {
  const f = F('a', 'wall_cabinet', 2, 0.18, 0.6, 0.36, 0.7, 1.45), p = kitchen(f), b = boxOf(f)
  const d = dragFace(p, f, b, 'y0', -3, 0); near(d.box.y!, 0); near(d.box.h, 2.15); assert.equal(d.limit, 'au sol')
  const u = dragFace(p, f, b, 'y1', 3, 0); near(u.box.h, 1.05); assert.equal(u.limit, 'au plafond')
  near(dragFace(p, f, b, 's1', -3, 0).box.w, 0.1)
})
test('aimants : voisin, mur, sol ; aucun avec une tolérance nulle', () => {
  const f = F('a', 'wall_cabinet', 3, 0.18, 0.6, 0.36, 0.7, 1.45), p = kitchen(f, F('b', 'counter', 1.2, 0.31, 2.4, 0.62, 0.9)), b = boxOf(f)
  const l = dragFace(p, f, b, 's0', -0.28, 0.04); near(span({ ...f, ...l.box }).x0, 2.4); assert.match(l.note!, /aligné/)
  const r = dragFace(p, f, b, 's1', 0.67, 0.04); near(span({ ...f, ...r.box }).x1, 4); assert.equal(r.note, 'contre le mur')
  near(dragFace(p, f, b, 'd', 0.24, 0.04).box.d, 0.62)
  near(dragFace(p, f, b, 's0', -0.28, 0).box.w, 0.88)
})
test('meuble dont la façade scannée regarde le mur : la profondeur grandit vers la pièce', () => {
  const f = F('a', 'counter', 2, 0.31, 1, 0.62, 0.9, undefined, 180), p = kitchen(f)
  assert.equal(depthSide(p, f), -1)
  applyBox(f, setFurnDim(p, boxOf(f), 'd', 0.8).box)
  near(span(f).z0, 0); near(span(f).z1, 0.8)
})
test('colonne : élément haut du scan, plan de travail raccourci, four et bas repris', () => {
  const f = F('a', 'wall_cabinet', 3.7, 0.18, 0.6, 0.36, 0.7, 1.45)
  const p = kitchen(f, F('long', 'counter', 2, 0.31, 4, 0.62, 0.9), F('haut', 'wall_cabinet', 1.7, 0.18, 3.4, 0.36, 0.7, 1.45), F('four', 'cooktop_unit', 3.7, 0.3, 0.58, 0.6, 0.6, 0.7), F('table', 'dining_table', 2, 2, 1.4, 0.8, 0.75))
  assert.deepEqual(setFurnType(p, f, 'oven_column'), { removed: 1, cut: 1 })
  assert.equal(f.type, 'oven_column'); assert.equal(f.y, undefined); near(f.h, 2.15); near(f.d, 0.6); near(span(f).z0, 0)
  assert.deepEqual(p.furniture!.map((x) => x.id), ['a', 'long', 'haut', 'table'])
  near(span(p.furniture![1]).x1, 3.4); near(span(p.furniture![1]).x0, 0); near(span(p.furniture![2]).x1, 3.4)
})
test('colonne : façade retournée vers la pièce, hauteur usuelle si l\'élément est bas', () => {
  const f = F('a', 'counter', 2, 0.31, 0.6, 0.62, 0.9, undefined, 180), p = kitchen(f)
  setFurnType(p, f, 'oven_column')
  near(f.rot, 0); near(f.h, 2.1); assert.equal(depthSide(p, f), 1)
})
test('déplacer : contre le mur puis collé au voisin ; suspendu, il glisse sur son mur', () => {
  const f = F('a', 'counter', 2, 1.5, 0.6, 0.6, 0.9), p = kitchen(f, F('b', 'counter', 0.6, 0.305, 1.2, 0.6, 0.9))
  applyBox(f, moveFurn(p, f, boxOf(f), -0.48, -1.1, 0.04).box)
  near(span(f).x0, 1.2); near(span(f).z0, 0, 0.01)
  const h = F('h', 'wall_cabinet', 2, 0.18, 0.6, 0.36, 0.7, 1.45), q = kitchen(h)
  assert.ok(isHung(q, h)); assert.ok(!isHung(p, f))
  applyBox(h, slideFurn(q, h, boxOf(h), 0.5, 5, 0).box)
  near(h.x, 2.5); near(h.y! + h.h, 2.5); near(h.z, 0.18)
})
test('monter ou descendre : mêmes dimensions, haut aligné sur la colonne voisine, arrêt au plafond', () => {
  // meuble haut décollé du mur, comme sur un vrai scan
  const f = F('h', 'wall_cabinet', 1.6, 1.5, 2.34, 0.62, 0.4, 1.904), p = kitchen(f, F('c', 'oven_column', 3.1, 1.5, 0.6, 0.6, 2.42)), b = boxOf(f)
  assert.ok(!isHung(p, f))
  const a = liftFurn(p, f, b, 0.09, 0.04); near(a.box.y! + a.box.h, 2.42); assert.equal(a.note, 'haut aligné sur colonne de fours')
  near(a.box.x, f.x); near(a.box.z, f.z); near(a.box.h, 0.4)
  near(liftFurn(p, f, b, 0.09, 0).box.y!, 1.994)
  const t = liftFurn(p, f, b, 2, 0.04); near(t.box.y!, 2.1); assert.equal(t.limit, 'au plafond')
  near(liftFurn(p, f, b, -3, 0.04).box.y!, 0)
})
/** Deux pièces séparées par une cloison de 10 cm (de x = 4 à 4,1). */
const two = (...furniture: Furniture[]): Project => ({ ...kitchen(...furniture), rooms: [room([[0, 0], [4, 0], [4, 3], [0, 3]]), room([[4.1, 0], [8, 0], [8, 3], [4.1, 3]])] })
test('la croix ne fait pas traverser un mur, sauf vue de haut et tirée nettement dans la pièce voisine', () => {
  const f = F('t', 'dining_table', 3, 1.5, 0.8, 0.8, 0.75), p = two(f), b = boxOf(f)
  const a = moveFurn(p, f, b, 1.2, 0, 0, true); near(a.box.x, 3.6); assert.equal(a.note, 'contre le mur')
  near(moveFurn(p, f, b, -9, 0, 0, true).box.x, 0.4)
  near(moveFurn(p, f, b, 3, 0, 0, true, 'pass').box.x, 6); near(moveFurn(p, f, b, 3, 0, 0, true).box.x, 3.6)
  near(moveFurn(p, f, b, 1.5, 0, 0, true, 'pass').box.x, 4.5)
})
test('meuble haut à cheval sur une cloison ou décollé : il reste sur son mur', () => {
  for (const x of [3.95, 4.05, 3.4]) {
    const f = F('h', 'wall_cabinet', x, 1.2, 1.4, 0.6, 0.5, 1.6, 90), p = two(f)
    assert.ok(isHung(p, f), `x = ${x}`)
    const r = slideFurn(p, f, boxOf(f), 0.3, 0.2, 0).box
    near(r.x, x); near(r.z, 1.5); near(r.y!, 1.8); assert.equal(r.rot, 90)
    near(slideFurn(p, f, boxOf(f), 5, 0, 0).box.z, 2.3)
  }
})
test('déplacer un meuble adossé ne le retourne pas ; l\'angle exact du mur est gardé', () => {
  const f = F('e', 'kitchen_sink', 2, 0.24, 0.8, 0.48, 0.2, 0, 180), p = kitchen(f)
  const r = moveFurn(p, f, boxOf(f), 0.1, 0.02, 0).box; assert.equal(r.rot, 180); near(r.z, 0.245)
  const k = 0.4, q: Project = { ...kitchen(), rooms: [room(([[0, 0], [4, 0], [4, 3], [0, 3]] as [number, number][]).map(([x, z]) => [x * Math.cos(k) - z * Math.sin(k), x * Math.sin(k) + z * Math.cos(k)]))] }
  const g = F('g', 'counter', 2 * Math.cos(k) - 0.35 * Math.sin(k), 2 * Math.sin(k) + 0.35 * Math.cos(k), 1, 0.6, 0.9, undefined, 20)
  near(moveFurn(q, g, boxOf(g), 0, 0, 0).box.rot, (k * 180) / Math.PI, 0.006)
})
test('angle libre, aimanté aux murs', () => {
  const f = F('a', 'counter', 2, 1.5, 1, 0.6, 0.9), p = kitchen(f), b = boxOf(f)
  assert.equal(spinFurn(p, b, 37.4, 3).box.rot, 37.4); assert.equal(spinFurn(p, b, 88, 3).box.rot, 90); assert.equal(spinFurn(p, b, -2, 0).box.rot, 358)
  assert.equal(setFurnDim(p, b, 'a', 405).box.rot, 45)
})
test('un quart de tour garde le meuble contre son mur', () => {
  const f = F('a', 'counter', 2, 0.305, 1.6, 0.6, 0.9), p = kitchen(f)
  applyBox(f, turnFurn(p, boxOf(f)))
  near(span(f).z0, 0.005, 0.002); near(span(f).x1 - span(f).x0, 0.6)
})
test('mesures tapées : ancrage et plafond', () => {
  const f = F('a', 'wall_cabinet', 2, 0.18, 0.6, 0.36, 0.7, 1.45), p = kitchen(f), b = boxOf(f)
  near(span({ ...f, ...setFurnDim(p, b, 'w', 1, -1).box }).x0, 1.7)
  const t = setFurnDim(p, b, 'h', 2.15, 0, true).box; near(t.y!, 0); near(t.h, 2.15)
  assert.ok(setFurnDim(p, b, 'h', 3).limit)
  near(setFurnDim(p, b, 'b', 0).box.y!, 0)
})
test('scan : un rangement suspendu devient un meuble haut, y compris dans un ancien projet', () => {
  const p = kitchen(), o = (id: string, y: number) => ({ id, category: 'storage', width: 0.6, height: 0.7, depth: 0.36, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, y, 0.18, 1] })
  p.rooms[0].objects = [o('haut', 1.8), o('bas', 0.35)] as Room['objects']
  p.furniture = undefined
  ensureFurniture(p)
  assert.deepEqual(p.furniture!.map((f) => f.type), ['wall_cabinet', 'counter'])
  p.furniture![0].type = 'counter'
  ensureFurniture(p)
  assert.equal(p.furniture![0].type, 'wall_cabinet')
})
test('table ronde : le diamètre reste rond, tiré ou changé de type ; places réparties autour', () => {
  const f = F('t', 'dining_table', 2, 1.5, 1.3, 1.1, 0.75), p = kitchen(f)
  setFurnType(p, f, 'round_table'); near(f.w, 1.2); near(f.d, 1.2)
  const b = dragFace(p, f, boxOf(f), 's1', 0.3, 0).box
  near(b.w, 1.5); near(b.d, 1.5); near(b.x - b.w / 2, 1.4); near(b.z, 1.5)
  const t = dragFace(p, f, boxOf(f), 'd', -0.2, 0, -1).box; near(t.w, 1.4); near(t.z + t.d / 2, 2.1)
  setFurnType(p, f, 'oval_table'); near(dragFace(p, f, boxOf(f), 's1', 0.3, 0).box.d, 1.2)
  assert.equal(seatsAround(1.2, 1.2).length, 5)
  for (const [w, d] of [[1.2, 1.2], [2.4, 1.1]]) { const s = seatsAround(w, d); for (let i = 0; i < s.length; i++) { const q = s[(i + 1) % s.length]; assert.ok(Math.hypot(q.x - s[i].x, q.z - s[i].z) > 0.5) } }
})
