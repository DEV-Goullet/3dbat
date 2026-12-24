import { archKind } from './groupwalls'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import type { Equipment, Project, LayerKind } from './types'
import { eqDef, netDef } from './types'
import { SEL_COLOR, selColorOf, claustraOf, claustraPosts, doorIntoInside, frameIn, frenchOf, frenchParts, hingeOff, wallPieces, wallFrames, wallColliders, at, roomPoly, roomLabelPoint, archBounds, pointInPoly, nichesOnPiece, type NicheCut, type WallPiece, type Collider } from './arch'
import { furnitureObject, furnDef } from './furniture'
import { roomMetrics } from './metres'
import { worksOf, wallColorOf, TILE_H } from './quote'
import { finishTexture } from './finish'
import { drainRuns, hasColumn, isManifold, isFloorOut, isWallOut, manifoldPlan, ceilingOver, OUT_STEP, TUBE_STEP, wallSpot, type ManifoldPlan } from './plumbing'
import { wallTwins, pieceKey, piecesOfWall } from './wallinfo'
import { RoomVis } from './roomvis'
import { ic } from './icons'

/** Opacité en mode « murs transparents » : mur courant, sol, peinture ou faïence choisie, mur sélectionné. */
const XRAY_WALL = 0.16, XRAY_FLOOR = 0.55, XRAY_FINISH = 0.45, XRAY_SELECTED = 0.6

/** Pour un réseau donné, les pièces visibles qui le découpent (null : tracé entier). */
type NetClip = (net: string) => RoomVis | null

/** Réseaux en 3D : tracés ramenés dans l'épaisseur des murs, descentes vers les équipements. */
function buildNetworks(p: Project, clip: NetClip = () => null): THREE.Group[] {
  const pieces = wallPieces(p)
  const ceilAt = (x: number, z: number) => ceilingOver(p, { x, z })
  /** Normale du mur orientée toujours du même côté, pour que chaque réseau garde sa « voie » d'un mur à l'autre. */
  const cn = (pc: { n: { x: number; z: number } }) => (pc.n.x < -1e-6 || (Math.abs(pc.n.x) <= 1e-6 && pc.n.z < 0) ? -1 : 1)
  let lane = 0
  const snap = (x: number, z: number): { x: number; z: number; wall: boolean } => {
    let best: { x: number; z: number } | null = null, bd = Infinity
    for (const pc of pieces) {
      const dx = x - pc.a.x, dz = z - pc.a.z
      const sAlong = dx * pc.u.x + dz * pc.u.z
      const d = dx * pc.n.x + dz * pc.n.z
      const mid = (pc.off0 + pc.off1) / 2
      if (sAlong < pc.s0 - 0.05 || sAlong > pc.s1 + 0.05 || d < pc.off0 - 0.2 || d > pc.off1 + 0.2) continue
      const e = Math.abs(d - mid)
      if (e < bd) { bd = e; const sc = Math.min(Math.max(sAlong, pc.s0), pc.s1); const o = mid + cn(pc) * lane; best = { x: pc.a.x + pc.u.x * sc + pc.n.x * o, z: pc.a.z + pc.u.z * sc + pc.n.z * o } }
    }
    return best ? { ...best, wall: true } : { x, z, wall: false }
  }
  // ouvertures (portes, fenêtres, baies) que les réseaux doivent contourner
  const ops = pieces.flatMap((pc) => pc.segs.filter((sg) => sg.op).map((sg) => ({ pc, s0: sg.s0, s1: sg.s1, y0: sg.op!.y0, y1: sg.op!.y1 })))
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
  /** Hauteur de contournement : sous le sol pour l'eau, au-dessus (ou sous l'allège) pour l'électricité. */
  const detourY = (layer: LayerKind, o: { y0: number; y1: number }, ceil: number, under: number) =>
    layer === 'plumb' ? under : o.y1 + 0.1 <= ceil - 0.05 ? o.y1 + 0.1 : o.y0 > 0.35 ? o.y0 - 0.12 : -0.06
  /** Tronçon horizontal A → B : s'il traverse une ouverture, il passe dessous ou dessus. */
  const routeH = (A: THREE.Vector3, B: THREE.Vector3, layer: LayerKind, r: number, under = -0.1): THREE.Vector3[] => {
    const len = Math.hypot(B.x - A.x, B.z - A.z)
    if (len < 1e-3) return [A, B]
    const dx = (B.x - A.x) / len, dz = (B.z - A.z) / len
    const cuts: { t0: number; t1: number; y: number }[] = []
    for (const o of ops) {
      if (A.y < o.y0 - r - 0.03 || A.y > o.y1 + r + 0.03) continue
      const pc = o.pc, mid = (pc.off0 + pc.off1) / 2
      const sA = (A.x - pc.a.x) * pc.u.x + (A.z - pc.a.z) * pc.u.z, dA = (A.x - pc.a.x) * pc.n.x + (A.z - pc.a.z) * pc.n.z
      const sB = (B.x - pc.a.x) * pc.u.x + (B.z - pc.a.z) * pc.u.z, dB = (B.x - pc.a.x) * pc.n.x + (B.z - pc.a.z) * pc.n.z
      const inWall = (d: number) => d > pc.off0 - 0.06 && d < pc.off1 + 0.06
      let t0: number, t1: number
      if (inWall(dA) && inWall(dB) && Math.abs(dx * pc.n.x + dz * pc.n.z) < 0.1) {
        // le long du mur
        const lo = o.s0 - 0.1, hi = o.s1 + 0.1
        if (Math.max(sA, sB) <= o.s0 || Math.min(sA, sB) >= o.s1) continue
        const ta = (lo - sA) / (sB - sA), tb = (hi - sA) / (sB - sA)
        t0 = Math.min(ta, tb); t1 = Math.max(ta, tb)
      } else {
        // à travers le mur
        if ((dA - mid) * (dB - mid) > 0) continue
        const t = (mid - dA) / (dB - dA)
        const sx = sA + (sB - sA) * t
        if (sx <= o.s0 || sx >= o.s1) continue
        t0 = t - 0.2 / len; t1 = t + 0.2 / len
      }
      cuts.push({ t0: Math.max(0, t0), t1: Math.min(1, t1), y: detourY(layer, o, ceilAt((A.x + B.x) / 2, (A.z + B.z) / 2), under) })
    }
    if (!cuts.length) return [A, B]
    cuts.sort((a, b) => a.t0 - b.t0)
    const pts = [A]
    const P = (t: number, y: number) => V(A.x + (B.x - A.x) * t, y, A.z + (B.z - A.z) * t)
    // une évacuation est en pente : on la quitte et on la reprend à sa hauteur du moment
    const lvl = (t: number) => A.y + (B.y - A.y) * t
    for (const c of cuts) pts.push(P(c.t0, lvl(c.t0)), P(c.t0, c.y), P(c.t1, c.y), P(c.t1, lvl(c.t1)))
    pts.push(B)
    return pts
  }
  /** Montée ou descente dans un mur : si une ouverture est sur le passage, on la longe sur le côté. */
  const routeV = (A: THREE.Vector3, yTo: number): THREE.Vector3[] => {
    const lo = Math.min(A.y, yTo), hi = Math.max(A.y, yTo)
    for (const o of ops) {
      const pc = o.pc
      const sA = (A.x - pc.a.x) * pc.u.x + (A.z - pc.a.z) * pc.u.z, dA = (A.x - pc.a.x) * pc.n.x + (A.z - pc.a.z) * pc.n.z
      if (dA < pc.off0 - 0.06 || dA > pc.off1 + 0.06 || sA <= o.s0 - 0.03 || sA >= o.s1 + 0.03 || hi <= o.y0 || lo >= o.y1) continue
      const sE = sA - o.s0 < o.s1 - sA ? o.s0 - 0.1 : o.s1 + 0.1
      const E = (y: number) => V(A.x + pc.u.x * (sE - sA), y, A.z + pc.u.z * (sE - sA))
      return [A, E(A.y), E(yTo), V(A.x, yTo, A.z)]
    }
    return [A, V(A.x, yTo, A.z)]
  }
  /** Mur le long duquel file un tronçon (les deux points dans son épaisseur, direction parallèle). */
  const lineFor = (A: { x: number; z: number }, B: { x: number; z: number }) => {
    const len = Math.hypot(B.x - A.x, B.z - A.z)
    if (len < 0.05) return null
    let best: (typeof pieces)[number] | null = null, bd = Infinity
    for (const pc of pieces) {
      if (Math.abs(((B.x - A.x) * pc.n.x + (B.z - A.z) * pc.n.z) / len) > 0.1) continue
      const mid = (pc.off0 + pc.off1) / 2
      const d = (P: { x: number; z: number }) => (P.x - pc.a.x) * pc.n.x + (P.z - pc.a.z) * pc.n.z
      const sv = (P: { x: number; z: number }) => (P.x - pc.a.x) * pc.u.x + (P.z - pc.a.z) * pc.u.z
      const dA = d(A), dB = d(B)
      if (dA < pc.off0 - 0.25 || dA > pc.off1 + 0.25 || dB < pc.off0 - 0.25 || dB > pc.off1 + 0.25) continue
      const lo = Math.min(sv(A), sv(B)), hi = Math.max(sv(A), sv(B))
      if (hi < pc.s0 - 0.3 || lo > pc.s1 + 0.3) continue
      const e = Math.abs(dA - mid) + Math.abs(dB - mid)
      if (e < bd) { bd = e; best = pc }
    }
    return best
  }
  const onLine = (pc: (typeof pieces)[number], P: { x: number; z: number }) => {
    const sAlong = (P.x - pc.a.x) * pc.u.x + (P.z - pc.a.z) * pc.u.z, mid = (pc.off0 + pc.off1) / 2 + cn(pc) * lane
    return { x: pc.a.x + pc.u.x * sAlong + pc.n.x * mid, z: pc.a.z + pc.u.z * sAlong + pc.n.z * mid }
  }
  const groups: Record<LayerKind, THREE.Group> = { elec: new THREE.Group(), plumb: new THREE.Group() }
  groups.elec.name = 'elec'
  groups.plumb.name = 'plumb'
  const mats = new Map<string, THREE.Material>()
  const mat = (c: string) => {
    let m = mats.get(c)
    if (!m) { m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.25, roughness: 0.5 }); mats.set(c, m) }
    return m
  }
  const up = new THREE.Vector3(0, 1, 0)
  const segs3: NetSeg[] = []
  /** place de chaque sommet de tracé, pour ses poignées */
  const nodes = new Map<string, THREE.Vector3[]>()
  let tag = { type: '', net: '' }
  const tube = (g: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => {
    const len = a.distanceTo(b)
    if (len < 1e-3) return
    const cut = clip(tag.net)?.clip(a, b)
    if (cut && !(cut.length === 1 && cut[0][0] === 0 && cut[0][1] === 1)) {
      // le tuyau s'arrête à la limite des pièces visibles
      for (const [t0, t1] of cut) pipe(g, a.clone().lerp(b, t0), a.clone().lerp(b, t1), r, m)
      return
    }
    pipe(g, a, b, r, m)
  }
  const pipe = (g: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => {
    const len = a.distanceTo(b)
    segs3.push({ a: a.clone(), b: b.clone(), r, ...tag })
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), m)
    c.position.copy(a).add(b).multiplyScalar(0.5)
    c.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize())
    if (tag.net !== 'stack') c.userData.netId = tag.net
    g.add(c)
  }
  const joint = (g: THREE.Group, v: THREE.Vector3, r: number, m: THREE.Material) => {
    if (clip(tag.net)?.inWall(v.x, v.z, v.y) === false) return
    const s = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), m)
    s.position.copy(v)
    if (tag.net !== 'stack') s.userData.netId = tag.net
    g.add(s)
  }
  const line = (g: THREE.Group, pts: THREE.Vector3[], r: number, m: THREE.Material) => {
    pts.forEach((q, i) => { if (i) { tube(g, pts[i - 1], q, r, m); joint(g, q, r, m) } })
  }
  const runs = drainRuns(p)
  const hubs = new Map<string, ManifoldPlan>()
  for (const e of p.equipments ?? []) if (isManifold(e)) hubs.set(e.id, manifoldPlan(p, e))
  for (const e of p.equipments ?? []) {
    const def = eqDef(e.type)
    const grp = groups[e.layer === 'plumb' ? 'plumb' : 'elec']
    const src = SOURCE_SHAPES[e.type]
    const first = grp.children.length
    if (hubs.has(e.id)) manifoldObject(grp, hubs.get(e.id)!, wallSpot(p, e))
    else if (isFloorOut(e)) floorOutObject(grp, e)
    else if (isWallOut(e)) wallOutObject(grp, p, e, ceilAt(e.x, e.z))
    else if (src) {
      // départ ou sortie de réseau : objet reconnaissable, posé contre son mur
      let ang = 0, bd = Infinity, push = { x: 0, z: 0 }
      for (const pc of pieces) {
        const dx = e.x - pc.a.x, dz = e.z - pc.a.z, sA = dx * pc.u.x + dz * pc.u.z
        const dn = dx * pc.n.x + dz * pc.n.z, mid = (pc.off0 + pc.off1) / 2
        const d = Math.abs(dn - mid)
        if (sA > pc.s0 - 0.1 && sA < pc.s1 + 0.1 && d < bd) {
          bd = d; ang = -Math.atan2(pc.u.z, pc.u.x)
          // l'objet sort du mur du côté où l'équipement a été posé
          const side = dn >= mid ? 1 : -1, face = side > 0 ? pc.off1 : pc.off0
          const k = face + side * src.d / 2 - dn
          push = { x: pc.n.x * k, z: pc.n.z * k }
        }
      }
      const geo = src.round ? new THREE.CylinderGeometry(src.w / 2, src.w / 2, src.h, 24) : new THREE.BoxGeometry(src.w, src.h, src.d)
      const box = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: src.color, roughness: 0.5 }))
      box.position.set(e.x + (bd < 0.4 ? push.x : 0), Math.max(src.h / 2, e.h + src.dy), e.z + (bd < 0.4 ? push.z : 0))
      if (e.h < 0) box.position.y = e.h
      box.rotation.y = ang
      box.castShadow = true
      grp.add(box)
      const band = new THREE.Mesh(src.round ? new THREE.CylinderGeometry(src.w / 2 + 0.005, src.w / 2 + 0.005, 0.05, 24) : new THREE.BoxGeometry(src.w + 0.01, 0.05, src.d + 0.01), new THREE.MeshStandardMaterial({ color: def?.color ?? '#000' }))
      band.position.copy(box.position).add(new THREE.Vector3(0, src.h / 2 - 0.06, 0))
      band.rotation.y = ang
      grp.add(band)
      if (src.front) {
        // face avant : porte du tableau avec deux rangées de disjoncteurs
        const fr = new THREE.Group()
        fr.position.copy(box.position)
        fr.rotation.y = ang
        const nz = push.x * Math.sin(ang) + push.z * Math.cos(ang) >= 0 ? 1 : -1
        const plate = new THREE.Mesh(new THREE.BoxGeometry(src.w - 0.06, src.h - 0.14, 0.01), new THREE.MeshStandardMaterial({ color: src.front }))
        plate.position.set(0, -0.03, nz * (src.d / 2 + 0.004))
        fr.add(plate)
        for (const ry of [0.1, -0.12]) for (let i = 0; i < 7; i++) {
          const br = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.09, 0.02), new THREE.MeshStandardMaterial({ color: i === 0 ? '#e65100' : '#fafafa' }))
          br.position.set(-0.13 + i * 0.043, ry, nz * (src.d / 2 + 0.012))
          fr.add(br)
        }
        grp.add(fr)
      }
      const tagS = sourceTag(src.label, def?.color ?? '#333')
      tagS.position.copy(box.position).add(new THREE.Vector3(0, (e.h < 0 ? 0.35 : src.h / 2 + 0.22), 0))
      grp.add(tagS)
    } else {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06), new THREE.MeshStandardMaterial({ color: def?.color ?? '#000' }))
      m.position.set(e.x, e.h, e.z)
      grp.add(m)
    }
    if (e.type === 'stack') {
      lane = LANES.stack
      tag = { type: 'drain', net: 'stack' }
      const q = snap(e.x, e.z)
      // la chute descend au moins jusqu'au tuyau le plus bas qui s'y raccorde
      let low = 0
      for (const n of p.networks ?? []) n.points.forEach((pt, i) => { if (pt.eq === e.id && runs.has(n.id)) low = Math.min(low, runs.get(n.id)!.y[i]) })
      tube(groups.plumb, new THREE.Vector3(q.x, low, q.z), new THREE.Vector3(q.x, ceilAt(e.x, e.z), q.z), 0.05, mat(netDef('drain')?.color ?? '#8e24aa'))
    }
    for (const o of grp.children.slice(first)) { o.userData.ofEq = e.id; if (!o.userData.deco) o.userData.eqId = e.id }
  }
  // hauteur de chaque tube d'alimentation : l'arrivée d'une nourrice file à sa hauteur, ses départs se superposent
  const tubeY = new Map<string, { y?: number; level: number }>()
  for (const h of hubs.values()) {
    for (const id of h.feeds.keys()) tubeY.set(id, { y: h.e.h, level: 0 })
    for (const [id, s] of h.slots) tubeY.set(id, { level: s.level })
  }
  const supply = (p.networks ?? []).filter((n) => n.type === 'cold' || n.type === 'hot')
  for (let go = tubeY.size > 0; go;) {
    go = false
    for (const n of supply) if (!tubeY.has(n.id)) {
      const main = supply.find((o) => o.type === n.type && tubeY.has(o.id) && [n.points[0], n.points[n.points.length - 1]].some((q) => q && o.points.slice(1).some((b, j) => distToSeg(q, o.points[j], b) < 0.12)))
      if (main) { tubeY.set(n.id, tubeY.get(main.id)!); go = true }
    }
  }
  const coldTop = Math.max(0, ...supply.filter((n) => n.type === 'cold').map((n) => tubeY.get(n.id)?.level ?? 0)) * TUBE_STEP
  let k = 0
  for (const n of p.networks ?? []) {
    const def = netDef(n.type)
    lane = LANES[n.type] ?? 0
    tag = { type: n.type, net: n.id }
    const g = groups[n.layer === 'plumb' ? 'plumb' : 'elec']
    const m = mat(def?.color ?? '#000')
    const r = n.type === 'drain' ? 0.04 : n.layer === 'plumb' ? 0.02 : 0.016
    const lift = n.layer === 'elec' ? (k++ % 6) * 0.035 : 0
    const ty = tubeY.get(n.id), lv = (ty?.level ?? 0) * TUBE_STEP
    const base = n.h ?? ty?.y ?? (n.type === 'hot' ? Math.max(0.32, coldTop ? 0.28 + coldTop : 0) + lv : n.type === 'cold' ? 0.22 + lv : 0)
    const run = runs.get(n.id)
    // bouts accrochés à une nourrice : chaque tube part de son propre départ
    const hubAt = (q: { x: number; z: number; eq?: string }) => [...hubs.values()].find((h) => (h.feeds.has(n.id) || h.slots.has(n.id)) && (q.eq ? q.eq === h.e.id : Math.hypot(h.e.x - q.x, h.e.z - q.z) < 0.12))
    const offOf = (h: ManifoldPlan) => (h.feeds.has(n.id) ? h.feeds.get(n.id)! * (h.width / 2 + 0.05) : h.slots.get(n.id)!.off)
    let path: { x: number; z: number; eq?: string; src: number }[] = n.points.map((q, src) => ({ ...q, src }))
    if (hubs.size) {
      const shift = (list: typeof path) => {
        const h = list[0] && hubAt(list[0])
        if (!h) return list
        const o = offOf(h), mv = (q: { x: number; z: number }) => ({ x: q.x + h.u.x * o, z: q.z + h.u.z * o }), nx = list[1]
        const out = [{ ...mv(list[0]), eq: h.e.id, src: list[0].src }, ...list.slice(1)]
        // départ perpendiculaire au mur : le tube file droit, puis rejoint l'axe du tracé
        if (nx && Math.abs((nx.x - list[0].x) * h.u.x + (nx.z - list[0].z) * h.u.z) < 0.5 * Math.hypot(nx.x - list[0].x, nx.z - list[0].z)) out.splice(1, 0, { ...mv(nx), src: -1 })
        return out
      }
      path = shift([...shift([...path])].reverse()).reverse()
    }
    const pts = path.map((q, qi) => {
      const s = snap(q.x, q.z)
      const ceil = ceilAt(q.x, q.z)
      const y = run ? run.y[qi] : n.layer === 'plumb' ? base : n.h != null ? Math.min(n.h, ceil - 0.04) : s.wall ? Math.min(2.3, ceil - 0.2) - lift : ceil - 0.04 - lift / 2
      const eq = (p.equipments ?? []).find((e) => (q.eq ? e.id === q.eq : e.layer === n.layer && Math.hypot(e.x - q.x, e.z - q.z) < 0.12))
      return { q, s, y, wall: s.wall, eq }
    })
    const layer: LayerKind = n.layer === 'plumb' ? 'plumb' : 'elec'
    const under = n.type === 'drain' ? -0.1 : n.type === 'hot' ? -0.26 - coldTop : -0.19 - lv
    // chaque tronçon qui longe un mur est ramené sur l'axe de ce mur (aux angles, un raccord relie les deux murs)
    const segs = pts.slice(1).map((pb, i) => {
      const pa = pts[i]
      const pc = lineFor(pa.q, pb.q)
      const A = pc ? onLine(pc, pa.q) : pa.s, B = pc ? onLine(pc, pb.q) : pb.s
      return { a: V(A.x, pa.y, A.z), b: V(B.x, pb.y, B.z), wa: pa.wall, wb: pb.wall }
    })
    // un piquage (début ou fin de réseau posé sur un autre réseau du même type) est raccordé à la conduite principale
    if (layer === 'plumb') for (const i of [0, pts.length - 1]) {
      const pt = pts[i], end = i === 0 ? segs[0]?.a : segs[segs.length - 1]?.b
      if (!end) continue
      for (const o of p.networks ?? []) {
        if (o === n || o.type !== n.type) continue
        const hit = o.points.slice(1).findIndex((b2, j) => distToSeg(pt.q, o.points[j], b2) < 0.12)
        if (hit < 0) continue
        const pc = lineFor(o.points[hit], o.points[hit + 1])
        const M = pc ? onLine(pc, pt.q) : snap(pt.q.x, pt.q.z)
        const from = V(M.x, pt.y, M.z)
        if (from.distanceTo(end) > 1e-3) { line(g, i === 0 ? routeH(from, end, layer, r, under) : routeH(end, from, layer, r, under), r, m); joint(g, from, r, m) }
        break
      }
    }
    const spots: THREE.Vector3[] = []
    nodes.set(n.id, spots)
    pts.forEach((pt, i) => {
      const at0 = segs[i]?.a ?? segs[i - 1]?.b ?? V(pt.s.x, pt.y, pt.s.z)
      if (pt.q.src >= 0) spots[pt.q.src] = at0.clone()
      joint(g, at0, r, m)
      const hub = pt.eq && (i === 0 || i === pts.length - 1) ? hubAt({ ...pt.q, eq: pt.eq.id }) : undefined
      if (hub) {
        // du mur à la barre : par le bout pour l'arrivée, par-dessous pour un départ
        const feed = hub.feeds.has(n.id), o = offOf(hub), end = hubAxis(hub, wallSpot(p, hub.e)), y = feed ? hub.e.h : hub.e.h - 0.12
        const X = V(end.x + hub.u.x * o, y, end.z + hub.u.z * o)
        const up = Math.abs(at0.y - y) > 1e-3 ? routeV(at0, y) : [at0]
        line(g, [...up, X, feed ? V(end.x + hub.u.x * Math.sign(o) * hub.width / 2, y, end.z + hub.u.z * Math.sign(o) * hub.width / 2) : V(X.x, hub.e.h - 0.05, X.z)], r * 0.7, m)
      } else if (pt.eq && pt.eq.type !== 'stack' && !isWallOut(pt.eq)) line(g, routeV(at0, pt.eq.h), r, m)
      const prev = segs[i - 1]?.b
      if (prev && segs[i] && prev.distanceTo(segs[i].a) > 1e-3) line(g, routeH(prev, segs[i].a, layer, r, under), r, m)
    })
    for (const { a: A, b: B, wa, wb } of segs) {
      if (run || Math.abs(A.y - B.y) < 1e-3) { line(g, routeH(A, B, layer, r, under), r, m); continue }
      // changement de hauteur : on monte ou descend dans le mur, puis on file à l'horizontale
      if (wa || !wb) {
        const up = routeV(A, B.y)
        line(g, up, r, m)
        line(g, routeH(up[up.length - 1], B, layer, r, under), r, m)
      } else {
        const h = routeH(A, V(B.x, A.y, B.z), layer, r, under)
        line(g, h, r, m)
        line(g, routeV(h[h.length - 1], B.y), r, m)
      }
    }
  }
  groups.plumb.userData.segs = segs3.filter((x) => x.type === 'cold' || x.type === 'hot' || x.type === 'drain')
  groups.elec.userData.segs = segs3.filter((x) => !groups.plumb.userData.segs.includes(x))
  groups.plumb.userData.nodes = groups.elec.userData.nodes = nodes
  return [groups.elec, groups.plumb]
}

/** Formes 3D des départs et sorties de réseaux (dimensions courantes). */
const SOURCE_SHAPES: Record<string, { w: number; h: number; d: number; dy: number; color: string; label: string; round?: boolean; front?: string }> = {
  panel: { w: 0.45, h: 0.6, d: 0.12, dy: 0, color: '#eceff1', label: 'Tableau électrique', front: '#455a64' },
  water_in: { w: 0.3, h: 0.25, d: 0.15, dy: 0, color: '#e3f2fd', label: "Arrivée d'eau" },
  water_heater: { w: 0.5, h: 1.2, d: 0.5, dy: 0, color: '#fafafa', label: 'Ballon ECS', round: true },
}

/** Axe de la barre d'une nourrice : devant la face du mur, côté pièce. */
function hubAxis(h: ManifoldPlan, w: ReturnType<typeof wallSpot>) {
  const k = w ? (w.face - w.dn) * w.side + 0.055 : 0
  return { x: h.e.x + h.n.x * k, z: h.e.z + h.n.z * k }
}

const std = (color: string, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })

/** Nourrice : barre en laiton, un robinet par départ, bouchon sur les départs libres. */
function manifoldObject(grp: THREE.Group, h: ManifoldPlan, w: ReturnType<typeof wallSpot>) {
  const c = hubAxis(h, w), y = h.e.h, col = eqDef(h.e.type)?.color ?? '#000', ang = -Math.atan2(h.u.z, h.u.x)
  const brass = std('#c8a24a', 0.35, 0.4), handle = std(col), cap = std('#90a4ae')
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, s: number, up: number, out = 0, along = false) => {
    const o = new THREE.Mesh(geo, m)
    o.position.set(c.x + h.u.x * s + h.n.x * out, y + up, c.z + h.u.z * s + h.n.z * out)
    o.rotation.y = ang
    if (along) o.rotateZ(Math.PI / 2)
    grp.add(o)
    return o
  }
  put(new THREE.BoxGeometry(h.width + 0.05, 0.2, 0.012), std('#eceff1'), 0, -0.02, -0.049).castShadow = true
  put(new THREE.CylinderGeometry(0.02, 0.02, h.width, 16), brass, 0, 0, 0, true).castShadow = true
  if (![...h.feeds.values()].some((v) => v > 0)) put(new THREE.CylinderGeometry(0.024, 0.024, 0.015, 16), cap, h.width / 2, 0, 0, true)
  if (![...h.feeds.values()].some((v) => v < 0)) put(new THREE.CylinderGeometry(0.024, 0.024, 0.015, 16), cap, -h.width / 2, 0, 0, true)
  const used = new Set([...h.slots.values()].map((s) => Math.round(s.off * 1000)))
  for (let i = 0; i < h.outs; i++) {
    const s = (i - (h.outs - 1) / 2) * OUT_STEP
    put(new THREE.CylinderGeometry(0.012, 0.012, 0.045, 12), brass, s, -0.035)
    put(new THREE.BoxGeometry(0.03, 0.012, 0.014), handle, s, -0.036, 0.018)
    if (!used.has(Math.round(s * 1000))) put(new THREE.CylinderGeometry(0.015, 0.015, 0.014, 12), cap, s, -0.062)
  }
  const t = sourceTag(`Nourrice ${h.e.type === 'manifold_hot' ? 'chaude' : 'froide'} · ${h.slots.size}/${h.outs}`, col)
  t.position.set(c.x, y + 0.25, c.z)
  grp.add(t)
}

/** Sortie au sol : platine au ras du sol et tuyau qui descend dans la dalle. */
function floorOutObject(grp: THREE.Group, e: Equipment) {
  const col = eqDef(e.type)?.color ?? '#000', put = (r: number, y0: number, y1: number, m: THREE.Material) => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, y1 - y0, 24), m)
    o.position.set(e.x, (y0 + y1) / 2, e.z)
    grp.add(o)
  }
  put(0.1, 0.002, 0.016, std('#eceff1'))
  put(0.055, Math.min(-0.1, e.h - 0.03), 0.05, std(col))
  const t = sourceTag('Évacuation au sol', col)
  t.position.set(e.x, 0.32, e.z)
  grp.add(t)
}

/** Sortie murale : platine côté pièce, tuyau dans l'épaisseur du mur et, en façade, colonne de descente dehors. */
function wallOutObject(grp: THREE.Group, p: Project, e: Equipment, top: number) {
  const w = wallSpot(p, e), col = eqDef(e.type)?.color ?? '#000', R = 0.05
  const d = w ? { x: -w.pc.n.x * w.side, z: -w.pc.n.z * w.side } : { x: 0, z: 1 }, dir = new THREE.Vector3(d.x, 0, d.z)
  const face = w ? (w.face - w.dn) * -w.side : 0, back = w ? (w.back - w.dn) * -w.side : 0.1
  const P = (k: number, y = e.h) => new THREE.Vector3(e.x + d.x * k, y, e.z + d.z * k)
  const m = std(col), up = new THREE.Vector3(0, 1, 0)
  const pipe = (a: THREE.Vector3, b: THREE.Vector3, r: number, mt: THREE.Material) => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 20), mt)
    o.position.copy(a).add(b).multiplyScalar(0.5)
    o.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize())
    o.castShadow = true
    grp.add(o)
    return o
  }
  const column = hasColumn(p, e), reach = back + (column ? 0.11 : 0.06)
  pipe(P(face - 0.012), P(face), 0.085, std('#eceff1'))
  pipe(P(face - 0.03), P(reach), R, m)
  if (!column) {
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.14, 20), m)
    tip.position.copy(P(reach + 0.07))
    tip.quaternion.setFromUnitVectors(up, dir)
    grp.add(tip)
  } else {
    const grey = std('#b0a4b8', 0.6)
    for (const o of [pipe(P(reach, -0.34), P(reach, top), R + 0.005, grey), pipe(P(reach, e.h - 0.09), P(reach, e.h + 0.09), R + 0.014, m)]) o.userData.deco = true
    for (const y of [0.9, top - 0.3]) if (y > e.h + 0.2) {
      const c = pipe(P(back), P(reach), 0.012, grey)
      c.position.y = y
      c.userData.deco = true
    }
  }
  const t = sourceTag(column ? 'Évacuation en façade' : 'Évacuation murale', col)
  t.position.copy(P(face, e.h + 0.3))
  grp.add(t)
}

/** Pastilles d'alerte sur les murs dont la fiche signale un problème (fissure, humidité…). */
function issueTags(p: Project) {
  const g = new THREE.Group()
  g.name = 'issues'
  const seen = new Set<string>()
  for (const f of wallFrames(p)) {
    const info = p.wallInfo?.[f.w.id]
    if (seen.has(f.w.id) || !(info?.issues?.length || info?.state === 'bad')) continue
    seen.add(f.w.id)
    wallTwins(p, f.w.id).forEach((t) => seen.add(t))
    const list = info.issues?.length ? info.issues : ['Dégradé']
    const text = '⚠ ' + list.slice(0, 2).join(', ') + (list.length > 2 ? ` +${list.length - 2}` : '')
    const sp = sourceTag(text, '#B93A32')
    sp.position.set(f.a.x + f.u.x * f.L / 2 - f.n.x * 0.12, Math.min(1.6, f.h - 0.3), f.a.z + f.u.z * f.L / 2 - f.n.z * 0.12)
    sp.userData.onWall = f.w.id
    g.add(sp)
  }
  return g
}

/** Repères des photos épinglées (toucher pour voir la photo). */
function photoTags(p: Project) {
  const g = new THREE.Group()
  g.name = 'photos'
  for (const ph of p.photos ?? []) {
    const cap = ph.caption ? (ph.caption.length > 28 ? ph.caption.slice(0, 27) + '…' : ph.caption) : 'Photo'
    const sp = sourceTag('📷 ' + cap, '#1D8494')
    sp.position.set(ph.x, 1.7, ph.z)
    sp.userData.photoId = ph.id
    g.add(sp)
  }
  return g
}

/** Étiquette lisible au-dessus d'un départ de réseau (suit la visibilité du calque). */
function sourceTag(text: string, color: string) {
  const c = document.createElement('canvas'), k = 2
  const ctx = c.getContext('2d')!
  ctx.font = `600 ${26 * k}px Inter, system-ui, sans-serif`
  const w = Math.ceil(ctx.measureText(text).width) + 40 * k, h = 44 * k
  c.width = w; c.height = h
  ctx.font = `600 ${26 * k}px Inter, system-ui, sans-serif`
  ctx.fillStyle = 'rgba(255,255,255,0.94)'
  ctx.beginPath(); ctx.roundRect(2, 2, w - 4, h - 4, 12 * k); ctx.fill()
  ctx.lineWidth = 3 * k; ctx.strokeStyle = color; ctx.stroke()
  ctx.fillStyle = '#1d3b3f'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'
  ctx.fillText(text, w / 2, h / 2 + k)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }))
  sp.renderOrder = 30
  sp.userData.srcTag = true
  const sh = 0.03
  sp.scale.set(sh * w / h, sh, 1)
  return sp
}

/** Voie de chaque réseau dans l'épaisseur du mur (m, depuis l'axe) : jamais deux réseaux d'eau au même endroit. */
const LANES: Record<string, number> = { drain: -0.08, stack: -0.1, cold: 0, hot: 0.055 }

export interface NetSeg { a: THREE.Vector3; b: THREE.Vector3; r: number; type: string; net: string }

function segDist(p1: THREE.Vector3, q1: THREE.Vector3, p2: THREE.Vector3, q2: THREE.Vector3) {
  const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2)
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r)
  let s = 0, t = 0
  if (a < 1e-9 && e < 1e-9) return p1.distanceTo(p2)
  if (a < 1e-9) t = Math.min(1, Math.max(0, f / e))
  else {
    const c = d1.dot(r)
    if (e < 1e-9) s = Math.min(1, Math.max(0, -c / a))
    else {
      const b = d1.dot(d2), den = a * e - b * b
      s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0
      t = (b * s + f) / e
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)) } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)) }
    }
  }
  return p1.clone().addScaledVector(d1, s).distanceTo(p2.clone().addScaledVector(d2, t))
}

/** Contrôle automatique : tuyaux de réseaux différents qui se touchent ou se traversent. */
export function networkClashes(p: Project, withElec = false): { a: string; b: string; at: THREE.Vector3 }[] {
  const [elec, plumb] = buildNetworks(p)
  const pl = plumb.userData.segs as NetSeg[]
  const all = withElec ? [...pl, ...(elec.userData.segs as NetSeg[])] : pl
  const out: { a: string; b: string; at: THREE.Vector3 }[] = []
  for (let i = 0; i < pl.length; i++) for (let j = withElec ? 0 : i + 1; j < all.length; j++) {
    const s = pl[i], t = all[j]
    if (s === t || s.type === t.type) continue
    if (segDist(s.a, s.b, t.a, t.b) < s.r + t.r - 0.002) out.push({ a: s.type, b: t.type, at: s.a.clone().add(s.b).multiplyScalar(0.5) })
  }
  return out
}

function distToSeg(q: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }) {
  const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz
  const t = L2 > 1e-9 ? Math.min(1, Math.max(0, ((q.x - a.x) * dx + (q.z - a.z) * dz) / L2)) : 0
  return Math.hypot(q.x - a.x - dx * t, q.z - a.z - dz * t)
}

const fm = (v: number) => v.toFixed(2).replace('.', ',')

/** UV des faces latérales d'une boîte en mètres (textures à l'échelle). */
function worldUv(geo: THREE.BoxGeometry, w: number, h: number) {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 16; i < 24; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h)
  uv.needsUpdate = true
}

function floorColor(name: string) {
  if (/bain|eau|douche|wc|toilette/i.test(name)) return '#dbeafe'
  if (/cuisine/i.test(name)) return '#fde68a'
  if (/entr|couloir|dégagement|degagement/i.test(name)) return '#e7e5e4'
  return '#efcfa6'
}

/** Libère la mémoire graphique d'une scène remplacée (les matériaux partagés sont gardés). */
function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    if ((o as THREE.Sprite).isSprite) { const m = (o as THREE.Sprite).material; m.map?.dispose(); m.dispose() }
    else (o as THREE.Mesh).geometry?.dispose()
  })
}

function inFurniture(o: THREE.Object3D | null, id: string) {
  while (o) { if (o.userData.furnId === id) return true; o = o.parent }
  return false
}

/** walls : ne construire que ces murs et leurs ouvertures (mise à jour rapide pendant un geste). */
export function buildScene(p: Project, opts: { tech: boolean; after?: boolean; walls?: Set<string> | null; clip?: NetClip; vis?: RoomVis | null; /** vantaux des portes-fenêtres ouverts (visite) */ open?: boolean } = { tech: true }) {
  const group = new THREE.Group()
  const after = !!opts.after
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf7f7f4, roughness: 0.92, side: THREE.DoubleSide })
  const capMat = new THREE.MeshStandardMaterial({ color: 0x2b3836, roughness: 0.9 })
  const mats = [wallMat, wallMat, capMat, wallMat, wallMat, wallMat]
  const doorMat = new THREE.MeshStandardMaterial({ color: 0xc9a27e, roughness: 0.6 })
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 })
  const postMat = new THREE.MeshStandardMaterial({ color: 0x8f6340, roughness: 0.85 })
  const newDoorMat = new THREE.MeshStandardMaterial({ color: 0xf4f3ef, roughness: 0.35 })
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x9cc9d0, transparent: true, opacity: 0.35, roughness: 0.05 })
  const handleMat = new THREE.MeshStandardMaterial({ color: 0x8b9290, roughness: 0.35, metalness: 0.4 })
  const panelMat = new THREE.MeshStandardMaterial({ color: 0xe9eae7, roughness: 0.6 })
  const sillMat = new THREE.MeshStandardMaterial({ color: 0xe7e5e4, roughness: 0.6 })
  const wallMeshes: THREE.Mesh[] = []

  const nicheMat = new THREE.MeshStandardMaterial({ color: 0xe7e0d4, roughness: 0.95 })
  const nicheMats = [nicheMat, nicheMat, nicheMat, nicheMat, nicheMat, nicheMat]
  const cutsOf = new Map<WallPiece, NicheCut[]>()

  // ---- Après travaux : couleur de peinture et faïence de chaque côté des murs ----
  const polys = p.rooms.map((r) => roomPoly(r))
  const roomAt = (x: number, z: number) => polys.findIndex((pl) => !!pl && pointInPoly({ x, z }, pl))
  const sideRooms = new Map<WallPiece, [number, number]>()
  const sidesOf = (pc: WallPiece): [number, number] => {
    let sr = sideRooms.get(pc)
    if (!sr) {
      const mid = at(pc, (pc.s0 + pc.s1) / 2, pc.off1 + 0.12)
      sr = [pc.roomIdx, roomAt(mid.x, mid.z)]
      sideRooms.set(pc, sr)
    }
    return sr
  }
  const paintMats = new Map<string, THREE.Material>()
  const paintMat = (color: string) => {
    let m = paintMats.get(color)
    if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: 0.9 }); m.userData.xrayOp = XRAY_FINISH; paintMats.set(color, m) }
    return m
  }
  const tileMat = new THREE.MeshStandardMaterial({ map: finishTexture('tile.wall'), roughness: 0.35 })
  tileMat.userData.xrayOp = XRAY_FINISH
  const tileH = (ri: number, h: number) => {
    if (ri < 0) return 0
    const t = worksOf(p, p.rooms[ri]).tiling
    return t === 'full' ? h : t === 'half' ? TILE_H : 0
  }
  const faceMat = (ri: number, tiled: boolean): THREE.Material => {
    if (ri < 0) return wallMat
    if (tiled) return tileMat
    const w = worksOf(p, p.rooms[ri])
    return w.paintWalls ? paintMat(wallColorOf(p.rooms[ri], w)) : wallMat
  }
  const boxOn = (pc: WallPiece, s0: number, s1: number, y0: number, y1: number, m: THREE.Material | THREE.Material[], off0 = pc.off0, off1 = pc.off1, isWall = false, cuts?: NicheCut[]): THREE.Mesh | null => {
    if (s1 - s0 < 0.002 || y1 - y0 < 0.002 || off1 - off0 < 0.002) return null
    if (isWall) {
      if (!cutsOf.has(pc)) cutsOf.set(pc, nichesOnPiece(p, pc))
      const list = (cuts ?? cutsOf.get(pc)!).filter((c) => c.s1 > s0 + 0.002 && c.s0 < s1 - 0.002 && c.y1 > y0 + 0.002 && c.y0 < y1 - 0.002)
      if (list.length) {
        const c = list[0], rest = list.slice(1)
        const a = Math.max(s0, c.s0), b = Math.min(s1, c.s1), ya = Math.max(y0, c.y0), yb = Math.min(y1, c.y1)
        boxOn(pc, s0, a, y0, y1, m, off0, off1, true, rest)
        boxOn(pc, b, s1, y0, y1, m, off0, off1, true, rest)
        boxOn(pc, a, b, y0, ya, m, off0, off1, true, rest)
        boxOn(pc, a, b, yb, y1, m, off0, off1, true, rest)
        // fond de la niche : mur aminci
        const back = c.side === 0 ? boxOn(pc, a, b, ya, yb, nicheMats, off0 + c.d, off1, true, rest) : boxOn(pc, a, b, ya, yb, nicheMats, off0, off1 - c.d, true, rest)
        if (back) back.userData.nicheId = c.id
        return null
      }
    }
    if (after && isWall && m === mats) {
      const [rin, rout] = sidesOf(pc)
      const tIn = tileH(rin, pc.h), tOut = tileH(rout, pc.h)
      for (const th of [tIn, tOut]) if (th > y0 + 0.005 && th < y1 - 0.005) {
        boxOn(pc, s0, s1, y0, th, m, off0, off1, true, [])
        boxOn(pc, s0, s1, th, y1, m, off0, off1, true, [])
        return null
      }
      const inner = faceMat(rin, tIn >= y1 - 0.005), outer = faceMat(rout, tOut >= y1 - 0.005)
      // face locale +z orientée comme (-u.z, u.x) ; n pointe vers l'extérieur de la pièce
      const plusZOut = -pc.u.z * pc.n.x + pc.u.x * pc.n.z > 0
      m = [wallMat, wallMat, capMat, wallMat, plusZOut ? outer : inner, plusZOut ? inner : outer]
    }
    // appui de fenêtre, bas de niche, muret : couleur du mur, pas celle d'un mur coupé
    if (isWall && Array.isArray(m) && y1 < (opts.vis?.top(pc) ?? pc.h) - 0.01) m = m.map((x) => (x === capMat ? wallMat : x))
    const geo = new THREE.BoxGeometry(s1 - s0, y1 - y0, off1 - off0)
    if (after) worldUv(geo, s1 - s0, y1 - y0)
    const mesh = new THREE.Mesh(geo, m)
    const c = at(pc, (s0 + s1) / 2, (off0 + off1) / 2)
    mesh.position.set(c.x, (y0 + y1) / 2, c.z)
    mesh.rotation.y = Math.atan2(-pc.u.z, pc.u.x)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    mesh.userData.wallId = pc.wallId
    mesh.userData.piece = pieceKey(pc)
    if (curOp && !isWall) mesh.userData.opId = curOp
    if (isWall) wallMeshes.push(mesh)
    return mesh
  }
  let curOp: string | null = null

  for (const pc of wallPieces(p)) {
    if (opts.walls && !opts.walls.has(pc.wallId)) continue
    const H = opts.vis?.top(pc) ?? pc.h
    for (const sg of pc.segs) {
      curOp = null
      if (sg.kind === 'wall') { boxOn(pc, sg.s0, sg.s1, 0, H, mats, pc.off0, pc.off1, true); continue }
      const op = sg.op!
      curOp = op.id
      const y0 = Math.max(0, op.y0), y1 = Math.min(H, op.y1)
      boxOn(pc, sg.s0, sg.s1, y1, H, mats, pc.off0, pc.off1, true)
      const fr = frameIn(p, op, pc), mid = fr.mid
      if (sg.kind === 'window') {
        boxOn(pc, sg.s0, sg.s1, 0, y0, mats, pc.off0, pc.off1, true)
        boxOn(pc, sg.s0, sg.s1, y0 + 0.02, y1 - 0.02, glassMat, mid - 0.01, mid + 0.01)
        const f = 0.05
        boxOn(pc, sg.s0, sg.s0 + f, y0, y1, frameMat, mid - 0.035, mid + 0.035)
        boxOn(pc, sg.s1 - f, sg.s1, y0, y1, frameMat, mid - 0.035, mid + 0.035)
        boxOn(pc, sg.s0, sg.s1, y0, y0 + f, frameMat, mid - 0.035, mid + 0.035)
        boxOn(pc, sg.s0, sg.s1, y1 - f, y1, frameMat, mid - 0.035, mid + 0.035)
        boxOn(pc, (sg.s0 + sg.s1) / 2 - 0.025, (sg.s0 + sg.s1) / 2 + 0.025, y0, y1, frameMat, mid - 0.035, mid + 0.035)
        const inSide = op.inside ? pc.off0 - 0.05 : pc.off1 + 0.05
        boxOn(pc, sg.s0 - 0.03, sg.s1 + 0.03, y0 - 0.03, y0 + 0.005, sillMat, Math.min(inSide, mid), Math.max(inSide, mid))
      } else if (sg.kind === 'door' && sg.dup) {
        // battant dessiné sur l'autre face : ici, seulement le passage
      } else if (sg.kind === 'door' && frenchOf(p, op.id)) {
        const parts = frenchParts(sg.s1 - sg.s0, y1, frenchOf(p, op.id)!), hf = fr.half
        for (const q of parts.frame) boxOn(pc, sg.s0 + q.s0, sg.s0 + q.s1, q.y0, q.y1, frameMat, mid - hf, mid + hf)
        for (const q of parts.transom) boxOn(pc, sg.s0 + q.s0, sg.s0 + q.s1, q.y0, q.y1, glassMat, mid - 0.01, mid + 0.01)
        const intoInside = doorIntoInside(p, op, pc), off = hingeOff(p, op, pc, intoInside)
        // axe z local tourné vers l'extérieur de la pièce (+1) ou vers elle (-1)
        const nz = -pc.u.z * pc.n.x + pc.u.x * pc.n.z > 0 ? 1 : -1, dir = (intoInside ? -1 : 1) * nz
        const main = p.openingProps?.[op.id]?.hinge === 'end' ? 1 : 0
        parts.leaves.forEach((lf, i) => {
          const hinge = i ? lf.s1 : lf.s0, g = new THREE.Group(), H0 = at(pc, sg.s0 + hinge, off)
          const shut = Math.atan2(-pc.u.z, pc.u.x), wide = shut + (i ? 1 : -1) * dir * (Math.PI / 2)
          g.position.set(H0.x, 0, H0.z)
          g.rotation.y = opts.open ? wide : shut
          g.userData = { opId: op.id, swing: { shut, wide } }
          const add = (q: { s0: number; s1: number; y0: number; y1: number }, m: THREE.Material, t: number, z = 0) => {
            const b = new THREE.Mesh(new THREE.BoxGeometry(q.s1 - q.s0, q.y1 - q.y0, t), m)
            b.position.set((q.s0 + q.s1) / 2 - hinge, (q.y0 + q.y1) / 2, (mid - off) * nz + z)
            b.castShadow = m !== glassMat
            b.receiveShadow = true
            b.userData.opId = op.id
            g.add(b)
          }
          const T = hf * 1.6
          for (const q of lf.rails) add(q, frameMat, T)
          for (const q of lf.panels) add(q, panelMat, T * 0.45)
          for (const q of lf.bars) add(q, frameMat, T * 0.6)
          add(lf.glass, glassMat, 0.014)
          if (i === main) {
            // battement entre les deux vantaux, et béquille de chaque côté
            const m = i ? lf.s0 : lf.s1, away = i ? 1 : -1, top = Math.max(...lf.rails.map((q) => q.y1)), hx = m + away * 0.045
            add({ s0: m - 0.02, s1: m + 0.02, y0: 0.01, y1: top }, frameMat, 0.012, (dir * T) / 2)
            for (const side of [-1, 1]) {
              add({ s0: hx - 0.014, s1: hx + 0.014, y0: 0.94, y1: 1.12 }, handleMat, 0.01, side * (T / 2 + 0.005))
              add({ s0: Math.min(hx, hx + away * 0.12), s1: Math.max(hx, hx + away * 0.12), y0: 1.05, y1: 1.07 }, handleMat, 0.018, side * (T / 2 + 0.04))
              add({ s0: hx - 0.009, s1: hx + 0.009, y0: 1.051, y1: 1.069 }, handleMat, 0.04, side * (T / 2 + 0.02))
            }
          }
          group.add(g)
        })
      } else if (sg.kind === 'door') {
        const props = p.openingProps?.[op.id] ?? {}
        const intoInside = doorIntoInside(p, op, pc)
        const offSide = hingeOff(p, op, pc, intoInside)
        const dir = intoInside ? -1 : 1
        const hinge = props.hinge === 'end' ? sg.s1 : sg.s0
        const toward = props.hinge === 'end' ? -1 : 1
        const w = sg.s1 - sg.s0
        const H0 = at(pc, hinge + toward * 0.03, offSide)
        const dv = { x: pc.n.x * dir, z: pc.n.z * dir }
        const newDoor = after && [pc.roomIdx, sidesOf(pc)[1]].some((ri) => ri >= 0 && worksOf(p, p.rooms[ri]).doors)
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(w - 0.06, y1 - 0.02, 0.04), newDoor ? newDoorMat : doorMat)
        leaf.position.set(H0.x + dv.x * (w - 0.06) / 2 + pc.u.x * toward * 0.02, (y1 - 0.02) / 2 + 0.01, H0.z + dv.z * (w - 0.06) / 2 + pc.u.z * toward * 0.02)
        leaf.rotation.y = Math.atan2(-dv.z, dv.x)
        leaf.castShadow = true
        leaf.userData.opId = op.id
        group.add(leaf)
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), frameMat)
        knob.position.set(H0.x + dv.x * (w - 0.14), 1.0, H0.z + dv.z * (w - 0.14))
        knob.userData.opId = op.id
        group.add(knob)
        const [f0, f1] = fr.set ? [mid - fr.half, mid + fr.half] : [pc.off0 - 0.01, pc.off1 + 0.01]
        boxOn(pc, sg.s0, sg.s0 + 0.04, 0, y1, frameMat, f0, f1)
        boxOn(pc, sg.s1 - 0.04, sg.s1, 0, y1, frameMat, f0, f1)
        boxOn(pc, sg.s0, sg.s1, y1 - 0.04, y1, frameMat, f0, f1)
      } else {
        const cl = claustraOf(p, op.id)
        if (cl) {
          if (cl.base > 0.01) boxOn(pc, sg.s0, sg.s1, y0, y0 + cl.base, mats, pc.off0, pc.off1, true)
          const d = Math.min(0.14, Math.abs(pc.off1 - pc.off0)) / 2
          for (const ps of claustraPosts(sg.s0, sg.s1, cl.posts)) boxOn(pc, ps.s - ps.w / 2, ps.s + ps.w / 2, y0 + cl.base, y1, postMat, mid - d, mid + d)
        }
      }
    }
  }

  group.userData.wallMeshes = wallMeshes
  if (opts.walls) return group

  // null : tous les murs, avec les sols qui changent de forme
  for (const r of p.rooms) {
    const poly = roomPoly(r)
    if (!poly) continue
    const shape = new THREE.Shape(poly.map((c) => new THREE.Vector2(c[0], c[2])))
    const geo = new THREE.ShapeGeometry(shape)
    geo.rotateX(Math.PI / 2)
    const fk = after ? worksOf(p, r).floor : 'none'
    const fmat = fk && fk !== 'none'
      ? new THREE.MeshStandardMaterial({ map: finishTexture(`floor.${fk}`), side: THREE.DoubleSide, roughness: fk === 'tile' ? 0.4 : 0.6 })
      : new THREE.MeshStandardMaterial({ color: floorColor(r.name), side: THREE.DoubleSide, roughness: 0.85 })
    const mesh = new THREE.Mesh(geo, fmat)
    mesh.userData.floor = true
    mesh.userData.roomId = r.id
    mesh.position.y = 0.001
    mesh.receiveShadow = true
    group.add(mesh)
  }

  if (opts.walls === null) return group

  const furn = new THREE.Group()
  furn.name = 'furn'
  for (const f of p.furniture ?? []) furn.add(furnitureObject(f))
  group.add(furn)

  if (opts.tech) for (const g of buildNetworks(p, opts.clip)) group.add(g)
  // corniches : profil en deux gradins le long de chaque mur
  const corniceMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 })
  for (const f of wallFrames(p)) {
    const c = p.rooms[f.i].cornice ?? (after && worksOf(p, p.rooms[f.i]).cornice ? { h: 0.08, d: 0.06 } : null)
    if (!c || c.h <= 0 || c.d <= 0) continue
    const nIn = { x: -f.n.x, z: -f.n.z }
    for (const [hh, dd] of [[c.h, c.d * 0.45], [c.h * 0.45, c.d]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(f.L, hh, dd), corniceMat)
      const mid = { x: (f.a.x + f.b.x) / 2 + nIn.x * dd / 2, z: (f.a.z + f.b.z) / 2 + nIn.z * dd / 2 }
      m.position.set(mid.x, f.h - hh / 2, mid.z)
      m.rotation.y = Math.atan2(-f.u.z, f.u.x)
      m.castShadow = true
      m.userData.wallId = f.w.id
      group.add(m)
    }
  }
  return group
}

// ---------------- Avatar de la visite ----------------

function buildAvatar() {
  const g = new THREE.Group()
  const m = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 })
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g) => {
    const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o
  }
  const legs: THREE.Group[] = [], arms: THREE.Group[] = []
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(sx * 0.09, 0.5, 0); g.add(leg)
    add(new THREE.CylinderGeometry(0.065, 0.06, 0.46, 12), m('#1e3a8a'), 0, -0.23, 0, leg)
    add(new THREE.BoxGeometry(0.12, 0.07, 0.2), m('#78350f'), 0, -0.47, 0.03, leg)
    legs.push(leg)
    const arm = new THREE.Group(); arm.position.set(sx * 0.25, 1.08, 0); g.add(arm)
    add(new THREE.CylinderGeometry(0.05, 0.045, 0.42, 10), m('#f59e0b'), 0, -0.2, 0, arm)
    add(new THREE.SphereGeometry(0.055, 10, 8), m('#fcd9b6'), 0, -0.43, 0, arm)
    arms.push(arm)
  }
  add(new THREE.CapsuleGeometry(0.2, 0.36, 6, 16), m('#f59e0b'), 0, 0.86, 0) // gilet
  add(new THREE.BoxGeometry(0.3, 0.05, 0.02), m('#ffffff'), 0, 0.92, 0.2) // bande réfléchissante
  add(new THREE.SphereGeometry(0.17, 20, 16), m('#fcd9b6'), 0, 1.36, 0)
  const helmet = add(new THREE.SphereGeometry(0.185, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), m('#fbbf24'), 0, 1.4, 0)
  helmet.scale.y = 0.9
  add(new THREE.CylinderGeometry(0.21, 0.21, 0.02, 20), m('#f59e0b'), 0, 1.4, 0.03)
  for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.022, 8, 6), m('#1c1917'), sx * 0.06, 1.37, 0.155)
  const smile = add(new THREE.TorusGeometry(0.045, 0.01, 6, 12, Math.PI), m('#9f1239'), 0, 1.31, 0.158)
  smile.rotation.z = Math.PI
  return { g, legs, arms }
}

interface DimItem {
  kind: 'room' | 'wall' | 'hsp' | 'op' | 'detail'
  cls: string
  text: string
  pri: number
  rooms: string[]
  walls: string[]
  ops?: string[]
  sel: { kind: 'room' | 'wall' | 'op'; id: string }
  a: THREE.Vector3
  b: THREE.Vector3
  obj: CSS2DObject
  line?: LineSegments2
  w: number
  h: number
}

function segOverlap(g: { a: { x: number; z: number }; u: { x: number; z: number }; L: number }, _f: unknown, pt: { x: number; z: number }) {
  const s = (pt.x - g.a.x) * g.u.x + (pt.z - g.a.z) * g.u.z
  return s > -0.05 && s < g.L + 0.05
}

// ---------------- Visionneuse ----------------

export class Viewer3D {
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  labels = new CSS2DRenderer()
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(55, 1, 0.05, 300)
  controls: OrbitControls
  mode: 'orbit' | 'walk' = 'orbit'
  showDims = false
  showElec = true
  showPlumb = true
  xray = true
  private project: Project | null = null
  private content: THREE.Group | null = null
  private dims: THREE.Group | null = null
  private dimItems: DimItem[] = []
  private dimSel: { kind: 'room' | 'wall' | 'op'; id: string } | null = null
  private dimTick = 0
  onDimSelect: (label: string | null) => void = () => {}
  onWallPick: (wallId: string | null, at?: { x: number; z: number }) => void = () => {}
  /** Maquette seule : ouverture ou niche touchée (null : autre chose). */
  onOpPick: (id: string | null) => void = () => {}
  /** Équipement ou tracé touché dans la 3D seule. */
  onTechPick: (id: string) => void = () => {}
  /** Meuble touché dans la 3D seule. */
  onFurnPick: (id: string) => void = () => {}
  /** Appelé à chaque image, pour placer les poignées de modification. */
  onFrame: () => void = () => {}
  /** chaque toucher ajoute un élément au choix, ou l'en retire */
  multi = false
  onAdd: (id: string) => void = () => {}
  onPhotoPick: (id: string) => void = () => {}
  onRoomPick: (roomId: string | null) => void = () => {}
  /** sol touché, sans rien devant : la pièce entière */
  onFloorPick: (roomId: string) => void = () => {}
  private pickPhoto(cx: number, cy: number): string | null {
    const g = this.content?.getObjectByName('photos')
    if (!g || !g.visible || !g.children.length) return null
    const r = this.renderer.domElement.getBoundingClientRect()
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera)
    const h = this.ray.intersectObjects(g.children.filter((o) => o.visible), false)[0]
    return (h?.object.userData.photoId as string) ?? null
  }
  /** Vue double : un clic sélectionne n'importe quel élément, et la sélection est tenue par le plan. */
  linked = false
  onPick: (id: string | null) => void = () => {}
  /** éléments superposés au dernier point touché en vue liée au plan */
  stack: string[] = []
  private hiId: string | null = null
  private hiSaved = new Map<THREE.Mesh | THREE.Sprite, THREE.Material | THREE.Material[]>()
  private hiGroup: THREE.Group | null = null

  /** Met en valeur un mur, une ouverture, une niche, une pièce, un meuble, un équipement ou un réseau ; null pour revenir à la normale. */
  highlight(what: string | string[] | null) {
    const ids = Array.isArray(what) ? what : what ? [what] : []
    for (const [m, mat] of this.hiSaved) m.material = mat as THREE.Material & THREE.SpriteMaterial
    this.hiSaved.clear()
    if (this.hiGroup) { this.scene.remove(this.hiGroup); disposeTree(this.hiGroup); this.hiGroup = null }
    this.hiId = Array.isArray(what) ? null : what
    const p = this.project
    if (!this.hold) this.keepShown(ids)
    if (!ids.length || !this.content || !p) return
    const tech = Array.isArray(what) ? undefined : [...(p.networks ?? []), ...(p.equipments ?? [])].find((x) => x.id === what)
    const sel = new THREE.Color(tech ? selColorOf(tech.layer) : SEL_COLOR)
    const tint = (m: THREE.Material) => {
      const c = m.clone() as THREE.MeshStandardMaterial
      c.color?.lerp(sel, 0.8)
      if ('emissive' in c) { c.emissive = sel.clone(); c.emissiveIntensity = 0.25 }
      c.userData.xrayOp = XRAY_SELECTED
      if (this.xray && c.opacity < XRAY_SELECTED) c.opacity = XRAY_SELECTED
      return c
    }
    const g = new THREE.Group()
    const lines = (geo: LineSegmentsGeometry) => { const l = new LineSegments2(geo, this.selMat(sel)); l.renderOrder = 25; g.add(l); return l }
    const veil = (geo: THREE.BufferGeometry, opacity: number) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: sel, transparent: true, opacity, depthTest: false, depthWrite: false }))
      m.renderOrder = 24
      g.add(m)
      return m
    }
    /** Contour visible à travers les murs, avec un voile pour les vides (baie libre, fenêtre). */
    const box = (w: number, h: number, d: number, at: THREE.Vector3, rot: number, fill = 0) => {
      const b = new THREE.BoxGeometry(w, h, d), e = new THREE.EdgesGeometry(b)
      const objs: THREE.Object3D[] = [lines(new LineSegmentsGeometry().fromEdgesGeometry(e))]
      e.dispose()
      if (fill) objs.push(veil(b, fill)); else b.dispose()
      for (const o of objs) { o.position.copy(at); o.rotation.y = rot }
    }
    const onPiece = (pc: WallPiece, s0: number, s1: number, y0: number, y1: number, off0 = pc.off0, off1 = pc.off1, fill = 0) => {
      const c = at(pc, (s0 + s1) / 2, (off0 + off1) / 2)
      box(s1 - s0, y1 - y0, off1 - off0, new THREE.Vector3(c.x, (y0 + y1) / 2, c.z), Math.atan2(-pc.u.z, pc.u.x), fill)
    }
    const content = this.content, seen = (pc: WallPiece) => !this.vis || this.vis.piece(pc)
    for (const id of ids) {
      const pieces = piecesOfWall(p, id).filter(seen)
      for (const pc of pieces) onPiece(pc, pc.s0, pc.s1, 0, this.vis?.top(pc) ?? pc.h)
      if (!pieces.length) for (const pc of wallPieces(p)) if (seen(pc)) {
        for (const sg of pc.segs) if (sg.op?.id === id) onPiece(pc, sg.s0, sg.s1, Math.max(0, sg.op.y0), Math.min(pc.h, sg.op.y1), pc.off0, pc.off1, 0.22)
        for (const c of nichesOnPiece(p, pc)) if (c.id === id) onPiece(pc, c.s0, c.s1, c.y0, c.y1, c.side === 0 ? pc.off0 : pc.off1 - c.d, c.side === 0 ? pc.off0 + c.d : pc.off1, 0.22)
      }
      const f = this.showFurn ? p.furniture?.find((x) => x.id === id) : undefined
      if (f) box(f.w + 0.04, f.h + 0.04, f.d + 0.04, new THREE.Vector3(f.x, (f.y ?? 0) + f.h / 2, f.z), (-f.rot * Math.PI) / 180)
      const room = p.rooms.find((x) => x.id === id), poly = room && !this.hidden.has(room.id) && roomPoly(room)
      if (poly) lines(new LineSegmentsGeometry().setPositions(poly.flatMap((a, k) => { const b = poly[(k + 1) % poly.length]; return [a[0], 0.02, a[2], b[0], 0.02, b[2]] })))
      const shown = (l: LayerKind) => (l === 'plumb' ? this.showPlumb : this.showElec)
      const net = p.networks?.find((x) => x.id === id)
      if (net && shown(net.layer)) {
        const up = new THREE.Vector3(0, 1, 0)
        for (const sg of (content.getObjectByName(net.layer)?.userData.segs ?? []) as NetSeg[]) if (sg.net === id) {
          const m = veil(new THREE.CylinderGeometry(sg.r + 0.025, sg.r + 0.025, sg.a.distanceTo(sg.b), 10), 0.5)
          m.position.copy(sg.a).add(sg.b).multiplyScalar(0.5)
          m.quaternion.setFromUnitVectors(up, sg.b.clone().sub(sg.a).normalize())
        }
      }
      const eq = p.equipments?.find((x) => x.id === id)
      if (eq && shown(eq.layer)) {
        const b = new THREE.Box3()
        content.traverse((o) => { if (o.userData.eqId === id && !(o as THREE.Sprite).isSprite) b.expandByObject(o) })
        if (!b.isEmpty()) {
          const sz = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3())
          if (sz.length() < 0.3) veil(new THREE.SphereGeometry(0.14, 20, 14), 0.5).position.copy(c)
          else box(sz.x + 0.04, sz.y + 0.04, sz.z + 0.04, c, 0, 0.22)
        }
      }
      const keys = new Set(pieces.map(pieceKey))
      content.traverse((o) => {
        const m = o as THREE.Mesh, u = o.userData
        if ((o as THREE.Sprite).isSprite) {
          if (u.photoId === id) { const sp = o as THREE.Sprite; this.hiSaved.set(sp, sp.material); sp.material = sp.material.clone(); sp.material.color.set('#FFD08A') }
          return
        }
        if (!m.isMesh) return
        // après travaux, le sol garde le revêtement choisi : seul le contour de la pièce change
        const on = u.nicheId === id || u.opId === id || (u.roomId === id && !this.after) || (!u.opId && (keys.has(u.piece) || (!u.piece && u.wallId === id))) || (!!f && inFurniture(o, id))
        if (!on) return
        this.hiSaved.set(m, m.material)
        m.material = Array.isArray(m.material) ? m.material.map(tint) : tint(m.material)
      })
    }
    if (!g.children.length) return
    this.hiGroup = g
    this.scene.add(g)
  }

  /** Sélection venue du plan : mise en valeur, et cotes de l'élément si elles sont affichées. */
  select(id: string | null) {
    this.highlight(id)
    const p = this.project
    if (!this.dims || !p) return
    const kind = !id ? null : p.rooms.some((r) => r.id === id) ? 'room' : this.roomOfWall(id) ? 'wall' : p.rooms.some((r) => [...r.doors, ...r.windows, ...r.openings].some((o) => o.id === id)) ? 'op' : null
    this.selectDim(kind && id ? { kind, id } : null)
  }

  /** Centre de l'élément mis en valeur. */
  selectionCenter(): THREE.Vector3 | null {
    return this.hiGroup ? new THREE.Box3().setFromObject(this.hiGroup).getCenter(new THREE.Vector3()) : null
  }

  /** Déplace la vue, sans changer l'angle, si l'élément mis en valeur est hors de l'écran. */
  revealSelection() {
    const c = this.selectionCenter()
    if (!c || this.mode !== 'orbit') return
    this.camera.updateMatrixWorld()
    const v = c.clone().project(this.camera)
    if (v.z < 1 && Math.abs(v.x) < 0.92 && Math.abs(v.y) < 0.92) return
    const d = c.sub(this.controls.target).setY(0)
    this.controls.target.add(d)
    this.camera.position.add(d)
  }

  private selLine: LineMaterial | null = null
  private selMat(color: THREE.Color) {
    this.selLine ??= new LineMaterial({ linewidth: 2.5, depthTest: false, transparent: true })
    this.selLine.color.copy(color)
    this.selLine.resolution.set(this.host.clientWidth || 1, this.host.clientHeight || 1)
    return this.selLine
  }

  private sun = new THREE.DirectionalLight(0xffffff, 1.6)
  private clock = new THREE.Clock()
  private clip = { h: null as number | null, axis: null as 'x' | 'z' | null, pos: 0, flip: false }
  // visite
  private avatar = buildAvatar()
  private pos = new THREE.Vector3()
  private heading = 0
  private yaw = 0.6
  private pitch = 0.35
  private dist = 2.6
  private phase = 0
  private keys = new Set<string>()
  private joy = { x: 0, y: 0 }
  private colliders: Collider[] = []
  private look: { x: number; y: number } | null = null
  private ray = new THREE.Raycaster()

  constructor(private host: HTMLElement) {
    host.appendChild(this.renderer.domElement)
    this.labels.domElement.className = 'labels3d'
    host.appendChild(this.labels.domElement)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.scene.background = new THREE.Color(0xeaf0ef)
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xc9cfcc, 1.9))
    this.sun.position.set(6, 12, 8)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.03
    this.scene.add(this.sun, this.sun.target)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0xdde4e2, roughness: 1 }))
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.02
    ground.receiveShadow = true
    this.scene.add(ground)
    this.ground = ground
    this.avatar.g.visible = false
    this.scene.add(this.avatar.g)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.maxPolarAngle = Math.PI * 0.495
    this.controls.addEventListener('start', () => { this.fly = null })
    new ResizeObserver(() => this.resize()).observe(host)
    this.setupWalkInput()
    this.renderer.setAnimationLoop(() => {
      const dt = Math.min(0.05, this.clock.getDelta())
      if (!this.host.offsetParent) return
      if (this.mode === 'walk') this.stepWalk(dt)
      else { this.stepFly(dt); this.controls.update() }
      if (this.dims && ++this.dimTick % 3 === 0) this.layoutDims()
      if (++this.tagTick % 4 === 0) { this.layoutTags(); this.layoutRoomTags() }
      this.draw()
      this.labels.render(this.scene, this.camera)
      this.onFrame()
    })
    this.setupDimPick()
  }

  private lastFit = 0
  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight
    if (!w || !h) return
    // panneau élargi ou rétréci : on recule ou on avance pour garder le même cadrage
    const fit = this.fitFactor(1.05)
    if (this.mode === 'orbit' && this.lastFit && Math.abs(fit - this.lastFit) > 1e-3) this.camera.position.sub(this.controls.target).multiplyScalar(fit / this.lastFit).add(this.controls.target)
    this.lastFit = fit
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    this.renderer.setSize(w, h)
    this.labels.setSize(w, h)
    for (const m of this.dimMats.values()) m.resolution.set(w, h)
    this.selLine?.resolution.set(w, h)
    this.tagLine.resolution.set(w, h)
    this.camera.aspect = w / h
    if (this.inset) this.camera.setViewOffset(w, h, 0, this.inset / 2, w, h); else this.camera.clearViewOffset()
    this.camera.updateProjectionMatrix()
    // le changement de taille efface l'image : on redessine sans attendre, pour ne pas clignoter
    if (this.content) this.draw()
  }

  private highlightOff() { const id = this.hiId; this.hold = true; this.highlight(null); this.hold = false; this.hiId = id }

  show(p: Project | null, refit = true) {
    this.project = p
    if (this.content) { this.highlightOff(); this.scene.remove(this.content); disposeTree(this.content) }
    this.content = null
    this.clearDims()
    if (refit && this.dimSel) { this.dimSel = null; this.onDimSelect(null) }
    if (!p) return
    if (this.before) { this.scene.remove(this.before); disposeTree(this.before); this.before = null }
    this.vis = this.makeVis()
    this.keep = new Set(this.hiId ? [this.hiId] : [])
    this.netKey = this.netsKept()
    this.content = buildScene(p, { open: this.mode === 'walk', tech: true, after: this.after || this.split != null, clip: this.netClip, vis: this.vis })
    if (this.split != null) {
      this.before = buildScene(p, { open: this.mode === 'walk', tech: true, after: false, clip: this.netClip, vis: this.vis })
      this.before.visible = false
      this.scene.add(this.before)
    }
    this.content.add(issueTags(p))
    this.content.add(photoTags(p))
    this.scene.add(this.content)
    if (refit) { if (!this.linked) this.hiId = null; this.onWallPick(null) }
    this.applyLayers()
    this.setColliders(p)
    this.buildRoomTags()
    const b = archBounds(p)
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2
    const size = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 3)
    const sc = this.sun.shadow.camera
    sc.left = -size; sc.right = size; sc.top = size; sc.bottom = -size; sc.near = 0.5; sc.far = 60
    sc.updateProjectionMatrix()
    this.sun.position.set(cx + 6, 14, cz + 9)
    this.sun.target.position.set(cx, 0, cz)
    if (this.showDims) this.buildDims()
    if (refit) this.wideView = null
    if (refit && this.mode === 'orbit') {
      this.controls.target.set(cx, 0.8, cz)
      const k = this.lastFit = this.fitFactor(1.05)
      this.camera.position.set(cx + size * 0.45 * k, 0.8 + (size * 0.8 - 0.8) * k, cz + size * 0.75 * k)
    }
    if (this.mode === 'walk' && refit) this.spawn()
    this.resize()
  }

  bounds() { return this.project ? archBounds(this.project) : { minX: -5, minZ: -5, maxX: 5, maxZ: 5 } }

  /** Recul supplémentaire sur un écran étroit (téléphone, tablette en portrait) pour voir tout le logement. */
  private fitFactor(minAspect: number) {
    const w = this.host.clientWidth, h = this.host.clientHeight
    return w && h ? Math.max(1, (minAspect * h) / w) : 1
  }

  topView() {
    if (!this.project) return
    this.setMode('orbit')
    const b = archBounds(this.project)
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2
    const size = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 3)
    this.controls.target.set(cx, 0, cz)
    this.camera.position.set(cx, size * 1.6 * this.fitFactor(0.78), cz + 0.01)
  }

  private tagTick = 0
  /** Décale vers le haut ou le bas les étiquettes qui se recouvriraient à l'écran. */
  private layoutTags() {
    const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent))
    const e = this.camera.projectionMatrix.elements
    const placed: { x: number; y: number; w: number; h: number }[] = []
    const v = new THREE.Vector3()
    const tags: THREE.Sprite[] = []
    this.content?.traverse((o) => { if (o.userData.srcTag && shown(o)) tags.push(o as THREE.Sprite) })
    for (const sp of tags) {
      v.setFromMatrixPosition(sp.matrixWorld).project(this.camera)
      if (v.z > 1) continue
      // taille à l'écran, constante quelle que soit la distance
      const w = sp.scale.x * e[0], h = sp.scale.y * e[5]
      const free = (k: number) => placed.every((q) => Math.abs(q.x - v.x) > (q.w + w) / 2 || Math.abs(q.y - v.y - k * h) > (q.h + h) / 2)
      const k = [0, 1.05, -1.05, 2.1, -2.1, 3.15, -3.15].find(free) ?? 0
      sp.center.set(0.5, 0.5 - k)
      placed.push({ x: v.x, y: v.y + k * h, w, h })
    }
    // la vue « avant » de la comparaison montre les mêmes départs, aux mêmes endroits
    this.before?.traverse((o) => {
      if (!o.userData.srcTag) return
      const twin = tags.find((t) => t.position.distanceToSquared(o.position) < 1e-6)
      if (twin) (o as THREE.Sprite).center.copy(twin.center)
    })
  }

  private lidar: THREE.Object3D | null = null
  setLidar(obj: THREE.Object3D | null) {
    if (this.lidar) this.scene.remove(this.lidar)
    this.lidar = obj
    if (obj) this.scene.add(obj)
  }

  private flat: THREE.Object3D | null = null
  setFlat(obj: THREE.Object3D | null) {
    if (this.flat) this.scene.remove(this.flat)
    this.flat = obj
    if (obj) this.scene.add(obj)
  }

  private fly: { t: number; a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; d: THREE.Vector3 } | null = null
  /** Rapproche la vue en douceur ; un geste de la personne l'interrompt. */
  flyTo(target: THREE.Vector3, position: THREE.Vector3) {
    this.fly = { t: 0, a: this.controls.target.clone(), b: target.clone(), c: this.camera.position.clone(), d: position.clone() }
  }
  get flying() { return !!this.fly }
  private stepFly(dt: number) {
    const f = this.fly
    if (!f) return
    f.t = Math.min(1, f.t + dt / 0.45)
    const k = 1 - (1 - f.t) ** 3
    this.controls.target.lerpVectors(f.a, f.b, k)
    this.camera.position.lerpVectors(f.c, f.d, k)
    if (f.t >= 1) this.fly = null
  }

  /** Redessine seulement ces murs et leurs ouvertures (null : tous, avec les sols), pour suivre un geste sans à-coups. */
  rebuildWalls(ids: Set<string> | null, sel: string | null) {
    const p = this.project, c = this.content
    if (!p || !c) return
    this.highlight(null)
    this.vis = this.makeVis()
    const part = buildScene(p, { open: this.mode === 'walk', tech: false, vis: this.vis, after: this.after || this.split != null, walls: ids })
    const ops = new Set<string>()
    for (const pc of wallPieces(p)) if (ids?.has(pc.wallId)) for (const g of pc.segs) if (g.op) ops.add(g.op.id)
    const old = c.children.filter((o) => !ids ? o.userData.piece || o.userData.opId || o.userData.floor : (o.userData.piece && ids.has(o.userData.wallId)) || ops.has(o.userData.opId))
    for (const o of old) { c.remove(o); disposeTree(o) }
    this.applyXray(part)
    const gone = new Set(old)
    c.userData.wallMeshes = [...(c.userData.wallMeshes as THREE.Mesh[]).filter((m) => !gone.has(m)), ...(part.userData.wallMeshes as THREE.Mesh[])]
    c.add(...[...part.children])
    this.highlight(sel)
  }

  private dimsHidden = false
  /** Les cotes générales s'effacent pendant qu'on modifie un élément (il montre les siennes). */
  setDimsHidden(on: boolean) {
    this.dimsHidden = on
    if (this.dims) this.dims.visible = !on
  }

  /** Place la caméra en orbite sur un point précis. */
  focusOn(at: [number, number, number], from: [number, number, number]) {
    this.setMode('orbit')
    this.controls.target.set(...at)
    this.camera.position.set(...from)
    this.controls.update()
  }

  after = false
  setAfter(on: boolean) {
    this.after = on
    if (this.project) this.show(this.project, false)
  }

  showFurn = true
  setFurn(on: boolean) {
    this.showFurn = on
    this.applyLayers()
  }

  /** Calques visibles (mobilier, électricité, eau) et murs transparents, sur les deux scènes. */
  private ground: THREE.Mesh | null = null
  applyLayers() {
    this.highlightOff()
    // murs transparents : le sol extérieur descend pour laisser voir les passages sous la dalle
    if (this.ground) this.ground.position.y = this.xray ? -0.35 : -0.02
    for (const c of [this.content, this.before]) {
      if (!c) continue
      const vis: Record<string, boolean> = { furn: this.showFurn, elec: this.showElec, plumb: this.showPlumb }
      for (const n in vis) { const g = c.getObjectByName(n); if (g) g.visible = vis[n] }
      this.applyXray(c)
    }
    this.applyRooms()
    if (this.hiId) this.highlight(this.hiId)
  }

  private applyXray(root: THREE.Object3D) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !(mesh.userData.wallId || mesh.userData.floor)) return
      const fl = !!mesh.userData.floor
      if (!fl) mesh.castShadow = !this.xray
      for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[]) {
        const o0 = (m.userData.xo ??= { t: m.transparent, o: m.opacity, d: m.depthWrite }) as { t: boolean; o: number; d: boolean }
        m.transparent = this.xray || o0.t
        m.opacity = this.xray ? Math.min(o0.o, fl ? XRAY_FLOOR : m.userData.xrayOp ?? XRAY_WALL) : o0.o
        m.depthWrite = this.xray ? false : o0.d
        m.needsUpdate = true
      }
    })
  }

  /** Étiquette masquée : l'élément en cours de correction a déjà son nom dans la barre. */
  private tagOff: string | null = null
  setTagOff(id: string | null) {
    if (this.tagOff === id) return
    this.tagOff = id
    this.applyLayers()
  }

  // ---- pièces masquées ----

  /** Pièces masquées : une affaire d'affichage, le projet n'est jamais modifié. */
  private hidden: ReadonlySet<string> = new Set()
  /** Ce qui reste visible, ou null quand rien n'est masqué. */
  private vis: RoomVis | null = null
  /** Éléments choisis : ils restent visibles même déplacés dans une pièce masquée. */
  private keep = new Set<string>()
  private hold = false
  private netKey = ''
  private netClip: NetClip = (net) => (this.keep.has(net) ? null : this.vis)
  private makeVis() { const p = this.project; return p?.rooms.some((r) => this.hidden.has(r.id)) ? new RoomVis(p, this.hidden) : null }
  private netsKept() { return this.vis ? (this.project?.networks ?? []).filter((n) => this.keep.has(n.id)).map((n) => n.id).join() : '' }

  /** L'élément est-il dans une pièce masquée ? */
  hides(id: string | null) { return !!id && !!this.vis && !this.vis.shows(id) }

  /** Ce point du scan est-il dans une pièce affichée ? */
  showsAt(x: number, z: number) { return !this.vis || this.vis.at(x, z) }

  /** redraw : false quand la maquette va être reconstruite juste après. */
  setHidden(ids: ReadonlySet<string>, redraw = true) {
    this.hidden = new Set(ids)
    const p = this.project
    if (!p || !redraw) return
    this.show(p, false)
    if (this.dimSel && this.hides(this.dimSel.id)) this.selectDim(null)
    if (this.mode === 'walk' && this.vis && !this.vis.at(this.pos.x, this.pos.z)) this.spawn()
  }

  private keepShown(ids: string[]) {
    this.keep = new Set(ids)
    if (!this.vis) return
    this.vis = this.makeVis()
    if (this.netsKept() !== this.netKey) this.drawNets()
    this.applyRooms()
  }

  private drawNets() {
    const p = this.project
    if (!p) return
    this.netKey = this.netsKept()
    for (const c of [this.content, this.before]) {
      if (!c) continue
      for (const n of ['elec', 'plumb']) { const g = c.getObjectByName(n); if (g) { c.remove(g); disposeTree(g) } }
      const gs = buildNetworks(p, this.netClip)
      for (const g of gs) g.visible = g.name === 'elec' ? this.showElec : this.showPlumb
      c.add(...gs)
    }
  }

  /** Montre ou cache chaque objet de la maquette selon sa pièce, et les étiquettes selon les cotes. */
  private applyRooms() {
    const v = this.vis, p = this.project
    if (!p) return
    const spots = new Map([...(p.furniture ?? []), ...(p.equipments ?? []), ...(p.photos ?? [])].map((x) => [x.id, x]))
    const near = (id: string) => { const q = spots.get(id); return !v || !q || this.keep.has(id) || v.at(q.x, q.z) }
    for (const c of [this.content, this.before]) for (const o of c?.children ?? []) {
      const u = o.userData
      if (o.name) {
        for (const x of o.children) {
          const e = x.userData, id = e.furnId ?? e.ofEq ?? e.photoId
          // les étiquettes des départs s'effacent devant les cotes et les noms de pièces
          x.visible = (id ? near(id) : !v || !e.onWall || v.wall(e.onWall)) && !(e.srcTag && (this.showDims || !!this.tagPick || (this.tagOff && e.eqId === this.tagOff)))
        }
      } else o.visible = !v || (u.roomId ? v.room(u.roomId) : u.piece ? v.key(u.piece) : u.opId ? v.op(u.opId) : u.wallId ? v.own(u.wallId) : true)
    }
  }

  private setColliders(p: Project) {
    const v = this.vis
    this.colliders = [...wallColliders(p, (pc) => !v || v.piece(pc)), ...(p.furniture ?? []).filter((f) => furnDef(f.type).solid !== false && (f.y ?? 0) < 1 && (!v || v.at(f.x, f.z))).map((f) => {
      const th = (f.rot * Math.PI) / 180
      return { c: { x: f.x, z: f.z }, u: { x: Math.cos(th), z: Math.sin(th) }, hw: f.w / 2, hd: f.d / 2 }
    })]
  }

  /** Vue d'ensemble quittée en isolant une pièce, retrouvée quand tout est réaffiché. */
  private wideView: { target: THREE.Vector3; pos: THREE.Vector3 } | null = null
  /** Cadre les pièces visibles sans changer l'angle ; si rien n'est masqué, revient à la vue d'avant. */
  frameRooms() {
    const p = this.project
    if (!p || this.mode !== 'orbit') return
    if (!this.vis) { if (this.wideView) this.flyTo(this.wideView.target, this.wideView.pos); this.wideView = null; return }
    const b = new THREE.Box3()
    for (const r of p.rooms) if (!this.hidden.has(r.id)) {
      const h = Math.max(...r.walls.map((w) => w.height), 0)
      for (const c of roomPoly(r) ?? []) { b.expandByPoint(new THREE.Vector3(c[0], 0, c[2])); b.expandByPoint(new THREE.Vector3(c[0], h, c[2])) }
    }
    if (b.isEmpty()) return
    this.wideView ??= { target: this.controls.target.clone(), pos: this.camera.position.clone() }
    const c = b.getCenter(new THREE.Vector3()), dir = this.camera.position.clone().sub(this.controls.target).normalize()
    // au ras du sol ou à la verticale, la pièce se lit mal : on reprend un angle de maquette
    dir.y = Math.max(0.55, Math.min(0.85, dir.y))
    if (Math.hypot(dir.x, dir.z) < 0.05) dir.z = 0.6
    dir.normalize()
    const half = Math.tan((this.camera.fov * Math.PI) / 360) * Math.min(1 - this.inset / Math.max(1, this.host.clientHeight), this.camera.aspect)
    this.flyTo(c, c.clone().addScaledVector(dir, (b.getSize(new THREE.Vector3()).length() / 2 / half) * 1.15))
  }

  /** Bas de l'écran couvert par un panneau (px) : la maquette se centre dans la place qui reste. */
  private inset = 0
  setInset(px: number) { if (px !== this.inset) { this.inset = px; this.resize() } }

  private tags: THREE.Group | null = null
  private tagPick: ((id: string) => void) | null = null
  private tagLine = new LineMaterial({ color: 0x4f6764, linewidth: 1.5, dashed: true, dashSize: 0.14, gapSize: 0.1, transparent: true, opacity: 0.8 })
  /** Nom de chaque pièce dans la maquette, à toucher pour la masquer ou l'afficher (null : les retirer). */
  setRoomTags(pick: ((id: string) => void) | null) {
    this.tagPick = pick
    this.buildRoomTags()
    this.applyRooms()
    this.layoutDims()
  }
  private buildRoomTags() {
    if (this.tags) {
      this.tags.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove(); else (o as THREE.Mesh).geometry?.dispose() })
      this.scene.remove(this.tags)
      this.tags = null
    }
    const p = this.project, pick = this.tagPick
    if (!p || !pick) return
    this.tags = new THREE.Group()
    for (const r of p.rooms) {
      const off = this.hidden.has(r.id), c = roomLabelPoint(r), b = document.createElement('button'), poly = roomPoly(r)
      b.className = 'room-tag' + (off ? ' off' : '')
      b.title = off ? 'Afficher cette pièce' : 'Masquer cette pièce'
      b.innerHTML = ic(off ? 'eyeOff' : 'eye', 14) + '<span></span>'
      b.lastElementChild!.textContent = r.name
      b.addEventListener('click', () => pick(r.id))
      const o = new CSS2DObject(b)
      o.position.set(c.x, 0.1, c.z)
      this.tags.add(o)
      if (off && poly) {
        const l = new LineSegments2(new LineSegmentsGeometry().setPositions(poly.flatMap((a, k) => { const q = poly[(k + 1) % poly.length]; return [a[0], 0.01, a[2], q[0], 0.01, q[2]] })), this.tagLine)
        l.computeLineDistances()
        this.tags.add(l)
      }
    }
    this.scene.add(this.tags)
    this.layoutRoomTags()
  }
  /** Écarte vers le haut ou le bas les noms qui se recouvriraient. */
  private layoutRoomTags() {
    const W = this.host.clientWidth, H = this.host.clientHeight, put: { x: number; y: number; w: number; h: number }[] = [], v = new THREE.Vector3()
    for (const o of this.tags?.children ?? []) if (o instanceof CSS2DObject) {
      v.copy(o.position).project(this.camera)
      const x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * H, w = o.element.offsetWidth + 4, h = o.element.offsetHeight + 4
      const d = [0, 1, -1, 2, -2, 3, -3].find((k) => put.every((q) => Math.abs(q.x - x) > (q.w + w) / 2 || Math.abs(q.y - y - k * h) > (q.h + h) / 2)) ?? 0
      o.center.set(0.5, 0.5 - (d * h) / Math.max(1, h - 4))
      put.push({ x, y: y + d * h, w, h })
    }
  }

  setLayer(name: 'elec' | 'plumb', on: boolean) {
    if (name === 'elec') this.showElec = on
    else this.showPlumb = on
    this.applyLayers()
  }

  setXray(on: boolean) {
    this.xray = on
    this.applyLayers()
  }

  setDims(on: boolean) {
    this.showDims = on
    this.clearDims()
    if (on) this.buildDims()
    this.applyLayers()
  }

  setClip(c: Partial<{ h: number | null; axis: 'x' | 'z' | null; pos: number; flip: boolean }>) {
    Object.assign(this.clip, c)
    const planes: THREE.Plane[] = []
    if (this.clip.h != null) planes.push(new THREE.Plane(new THREE.Vector3(0, -1, 0), this.clip.h))
    if (this.clip.axis) {
      const s = this.clip.flip ? -1 : 1
      const n = this.clip.axis === 'x' ? new THREE.Vector3(-s, 0, 0) : new THREE.Vector3(0, 0, -s)
      planes.push(new THREE.Plane(n, s * this.clip.pos))
    }
    this.renderer.clippingPlanes = planes
  }

  /** Rendu simple, ou écran partagé avant (gauche) / après (droite) en mode comparaison. */
  private draw() {
    if (this.split == null || !this.before || !this.content) { this.renderer.render(this.scene, this.camera); return }
    const w = this.host.clientWidth, h = this.host.clientHeight
    const x = Math.round(w * this.split)
    const r = this.renderer
    r.setScissorTest(true)
    this.before.visible = true; this.content.visible = false
    r.setScissor(0, 0, x, h); r.setViewport(0, 0, w, h)
    r.render(this.scene, this.camera)
    this.before.visible = false; this.content.visible = true
    r.setScissor(x, 0, w - x, h)
    r.render(this.scene, this.camera)
    r.setScissorTest(false)
  }

  /** Comparaison avant / après : position du séparateur (0 à 1), ou null pour l'arrêter. */
  split: number | null = null
  private before: THREE.Group | null = null
  setCompare(on: boolean) {
    this.split = on ? 0.5 : null
    if (this.project) this.show(this.project, false)
  }

  screenshot() {
    if (this.tags) this.tags.visible = false
    this.draw()
    if (this.tags) this.tags.visible = true
    return this.renderer.domElement.toDataURL('image/png')
  }

  // ---- cotes 3D ----

  private clearDims() {
    if (!this.dims) return
    this.dims.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove() })
    this.scene.remove(this.dims)
    this.dims = null
    this.dimItems = []
  }

  /** Sélection d'une pièce, d'un mur ou d'une ouverture : seules ses cotes s'affichent. */
  selectDim(sel: { kind: 'room' | 'wall' | 'op'; id: string } | null) {
    this.dimSel = sel
    const p = this.project
    let label: string | null = null
    if (sel && p) {
      if (sel.kind === 'room') label = p.rooms.find((r) => r.id === sel.id)?.name ?? null
      else if (sel.kind === 'wall') { const r = p.rooms.find((r) => r.walls.some((w) => w.id === sel.id)); label = r ? `Mur de ${r.name}` : null }
      else { const r = p.rooms.find((r) => [...r.doors, ...r.windows, ...r.openings].some((o) => o.id === sel.id)); const o = r && [...r.doors, ...r.windows, ...r.openings].find((o) => o.id === sel.id); label = o ? (o.category === 'door' ? 'Porte' : o.category === 'window' ? 'Fenêtre' : 'Baie') + ` de ${r!.name}` : null }
    }
    this.onDimSelect(label)
    this.layoutDims()
  }

  private setupDimPick() {
    const cv = this.renderer.domElement
    let down: { x: number; y: number; t: number } | null = null
    cv.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: Date.now() } })
    cv.addEventListener('pointerup', (e) => {
      if (!down || this.mode !== 'orbit') return
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y)
      const dt = Date.now() - down.t
      down = null
      if (moved > 8 || dt > 600) return
      const ph = this.pickPhoto(e.clientX, e.clientY)
      // plusieurs éléments à la fois : le toucher ajoute ou retire celui qui est devant
      if ((this.multi || e.shiftKey || e.ctrlKey || e.metaKey) && !this.after && this.split == null) {
        const l = [...this.pickTech(e.clientX, e.clientY, e.pointerType !== 'mouse'), ...this.pickFurniture(e.clientX, e.clientY)].sort((a, b) => a.d - b.d)
        const id = ph ?? l[0]?.id ?? this.pickOpenings(e.clientX, e.clientY)[0]?.id ?? this.wallAt(e.clientX, e.clientY)
        if (id) this.onAdd(id)
        return
      }
      if (ph) { this.onPhotoPick(ph); return }
      this.lastAt = this.pickAt(e.clientX, e.clientY)?.at ?? null
      if (this.linked && !(this.after && this.split == null)) { this.onPick(this.pickAny(e.clientX, e.clientY, e.pointerType === 'touch')); return }
      if (!this.after && this.split == null) {
        // ouverture ou niche : on la corrige sur place ; retoucher au même endroit choisit le mur
        const again = this.hiId && this.lastPick && this.lastPick.view === this.viewKey() && Math.hypot(e.clientX - this.lastPick.x, e.clientY - this.lastPick.y) < 6
        // le plus proche d'abord : équipement, tracé, meuble, ouverture ou niche
        const list: { id: string; d: number; furn?: boolean; tech?: boolean }[] = [...this.pickTech(e.clientX, e.clientY, e.pointerType !== 'mouse'), ...this.pickFurniture(e.clientX, e.clientY), ...this.pickOpenings(e.clientX, e.clientY)].sort((a, b) => a.d - b.d)
        this.lastPick = { x: e.clientX, y: e.clientY, view: this.viewKey() }
        const el = again ? list[list.findIndex((o) => o.id === this.hiId) + 1] : list[0]
        if (el?.tech) { this.onTechPick(el.id); return }
        if (el?.furn) { this.onFurnPick(el.id); return }
        this.onOpPick(el?.id ?? null)
        if (el) return
      }
      const hit = this.pickAt(e.clientX, e.clientY)
      // après travaux : toucher une pièce ouvre ses finitions
      if (this.after && this.split == null) {
        const p = this.project
        const rid = !hit || !p ? null : hit.kind === 'room' ? hit.id : hit.kind === 'wall' ? this.roomOfWall(hit.id) ?? null
          : p.rooms.find((r) => [...r.doors, ...r.windows, ...r.openings].some((o) => o.id === hit.id))?.id ?? null
        if (this.linked) this.onPick(rid); else this.onRoomPick(rid)
        return
      }
      if (this.dims) this.selectDim(hit)
      // toucher un mur ouvre sa fiche (composition, état)
      const wall = hit?.kind === 'wall' ? hit.id : null
      this.highlight(wall)
      this.onWallPick(wall, hit?.at)
      if (hit?.kind === 'room' && !this.dims) this.onFloorPick(hit.id)
    })
  }

  /** Équipements et tracés sous le pointeur ou à quelques pixels, du plus proche au plus lointain. Un mur ou un sol plein les cache. */
  private pickTech(cx: number, cy: number, touch: boolean): { id: string; d: number; tech: true }[] {
    const c = this.content, out = new Map<string, number>()
    if (!c) return []
    const r = this.renderer.domElement.getBoundingClientRect(), tol = touch ? 13 : 7
    this.ray.far = Infinity
    const solid: THREE.Object3D[] = []
    if (!this.xray) c.traverse((o) => { if ((o.userData.roomId || o.userData.wallId) && o.visible) solid.push(o) })
    for (const [k, ring] of [[0, [[0, 0]]], [tol / 2, [[1, 0], [-1, 0], [0, 1], [0, -1]]], [tol, [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]]] as [number, number[][]][]) {
      if (out.size) break
      for (const [dx, dy] of ring) {
        this.ray.setFromCamera(new THREE.Vector2(((cx + dx * k - r.left) / r.width) * 2 - 1, -((cy + dy * k - r.top) / r.height) * 2 + 1), this.camera)
        const wall = solid.length ? this.ray.intersectObjects(solid, false).find((h) => this.clipKeeps(h.point)) : undefined
        for (const n of ['elec', 'plumb']) {
          const g = c.getObjectByName(n)
          if (!g?.visible) continue
          for (const h of this.ray.intersectObjects(g.children.filter((o) => o.visible), true)) {
            if (!this.clipKeeps(h.point) || (wall && wall.distance < h.distance - 0.02)) continue
            let o: THREE.Object3D | null = h.object
            while (o && !(o.userData.eqId ?? o.userData.netId)) o = o.parent
            const id = o && (o.userData.eqId ?? o.userData.netId)
            // un équipement passe devant le tube qui le dessert
            if (id) out.set(id, Math.min(out.get(id) ?? Infinity, h.distance - (o!.userData.eqId ? 0.06 : 0)))
          }
        }
      }
    }
    return [...out].map(([id, d]) => ({ id, d, tech: true as const }))
  }

  /** Place des sommets d'un tracé dans la maquette. */
  routeNodes(id: string): THREE.Vector3[] {
    return (this.content?.getObjectByName('elec')?.userData.nodes as Map<string, THREE.Vector3[]> | undefined)?.get(id) ?? []
  }

  /** Mur sous le pointeur, s'il est devant. */
  private wallAt(cx: number, cy: number) { const h = this.pickAt(cx, cy); return h?.kind === 'wall' ? h.id : undefined }

  /** Meubles sous le pointeur, du plus proche au plus lointain. Un mur plein les cache. */
  private pickFurniture(cx: number, cy: number): { id: string; d: number; furn: true }[] {
    const g = this.content?.getObjectByName('furn')
    if (!g?.visible) return []
    const r = this.renderer.domElement.getBoundingClientRect()
    this.ray.far = Infinity
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera)
    const wall = this.xray ? undefined : this.ray.intersectObjects(this.content!.userData.wallMeshes as THREE.Mesh[], false).find((h) => h.object.visible && this.clipKeeps(h.point))
    const out = new Map<string, number>()
    for (const h of this.ray.intersectObject(g, true)) {
      if (!this.clipKeeps(h.point) || !this.isShown(h.object) || (wall && wall.distance < h.distance - 0.02)) continue
      let o: THREE.Object3D | null = h.object
      while (o && !o.userData.furnId) o = o.parent
      if (o && !out.has(o.userData.furnId)) out.set(o.userData.furnId, h.distance)
    }
    return [...out].map(([id, d]) => ({ id, d, furn: true as const }))
  }

  /** Redessine seulement ce meuble, pour suivre un geste. */
  rebuildFurniture(id: string) {
    const f = this.project?.furniture?.find((x) => x.id === id)
    for (const c of [this.content, this.before]) {
      const g = c?.getObjectByName('furn')
      if (!g || !f) continue
      if (c === this.content) this.highlight(null)
      const old = g.children.find((o) => o.userData.furnId === id)
      if (old) { g.remove(old); disposeTree(old) }
      g.add(furnitureObject(f))
    }
    this.highlight(id)
  }

  /** Suit un groupe qu'on déplace : meubles et photos glissent sans être reconstruits, les réseaux sont redessinés. */
  followGroup(ids: string[]) {
    const p = this.project, on = new Set(ids), arch = !!p && ids.some((id) => archKind(p, id))
    if (!p) return
    // un mur emmène aussi ses voisins, ses appareils et les meubles adossés
    if (arch) { this.rebuildWalls(null, null); for (const l of [p.furniture, p.equipments, p.networks]) for (const x of l ?? []) on.add(x.id) }
    for (const c of [this.content, this.before]) {
      for (const o of c?.getObjectByName('furn')?.children ?? []) {
        const f = on.has(o.userData.furnId) ? p.furniture?.find((x) => x.id === o.userData.furnId) : undefined
        if (f) o.position.set(f.x, f.y ?? 0, f.z)
      }
      for (const o of c?.getObjectByName('photos')?.children ?? []) {
        const q = on.has(o.userData.photoId) ? p.photos?.find((x) => x.id === o.userData.photoId) : undefined
        if (q) { o.position.x = q.x; o.position.z = q.z }
      }
    }
    if ([...(p.equipments ?? []), ...(p.networks ?? [])].some((x) => on.has(x.id))) this.rebuildNetworks(null)
    this.highlight(ids)
  }

  /** Redessine seulement les réseaux, pour suivre un geste. */
  rebuildNetworks(sel: string | null) {
    const p = this.project, c = this.content
    if (!p || !c) return
    this.hold = true
    this.highlight(null)
    this.hold = false
    this.vis = this.makeVis()
    this.keep = new Set(sel ? [sel] : [])
    this.drawNets()
    this.hiId = sel
    this.applyLayers()
    if (sel && p.networks?.some((n) => n.id === sel)) this.highlight(sel)
  }

  /** Endroit du dernier mur touché. */
  lastAt: { x: number; z: number } | null = null

  private viewKey() { return this.camera.position.toArray().map((v) => v.toFixed(2)).join() }

  /**
   * Ouvertures et niches sous le pointeur, de la plus proche à la plus lointaine. Une baie libre est un vide :
   * on teste donc l'emplacement dans le mur, et non les objets dessinés.
   */
  private pickOpenings(cx: number, cy: number): { id: string; d: number }[] {
    const p = this.project
    if (!p || !this.content) return []
    const r = this.renderer.domElement.getBoundingClientRect()
    this.ray.far = Infinity
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera)
    const found: { id: string; d: number }[] = []
    const inv = new THREE.Matrix4(), ray = new THREE.Ray(), hit = new THREE.Vector3(), b = new THREE.Box3()
    for (const pc of wallPieces(p)) {
      if (this.vis && !this.vis.piece(pc)) continue
      const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(pc.u.x, 0, pc.u.z), new THREE.Vector3(0, 1, 0), new THREE.Vector3(pc.n.x, 0, pc.n.z)).setPosition(pc.a.x, 0, pc.a.z)
      ray.copy(this.ray.ray).applyMatrix4(inv.copy(m).invert())
      const test = (id: string, s0: number, s1: number, y0: number, y1: number, o0: number, o1: number) => {
        b.min.set(s0, y0, o0); b.max.set(s1, y1, o1)
        if (!ray.intersectBox(b, hit)) return
        const w = hit.clone().applyMatrix4(m)
        if (this.clipKeeps(w)) found.push({ id, d: w.distanceTo(this.camera.position) })
      }
      for (const g of pc.segs) if (g.op) test(g.op.id, g.s0, g.s1, Math.max(0, g.op.y0), Math.min(pc.h, g.op.y1), pc.off0, pc.off1)
      for (const c of nichesOnPiece(p, pc)) test(c.id, c.s0, c.s1, c.y0, c.y1, c.side === 0 ? pc.off0 : pc.off1 - c.d, c.side === 0 ? pc.off0 + c.d : pc.off1)
    }
    // murs pleins : un mur devant cache l'ouverture
    let wall = Infinity
    if (!this.xray) for (const h of this.ray.intersectObjects(this.content.userData.wallMeshes as THREE.Mesh[], false)) if (h.object.visible && !h.object.userData.nicheId && this.clipKeeps(h.point)) { wall = h.distance; break }
    const seen = new Set<string>()
    return found.filter((f) => f.d < wall + 0.02).sort((a, b) => a.d - b.d).filter((f) => !seen.has(f.id) && !!seen.add(f.id))
  }

  private pickAt(cx: number, cy: number): { kind: 'room' | 'wall' | 'op'; id: string; at?: { x: number; z: number } } | null {
    const p = this.project
    if (!p || !this.content) return null
    const r = this.renderer.domElement.getBoundingClientRect()
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera)
    const hits = this.ray.intersectObject(this.content, true)
    for (const h of hits) {
      if (!this.clipKeeps(h.point) || !this.isShown(h.object)) continue
      let o: THREE.Object3D | null = h.object
      while (o && !o.userData.wallId && !o.userData.opId && o !== this.content) o = o.parent
      if (o?.userData.opId) return { kind: 'op', id: o.userData.opId }
      if (o?.userData.wallId) {
        return { kind: 'wall', id: this.wallSide(o.userData.wallId, h.point), at: { x: h.point.x, z: h.point.z } }
      }
      const room = p.rooms.find((rm) => { if (this.hidden.has(rm.id)) return false; const q = roomPoly(rm); return q && pointInPoly({ x: h.point.x, z: h.point.z }, q) })
      if (room) return { kind: 'room', id: room.id }
    }
    return null
  }

  /** Le mur touché appartient à la pièce de ce côté-ci : sur une cloison commune, on rend celui de la pièce regardée. */
  private wallSide(id: string, pt: THREE.Vector3): string {
    const all = wallFrames(this.project!)
    const fr = all.find((f) => f.w.id === id)
    if (!fr || ((pt.x - fr.a.x) * fr.n.x + (pt.z - fr.a.z) * fr.n.z <= 0.02 && (!this.vis || this.vis.own(id)))) return id
    const other = all.find((g) => g.w.id !== fr.w.id && Math.abs(g.n.x + fr.n.x) < 0.05 && Math.abs(g.n.z + fr.n.z) < 0.05 && Math.abs((g.a.x - fr.a.x) * fr.n.x + (g.a.z - fr.a.z) * fr.n.z) < 0.7 && segOverlap(g, fr, pt))
    // cloison avec une pièce masquée : c'est toujours le côté de la pièce visible
    return other && (!this.vis || this.vis.own(other.w.id)) ? other.w.id : id
  }

  private isShown(o: THREE.Object3D | null) {
    while (o && o !== this.scene) { if (!o.visible) return false; o = o.parent }
    return true
  }

  private lastPick: { x: number; y: number; view: string } | null = null
  /**
   * Élément visible sous le pointeur, quel qu'il soit. À travers un mur transparent, un meuble ou un réseau
   * bien visible passe avant le mur ; recliquer au même endroit passe à l'élément suivant.
   */
  private pickAny(cx: number, cy: number, touch = false): string | null {
    if (!this.content) return null
    const r = this.renderer.domElement.getBoundingClientRect()
    const cast = (x: number, y: number, root: THREE.Object3D) => {
      this.ray.far = Infinity
      this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera)
      return this.ray.intersectObject(root, true).filter((h) => this.clipKeeps(h.point) && this.isShown(h.object))
    }
    const solid: string[] = [], ghost: string[] = []
    const sort = (h: THREE.Intersection) => {
      let o: THREE.Object3D | null = h.object
      const u0 = o.userData
      if (u0.roomId || u0.wallId) { ghost.push(u0.roomId ?? u0.nicheId ?? u0.opId ?? this.wallSide(u0.wallId, h.point)); return }
      for (; o && o !== this.content; o = o.parent) { const id = o.userData.furnId ?? o.userData.eqId ?? o.userData.netId ?? o.userData.opId; if (id) { solid.push(id); return } }
    }
    const hits = cast(cx, cy, this.content)
    if (this.xray) hits.forEach(sort)
    else for (const h of hits) { sort(h); if (solid.length + ghost.length) break }
    // les réseaux et prises sont fins : quelques pixels de tolérance, davantage au doigt
    const t = touch ? 11 : 5, same = touch ? 16 : 6
    if (!solid.length && this.xray) for (const n of ['elec', 'plumb']) {
      const g = this.content.getObjectByName(n)
      if (g) for (const [dx, dy] of [[t, 0], [-t, 0], [0, t], [0, -t]]) if (!solid.length) cast(cx + dx, cy + dy, g).forEach(sort)
    }
    const list = [...new Set([...solid, ...this.pickOpenings(cx, cy).map((o) => o.id), ...ghost])]
    this.stack = list
    const view = this.viewKey()
    const again = this.lastPick && this.lastPick.view === view && Math.hypot(cx - this.lastPick.x, cy - this.lastPick.y) < same
    this.lastPick = { x: cx, y: cy, view }
    if (again && this.hiId) return list[(list.indexOf(this.hiId) + 1) % list.length] ?? null
    return list[0] ?? null
  }

  private clipKeeps(pt: THREE.Vector3) {
    for (const pl of this.renderer.clippingPlanes) if (pl.distanceToPoint(pt) < 0) return false
    return true
  }

  private addItem(it: Omit<DimItem, 'obj' | 'w' | 'h' | 'line'>, x: number, y: number, z: number, line?: number[]) {
    const div = document.createElement('div')
    div.className = 'lbl3d ' + it.cls
    div.textContent = it.text
    const obj = new CSS2DObject(div)
    obj.position.set(x, y, z)
    obj.visible = false
    this.dims!.add(obj)
    const big = it.cls.includes('room')
    const item: DimItem = { ...it, obj, w: it.text.length * (big ? 8.2 : 7) + (big ? 26 : 16), h: big ? 28 : 21 }
    if (line?.length) {
      const g = new LineSegmentsGeometry().setPositions(line)
      item.line = new LineSegments2(g, this.dimMat(it.cls.includes('h') ? 0x6d4bc2 : it.cls.includes('op') ? 0x2f6670 : 0x1d3b3f))
      item.line.renderOrder = 20
      item.line.visible = false
      this.dims!.add(item.line)
    }
    div.addEventListener('click', () => this.selectDim(it.sel))
    this.dimItems.push(item)
  }

  private dimMats = new Map<number, LineMaterial>()
  private dimMat(color: number) {
    let m = this.dimMats.get(color)
    if (!m) {
      m = new LineMaterial({ color, linewidth: 1.5, depthTest: false, transparent: true })
      m.resolution.set(this.host.clientWidth || 1, this.host.clientHeight || 1)
      this.dimMats.set(color, m)
    }
    return m
  }

  /**
   * Ligne de cote façon plan : lignes d'attache depuis les points mesurés, ligne de cote décalée de `off`,
   * traits obliques aux extrémités. `side` sert de direction de décalage quand `off` est nul.
   */
  private dimSegs(A: THREE.Vector3, B: THREE.Vector3, off: THREE.Vector3, side?: THREE.Vector3) {
    const D1 = A.clone().add(off), D2 = B.clone().add(off)
    const dir = D2.clone().sub(D1).normalize()
    const od = off.lengthSq() > 1e-6 ? off.clone().normalize() : (side ?? new THREE.Vector3(0, 1, 0)).clone().normalize()
    const seg: number[] = []
    const push = (p: THREE.Vector3, q: THREE.Vector3) => seg.push(p.x, p.y, p.z, q.x, q.y, q.z)
    if (off.lengthSq() > 1e-6) {
      const L = off.length()
      for (const P of [A, B]) push(P.clone().addScaledVector(od, Math.min(0.06, L * 0.2)), P.clone().addScaledVector(od, L + 0.08))
    }
    push(D1.clone().addScaledVector(dir, -0.06), D2.clone().addScaledVector(dir, 0.06))
    const t = dir.clone().add(od).normalize().multiplyScalar(0.075)
    for (const P of [D1, D2]) push(P.clone().sub(t), P.clone().add(t))
    return { seg, D1, D2, mid: D1.clone().add(D2).multiplyScalar(0.5) }
  }

  private buildDims() {
    const p = this.project
    if (!p) return
    this.dims = new THREE.Group()
    this.dimItems = []
    const wallRoom = new Map<string, string>()
    p.rooms.forEach((r) => r.walls.forEach((w) => wallRoom.set(w.id, r.id)))
    const extOf = new Map<string, number>()
    for (const pc of wallPieces(p)) if (pc.ext) extOf.set(pc.wallId, pc.t)
    for (const f of wallFrames(p)) {
      const room = p.rooms[f.i]
      const nIn = { x: -f.n.x, z: -f.n.z }
      // longueur : cote en haut du mur, à l'extérieur pour les façades, côté pièce pour les cloisons
      const nI = new THREE.Vector3(nIn.x, 0, nIn.z)
      const top = f.h + 0.02
      const te = extOf.get(f.w.id)
      const w = this.dimSegs(new THREE.Vector3(f.a.x, top, f.a.z), new THREE.Vector3(f.b.x, top, f.b.z), nI.clone().multiplyScalar(te != null ? -(te + 0.55) : 0.4))
      this.addItem({ kind: 'wall', cls: '', text: fm(f.L), pri: 1, rooms: [room.id], walls: [f.w.id], sel: { kind: 'wall', id: f.w.id }, a: w.D1, b: w.D2 },
        w.mid.x, w.mid.y, w.mid.z, w.seg)
      // hauteur sous plafond, au milieu de chaque mur (montrée par pièce ou pour le mur choisi)
      const c = { x: (f.a.x + f.b.x) / 2, z: (f.a.z + f.b.z) / 2 }
      const hd = this.dimSegs(new THREE.Vector3(c.x, 0, c.z), new THREE.Vector3(c.x, f.h, c.z), nI.clone().multiplyScalar(0.25))
      this.addItem({ kind: 'hsp', cls: 'h', text: `HSP ${fm(f.h)}`, pri: 2, rooms: [room.id], walls: [f.w.id], sel: { kind: 'room', id: room.id }, a: hd.D1, b: hd.D2 },
        hd.mid.x, hd.mid.y, hd.mid.z, hd.seg)
    }
    for (const pc of wallPieces(p)) for (const sg of pc.segs) {
      if (sg.kind === 'wall') continue
      const op = sg.op!
      const owner = op.surf.parentId ?? pc.wallId
      const rooms = [wallRoom.get(owner), wallRoom.get(pc.wallId)].filter(Boolean) as string[]
      for (const off of [pc.off0 - 0.25, pc.off1 + 0.25]) {
        const q = at(pc, (sg.s0 + sg.s1) / 2, off)
        const rm = p.rooms.find((r) => { const poly = roomPoly(r); return poly && pointInPoly(q, poly) })
        if (rm && !rooms.includes(rm.id)) rooms.push(rm.id)
      }
      const walls = [owner, pc.wallId]
      const inSide = op.inside ? pc.off0 - 0.05 : pc.off1 + 0.05
      const c = at(pc, (sg.s0 + sg.s1) / 2, inSide)
      const l = at(pc, sg.s0, inSide), r = at(pc, sg.s1, inSide)
      const kindName = sg.kind === 'door' ? (frenchOf(p, op.id) ? 'PF' : 'P') : sg.kind === 'window' ? 'F' : 'B'
      const sel = { kind: 'op' as const, id: op.id }
      const L = new THREE.Vector3(l.x, op.y1, l.z), R = new THREE.Vector3(r.x, op.y1, r.z)
      const u = R.clone().sub(L).normalize()
      const up = Math.max(0.08, Math.min(0.2, (pc.h - op.y1) * 0.6))
      const wd = this.dimSegs(L, R, new THREE.Vector3(0, up, 0))
      this.addItem({ kind: 'op', cls: 'op', text: `${kindName} ${fm(sg.s1 - sg.s0)} × ${fm(op.y1 - op.y0)}`, pri: 3, rooms, walls, ops: [op.id], sel, a: wd.D1, b: wd.D2 },
        wd.mid.x, wd.mid.y, wd.mid.z, wd.seg)
      // détail réservé à la sélection : allège et hauteur
      if (op.y0 > 0.05) {
        const al = this.dimSegs(new THREE.Vector3(c.x, 0, c.z), new THREE.Vector3(c.x, op.y0, c.z), new THREE.Vector3(), u)
        this.addItem({ kind: 'detail', cls: 'op', text: `allège ${fm(op.y0)}`, pri: 4, rooms, walls, ops: [op.id], sel, a: al.D1, b: al.D2 },
          al.mid.x, al.mid.y, al.mid.z, al.seg)
      }
      const hh = this.dimSegs(new THREE.Vector3(r.x, 0, r.z), new THREE.Vector3(r.x, op.y1, r.z), u.clone().multiplyScalar(0.2))
      this.addItem({ kind: 'detail', cls: 'h', text: `haut. ${fm(op.y1)}`, pri: 4, rooms, walls, ops: [op.id], sel, a: hh.D1, b: hh.D2 },
        hh.mid.x, hh.mid.y, hh.mid.z, hh.seg)
    }
    for (const r of p.rooms) {
      const c = roomLabelPoint(r)
      const m = roomMetrics(r)
      this.addItem({ kind: 'room', cls: 'room', text: `${r.name}${m.floorArea != null ? ' · ' + fm(m.floorArea) + ' m²' : ''}`, pri: 0, rooms: [r.id], walls: [], sel: { kind: 'room', id: r.id }, a: new THREE.Vector3(c.x, 0.15, c.z), b: new THREE.Vector3(c.x, 0.15, c.z) }, c.x, 0.15, c.z)
    }
    this.scene.add(this.dims)
    this.dims.visible = !this.dimsHidden
    this.layoutDims()
  }

  /** Choisit les étiquettes à montrer : niveau de détail selon le zoom, sélection, et aucune superposition. */
  private layoutDims() {
    if (!this.dims) return
    const W = this.host.clientWidth, H = this.host.clientHeight
    if (!W || !H) return
    this.camera.updateMatrixWorld()
    const sel = this.dimSel
    const v = new THREE.Vector3()
    const proj = (p: THREE.Vector3) => { v.copy(p).project(this.camera); return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, z: v.z } }
    const want = (it: DimItem) => {
      if ((this.vis && !it.rooms.some((r) => this.vis!.room(r))) || (this.tags && it.kind === 'room')) return false
      if (sel) {
        if (sel.kind === 'room') return it.rooms.includes(sel.id) && it.kind !== 'detail' && (it.kind !== 'op' || true) && (it.kind !== 'hsp' || it === this.dimItems.find((x) => x.kind === 'hsp' && x.rooms[0] === sel.id))
        if (sel.kind === 'wall') return (it.walls.includes(sel.id) && it.kind !== 'detail') || (it.kind === 'room' && it.rooms[0] === this.roomOfWall(sel.id))
        return !!it.ops?.includes(sel.id) || (it.kind === 'wall' && it.walls[0] === this.wallOfOp(sel.id))
      }
      if (it.kind === 'room') return true
      if (it.kind === 'detail') return false
      const a = proj(it.a), b = proj(it.b)
      if (a.z > 1 || b.z > 1) return false
      const L = Math.hypot(a.x - b.x, a.y - b.y)
      if (it.kind === 'wall') return L > 55
      if (it.kind === 'op') return L > 55
      if (it.kind === 'hsp') return L > 170 && it === this.dimItems.find((x) => x.kind === 'hsp' && x.rooms[0] === it.rooms[0])
      return false
    }
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = []
    const hr = this.host.getBoundingClientRect()
    for (const el of this.host.parentElement?.querySelectorAll<HTMLElement>('.v3d-bar, .dim-chip.show, .cut-panel.show, .joy') ?? []) {
      const r = el.getBoundingClientRect()
      if (r.width) placed.push({ x0: r.left - hr.left, y0: r.top - hr.top, x1: r.right - hr.left, y1: r.bottom - hr.top })
    }
    const order = [...this.dimItems].sort((a, b) => (sel && a.kind === 'room' ? 5 : a.pri) - (sel && b.kind === 'room' ? 5 : b.pri))
    for (const it of order) {
      let show = want(it)
      if (show) {
        const c = proj(it.obj.position)
        if (c.z > 1 || c.x < -40 || c.x > W + 40 || c.y < -20 || c.y > H + 20) show = false
        else {
          // essaie la place prévue, puis juste au-dessus ou au-dessous
          const d = it.h + 4
          const tries = sel ? [0, -d, d, -2 * d, 2 * d, -3 * d] : [0]
          let ok = false
          for (const dy of tries) {
            const box = { x0: c.x - it.w / 2 - 3, y0: c.y + dy - it.h / 2 - 2, x1: c.x + it.w / 2 + 3, y1: c.y + dy + it.h / 2 + 2 }
            if (placed.some((q) => box.x0 < q.x1 && box.x1 > q.x0 && box.y0 < q.y1 && box.y1 > q.y0)) continue
            placed.push(box); ok = true
            it.obj.center.set(0.5, 0.5 - dy / it.h)
            break
          }
          show = ok
        }
      }
      it.obj.visible = show
      if (it.line) it.line.visible = show
      it.obj.element.classList.toggle('sel', !!sel && it.sel.id === sel.id)
    }
  }

  private roomOfWall(id: string) { return this.project?.rooms.find((r) => r.walls.some((w) => w.id === id))?.id }
  private wallOfOp(id: string) {
    for (const r of this.project?.rooms ?? []) for (const o of [...r.doors, ...r.windows, ...r.openings]) if (o.id === id) return o.parentId
    return undefined
  }

  // ---- visite à la 3e personne ----

  setMode(m: 'orbit' | 'walk') {
    if (m === this.mode) return
    this.mode = m
    this.controls.enabled = m === 'orbit'
    this.avatar.g.visible = m === 'walk'
    this.host.classList.toggle('walking', m === 'walk')
    if (m === 'walk') {
      // les portes-fenêtres s'ouvrent pour laisser passer
      for (const c of [this.content, this.before]) c?.traverse((o) => { if (o.userData.swing) o.rotation.y = o.userData.swing.wide })
      this.spawn()
    }
    else if (this.project) this.show(this.project, true)
  }

  private spawn() {
    const p = this.project
    if (!p) return
    let best = p.rooms[0], ba = -1
    for (const r of p.rooms) { const a = this.hidden.has(r.id) ? -1 : roomMetrics(r).floorArea ?? 0; if (a > ba) { ba = a; best = r } }
    const c = best ? roomLabelPoint(best) : { x: 0, z: 0 }
    this.pos.set(c.x, 0, c.z)
    for (let k = 0; k < 6; k++) this.collide()
    this.heading = 0
    this.yaw = Math.PI + 0.5
    this.pitch = 0.32
    this.avatar.g.position.copy(this.pos)
  }

  private setupWalkInput() {
    const map: Record<string, string> = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'run', ShiftRight: 'run' }
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'walk' || !this.host.offsetParent) return
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'SELECT') return
      const k = map[e.code]
      if (k) { this.keys.add(k); e.preventDefault() }
    })
    window.addEventListener('keyup', (e) => { const k = map[e.code]; if (k) this.keys.delete(k) })
    window.addEventListener('blur', () => this.keys.clear())
    const cv = this.renderer.domElement
    cv.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'walk') return
      this.look = { x: e.clientX, y: e.clientY }
      cv.setPointerCapture(e.pointerId)
    })
    cv.addEventListener('pointermove', (e) => {
      if (!this.look) return
      this.yaw -= (e.clientX - this.look.x) * 0.006
      this.pitch = Math.max(-0.15, Math.min(1.25, this.pitch + (e.clientY - this.look.y) * 0.004))
      this.look = { x: e.clientX, y: e.clientY }
    })
    cv.addEventListener('pointerup', () => { this.look = null })
    cv.addEventListener('wheel', (e) => {
      if (this.mode !== 'walk') return
      e.preventDefault()
      this.dist = Math.max(0.8, Math.min(6, this.dist * Math.exp(e.deltaY * 0.001)))
    }, { passive: false })
    // joystick tactile
    const joy = document.createElement('div')
    joy.className = 'joy'
    joy.innerHTML = '<div class="knob"></div>'
    this.host.appendChild(joy)
    const knob = joy.firstElementChild as HTMLElement
    let jid: number | null = null
    const upd = (e: PointerEvent) => {
      const r = joy.getBoundingClientRect()
      let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2)
      const max = r.width / 2 - 10, l = Math.hypot(dx, dy)
      if (l > max) { dx *= max / l; dy *= max / l }
      knob.style.transform = `translate(${dx}px, ${dy}px)`
      this.joy = { x: dx / max, y: -dy / max }
    }
    joy.addEventListener('pointerdown', (e) => { jid = e.pointerId; joy.setPointerCapture(e.pointerId); upd(e); e.stopPropagation() })
    joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) upd(e) })
    const end = () => { jid = null; this.joy = { x: 0, y: 0 }; knob.style.transform = '' }
    joy.addEventListener('pointerup', end)
    joy.addEventListener('pointercancel', end)
  }

  private collide() {
    const R = 0.2
    for (const c of this.colliders) {
      const px = this.pos.x - c.c.x, pz = this.pos.z - c.c.z
      const lx = px * c.u.x + pz * c.u.z, lz = -px * c.u.z + pz * c.u.x
      const cx = Math.max(-c.hw, Math.min(c.hw, lx)), cz = Math.max(-c.hd, Math.min(c.hd, lz))
      let dx = lx - cx, dz = lz - cz
      let d = Math.hypot(dx, dz)
      if (d >= R) continue
      if (d < 1e-6) {
        // centre dans le rectangle : sortie par le côté le plus proche
        const ox = c.hw - Math.abs(lx), oz = c.hd - Math.abs(lz)
        if (ox < oz) { dx = Math.sign(lx) || 1; dz = 0 } else { dx = 0; dz = Math.sign(lz) || 1 }
        d = 1
        const nlx = dx ? Math.sign(dx) * (c.hw + R) : lx, nlz = dz ? Math.sign(dz) * (c.hd + R) : lz
        this.pos.x = c.c.x + nlx * c.u.x - nlz * c.u.z
        this.pos.z = c.c.z + nlx * c.u.z + nlz * c.u.x
        continue
      }
      const nlx = cx + (dx / d) * R, nlz = cz + (dz / d) * R
      this.pos.x = c.c.x + nlx * c.u.x - nlz * c.u.z
      this.pos.z = c.c.z + nlx * c.u.z + nlz * c.u.x
    }
  }

  private stepWalk(dt: number) {
    let ix = this.joy.x, iy = this.joy.y
    if (this.keys.has('f')) iy += 1
    if (this.keys.has('b')) iy -= 1
    if (this.keys.has('l')) ix -= 1
    if (this.keys.has('r')) ix += 1
    const l = Math.hypot(ix, iy)
    if (l > 1) { ix /= l; iy /= l }
    const speed = (this.keys.has('run') ? 3.2 : 1.5) * Math.min(1, l)
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw)
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw)
    const mx = fx * iy + rx * ix, mz = fz * iy + rz * ix
    if (l > 0.05) {
      const ml = Math.hypot(mx, mz) || 1
      const steps = 3
      for (let k = 0; k < steps; k++) {
        this.pos.x += (mx / ml) * speed * dt / steps
        this.pos.z += (mz / ml) * speed * dt / steps
        this.collide()
      }
      const target = Math.atan2(mx, mz)
      let d = target - this.heading
      while (d > Math.PI) d -= Math.PI * 2
      while (d < -Math.PI) d += Math.PI * 2
      this.heading += d * Math.min(1, dt * 10)
      this.phase += dt * speed * 5.5
    } else this.phase *= 0.85
    const sw = Math.sin(this.phase) * Math.min(0.7, speed * 0.35 + 0.1) * (l > 0.05 ? 1 : 0)
    this.avatar.legs[0].rotation.x = sw; this.avatar.legs[1].rotation.x = -sw
    this.avatar.arms[0].rotation.x = -sw * 0.8; this.avatar.arms[1].rotation.x = sw * 0.8
    this.avatar.g.position.set(this.pos.x, Math.abs(Math.sin(this.phase)) * 0.03, this.pos.z)
    this.avatar.g.rotation.y = this.heading
    // caméra derrière l'avatar, rapprochée si un mur la cache
    const target = new THREE.Vector3(this.pos.x, 1.35, this.pos.z)
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch))
    let D = this.dist
    const walls = (this.content?.userData.wallMeshes ?? []) as THREE.Mesh[]
    this.ray.set(target, dir)
    this.ray.far = D
    const hit = this.ray.intersectObjects(walls, false)[0]
    if (hit) D = Math.max(0.35, hit.distance - 0.15)
    this.camera.position.copy(target).addScaledVector(dir, D)
    this.camera.lookAt(target)
  }
}

/** Image 3D hors écran (vue maquette), pour les documents imprimés. */
export function snapshot3d(p: Project, after: boolean, w = 1400, h = 900): string {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setSize(w, h, false)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0xffffff)
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9cfcc, 1.9))
  const b = archBounds(p)
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2
  const size = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 3)
  const sun = new THREE.DirectionalLight(0xffffff, 1.6)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.03
  const sc = sun.shadow.camera
  sc.left = -size; sc.right = size; sc.top = size; sc.bottom = -size; sc.near = 0.5; sc.far = 60
  sun.position.set(cx + 6, 14, cz + 9)
  sun.target.position.set(cx, 0, cz)
  scene.add(sun, sun.target)
  const content = buildScene(p, { tech: false, after })
  scene.add(content)
  const cam = new THREE.PerspectiveCamera(50, w / h, 0.1, 200)
  cam.position.set(cx + size * 0.45, size * 0.8, cz + size * 0.75)
  cam.lookAt(cx, 0.4, cz)
  renderer.render(scene, cam)
  const url = renderer.domElement.toDataURL('image/jpeg', 0.88)
  renderer.dispose()
  renderer.forceContextLoss()
  return url
}
