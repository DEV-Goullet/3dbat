import * as THREE from 'three'
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js'
import type { Project, Surface } from './types'
import { eqDef, netDef } from './types'
import { endpoints, center, axisX } from './geometry'
import { buildScene } from './view3d'

export function download(name: string, content: string | Blob, mime = 'text/plain') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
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
  const layers = ['MURS', 'PORTES', 'FENETRES', 'OUVERTURES', 'COTES', 'PIECES', 'ELECTRICITE', 'PLOMBERIE']
  w('0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', 6, '0', 'ENDSEC')
  w('0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', layers.length)
  const colors = [7, 30, 4, 3, 1, 8, 2, 5]
  layers.forEach((l, k) => w('0', 'LAYER', '2', l, '70', 0, '62', colors[k], '6', 'CONTINUOUS'))
  w('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES')
  const line = (layer: string, a: { x: number; z: number }, b: { x: number; z: number }) =>
    w('0', 'LINE', '8', layer, '10', a.x.toFixed(4), '20', Y(a.z).toFixed(4), '30', 0, '11', b.x.toFixed(4), '21', Y(b.z).toFixed(4), '31', 0)
  const text = (layer: string, x: number, z: number, h: number, s: string) =>
    w('0', 'TEXT', '8', layer, '10', x.toFixed(4), '20', Y(z).toFixed(4), '30', 0, '40', h, '1', s)
  const seg = (layer: string, s: Surface) => { const [a, b] = endpoints(s); line(layer, a, b) }
  for (const r of p.rooms) {
    r.walls.forEach((s) => {
      seg('MURS', s)
      const [a, b] = endpoints(s)
      text('COTES', (a.x + b.x) / 2, (a.z + b.z) / 2, 0.12, `${s.width.toFixed(2)} m`)
    })
    r.doors.forEach((s) => seg('PORTES', s))
    r.windows.forEach((s) => seg('FENETRES', s))
    r.openings.forEach((s) => seg('OUVERTURES', s))
    if (r.walls.length) {
      const cx = r.walls.reduce((a, s) => a + center(s).x, 0) / r.walls.length
      const cz = r.walls.reduce((a, s) => a + center(s).z, 0) / r.walls.length
      text('PIECES', cx, cz, 0.2, r.name)
    }
  }
  for (const e of p.equipments ?? []) {
    const layer = e.layer === 'elec' ? 'ELECTRICITE' : 'PLOMBERIE'
    w('0', 'CIRCLE', '8', layer, '10', e.x.toFixed(4), '20', Y(e.z).toFixed(4), '30', 0, '40', 0.08)
    text(layer, e.x + 0.1, e.z, 0.08, eqDef(e.type)?.symbol ?? e.type)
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

  const floorY = Math.min(0, ...p.rooms.flatMap((r) => r.walls.map((w) => w.transform[13] - w.height / 2)))
  const elements: string[] = []
  // IFC : z vers le haut. RoomPlan (x, y haut, z) -> IFC (x, -z, y)
  const box = (s: Surface, entity: string, name: string, thick: number) => {
    const c = center(s), a = axisX(s)
    const placementPt = pt(c.x, -c.z, c.y - s.height / 2 - floorY)
    const ax = add(`IFCAXIS2PLACEMENT3D(${placementPt},${zDir},${dir(a.x, -a.z, 0)})`)
    const pl = add(`IFCLOCALPLACEMENT(${stPl},${ax})`)
    const prof = add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${add('IFCCARTESIANPOINT((0.,0.))')},$)`)},${s.width.toFixed(4)},${thick.toFixed(4)})`)
    const solid = add(`IFCEXTRUDEDAREASOLID(${prof},${add(`IFCAXIS2PLACEMENT3D(${origin},$,$)`)},${zDir},${s.height.toFixed(4)})`)
    const rep = add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`)
    const shape = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`)
    const extra = entity === 'IFCWALL' ? '.STANDARD.' : entity === 'IFCDOOR' ? `${s.height.toFixed(4)},${s.width.toFixed(4)},.DOOR.,$,$` : `${s.height.toFixed(4)},${s.width.toFixed(4)},.WINDOW.,$,$`
    elements.push(add(`${entity}(${guid()},${owner},${str(name)},$,$,${pl},${shape},$,${extra})`))
  }
  for (const r of p.rooms) {
    r.walls.forEach((s, i) => box(s, 'IFCWALL', `${r.name} - Mur ${i + 1}`, 0.1))
    r.doors.forEach((s, i) => box(s, 'IFCDOOR', `${r.name} - Porte ${i + 1}`, 0.12))
    r.windows.forEach((s, i) => box(s, 'IFCWINDOW', `${r.name} - Fenetre ${i + 1}`, 0.12))
  }
  add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${guid()},${owner},$,$,(${elements.join(',')}),${storey})`)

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
