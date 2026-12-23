// Tests de mesure des modifications en 3D : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project, Room } from '../src/types'
import { makeSurface, endpoints } from '../src/geometry'
import { wallPieces } from '../src/arch'
import { doorLead, joinery, roomMetrics } from '../src/metres'
import { autoSections, duplicateSection, straightenSection } from '../src/drawing'
import { OpenDrag, rankHits, sectionSkew, SectionDrag, sectionDims, setSection, sideNames, type Hit } from '../src/planedit'
import { addNiche, addOpening, applyRect, dimsOf, dragRect, duplicate, duplicateNear, editTarget, handlesOf, moveToWall, noRoomFor, openingTwins, removeElement, setDim, setKind, surfaceOf, type Handle } from '../src/edit'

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

// ---------- Gestes du plan ----------

for (const deg of [0, 33, 180]) {
  const T = (deg * Math.PI) / 180, R = (x: number, z: number) => ({ x: x * Math.cos(T) - z * Math.sin(T), z: x * Math.sin(T) + z * Math.cos(T) })
  test(`plan : glisser une fenêtre le long du mur puis vers un autre, logement tourné de ${deg}°`, () => {
    const p = flat(deg), before = JSON.stringify(p.rooms), d = OpenDrag.start(p, 'f1', 'move', R(1, 0))!
    d.move(R(1.3, 0.05), 0.005)
    near(shown(p, 'f1').rect.s1 - shown(p, 'f1').rect.s0, 1, 1e-6, 'largeur gardée')
    near(dimsOf(shown(p, 'f1'), shown(p, 'f1').rect).l, 0.8, 1e-6, 'suivi du pointeur')
    // arrêtée par sa voisine
    d.move(R(3, 0.05), 0.005)
    assert.ok(d.stop && /fenêtre/.test(d.text), d.text)
    // vers le mur d'en face, puis abandon
    d.move(R(1.5, 2.95), 0.005)
    assert.equal(surfaceOf(p, 'f1')!.parentId, 'A2')
    near(surfaceOf(p, 'f1')!.width, 1, 1e-6); near(shown(p, 'f1').rect.y0, 0.9, 1e-6, 'allège gardée')
    d.move(R(2, 2.95), 0.005)
    const c = surfaceOf(p, 'f1')!.transform; near(c[12], R(2, 3).x, 1e-6); near(c[14], R(2, 3).z, 1e-6)
    // retour sur son mur d'origine
    d.move(R(1, 0.02), 0.005)
    assert.equal(p.rooms.flatMap((r) => r.windows).length, 2)
    near(surfaceOf(p, 'f1')!.transform[12], R(1, 0).x, 1e-6)
    d.reset()
    assert.equal(JSON.stringify(p.rooms), before)
  })
}
test('plan : une porte commune portée ailleurs quitte les deux pièces', () => {
  const p = flat()
  assert.ok(moveToWall(p, 'pA', 'A2', 1.5))
  assert.deepEqual(p.rooms.map((r) => r.doors.length), [1, 0])
  near(surfaceOf(p, 'pA')!.width, 0.8, 1e-6)
  assert.equal(wallPieces(p).flatMap((pc) => pc.segs.filter((g) => g.kind === 'door')).length, 1)
  // un mur trop court ne change rien
  const q = flat(), s = JSON.stringify(q.rooms)
  surfaceOf(q, 'f1')!.width = 1
  assert.equal(moveToWall(q, 'f1', 'rien', 1), false)
  assert.equal(JSON.stringify(q.rooms), s)
})
test('plan : une niche change de mur et garde ses mesures', () => {
  const p = flat(), id = addNiche(p, 'A3', 1.5)!, d = OpenDrag.start(p, id, 'move', { x: 0, z: 1.5 })!
  d.move({ x: 2, z: 2.95 }, 0.005)
  const n = p.niches!.find((x) => x.id === id)!
  assert.equal(n.wallId, 'A2'); near(n.w, 0.6, 1e-6); near(n.h, 0.4, 1e-6)
  d.reset()
  assert.equal(p.niches!.find((x) => x.id === id)!.wallId, 'A3')
})
test('niche : les mesures tapées restent dans le mur', () => {
  const p = flat(), id = addNiche(p, 'A2', 2)!
  for (const [k, v] of [['w', 7], ['h', 5], ['b', 9], ['d', 3], ['l', 50]] as const) { const t = shown(p, id), r = setDim(t, k, v); assert.ok(r.limit, k); applyRect(p, t, r.rect) }
  const t = shown(p, id)
  assert.ok(t.rect.s0 >= -1e-6 && t.rect.s1 <= 4 + 1e-6 && t.rect.y0 >= 0 && t.rect.y1 <= 2.5 + 1e-6 && t.rect.d < 0.2, JSON.stringify(t.rect))
})
test('plan : côtés nommés comme on les voit', () => {
  assert.deepEqual([sideNames({ x: 1, z: 0 }), sideNames({ x: -1, z: 0.2 }), sideNames({ x: 0, z: 1 })], [{ l: 'À gauche', r: 'À droite' }, { l: 'À droite', r: 'À gauche' }, { l: 'En haut', r: 'En bas' }])
})
test('ligne de coupe : position, longueur, angle, et sens du regard gardé', () => {
  const p = flat(), s = { id: 's', name: 'A', a: { x: 9, z: 1.5 }, b: { x: -1, z: 1.5 } }, d0 = sectionDims(p, s)
  near(d0.L, 10); near(d0.angle, 0, 1e-6)
  assert.equal(setSection(p, s, 'pos', d0.pos + 0.5), null)
  near(s.a.z, 2, 1e-9); near(s.b.z, 2, 1e-9)
  assert.ok(setSection(p, s, 'pos', 50)); assert.ok(s.a.z < 3.5)
  setSection(p, s, 'len', 6); near(sectionDims(p, s).L, 6); assert.ok(s.a.x > s.b.x)
  setSection(p, s, 'angle', 30); near(sectionDims(p, s).angle, 30, 1e-6); assert.ok(s.a.x > s.b.x, 'même sens')
  setSection(p, s, 'angle', 0)
  const g = new SectionDrag(p, s, 'm', { x: 4, z: 0 }), z = s.a.z
  g.move({ x: 7, z: -1 }); near(s.a.z, z - 1, 0.006); g.reset(); near(s.a.z, z, 1e-9)
  // un bout tiré presque droit s'accroche à l'axe du logement
  const e = new SectionDrag(p, s, 'a', { ...s.a }); e.move({ x: s.a.x + 1, z: s.a.z + 0.1 })
  near(sectionDims(p, s).angle, 0, 1e-6); near(sectionDims(p, s).L, 7, 0.02)
})
test('élément touché : le petit d’abord au doigt, le dessous ensuite', () => {
  const h = (id: string, kind: Hit['kind'], d = 0, small = false): Hit => ({ id, kind, d, small }), ids = (l: Hit[], t = true) => rankHits(l, t).map((x) => x.id).join()
  assert.equal(ids([h('coupe', 'secmark'), h('mur', 'wall'), h('p', 'room')]), 'mur,coupe,p')
  assert.equal(ids([h('p', 'room'), h('mur', 'wall', 6), h('f', 'op', 9)]), 'f,mur,p')
  assert.equal(ids([h('p', 'room'), h('f', 'op', 9)], false), 'p')
  assert.equal(ids([h('plan', 'furn'), h('évier', 'furn'), h('p', 'room')]), 'plan,évier,p')
  assert.equal(ids([h('table', 'furn', 0, true), h('mur', 'wall', 3)]), 'table')
  assert.equal(ids([h('lit', 'furn'), h('mur', 'wall', 3)]), 'mur,lit')
})
test('dupliquer sur un mur plein : la copie va sur un mur proche, l’original ne bouge pas', () => {
  const p = flat()
  applyRect(p, shown(p, 'pA'), setDim(shown(p, 'pA'), 'w', 1.6).rect)
  const o = JSON.stringify(surfaceOf(p, 'pA')), c = duplicateNear(p, 'pA')!
  assert.ok(c.elsewhere)
  assert.equal(JSON.stringify(surfaceOf(p, 'pA')), o); assert.ok(surfaceOf(p, 'pB'))
  near(surfaceOf(p, c.id)!.width, 1.6, 1e-6); assert.ok(p.rooms[0].doors.some((d) => d.id === c.id), 'même pièce')
})
test('ajouter une porte : refusée sous 60 cm libres, avec la place qui reste', () => {
  const p = flat(), f = (w: number) => { p.rooms[0].windows = [{ ...makeSurface('window', { x: 0.1, z: 0 }, { x: 4 - w - 0.1, z: 0 }, 1, 1), id: 'large' }]; return addOpening(p, 'A0', 3.5, 'door') }
  assert.equal(f(0.5), null)
  assert.match(noRoomFor(p, 'A0', 'door'), /60 cm.*reste 50/)
  const id = f(0.7)
  assert.ok(id); near(surfaceOf(p, id!)!.width, 0.7, 1e-6)
})
test('porte : intérieure ou extérieure au choix dans les métrés', () => {
  const p = flat(), id = addOpening(p, 'A2', 2, 'door')!
  const where = () => joinery(p).find((r) => r.kind === 'Porte' && Math.abs(r.w - 0.83) < 1e-6)!.where
  assert.equal(where(), 'extérieur'); assert.ok(doorLead(p, id).outside)
  p.openingProps = { [id]: { outside: false } }
  assert.equal(where(), 'cloison')
})
for (const deg of [0, 33]) test(`coupe automatique : elle ne longe aucun mur, logement tourné de ${deg}°`, () => {
  // la cloison entre les deux pièces est au milieu : la coupe B-B tomberait dedans
  const p = flat(deg), b = autoSections(p).find((s) => s.name === 'B')!, w = wallPieces(p).find((pc) => pc.wallId === 'A1')!
  const u = w.u, d = (q: { x: number; z: number }) => (q.x - w.a.x) * w.n.x + (q.z - w.a.z) * w.n.z
  if (Math.abs((b.b.x - b.a.x) * u.x + (b.b.z - b.a.z) * u.z) > 1) assert.ok(d(b.a) < w.off0 - 0.02 || d(b.a) > w.off1 + 0.02, `${d(b.a)}`)
})
test('portes : un scan partiel ne compte qu’une porte d’entrée', () => {
  const p = flat(); p.rooms[0].name = 'Entrée'; p.rooms[0].doors = []; p.rooms[1].doors = []; p.rooms[0].windows = []
  const [a, b, c] = [addOpening(p, 'A2', 1, 'door')!, addOpening(p, 'A2', 3, 'door')!, addOpening(p, 'A3', 1.5, 'door')!]
  const out = () => [a, b, c].filter((id) => doorLead(p, id).outside)
  assert.equal(out().length, 1)
  // une porte qui s'ouvre vers l'extérieur du plan mène à une pièce non scannée
  p.openingProps = { [a]: { out: true }, [b]: { out: true } }
  assert.deepEqual(out(), [c])
  // le choix de la fiche l'emporte, et les autres suivent
  p.openingProps = { [a]: { outside: true } }
  assert.deepEqual(out(), [a])
  // une pièce scannée un peu plus loin, sans mur commun
  p.openingProps = {}
  p.rooms.push(room('C', [[-3, 0], [-0.9, 0], [-0.9, 3], [-3, 3]]))
  assert.ok(!doorLead(p, c).outside); assert.match(doorLead(p, c).why, /derrière/)
})
for (const deg of [0, 33]) test(`ouverture : elle glisse sur tout son mur, au-delà de la partie commune, ${deg}°`, () => {
  // la pièce B ne longe que la moitié du mur A1
  const t = (deg * Math.PI) / 180, R = (x: number, z: number): XZ => [x * Math.cos(t) - z * Math.sin(t), x * Math.sin(t) + z * Math.cos(t)]
  const p = flat(deg); p.rooms[0].doors = []; p.rooms[1] = room('B', [R(4.1, 0), R(8.1, 0), R(8.1, 1.5), R(4.1, 1.5)])
  const id = addOpening(p, 'A1', 0.75, 'opening', 2)!
  const e = editTarget(p, id)!
  near(e.lim.s1 - e.lim.s0, 3, 0.02)
  const w = e.rect.s1 - e.rect.s0, r = dragRect(e, 'move', e.pc.u.x * (R(0, 1)[0] - R(0, 0)[0]) + e.pc.u.z * (R(0, 1)[1] - R(0, 0)[1]) > 0 ? 1.4 : -1.4, 0, 0, 0.001)
  assert.equal(r.limit, null)
  applyRect(p, e, r.rect)
  const f = editTarget(p, id)!
  near(f.rect.s1 - f.rect.s0, w, 1e-6)
})
for (const deg of [0, 33]) test(`coupes : copie parallèle, écart signalé puis redressé, ${deg}°`, () => {
  const p = flat(deg); p.sections = autoSections(p)
  for (const s of p.sections) near(sectionSkew(p, s), 0)
  const ref = JSON.parse(JSON.stringify(p.sections)) as typeof p.sections, c = duplicateSection(p, p.sections[0].id)!
  assert.equal(c.name, 'C'); assert.ok(Math.abs(sectionDims(p, c).pos - sectionDims(p, ref[0]).pos) > 0.25); near(sectionDims(p, c).angle, sectionDims(p, ref[0]).angle, 1e-6)
  for (const [i, s] of p.sections.slice(0, 6).entries()) {
    setSection(p, s, 'angle', sectionDims(p, s).angle + 20)
    assert.ok(Math.abs(sectionSkew(p, s) - 20) < 0.01)
    straightenSection(p, s)
    near(sectionSkew(p, s), 0)
    // une façade retrouve sa place, une coupe garde son sens
    const o = ref[i], d = (q: typeof o) => { const L = Math.hypot(q.b.x - q.a.x, q.b.z - q.a.z); return [(q.b.x - q.a.x) / L, (q.b.z - q.a.z) / L] }
    near(d(s)[0], d(o)[0], 1e-6); near(d(s)[1], d(o)[1], 1e-6)
    if (s.kind === 'facade') for (const k of ['a', 'b'] as const) { near(s[k].x, o[k].x, 1e-6); near(s[k].z, o[k].z, 1e-6) }
  }
})
