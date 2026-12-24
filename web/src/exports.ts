import { isManifold, outsOf } from './plumbing'
import * as THREE from 'three'
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js'
import type { Project } from './types'
import { eqDef, netDef } from './types'
import { polygonArea } from './geometry'
import { buildScene } from './view3d'
import { doorIntoInside, frameIn, hingeOff, wallPieces, segQuad, at, wallFrames, roomLabelPoint, floorLevel, roomPoly } from './arch'
import { furnCorners, furnDef } from './furniture'

export function download(name: string, content: string | Blob, mime = 'text/plain') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

export const safeName = (p: Project) => p.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'projet'

// ---------------- OBJ (SketchUp Go / Pro, Blender…) ----------------

export function exportOBJ(p: Project) {
  const scene = buildScene(p, { tech: false })
  // un nom par élément pour retrouver des groupes dans SketchUp
  let i = 0
  scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.name = `element_${i++}` })
  return new OBJExporter().parse(scene)
}

// ---------------- DXF (AutoCAD, SketchUp Pro, LibreCAD) ----------------

export function exportDXF(p: Project) {
  const out: string[] = []
  const w = (...l: (string | number)[]) => out.push(...l.map(String))
  // DXF : y vers le haut, on inverse z
  const Y = (z: number) => -z
  const layers = ['MURS', 'PORTES', 'FENETRES', 'OUVERTURES', 'COTES', 'PIECES', 'ELECTRICITE', 'PLOMBERIE', 'MOBILIER', 'COUPES']
  w('0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', 6, '0', 'ENDSEC')
  w('0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', layers.length)
  const colors = [7, 30, 4, 3, 1, 8, 2, 5, 9, 6]
  layers.forEach((l, k) => w('0', 'LAYER', '2', l, '70', 0, '62', colors[k], '6', 'CONTINUOUS'))
  w('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES')
  const line = (layer: string, a: { x: number; z: number }, b: { x: number; z: number }) =>
    w('0', 'LINE', '8', layer, '10', a.x.toFixed(4), '20', Y(a.z).toFixed(4), '30', 0, '11', b.x.toFixed(4), '21', Y(b.z).toFixed(4), '31', 0)
  const text = (layer: string, x: number, z: number, h: number, s: string) =>
    w('0', 'TEXT', '8', layer, '10', x.toFixed(4), '20', Y(z).toFixed(4), '30', 0, '40', h, '1', s)
  const poly = (layer: string, q: { x: number; z: number }[]) => {
    // POLYLINE fermée au format R12, lue par tous les logiciels
    w('0', 'POLYLINE', '8', layer, '66', 1, '70', 1, '10', 0, '20', 0, '30', 0)
    for (const v of q) w('0', 'VERTEX', '8', layer, '10', v.x.toFixed(4), '20', Y(v.z).toFixed(4), '30', 0)
    w('0', 'SEQEND', '8', layer)
  }
  const deg = (a: number) => ((a * 180) / Math.PI + 360) % 360
  for (const pc of wallPieces(p)) for (const sg of pc.segs) {
    const q = segQuad(pc, sg.s0, sg.s1)
    if (sg.kind === 'wall') { poly('MURS', q); continue }
    const op = sg.op!
    const jamb = (s0: number, layer: string) => line(layer, at(pc, s0, pc.off0), at(pc, s0, pc.off1))
    if (sg.kind === 'window') {
      jamb(sg.s0, 'FENETRES'); jamb(sg.s1, 'FENETRES')
      const fr = frameIn(p, op, pc), half = fr.set ? fr.half : (pc.off1 - pc.off0) * 0.12
      for (const off of [pc.off0, fr.mid - half, fr.mid + half, pc.off1]) line('FENETRES', at(pc, sg.s0, off), at(pc, sg.s1, off))
    } else if (sg.kind === 'door') {
      jamb(sg.s0, 'PORTES'); jamb(sg.s1, 'PORTES')
      if (sg.dup) continue
      const props = p.openingProps?.[op.id] ?? {}
      const intoInside = doorIntoInside(p, op, pc)
      const offSide = hingeOff(p, op, pc, intoInside), dir = intoInside ? -1 : 1
      const hs = props.hinge === 'end' ? sg.s1 : sg.s0, os = props.hinge === 'end' ? sg.s0 : sg.s1
      const H = at(pc, hs, offSide), J = at(pc, os, offSide), wd = sg.s1 - sg.s0
      const E = { x: H.x + pc.n.x * dir * wd, z: H.z + pc.n.z * dir * wd }
      line('PORTES', H, E)
      const aE = deg(Math.atan2(Y(E.z) - Y(H.z), E.x - H.x)), aJ = deg(Math.atan2(Y(J.z) - Y(H.z), J.x - H.x))
      const ccw = (aJ - aE + 360) % 360 <= 180
      w('0', 'ARC', '8', 'PORTES', '10', H.x.toFixed(4), '20', Y(H.z).toFixed(4), '30', 0, '40', wd.toFixed(4), '50', (ccw ? aE : aJ).toFixed(3), '51', (ccw ? aJ : aE).toFixed(3))
    } else {
      jamb(sg.s0, 'OUVERTURES'); jamb(sg.s1, 'OUVERTURES')
    }
  }
  for (const f of wallFrames(p)) text('COTES', (f.a.x + f.b.x) / 2 - f.n.x * 0.3, (f.a.z + f.b.z) / 2 - f.n.z * 0.3, 0.1, `${f.L.toFixed(2)}`)
  for (const r of p.rooms) {
    const c = roomLabelPoint(r)
    text('PIECES', c.x, c.z, 0.2, r.name)
  }
  for (const f of p.furniture ?? []) {
    poly('MOBILIER', furnCorners(f))
    text('MOBILIER', f.x, f.z, 0.08, f.label || furnDef(f.type).label)
  }
  for (const sc of p.sections ?? []) {
    line('COUPES', sc.a, sc.b)
    text('COUPES', sc.a.x, sc.a.z, 0.2, sc.name)
    text('COUPES', sc.b.x, sc.b.z, 0.2, sc.name)
  }
  for (const e of p.equipments ?? []) {
    const layer = e.layer === 'elec' ? 'ELECTRICITE' : 'PLOMBERIE'
    w('0', 'CIRCLE', '8', layer, '10', e.x.toFixed(4), '20', Y(e.z).toFixed(4), '30', 0, '40', 0.08)
    text(layer, e.x + 0.1, e.z, 0.08, `${eqDef(e.type)?.symbol ?? e.type}${isManifold(e) ? ' ' + outsOf(e) : ''}`)
  }
  for (const n of p.networks ?? []) {
    const layer = n.layer === 'elec' ? 'ELECTRICITE' : 'PLOMBERIE'
    for (let k = 1; k < n.points.length; k++) line(layer, n.points[k - 1], n.points[k])
    if (n.points[0]) text(layer, n.points[0].x, n.points[0].z - 0.15, 0.08, `${n.name} (${netDef(n.type)?.detail ?? ''})`)
  }
  w('0', 'ENDSEC', '0', 'EOF')
  return out.join('\r\n')
}

// ---------------- IFC 4 (SketchUp Pro, logiciels BIM) ----------------

/** Épaisseur conventionnelle des sols (m) : le scan ne la mesure pas. */
const SLAB = 0.2

export function exportIFC(p: Project) {
  let n = 0
  const lines: string[] = []
  const add = (s: string) => { n++; lines.push(`#${n}=${s};`); return `#${n}` }
  const guid = () => {
    const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'
    let s = ''
    for (let i = 0; i < 22; i++) s += chars[Math.floor(Math.random() * (i === 0 ? 4 : 64))]
    return `'${s}'`
  }
  const str = (s: string) => `'${s.replace(/'/g, "''").normalize('NFD').replace(/[\u0300-\u036f]/g, '')}'`
  const pt = (x: number, y: number, z: number) => add(`IFCCARTESIANPOINT((${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}))`)
  const dir = (x: number, y: number, z: number) => add(`IFCDIRECTION((${x.toFixed(6)},${y.toFixed(6)},${z.toFixed(6)}))`)

  const person = add(`IFCPERSON($,$,'3DBat',$,$,$,$,$)`)
  const org = add(`IFCORGANIZATION($,'3DBat',$,$,$)`)
  const po = add(`IFCPERSONANDORGANIZATION(${person},${org},$)`)
  const app = add(`IFCAPPLICATION(${org},'0.2','3DBat','3DBat')`)
  const owner = add(`IFCOWNERHISTORY(${po},${app},$,.ADDED.,$,$,$,${Math.floor(Date.now() / 1000)})`)
  const origin = pt(0, 0, 0)
  const zDir = dir(0, 0, 1), xDir = dir(1, 0, 0)
  const wcs = add(`IFCAXIS2PLACEMENT3D(${origin},${zDir},${xDir})`)
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${wcs},$)`)
  const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`)
  const lenU = add(`IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)`)
  const areaU = add(`IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)`)
  const volU = add(`IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)`)
  const angU = add(`IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)`)
  const units = add(`IFCUNITASSIGNMENT((${lenU},${areaU},${volU},${angU}))`)
  const project = add(`IFCPROJECT(${guid()},${owner},${str(p.name)},$,$,$,$,(${ctx}),${units})`)
  const sitePl = add(`IFCLOCALPLACEMENT($,${wcs})`)
  const site = add(`IFCSITE(${guid()},${owner},'Site',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`)
  const bldPl = add(`IFCLOCALPLACEMENT(${sitePl},${wcs})`)
  const bld = add(`IFCBUILDING(${guid()},${owner},'Batiment',$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`)
  const stPl = add(`IFCLOCALPLACEMENT(${bldPl},${wcs})`)
  const storey = add(`IFCBUILDINGSTOREY(${guid()},${owner},'Niveau 0',$,$,${stPl},$,$,.ELEMENT.,0.)`)
  add(`IFCRELAGGREGATES(${guid()},${owner},$,$,${project},(${site}))`)
  add(`IFCRELAGGREGATES(${guid()},${owner},$,$,${site},(${bld}))`)
  add(`IFCRELAGGREGATES(${guid()},${owner},$,$,${bld},(${storey}))`)

  const elements: string[] = []
  // IFC : z vers le haut. Plan (x, z vers le bas) -> IFC (x, -z), hauteur depuis le sol fini
  const boxAt = (entity: string, name: string, cx: number, cz: number, ux: number, uz: number, len: number, thick: number, z0: number, h: number) => {
    if (len < 0.005 || thick < 0.005 || h < 0.005) return
    const placementPt = pt(cx, -cz, z0)
    const ax = add(`IFCAXIS2PLACEMENT3D(${placementPt},${zDir},${dir(ux, -uz, 0)})`)
    const pl = add(`IFCLOCALPLACEMENT(${stPl},${ax})`)
    const prof = add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${add('IFCCARTESIANPOINT((0.,0.))')},$)`)},${len.toFixed(4)},${thick.toFixed(4)})`)
    const solid = add(`IFCEXTRUDEDAREASOLID(${prof},${add(`IFCAXIS2PLACEMENT3D(${origin},$,$)`)},${zDir},${h.toFixed(4)})`)
    const rep = add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`)
    const shape = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`)
    const extra = entity === 'IFCWALL' ? '.STANDARD.' : entity === 'IFCDOOR' ? `${h.toFixed(4)},${len.toFixed(4)},.DOOR.,$,$` : entity === 'IFCWINDOW' ? `${h.toFixed(4)},${len.toFixed(4)},.WINDOW.,$,$` : '$'
    elements.push(add(`${entity}(${guid()},${owner},${str(name)},$,$,${pl},${shape},$,${extra})`))
  }
  let k = 0
  for (const pc of wallPieces(p)) {
    const room = p.rooms[pc.roomIdx]?.name ?? 'Mur'
    k++
    for (const sg of pc.segs) {
      const c = at(pc, (sg.s0 + sg.s1) / 2, (pc.off0 + pc.off1) / 2)
      const L = sg.s1 - sg.s0, T = pc.off1 - pc.off0
      const wname = `${room} - Mur ${k}${pc.ext ? '' : ' (cloison)'}`
      if (sg.kind === 'wall') { boxAt('IFCWALL', wname, c.x, c.z, pc.u.x, pc.u.z, L, T, 0, pc.h); continue }
      const op = sg.op!
      const y0 = Math.max(0, op.y0), y1 = Math.min(pc.h, op.y1)
      const m = at(pc, (sg.s0 + sg.s1) / 2, frameIn(p, op, pc).mid)
      boxAt('IFCWALL', wname, c.x, c.z, pc.u.x, pc.u.z, L, T, y1, pc.h - y1)
      if (sg.kind === 'window') {
        boxAt('IFCWALL', wname, c.x, c.z, pc.u.x, pc.u.z, L, T, 0, y0)
        boxAt('IFCWINDOW', `${room} - Fenetre`, m.x, m.z, pc.u.x, pc.u.z, L, Math.min(0.08, T), y0, y1 - y0)
      } else if (sg.kind === 'door' && !sg.dup) boxAt('IFCDOOR', `${room} - Porte`, m.x, m.z, pc.u.x, pc.u.z, L, Math.min(0.06, T), 0, y1)
    }
  }
  for (const f of p.furniture ?? []) {
    const th = (f.rot * Math.PI) / 180
    boxAt('IFCFURNITURE', f.label || furnDef(f.type).label, f.x, f.z, Math.cos(th), Math.sin(th), f.w, f.d, f.y ?? 0, f.h)
  }
  // Sols (dalles) et pièces (espaces) : contour intérieur de chaque pièce
  const spaces: string[] = []
  const fy = floorLevel(p)
  p.rooms.forEach((r, i) => {
    const poly = roomPoly(r)
    if (!poly) return
    let q = poly.map(([x, , z]) => [x, -z]).filter(([x, y], j, a) => { const [u, v] = a[(j + a.length - 1) % a.length]; return Math.hypot(x - u, y - v) > 0.001 })
    const area = polygonArea(poly)
    if (q.length < 3 || area < 0.01) return
    // contour dans le sens direct, demandé par la norme
    if (q.reduce((s, [x, y], j) => { const [u, v] = q[(j + 1) % q.length]; return s + x * v - u * y }, 0) < 0) q = q.reverse()
    const hs = r.walls.filter((w) => !w.free).map((w) => w.height)
    const h = hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : 2.5
    const y0 = r.walls.length ? Math.max(0, Math.min(...r.walls.map((w) => w.transform[13] - w.height / 2)) - fy) : 0
    const pts = q.map(([x, y]) => add(`IFCCARTESIANPOINT((${x.toFixed(4)},${y.toFixed(4)}))`))
    const prof = add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...pts, pts[0]].join(',')}))`)})`)
    const volume = (z0: number, height: number) => {
      const solid = add(`IFCEXTRUDEDAREASOLID(${prof},${add(`IFCAXIS2PLACEMENT3D(${pt(0, 0, z0)},$,$)`)},${zDir},${height.toFixed(4)})`)
      return add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`)}))`)
    }
    const place = () => add(`IFCLOCALPLACEMENT(${stPl},${wcs})`)
    elements.push(add(`IFCSLAB(${guid()},${owner},${str(`${r.name} - Sol`)},$,$,${place()},${volume(y0 - SLAB, SLAB)},$,.FLOOR.)`))
    const space = add(`IFCSPACE(${guid()},${owner},${str(String(i + 1))},$,$,${place()},${volume(y0, h)},${str(r.name)},.ELEMENT.,.INTERNAL.,$)`)
    spaces.push(space)
    const qto = add(`IFCELEMENTQUANTITY(${guid()},${owner},'Qto_SpaceBaseQuantities',$,$,(${add(`IFCQUANTITYLENGTH('Height',$,$,${h.toFixed(4)},$)`)},${add(`IFCQUANTITYAREA('NetFloorArea',$,$,${area.toFixed(4)},$)`)}))`)
    add(`IFCRELDEFINESBYPROPERTIES(${guid()},${owner},$,$,(${space}),${qto})`)
  })
  if (spaces.length) add(`IFCRELAGGREGATES(${guid()},${owner},$,$,${storey},(${spaces.join(',')}))`)
  if (elements.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${guid()},${owner},$,$,(${elements.join(',')}),${storey})`)

  const now = new Date().toISOString().slice(0, 19)
  return [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');",
    `FILE_NAME(${str(safeName(p) + '.ifc')},'${now}',('3DBat'),('3DBat'),'3DBat','3DBat','');`,
    "FILE_SCHEMA(('IFC4'));",
    'ENDSEC;',
    'DATA;',
    ...lines,
    'ENDSEC;',
    'END-ISO-10303-21;',
  ].join('\n')
}
