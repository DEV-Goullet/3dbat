// Tests de la porte-fenêtre à deux vantaux : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project } from '../src/types'
import { demoProject } from '../src/demo'
import { doorLeaves, frenchOf, frenchParts, FRENCH, wallFrames, wallPieces } from '../src/arch'
import { addOpening, duplicateNear, editTarget, setFrench, setKind, surfaceOf, toggleTransom } from '../src/edit'
import { exportDXF, exportIFC } from '../src/exports'
import { wallElevationSvg, planSvg } from '../src/drawing'
import { joinery, structureBom } from '../src/metres'

const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} au lieu de ${b}`)
/** Un mur de la chambre 1 avec de la place : celui du fond, à côté de la fenêtre. */
function withFrench(): { p: Project; id: string; wall: string } {
  const p = demoProject()
  for (const f of wallFrames(p)) {
    const id = f.L > 2 && f.h < 3 ? addOpening(p, f.w.id, f.L / 2, 'french') : null
    if (id && surfaceOf(p, id)!.width > 1.39) return { p, id, wall: f.w.id }
  }
  throw new Error('aucun mur libre')
}
const seg = (p: Project, id: string) => { for (const pc of wallPieces(p)) for (const sg of pc.segs) if (sg.op?.id === id && !sg.dup) return { pc, sg, op: sg.op }; throw new Error(id) }

test('posée au sol, 140 × 215 cm, avec deux vantaux égaux', () => {
  const { p, id } = withFrench(), t = editTarget(p, id)!
  assert.equal(t.name, 'Porte-fenêtre')
  near(t.rect.y0, 0, 1e-3); near(t.rect.y1, 2.15, 1e-3)
  const { pc, sg, op } = seg(p, id), l = doorLeaves(p, op, pc, sg.s0, sg.s1)
  assert.equal(l.length, 2)
  near(l[0].w, l[1].w)
  near(l[0].J.x, l[1].J.x); near(l[0].J.z, l[1].J.z)
  // les deux vantaux s'ouvrent du même côté
  near((l[0].E.x - l[0].H.x) * (l[1].E.x - l[1].H.x) + (l[0].E.z - l[0].H.z) * (l[1].E.z - l[1].H.z), l[0].w ** 2)
})

test('le dessin reste dans l’ouverture, même avec des réglages extrêmes', () => {
  for (const w of [0.3, 0.8, 1.4, 3]) for (const h of [0.5, 1.5, 2.15, 2.8]) for (const panel of [0, 0.3, 0.85, 5]) for (const transom of [0, 0.6, 5]) {
    const f = frenchParts(w, h, { panel, transom, bars: 2 })
    for (const q of [...f.frame, ...f.transom, ...f.leaves.flatMap((l) => [...l.rails, ...l.panels, ...l.bars, l.glass])]) {
      assert.ok(q.s0 >= -1e-9 && q.s1 <= w + 1e-9 && q.y0 >= -1e-9 && q.y1 <= h + 1e-9 && q.s1 > q.s0 && q.y1 > q.y0, JSON.stringify({ w, h, panel, transom, q }))
    }
  }
})

test('l’imposte s’ajoute au-dessus et se retire sans changer les vantaux', () => {
  const { p, id } = withFrench()
  toggleTransom(p, id)
  const h = surfaceOf(p, id)!.height, tr = frenchOf(p, id)!.transom
  assert.ok(tr >= 0.3 && h > 2.15 - 1e-6)
  toggleTransom(p, id)
  assert.equal(frenchOf(p, id)!.transom, 0)
  near(surfaceOf(p, id)!.height, h - tr, 1e-3)
})

test('une porte devient porte-fenêtre, puis fenêtre, puis porte simple', () => {
  const p = demoProject(), id = p.rooms.find((r) => r.name === 'Séjour')!.doors[0].id
  setKind(p, id, 'french')
  assert.deepEqual(frenchOf(p, id), FRENCH)
  for (const k of editTarget(p, id)!.twins) assert.ok(frenchOf(p, k), 'copie de la pièce voisine')
  setKind(p, id, 'window'); assert.equal(frenchOf(p, id), null); assert.equal(surfaceOf(p, id)!.category, 'window')
  setKind(p, id, 'french'); assert.equal(surfaceOf(p, id)!.category, 'door')
  setKind(p, id, 'door'); assert.equal(frenchOf(p, id), null)
})

test('copie, exports, métrés et élévation la reconnaissent', () => {
  const { p, id, wall } = withFrench()
  setFrench(p, id, { bars: 3 })
  const c = duplicateNear(p, id)
  if (c) { setFrench(p, c.id, { bars: 0 }); assert.equal(frenchOf(p, id)!.bars, 3) }
  const n = c ? 2 : 1
  assert.equal(joinery(p).filter((r) => r.ref.startsWith('PF')).length, n)
  assert.equal(structureBom(p).find((l) => l.item.startsWith('Portes-fenêtres'))?.qty, n)
  assert.equal(exportIFC(p).split('.DOUBLE_DOOR_SINGLE_SWING.').length - 1, n)
  const arcs = (q: Project) => (exportDXF(q).match(/\bARC\b/g) ?? []).length
  const simple = structuredClone(p); setKind(simple, id, 'door')
  assert.equal(arcs(p), arcs(simple) + 1)
  assert.ok(!exportDXF(p).includes('NaN'))
  assert.ok(planSvg(p, { fs: 0.2 }).includes('PF '))
  assert.ok(!JSON.stringify(wallElevationSvg(p, wall, 0.1)).includes('NaN'))
})
