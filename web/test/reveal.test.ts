// Tests des portes et fenêtres en retrait dans un mur épais : npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Project } from '../src/types'
import { demoProject } from '../src/demo'
import { frameIn, hingeOff, setReveal, wallPieces } from '../src/arch'
import { exportDXF } from '../src/exports'

const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} au lieu de ${b}`)
const find = (p: Project, kind: 'window' | 'door', ext = true) => {
  for (const pc of wallPieces(p)) for (const sg of pc.segs) if (sg.kind === kind && !sg.dup && pc.ext === ext) return { pc, op: sg.op! }
  throw new Error(kind)
}
const again = (p: Project, id: string) => { for (const pc of wallPieces(p)) for (const sg of pc.segs) if (sg.op?.id === id && !sg.dup) return { pc, op: sg.op }; throw new Error(id) }

test('sans retrait, le cadre reste au milieu et la porte au ras du mur', () => {
  const p = demoProject(), { pc, op } = find(p, 'window')
  near(frameIn(p, op, pc).mid, (pc.off0 + pc.off1) / 2)
  const d = find(p, 'door', false)
  assert.equal(hingeOff(p, d.op, d.pc, true), d.pc.off0)
  assert.equal(hingeOff(p, d.op, d.pc, false), d.pc.off1)
})

test('le retrait part de la face côté pièce et le mur s’épaissit pour le contenir', () => {
  const p = demoProject(), { op } = find(p, 'window')
  setReveal(p, op.id, 0.45)
  const w = again(p, op.id), f = frameIn(p, w.op, w.pc)
  near(w.pc.t, 0.52)
  near(f.mid - f.half, w.pc.off0 + 0.45)
  assert.ok(f.mid + f.half <= w.pc.off1 + 1e-9)
  // la pièce d'en face mesure depuis l'autre face
  const g = frameIn(p, { ...w.op, inside: false }, w.pc)
  near(g.mid + g.half, w.pc.off1 - 0.45)
  setReveal(p, op.id, 0)
  const z = again(p, op.id)
  near(frameIn(p, z.op, z.pc).mid, z.pc.t / 2)
  assert.ok(!exportDXF(p).includes('NaN'))
})

test('un mur épais et son voisin plus mince ferment leur coin sans dépasser', () => {
  const p = demoProject()
  const pc = wallPieces(p).find((x) => x.ext && x.s0 < -0.01)!
  const near0 = -pc.s0
  p.wallThickness = { ...p.wallThickness, [pc.wallId]: 0.6 }
  near(-wallPieces(p).find((x) => x.wallId === pc.wallId && x.s0 < -0.01)!.s0, near0)
})
