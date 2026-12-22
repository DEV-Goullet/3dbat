// Tests de mesure des modifications en 3D : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project, Room } from '../src/types'
import { makeSurface, endpoints } from '../src/geometry'
import { wallPieces } from '../src/arch'
import { roomMetrics } from '../src/metres'
import { addNiche, addOpening, applyRect, dimsOf, dragRect, duplicate, editTarget, handlesOf, openingTwins, removeElement, setDim, setKind, surfaceOf, type Handle } from '../src/edit'

const near = (a: number, b: number, tol = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} au lieu de ${b}`)
type XZ = [number, number]

function room(id: string, c: XZ[], base = 0): Room {
  const q = c.map(([x, z]) => ({ x, z }))
  const walls = q.map((a, i) => ({ ...makeSurface('wall', a, q[(i + 1) % q.length], 2.5, base), id: `${id}${i}` }))
  return { id, name: id, walls, doors: [], windows: [], openings: [], objects: [], floors: [{ id: id + 'f', category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, base, 0, 1], polygon: c.map(([x, z]) => [x, base, z]) }] }
}
/** Deux pièces de 4 × 3 m séparées par une cloison de 10 cm, tournées de `deg`, sol à `base`. */
function flat(deg = 0, base = 0): Project {
  const t = (deg * Math.PI) / 180, R = (x: number, z: number): XZ => [x * Math.cos(t) - z * Math.sin(t), x * Math.sin(t) + z * Math.cos(t)]
  const A = room('A', [R(0, 0), R(4, 0), R(4, 3), R(0, 3)], base), B = room('B', [R(4.1, 0), R(8.1, 0), R(8.1, 3), R(4.1, 3)], base)
  const add = (r: Room, cat: 'door' | 'window', id: string, a: XZ, b: XZ, h: number, y: number) => {
    const s = { ...makeSurface(cat, { x: a[0], z: a[1] }, { x: b[0], z: b[1] }, h, base + y), id }
    ;(cat === 'door' ? r.doors : r.windows).push(s)
  }
  add(A, 'window', 'f1', R(0.5, 0), R(1.5, 0), 1.2, 0.9)
  add(A, 'window', 'f2', R(2.5, 0), R(3.5, 0), 1.0, 1.0)
  // la porte est scannée depuis les deux pièces, dans deux sens
  add(A, 'door', 'pA', R(4, 1), R(4, 1.8), 2.04, 0)
  add(B, 'door', 'pB', R(4.1, 1.82), R(4.1, 1.01), 2.03, 0)
  return { format: 'bat3d', version: 1, id: 't', name: 't', createdAt: '', rooms: [A, B], niches: [] }
}
const shown = (p: Project, id: string) => { const t = editTarget(p, id); assert.ok(t, `${id} modifiable`); return t }

for (const [deg, base] of [[0, 0], [33, -1.2], [180, 0.4], [271, 0]]) {
  test(`fenêtre, logement tourné de ${deg}°`, () => {
    const p = flat(deg, base), t = shown(p, 'f1'), A0 = roomMetrics(p.rooms[0])
    near(dimsOf(t, t.rect).w, 1, 1e-6, 'largeur'); near(t.rect.y0, 0.9, 1e-6, 'allège')
    // on tire chaque bord : seul ce bord bouge
    for (const [h, ds, dy] of [['s0', 0.2, 0], ['s1', -0.2, 0], ['y0', 0, 0.23], ['y1', 0, -0.17]] as [Handle, number, number][]) {
      const r = dragRect(t, h, ds, dy, 0, 0).rect
      for (const k of ['s0', 's1', 'y0', 'y1'] as const) near(r[k], t.rect[k] + (k === h ? ds + dy : 0), 1e-6, `${h}/${k}`)
      applyRect(p, t, r)
      const n = shown(p, 'f1').rect
      for (const k of ['s0', 's1', 'y0', 'y1'] as const) near(n[k], r[k], 1e-6, `relu ${k}`)
      applyRect(p, t, t.rect)
    }
    // 10 cm de plus en largeur : 0,12 m² de mur en moins, la surface au sol ne change pas
    applyRect(p, t, setDim(t, 'w', 1.1).rect)
    const A1 = roomMetrics(p.rooms[0])
    near(A0.wallNet - A1.wallNet, 0.12, 1e-6, 'mur net'); near(A1.floorArea!, A0.floorArea!, 1e-9, 'sol')
  })
  test(`porte commune à deux pièces, ${deg}°`, () => {
    const p = flat(deg, base)
    assert.deepEqual(openingTwins(p, 'pA'), ['pB'])
    const id = wallPieces(p).flatMap((x) => x.segs).find((g) => g.kind === 'door')!.op!.id
    const t = shown(p, id)
    assert.ok(!handlesOf(t).includes('y0'), 'une porte reste au sol')
    applyRect(p, t, setDim(t, 'w', 0.73).rect)
    for (const k of ['pA', 'pB']) near(surfaceOf(p, k)!.width, 0.73, 1e-6, k)
    const [a] = endpoints(surfaceOf(p, 'pA')!), e = endpoints(surfaceOf(p, 'pB')!)
    near(Math.min(...e.map((q) => Math.hypot(q.x - a.x, q.z - a.z))), 0.1, 1e-6, 'faces alignées')
    near(dimsOf(shown(p, id), shown(p, id).rect).w, 0.73, 1e-6, 'largeur affichée')
    removeElement(p, id)
    assert.equal(p.rooms.flatMap((r) => r.doors).length, 0, 'supprimée des deux côtés')
  })
}

test('accrochage : hauteur du linteau voisin, même largeur, centre du mur', () => {
  const p = flat(), t = shown(p, 'f1')
  const up = dragRect(t, 'y1', 0, -0.08, 0, 0.05)
  near(up.rect.y1, 2.0); assert.match(up.guides[0].label, /Aligné sur la fenêtre/)
  applyRect(p, t, setDim(t, 'w', 0.7).rect)
  const u = shown(p, 'f1'), grow = u.pc.u.x > 0 ? 0.28 : 0.28
  const eq = dragRect(u, 's0', -grow, 0, 0, 0.05)
  near(eq.rect.s1 - eq.rect.s0, 1); assert.match(eq.guides[0].label, /Même largeur/)
  removeElement(p, 'f2')
  const v = shown(p, 'f1'), mid = (v.lim.s0 + v.lim.s1) / 2
  const c = dragRect(v, 'move', mid - (v.rect.s0 + v.rect.s1) / 2 + 0.03, 0, 0, 0.05)
  near((c.rect.s0 + c.rect.s1) / 2, mid); assert.equal(c.guides[0].label, 'Centré sur le mur')
})

test('limites : mur, voisine, plafond, taille minimale', () => {
  const p = flat(), t = shown(p, 'f1')
  const other = t.blockers.find((b) => b.name === 'la fenêtre')!, toward: 's0' | 's1' = other.s0 > t.rect.s0 ? 's1' : 's0', away = toward === 's1' ? 's0' : 's1', k = toward === 's1' ? 1 : -1
  const a = dragRect(t, toward, 5 * k, 0, 0, 0)
  assert.equal(a.limit, 'Bloqué par la fenêtre')
  near(Math.min(Math.abs(a.rect.s1 - other.s0), Math.abs(a.rect.s0 - other.s1)), 0.05)
  assert.equal(dragRect(t, away, -5 * k, 0, 0, 0).limit, 'Bloqué par le mur')
  assert.equal(dragRect(t, 'y1', 0, 5, 0, 0).limit, 'Bloqué par le plafond')
  near(dimsOf(t, dragRect(t, 's1', -5, 0, 0, 0).rect).w, 0.3)
  const big = setDim(t, 'w', 9)
  assert.equal(big.limit, `Limité à ${Math.round(dimsOf(t, big.rect).w * 100)} cm`)
})

test('niche : bords, profondeur, traversée interdite', () => {
  const p = flat(20), id = addNiche(p, 'A2', 2)!, t = shown(p, id)
  near(t.rect.d, 0.15); assert.ok(handlesOf(t).includes('d'))
  const r = dragRect(t, 'd', 0, 0, 1, 0)
  near(r.rect.d, t.pc.t - 0.02); assert.ok(r.limit)
  applyRect(p, t, setDim(t, 'b', 0.8).rect)
  const u = shown(p, id)
  near(u.rect.y0, 0.8); near(u.rect.y1, 1.2)
  for (const h of ['s0', 's1'] as const) {
    applyRect(p, u, dragRect(u, h, h === 's0' ? -0.1 : 0.1, 0, 0, 0).rect)
    near(dimsOf(shown(p, id), shown(p, id).rect).w, 0.7)
  }
})

test('ajouter, dupliquer, changer de type', () => {
  const p = flat()
  const w = addOpening(p, 'A2', 1, 'window')!
  const c = duplicate(p, w)!
  assert.ok(c && c !== w)
  const a = shown(p, w).rect, b = shown(p, c).rect
  near(b.y0, a.y0); near(b.s1 - b.s0, a.s1 - a.s0); assert.ok(b.s0 >= a.s1 + 0.05 || a.s0 >= b.s1 + 0.05)
  assert.equal(duplicate(p, w), null, 'plus de place')
  setKind(p, w, 'door')
  assert.equal(shown(p, w).kind, 'door'); near(shown(p, w).rect.y0, 0); near(shown(p, w).rect.y1, a.y1)
  const id = wallPieces(p).flatMap((x) => x.segs).find((g) => g.kind === 'door' && g.op!.id.startsWith('p'))!.op!.id
  setKind(p, id, 'opening')
  assert.equal(p.rooms.flatMap((r) => r.openings).length, 2, 'les deux copies changent')
})

test('2 000 gestes au hasard : jamais hors du mur ni sur une voisine', () => {
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const p = flat(12)
  const ids = ['f1', 'f2', wallPieces(p).flatMap((x) => x.segs).find((g) => g.kind === 'door')!.op!.id, addNiche(p, 'A0', 2)!, addNiche(p, 'A2', 1)!, addNiche(p, 'A2', 2)!]
  for (let i = 0; i < 2000; i++) {
    const t = shown(p, ids[Math.floor(rnd() * ids.length)]), hs = handlesOf(t)
    const r = dragRect(t, hs[Math.floor(rnd() * hs.length)], rnd() * 4 - 2, rnd() * 2 - 1, rnd() - 0.5, rnd() < 0.5 ? 0 : 0.05).rect
    assert.ok(r.s0 >= t.lim.s0 - 1e-6 && r.s1 <= t.lim.s1 + 1e-6 && r.y0 >= -1e-6 && r.y1 <= t.lim.H + 1e-6 && r.s1 > r.s0 && r.y1 > r.y0, `geste ${i}`)
    for (const b of t.blockers) assert.ok(b.s0 >= r.s1 - 1e-6 || b.s1 <= r.s0 + 1e-6 || b.y0 >= r.y1 - 1e-6 || b.y1 <= r.y0 + 1e-6, `geste ${i} : ${t.name} sur ${b.name}`)
    applyRect(p, t, r)
    const n = shown(p, t.id).rect
    for (const k of ['s0', 's1', 'y0', 'y1', 'd'] as const) near(n[k], r[k], 1e-5, `geste ${i} ${t.name} ${k}`)
  }
})
