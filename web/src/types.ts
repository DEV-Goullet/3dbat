import type { RoomWorks, QuoteData } from './quote'
// Format d'échange "bat3d" (identique à l'app iPhone) + calques techniques ajoutés par la WebApp.
// Unités : mètres. Plan vu de dessus : axe x vers la droite, axe z vers le bas. y = hauteur.

export interface Surface {
  id: string
  category: 'wall' | 'door' | 'window' | 'opening' | 'floor' | 'other'
  width: number
  height: number
  depth: number
  transform: number[] // 16 valeurs, colonnes
  polygon?: number[][] | null
  parentId?: string | null
  /** cloison dessinée dans une pièce sans la fermer : tracée par son axe, avec ses deux faces dans la même pièce */
  free?: boolean
}

export interface ObjectItem {
  id: string
  category: string
  width: number
  height: number
  depth: number
  transform: number[]
}

export interface Room {
  id: string
  name: string
  walls: Surface[]
  doors: Surface[]
  windows: Surface[]
  openings: Surface[]
  floors: Surface[]
  objects: ObjectItem[]
  /** corniche au plafond : hauteur et débord (m) */
  cornice?: { h: number; d: number } | null
  /** date du scan ou du placement sur l'iPhone, pour les pièces ajoutées ou refaites après coup */
  scannedAt?: string
}

/** Renfoncement dans un mur (niche, coffrage creux). s = centre le long du mur depuis son début. */
export interface Niche {
  id: string
  wallId: string
  s: number
  w: number
  h: number
  /** hauteur du bas de la niche */
  b: number
  /** profondeur */
  d: number
  label?: string
}

export interface MeshData { vertexCount: number; triangleCount: number; positions: string; indices: string }
export interface SectionHint { label: string; center: number[]; story: number }

export type LayerKind = 'elec' | 'plumb'

export interface Equipment {
  id: string
  layer: LayerKind
  type: string
  x: number
  z: number
  /** hauteur d'installation (m) */
  h: number
  label?: string
  /** sortie d'évacuation : dans le sol, ou à travers un mur */
  mount?: 'floor' | 'wall'
  /** sortie murale en façade : false si elle ne rejoint pas une colonne de descente extérieure */
  column?: boolean
  /** nourrice : nombre de départs */
  outs?: number
}

export interface Network {
  id: string
  layer: LayerKind
  type: string
  name: string
  /** sommets du tracé ; eq = équipement accroché à ce sommet */
  points: { x: number; z: number; eq?: string }[]
  /** évacuation : pente en cm par mètre (2 par défaut) */
  slope?: number
  /** hauteur de passage imposée (m) ; sans elle, au plafond pour l'électricité, au ras du sol pour l'eau */
  h?: number
}

export interface Settings {
  coats: number
  paintCoverage: number // m²/L
  floorWaste: number // %
  cableMargin: number // %
  ceilingRoute: boolean
  /** épaisseur des murs extérieurs (m) */
  wallExt?: number
  /** épaisseur des cloisons entre deux pièces (m) */
  wallInt?: number
}

export interface Furniture {
  id: string
  type: string
  x: number
  z: number
  w: number
  d: number
  h: number
  /** rotation en degrés (plan, sens horaire) */
  rot: number
  /** hauteur du dessous (meubles hauts) */
  y?: number
  label?: string
}

export interface Section {
  id: string
  name: string
  a: { x: number; z: number }
  b: { x: number; z: number }
  kind?: 'section' | 'facade'
}

export interface OpeningProps {
  /** porte : donne sur l'extérieur ou le palier (sinon déduit du mur) */
  outside?: boolean
  hinge?: 'start' | 'end'
  /** mur épais : distance de la face du mur, côté pièce, au cadre (m) ; sinon le cadre est au milieu du mur */
  reveal?: number
  out?: boolean
  /** claustra : nombre de poteaux bois dans une baie libre (on voit au travers) */
  posts?: number
  /** claustra : hauteur du muret sous les poteaux (m) */
  base?: number
  /** porte-fenêtre à deux vantaux (l'ouverture reste une porte) ; hinge désigne alors le vantail qui porte la poignée */
  french?: French
}

export interface French {
  /** soubassement plein : hauteur du bas du vitrage (m), 0 pour un vitrage sur toute la hauteur */
  panel: number
  /** imposte vitrée au-dessus des vantaux, comprise dans la hauteur de l'ouverture (m), 0 sans imposte */
  transom: number
  /** petits bois horizontaux dans chaque vitrage */
  bars: number
}

export interface Project {
  format: 'bat3d'
  version: number
  id: string
  name: string
  createdAt: string
  updatedAt?: string
  /** Fichier produit par « Sauvegarde du projet » (retiré à l'import) */
  backup?: boolean
  /** Empreinte du projet reçu de l'iPhone (envoi automatique), pour savoir s'il a été retouché */
  receivedSig?: string
  /** pièces déjà reçues de l'iPhone et date de leur scan (id de la pièce -> date) */
  receivedRooms?: Record<string, string>
  /** niches, retraits et épaisseurs déjà reçus de l'iPhone : ce qui est supprimé ici ne revient pas */
  receivedDetails?: string[]
  rooms: Room[]
  hasModel?: boolean
  equipments?: Equipment[]
  networks?: Network[]
  settings?: Settings
  furniture?: Furniture[]
  sections?: Section[]
  niches?: Niche[]
  /** zones reconnues par RoomPlan (cuisine, chambre…) */
  zones?: SectionHint[]
  /** maillage LiDAR brut envoyé par l'app (coordonnées monde) ; rangé à part dans IndexedDB à l'import */
  mesh?: MeshData | null
  meshInfo?: { triangles: number; vertices: number } | null
  /** objets scannés (Object Capture) : modèles GLB rangés à part, par identifiant */
  objects?: ScanObject[]
  /** épaisseur imposée par mur (id du mur -> m) */
  wallThickness?: Record<string, number>
  /** composition et état de chaque mur, renseignés par l'utilisateur (id du mur -> fiche) */
  wallInfo?: Record<string, WallInfo>
  /** photos épinglées sur le plan (image rangée à part : IndexedDB et document _photo_{id}) */
  photos?: Photo[]
  openingProps?: Record<string, OpeningProps>
  /** travaux choisis par pièce (assistant travaux) */
  works?: Record<string, RoomWorks>
  /** devis : client, TVA, prix et quantités retouchés */
  quote?: QuoteData
}

export const defaultSettings: Settings = {
  coats: 2,
  paintCoverage: 10,
  floorWaste: 10,
  cableMargin: 10,
  ceilingRoute: true,
  wallExt: 0.2,
  wallInt: 0.1,
}

// ---- Catalogues ----

export interface EquipmentDef { type: string; label: string; symbol: string; h: number; color: string }

export const ELEC_EQUIPMENT: EquipmentDef[] = [
  { type: 'panel', label: 'Tableau électrique', symbol: 'TE', h: 1.3, color: '#212121' },
  { type: 'socket', label: 'Prise 16 A', symbol: 'P', h: 0.3, color: '#fb8c00' },
  { type: 'socket_double', label: 'Prise double', symbol: 'P2', h: 0.3, color: '#fb8c00' },
  { type: 'socket_32a', label: 'Sortie 32 A (plaque)', symbol: '32', h: 0.3, color: '#e65100' },
  { type: 'switch', label: 'Interrupteur', symbol: 'I', h: 1.1, color: '#f9a825' },
  { type: 'light_ceiling', label: 'Point lumineux plafond', symbol: 'L', h: 2.5, color: '#fbc02d' },
  { type: 'light_wall', label: 'Applique', symbol: 'A', h: 1.8, color: '#fbc02d' },
  { type: 'rj45', label: 'Prise RJ45', symbol: 'RJ', h: 0.3, color: '#43a047' },
  { type: 'appliance', label: 'Appareil (lave-linge, four…)', symbol: 'Ap', h: 0.3, color: '#a1887f' },
]

export const PLUMB_EQUIPMENT: EquipmentDef[] = [
  { type: 'water_in', label: "Arrivée d'eau froide (compteur)", symbol: 'AE', h: 0.3, color: '#1565c0' },
  { type: 'water_heater', label: "Ballon d'eau chaude (départ ECS)", symbol: 'ECS', h: 1.0, color: '#c62828' },
  { type: 'drain_out', label: "Sortie d'évacuation (sol ou mur)", symbol: 'SE', h: -0.3, color: '#8e24aa' },
  { type: 'stack', label: 'Chute / descente', symbol: 'Ch', h: 0, color: '#8e24aa' },
  { type: 'sink', label: 'Évier', symbol: 'Év', h: 0.6, color: '#0288d1' },
  { type: 'basin', label: 'Lavabo', symbol: 'Lv', h: 0.6, color: '#0288d1' },
  { type: 'shower', label: 'Douche', symbol: 'Do', h: 0.1, color: '#0288d1' },
  { type: 'bathtub', label: 'Baignoire', symbol: 'Bg', h: 0.2, color: '#0288d1' },
  { type: 'wc', label: 'WC', symbol: 'WC', h: 0.2, color: '#5d4037' },
  { type: 'washer', label: 'Lave-linge', symbol: 'LL', h: 0.6, color: '#0288d1' },
  { type: 'dishwasher', label: 'Lave-vaisselle', symbol: 'LV', h: 0.6, color: '#0288d1' },
  { type: 'manifold_cold', label: 'Nourrice eau froide', symbol: 'NF', h: 1.1, color: '#1565c0' },
  { type: 'manifold_hot', label: 'Nourrice eau chaude', symbol: 'NC', h: 1.1, color: '#c62828' },
  { type: 'valve', label: 'Vanne', symbol: 'V', h: 0.3, color: '#2e7d32' },
]

export interface NetworkDef { type: string; label: string; color: string; dash?: string; detail: string }

export const ELEC_NETWORKS: NetworkDef[] = [
  { type: 'light', label: 'Circuit éclairage', color: '#f9a825', detail: '1,5 mm² · 16 A · 8 points max' },
  { type: 'sockets16', label: 'Circuit prises 16 A', color: '#fb8c00', detail: '1,5 mm² · 16 A · 8 prises max' },
  { type: 'sockets20', label: 'Circuit prises 20 A', color: '#ef6c00', detail: '2,5 mm² · 20 A · 12 prises max' },
  { type: 'dedicated', label: 'Circuit spécialisé', color: '#a1887f', detail: '2,5 mm² · 20 A · 1 appareil' },
  { type: 'cooktop', label: 'Circuit plaque de cuisson', color: '#e65100', detail: '6 mm² · 32 A · 1 sortie' },
  { type: 'network', label: 'Réseau RJ45', color: '#43a047', dash: '4 2', detail: 'Câble cat. 6' },
]

export const PLUMB_NETWORKS: NetworkDef[] = [
  { type: 'cold', label: 'Alimentation eau froide', color: '#1565c0', detail: 'PER / multicouche 16 mm' },
  { type: 'hot', label: 'Alimentation eau chaude', color: '#c62828', detail: 'PER / multicouche 16 mm' },
  { type: 'drain', label: 'Évacuation', color: '#8e24aa', dash: '6 3', detail: 'PVC, pente 1 à 3 cm/m' },
]

export const eqDef = (type: string): EquipmentDef | undefined =>
  [...ELEC_EQUIPMENT, ...PLUMB_EQUIPMENT].find((e) => e.type === type)

export const netDef = (type: string): NetworkDef | undefined =>
  [...ELEC_NETWORKS, ...PLUMB_NETWORKS].find((n) => n.type === type)

/** Départs et arrivées des réseaux : chaque circuit part d'une source, chaque évacuation finit dans une sortie. */
const ELEC_SRC = { types: ['panel'], end: false, missing: "Placez d'abord un tableau électrique : chaque circuit en part." }
export const NET_SOURCES: Record<string, { types: string[]; end: boolean; missing: string }> = {
  light: ELEC_SRC, sockets16: ELEC_SRC, sockets20: ELEC_SRC, dedicated: ELEC_SRC, cooktop: ELEC_SRC, network: ELEC_SRC,
  cold: { types: ['water_in', 'manifold_cold'], end: false, missing: "Placez d'abord l'arrivée d'eau froide (compteur)." },
  hot: { types: ['water_heater', 'manifold_hot'], end: false, missing: "Placez d'abord un ballon d'eau chaude." },
  drain: { types: ['stack', 'drain_out'], end: true, missing: "Placez d'abord une chute ou une sortie d'évacuation." },
}

/**
 * Raccorde un réseau à sa source (tableau, arrivée d'eau, ballon) ou à sa sortie (chute, égout).
 * Un piquage sur un autre réseau du même type compte comme raccordé.
 */
export function connectNetwork(p: Project, n: Network): 'ok' | 'linked' | 'missing' {
  const src = NET_SOURCES[n.type]
  if (!src || n.points.length < 1) return 'ok'
  let eqs = (p.equipments ?? []).filter((e) => src.types.includes(e.type))
  const isSrc = (q: { x: number; z: number; eq?: string }) => eqs.some((e) => e.id === q.eq || Math.hypot(e.x - q.x, e.z - q.z) < 0.15)
  const onOther = (q: { x: number; z: number }) => (p.networks ?? []).some((o) => o !== n && o.type === n.type && o.points.some((a, i) => {
    const b = o.points[i + 1]
    if (!b) return false
    const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz
    const t = L2 > 1e-9 ? Math.min(1, Math.max(0, ((q.x - a.x) * dx + (q.z - a.z) * dz) / L2)) : 0
    return Math.hypot(q.x - a.x - dx * t, q.z - a.z - dz * t) < 0.12
  }))
  const first = n.points[0], last = n.points[n.points.length - 1]
  if (isSrc(first) || isSrc(last) || onOther(first) || onOther(last)) return 'ok'
  if (!eqs.length) return 'missing'
  // quand il y a une nourrice, chaque appareil part d'elle et non du compteur ou du ballon
  const hubs = eqs.filter((e) => e.type.startsWith('manifold'))
  if (hubs.length) eqs = hubs
  // source la plus proche de l'extrémité la plus proche
  let best = eqs[0], atStart = true, bd = Infinity
  for (const e of eqs) for (const [q, s] of [[first, true], [last, false]] as const) {
    const d = Math.hypot(e.x - q.x, e.z - q.z)
    if (d < bd) { bd = d; best = e; atStart = s }
  }
  const pt = { x: best.x, z: best.z, eq: best.id }
  const q = atStart ? first : last
  // raccord à angle droit, comme on le poserait le long des murs
  const add = Math.abs(q.x - pt.x) > 0.05 && Math.abs(q.z - pt.z) > 0.05 ? [pt, { x: q.x, z: pt.z }] : [pt]
  if (atStart) n.points.unshift(...add)
  else n.points.push(...add.reverse())
  return 'linked'
}

/** Réseaux qui ne partent d'aucune source (pour le contrôle et l'affichage). */
export function unconnectedNetworks(p: Project): Network[] {
  return (p.networks ?? []).filter((n) => {
    const copy = { ...n, points: [...n.points] }
    const r = connectNetwork({ ...p, networks: (p.networks ?? []).map((x) => (x === n ? copy : x)) }, copy)
    return r !== 'ok'
  })
}

/** Couche d'un mur, de la face de la pièce vers l'autre face. t en mètres. */
export interface WallLayer { mat: string; t: number }

export interface WallInfo {
  layers: WallLayer[]
  bearing?: 'yes' | 'no' | 'unknown'
  state?: 'good' | 'fair' | 'bad'
  /** problèmes relevés (fissures, humidité…) */
  issues?: string[]
  notes?: string
  updatedAt?: string
}

export interface Photo {
  id: string
  x: number
  z: number
  caption?: string
  at: string
  /** image (data URL), seulement dans un fichier de sauvegarde */
  data?: string
}

/** Objet scanné en 3D : dimensions réelles (m), contour vu de dessus normalisé (-0.5..0.5). */
export interface ScanObject {
  id: string
  name: string
  w: number
  h: number
  d: number
  createdAt?: string
  outline?: [number, number][]
  /** modèle GLB en base64, seulement dans le JSON reçu de l'iPhone et dans un fichier de sauvegarde */
  glb?: string
}
