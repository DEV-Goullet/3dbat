import type { Project, Room, Equipment, Furniture, Network, LayerKind, ScanObject } from './types'
import { makeSurface, type P2 } from './geometry'
import { furnDef } from './furniture'
import { isExterior, saveWallInfo } from './wallinfo'

// [indice du mur, position le long du mur (m), largeur, hauteur?, allège?]
type Op = [number, number, number, number?, number?]

function room(name: string, pts: [number, number][], h: number, o: { doors?: Op[]; windows?: Op[]; openings?: Op[] } = {}): Room {
  const corners: P2[] = pts.map(([x, z]) => ({ x, z }))
  const walls = corners.map((a, i) => makeSurface('wall', a, corners[(i + 1) % corners.length], h))
  const onWall = (cat: 'door' | 'window' | 'opening', [wi, pos, w, hh, bottom]: Op, dh: number, db: number) => {
    const a = corners[wi], b = corners[(wi + 1) % corners.length]
    const L = Math.hypot(b.x - a.x, b.z - a.z)
    const u = { x: (b.x - a.x) / L, z: (b.z - a.z) / L }
    const p1 = { x: a.x + u.x * pos, z: a.z + u.z * pos }
    const p2 = { x: p1.x + u.x * w, z: p1.z + u.z * w }
    const s = makeSurface(cat, p1, p2, hh ?? dh, bottom ?? db)
    s.parentId = walls[wi].id
    return s
  }
  return {
    id: crypto.randomUUID(),
    name,
    walls,
    doors: (o.doors ?? []).map((d) => onWall('door', d, 2.04, 0)),
    windows: (o.windows ?? []).map((w) => onWall('window', w, 1.25, 0.95)),
    openings: (o.openings ?? []).map((w) => onWall('opening', w, 2.1, 0)),
    floors: [{
      id: crypto.randomUUID(), category: 'floor', width: 0, height: 0, depth: 0,
      transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      polygon: corners.map((c) => [c.x, 0, c.z]),
    }],
    objects: [],
  }
}

/** Identifiant fixe : le bouton Démo rouvre toujours le même projet. */
export const DEMO_ID = 'demo-loft-v1'
export const OLD_DEMO_NAME = 'Démo : appartement 2 pièces'

/** Fauteuil « scanné » de la démo (modèle Sheen Chair des exemples glTF de Khronos, CC0). */
export const DEMO_CHAIR: ScanObject = { id: 'demo-fauteuil', name: 'Fauteuil velours', w: 0.827, h: 0.686, d: 0.57, createdAt: '2026-12-21T00:00:00.000Z', outline: [[-0.5,0.254],[-0.493,0.13],[-0.472,-0.094],[-0.461,-0.161],[-0.417,-0.384],[-0.377,-0.444],[-0.337,-0.459],[-0.253,-0.479],[-0.181,-0.49],[-0.047,-0.499],[0.049,-0.499],[0.141,-0.494],[0.221,-0.485],[0.314,-0.466],[0.379,-0.443],[0.42,-0.382],[0.465,-0.141],[0.478,-0.043],[0.498,0.195],[0.5,0.278],[0.495,0.321],[0.477,0.368],[0.452,0.395],[0.412,0.426],[0.358,0.454],[0.285,0.48],[0.164,0.495],[0.021,0.5],[-0.068,0.499],[-0.164,0.495],[-0.284,0.48],[-0.357,0.454],[-0.41,0.427],[-0.452,0.395],[-0.487,0.347],[-0.499,0.296]] }
function demoObjects(p: Project) {
  if ((p.objects ?? []).some((o) => o.id === DEMO_CHAIR.id)) return false
  p.objects = [...(p.objects ?? []), { ...DEMO_CHAIR }]
  return true
}

export function demoProject(): Project {
  const f = (type: string, x: number, z: number, rot = 0, o: Partial<Furniture> = {}): Furniture => {
    const d = furnDef(type)
    return { id: crypto.randomUUID(), type, x, z, w: d.w, d: d.d, h: d.h, rot, y: d.y, ...o }
  }
  const e = (layer: 'elec' | 'plumb', type: string, x: number, z: number, h: number): Equipment => ({ id: crypto.randomUUID(), layer, type, x, z, h })
  const rooms: Room[] = [
    // Séjour en L, double hauteur 5 m, mezzanine au-dessus du coin repas
    room('Séjour', [[0, 0], [7, 0], [7, 4.5], [3.5, 4.5], [3.5, 7], [0, 7]], 5.0, {
      windows: [[0, 1.0, 1.8, 3.6, 0.6], [0, 4.2, 1.8, 3.6, 0.6], [4, 1.0, 1.2], [5, 0.6, 1.2, 1.2, 3.1]],
      doors: [[1, 3.62, 0.8]],
      openings: [[2, 0.6, 2.4, 2.2, 0]],
    }),
    room('Cuisine', [[3.5, 4.5], [7, 4.5], [7, 7], [3.5, 7]], 2.5, { windows: [[2, 1.2, 1.2, 1.05, 1.15]] }),
    room('Entrée', [[7, 4.8], [8.8, 4.8], [8.8, 7], [7, 7]], 2.5, { doors: [[0, 0.5, 0.83], [2, 0.4, 0.93, 2.15]] }),
    room('Couloir', [[7, 3.6], [16, 3.6], [16, 4.8], [7, 4.8]], 2.5, {
      doors: [[0, 1.8, 0.83], [0, 4.6, 0.83], [0, 7.4, 0.83], [2, 0.9, 0.8], [2, 3.4, 0.83], [2, 6.25, 0.73]],
    }),
    room('Chambre 1', [[7, 0], [10, 0], [10, 3.6], [7, 3.6]], 2.5, { windows: [[0, 0.9, 1.2]] }),
    room('Chambre 2', [[10, 0], [13, 0], [13, 3.6], [10, 3.6]], 2.5, { windows: [[0, 0.9, 1.2]] }),
    room('Bureau', [[13, 0], [16, 0], [16, 3.6], [13, 3.6]], 2.5, { windows: [[0, 0.9, 1.2], [1, 1.2, 1.0]] }),
    room('WC', [[8.8, 4.8], [10, 4.8], [10, 7], [8.8, 7]], 2.5),
    room('Salle de bain', [[10, 4.8], [13.5, 4.8], [13.5, 7], [10, 7]], 2.5, { windows: [[2, 1.2, 0.6, 0.6, 1.5]] }),
    room('Buanderie', [[13.5, 4.8], [16, 4.8], [16, 7], [13.5, 7]], 2.5, { windows: [[1, 0.8, 0.6, 0.6, 1.5]] }),
  ]
  const furniture: Furniture[] = [
    f('mezzanine', 1.75, 5.75, 180),
    f('stairs', 0.45, 2.9, 0),
    f('tv_unit', 3.5, 0.23, 0, { w: 1.3 }),
    f('rug', 3.5, 1.75, 0, { w: 2.2, d: 1.6 }),
    f('coffee_table', 3.5, 1.65),
    f('sofa', 3.5, 2.75, 180),
    f(`scan:${DEMO_CHAIR.id}`, 5.4, 1.7, 90, { w: DEMO_CHAIR.w, d: DEMO_CHAIR.d, h: DEMO_CHAIR.h, label: DEMO_CHAIR.name }),
    f('plant', 6.55, 0.45),
    f('dining_table', 1.95, 5.85),
    f('bookshelf', 0.18, 5.8, -90),
    f('desk', 1.75, 6.68, 180, { y: 2.8 }),
    f('chair', 1.75, 6.05, 0, { y: 2.8 }),
    f('armchair', 0.6, 5.2, -90, { y: 2.8 }),
    f('plant', 3.1, 6.6, 0, { y: 2.8 }),
    f('counter', 4.1, 6.69, 180, { w: 1.0 }),
    f('kitchen_sink', 5.2, 6.69, 180),
    f('cooktop_unit', 6.1, 6.69, 180),
    f('fridge', 6.67, 5.6, 90),
    f('wardrobe', 7.23, 5.9, -90, { w: 0.8, d: 0.45, label: 'Placard' }),
    f('bed_double', 8.05, 1.5, -90),
    f('nightstand', 7.22, 0.45, -90),
    f('nightstand', 7.22, 2.55, -90),
    f('wardrobe', 9.7, 1.9, 90),
    f('bed_single', 11.03, 1.4, -90),
    f('desk', 12.7, 2.2, 90),
    f('desk', 14.5, 0.3),
    f('chair', 14.5, 0.85, 180),
    f('bookshelf', 13.18, 2.0, -90),
    f('wc', 9.4, 6.67, 180),
    f('bathtub', 11.0, 6.62, 180),
    f('washbasin', 12.85, 6.76, 180),
    f('shower', 13.05, 5.25, 90),
    f('washer', 14.2, 6.7, 180),
    f('washer', 14.85, 6.7, 180, { label: 'Sèche-linge' }),
  ]
  const equipments: Equipment[] = [
    // Séjour
    e('elec', 'socket_double', 3.0, 0.06, 0.3), e('elec', 'rj45', 4.0, 0.06, 0.3), e('elec', 'socket', 0.06, 0.6, 0.3),
    e('elec', 'socket', 6.94, 1.8, 0.3), e('elec', 'switch', 6.94, 3.3, 1.1), e('elec', 'light_ceiling', 4.5, 2.2, 5.0),
    e('elec', 'light_wall', 0.06, 4.0, 1.8), e('elec', 'socket', 0.06, 6.4, 3.0), e('elec', 'light_ceiling', 1.75, 5.75, 2.6),
    // Cuisine
    e('elec', 'socket_double', 4.0, 6.94, 1.1), e('elec', 'socket_32a', 6.1, 6.94, 0.3), e('elec', 'socket_double', 6.6, 6.94, 1.1),
    e('elec', 'appliance', 6.94, 5.0, 0.3), e('plumb', 'sink', 5.2, 6.94, 0.6), e('plumb', 'dishwasher', 4.5, 6.94, 0.6),
    e('elec', 'light_ceiling', 5.2, 5.6, 2.5),
    // Entrée et couloir
    e('elec', 'panel', 8.74, 5.6, 1.3), e('elec', 'switch', 8.4, 6.94, 1.1), e('elec', 'light_ceiling', 11.5, 4.2, 2.5),
    // Chambres et bureau
    e('elec', 'socket', 7.06, 0.2, 0.3), e('elec', 'socket', 7.06, 2.9, 0.3), e('elec', 'switch', 9.75, 3.54, 1.1), e('elec', 'light_ceiling', 8.5, 1.8, 2.5),
    e('elec', 'socket', 10.06, 0.6, 0.3), e('elec', 'socket_double', 12.94, 2.2, 0.3), e('elec', 'switch', 12.55, 3.54, 1.1),
    e('elec', 'socket_double', 14.0, 0.06, 0.3), e('elec', 'rj45', 15.2, 0.06, 0.3), e('elec', 'switch', 15.35, 3.54, 1.1),
    // Pièces d'eau
    e('plumb', 'wc', 9.4, 6.94, 0.2), e('plumb', 'bathtub', 11.0, 6.94, 0.2), e('plumb', 'basin', 12.85, 6.94, 0.6),
    e('plumb', 'shower', 13.44, 5.25, 0.1), e('elec', 'socket', 12.2, 6.94, 1.1), e('plumb', 'washer', 14.2, 6.94, 0.6),
    e('plumb', 'water_heater', 15.94, 5.3, 1.0), e('elec', 'socket', 14.85, 6.94, 0.6),
    ...demoExtraEquipments(),
  ]
  const p: Project = {
    format: 'bat3d',
    version: 1,
    id: DEMO_ID,
    name: 'Démo : loft 5 pièces avec mezzanine',
    createdAt: new Date().toISOString(),
    rooms,
    equipments,
    networks: demoNetworks(equipments),
    furniture,
    sections: [],
  }
  demoWallInfo(p)
  demoObjects(p)
  return p
}

/** Fiches de murs de la démo : brique doublée en façade, cloisons plaque de plâtre, un mur humide en salle de bain. */
export function demoWallInfo(p: Project) {
  if (p.wallInfo && Object.keys(p.wallInfo).length) return false
  p.wallInfo = {}
  const ext = [{ mat: 'ba13', t: 0.01 }, { mat: 'pse', t: 0.02 }, { mat: 'brique_creuse', t: 0.15 }, { mat: 'enduit_ciment', t: 0.02 }]
  const cloison = [{ mat: 'ba13', t: 0.0125 }, { mat: 'ba13', t: 0.0125 }, { mat: 'laine_min', t: 0.048 }, { mat: 'ba13', t: 0.0125 }, { mat: 'ba13', t: 0.0125 }]
  for (const r of p.rooms) for (const w of r.walls) {
    if (p.wallInfo[w.id]) continue
    const e = isExterior(p, w.id)
    saveWallInfo(p, w.id, e ? { layers: ext, bearing: 'yes', state: 'good' } : { layers: cloison, bearing: 'no', state: 'good' })
  }
  const sdb = p.rooms.find((r) => r.name === 'Salle de bain')
  const wet = sdb?.walls.find((w) => isExterior(p, w.id))
  if (wet) saveWallInfo(p, wet.id, { layers: ext, bearing: 'yes', state: 'fair', issues: ['Humidité', 'Moisissure'], notes: 'Traces en bas de mur derrière la baignoire : vérifier la ventilation et l\u2019étanchéité avant la faïence.' })
  return true
}

/** Ancienne démo jamais modifiée : à nettoyer. */
export function isStaleDemo(p: Project) {
  return p.name === OLD_DEMO_NAME && !(p.equipments?.length) && !(p.networks?.length) && !(p.furniture?.length)
}

/** Équipements ajoutés avec les réseaux de la démo (points lumineux, chute). */
export function demoExtraEquipments(): Equipment[] {
  const e = (layer: LayerKind, type: string, x: number, z: number, h: number): Equipment => ({ id: crypto.randomUUID(), layer, type, x, z, h })
  return [
    e('elec', 'light_ceiling', 11.5, 1.8, 2.5), e('elec', 'light_ceiling', 14.5, 1.8, 2.5),
    e('elec', 'light_ceiling', 9.4, 5.9, 2.5), e('elec', 'light_ceiling', 11.75, 5.9, 2.5),
    e('plumb', 'stack', 10.0, 6.88, 0),
    e('plumb', 'water_in', 15.94, 6.6, 0.3), e('plumb', 'drain_out', 10.0, 7.7, -0.3),
  ]
}

type Run = [LayerKind, string, string, [number, number][]]
const RUNS: Run[] = [
  // Électricité : départs du tableau de l'entrée, passages dans les murs et le plafond
  ['elec', 'light', 'Éclairage chambre 1', [[8.74, 5.6], [8.74, 4.8], [9.75, 4.8], [9.75, 3.54], [8.5, 3.54], [8.5, 1.8]]],
  ['elec', 'light', 'Éclairage couloir et chambre 2', [[8.74, 5.6], [8.74, 4.8], [11.5, 4.8], [11.5, 4.2], [12.55, 4.2], [12.55, 3.54], [11.5, 3.54], [11.5, 1.8]]],
  ['elec', 'light', 'Éclairage bureau, WC et salle de bain', [[8.74, 5.6], [8.8, 5.6], [8.8, 5.9], [9.4, 5.9], [11.75, 5.9], [11.75, 4.8], [15.35, 4.8], [15.35, 3.54], [14.5, 3.54], [14.5, 1.8]]],
  ['elec', 'light', 'Éclairage séjour et cuisine', [[8.74, 5.6], [8.74, 6.94], [8.4, 6.94], [7, 6.94], [7, 5.6], [5.2, 5.6], [5.2, 4.5], [6.94, 4.5], [6.94, 3.3], [4.5, 3.3], [4.5, 2.2]]],
  ['elec', 'sockets16', 'Prises séjour', [[8.74, 5.6], [8.74, 4.8], [6.94, 4.8], [6.94, 1.8], [6.94, 0.06], [4.0, 0.06], [3.0, 0.06], [0.06, 0.06], [0.06, 0.6]]],
  ['elec', 'sockets16', 'Prises chambres', [[8.74, 5.6], [8.74, 4.75], [7.06, 4.75], [7.06, 2.9], [7.06, 0.2], [7.06, 0.06], [10.06, 0.06], [10.06, 0.6], [12.94, 0.6], [12.94, 2.2]]],
  ['elec', 'sockets20', 'Prises cuisine', [[8.74, 5.6], [8.7, 5.6], [8.7, 6.9], [7.05, 6.9], [6.94, 6.94], [6.6, 6.94], [4.0, 6.94]]],
  ['elec', 'cooktop', 'Plaque de cuisson', [[8.74, 5.6], [8.66, 5.6], [8.66, 6.86], [7.1, 6.86], [6.1, 6.94]]],
  ['elec', 'dedicated', 'Lave-linge', [[8.74, 5.6], [8.74, 4.85], [14.85, 4.85], [14.85, 6.94]]],
  // Eau froide : arrivée en buanderie, ballon, puis appareils
  ['plumb', 'cold', 'Eau froide ballon', [[15.94, 6.6], [15.94, 5.3]]],
  ['plumb', 'cold', 'Eau froide appareils', [[15.94, 6.6], [15.94, 6.94], [14.2, 6.94], [13.44, 6.94], [12.85, 6.94], [11.0, 6.94], [9.4, 6.94], [7, 6.94], [5.2, 6.94], [4.5, 6.94]]],
  ['plumb', 'cold', 'Eau froide douche', [[13.44, 6.94], [13.44, 5.25]]],
  // Eau chaude : départ du ballon
  ['plumb', 'hot', 'Eau chaude', [[15.94, 5.3], [15.86, 5.3], [15.86, 6.86], [12.85, 6.86], [11.0, 6.86], [7, 6.86], [5.2, 6.86]]],
  ['plumb', 'hot', 'Eau chaude douche', [[13.52, 6.86], [13.52, 5.25], [13.44, 5.25]]],
  // Évacuations vers la chute
  ['plumb', 'drain', 'Évacuation salle de bain', [[14.2, 6.94], [12.85, 6.94], [11.0, 6.94], [10.0, 6.88]]],
  ['plumb', 'drain', 'Évacuation lave-linge', [[13.44, 5.25], [13.44, 6.94]]],
  ['plumb', 'drain', 'Évacuation WC', [[9.4, 6.94], [10.0, 6.88]]],
  ['plumb', 'drain', "Collecteur vers l'égout", [[10.0, 6.88], [10.0, 7.7]]],
  ['plumb', 'drain', 'Évacuation cuisine', [[4.5, 6.94], [5.2, 6.94], [7, 6.98], [10.0, 6.88]]],
]

/** Réseaux de la démo, accrochés aux équipements placés aux mêmes points. */
export function demoNetworks(eqs: Equipment[]): Network[] {
  return RUNS.map(([layer, type, name, pts]) => ({
    id: crypto.randomUUID(), layer, type, name,
    points: pts.map(([x, z]) => {
      const q = eqs.find((e) => e.layer === layer && Math.abs(e.x - x) < 0.01 && Math.abs(e.z - z) < 0.01)
      return q ? { x, z, eq: q.id } : { x, z }
    }),
  }))
}

/** Démo enregistrée avant l'ajout des réseaux : on les ajoute. */
export function upgradeDemo(p: Project) {
  if (p.id !== DEMO_ID) return false
  // meubles qui gênaient une porte ou un passage
  const near = (f: Furniture, x: number, z: number) => Math.abs(f.x - x) < 0.01 && Math.abs(f.z - z) < 0.01
  let changed = demoWallInfo(p)
  if (demoObjects(p)) changed = true
  const furn = p.furniture ?? []
  const keep = furn.filter((f) => !(f.type === 'island' && near(f, 5.0, 5.45)))
  if (keep.length !== furn.length) { p.furniture = keep; changed = true }
  for (const f of p.furniture ?? []) {
    if (f.type === 'fridge' && near(f, 6.67, 5.0)) { f.z = 5.6; changed = true }
    if (f.type === 'armchair' && near(f, 5.4, 1.7)) { Object.assign(f, { type: `scan:${DEMO_CHAIR.id}`, w: DEMO_CHAIR.w, d: DEMO_CHAIR.d, h: DEMO_CHAIR.h, label: DEMO_CHAIR.name }); changed = true }
    if (f.type === 'wardrobe' && near(f, 9.7, 2.2)) { f.z = 1.9; changed = true }
    if (f.type === 'wardrobe' && near(f, 7.95, 6.68)) { Object.assign(f, { x: 7.23, z: 5.9, rot: -90, w: 0.8, d: 0.45, label: 'Placard' }); changed = true }
  }
  if (p.networks?.length) {
    // réseaux enregistrés avant l'arrivée d'eau et la sortie d'égout : on les ajoute et on raccorde
    if (!(p.equipments ?? []).some((e) => e.type === 'water_in')) {
      const fresh = demoExtraEquipments().filter((e) => e.type === 'water_in' || e.type === 'drain_out')
      p.equipments = [...(p.equipments ?? []), ...fresh]
      const win = fresh.find((e) => e.type === 'water_in')!
      for (const n of p.networks) if (n.type === 'cold') {
        n.points = n.points.filter((q) => !(Math.abs(q.x - 16) < 0.01 && Math.abs(q.z - 6.6) < 0.01))
        for (const q of n.points) if (Math.abs(q.x - 15.94) < 0.01 && Math.abs(q.z - 6.6) < 0.01) q.eq = win.id
      }
      p.networks.push(...demoNetworks(p.equipments).filter((n) => n.name === "Collecteur vers l'égout"))
      changed = true
    }
    // tracés de la démo mis à jour : on reprend ceux du code (raccordements, angles droits)
    const fresh = demoNetworks(p.equipments ?? [])
    const sh = p.networks.find((n) => n.name === 'Évacuation douche et lave-linge')
    if (sh) sh.name = 'Évacuation lave-linge'
    for (const n of p.networks) {
      const f = fresh.find((x) => x.name === n.name)
      if (f && JSON.stringify(f.points) !== JSON.stringify(n.points)) { n.points = f.points; changed = true }
    }
    return changed
  }
  p.equipments = [...(p.equipments ?? []), ...demoExtraEquipments()]
  p.networks = demoNetworks(p.equipments)
  return true
}
