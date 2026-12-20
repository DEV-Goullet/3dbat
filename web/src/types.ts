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
}

export interface Network {
  id: string
  layer: LayerKind
  type: string
  name: string
  /** sommets du tracé ; eq = équipement accroché à ce sommet */
  points: { x: number; z: number; eq?: string }[]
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
  hinge?: 'start' | 'end'
  out?: boolean
}

export interface Project {
  format: 'bat3d'
  version: number
  id: string
  name: string
  createdAt: string
  updatedAt?: string
  /** Empreinte du projet reçu de l'iPhone (envoi automatique), pour savoir s'il a été retouché */
  receivedSig?: string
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
  /** épaisseur imposée par mur (id du mur -> m) */
  wallThickness?: Record<string, number>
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
  { type: 'socket', label: 'Prise 16 A', symbol: 'P', h: 0.3, color: '#e53935' },
  { type: 'socket_double', label: 'Prise double', symbol: 'P2', h: 0.3, color: '#e53935' },
  { type: 'socket_32a', label: 'Sortie 32 A (plaque)', symbol: '32', h: 0.3, color: '#b71c1c' },
  { type: 'switch', label: 'Interrupteur', symbol: 'I', h: 1.1, color: '#8e24aa' },
  { type: 'light_ceiling', label: 'Point lumineux plafond', symbol: 'L', h: 2.5, color: '#fbc02d' },
  { type: 'light_wall', label: 'Applique', symbol: 'A', h: 1.8, color: '#fbc02d' },
  { type: 'rj45', label: 'Prise RJ45', symbol: 'RJ', h: 0.3, color: '#1e88e5' },
  { type: 'appliance', label: 'Appareil (lave-linge, four…)', symbol: 'Ap', h: 0.3, color: '#6d4c41' },
  { type: 'panel', label: 'Tableau électrique', symbol: 'TE', h: 1.3, color: '#212121' },
]

export const PLUMB_EQUIPMENT: EquipmentDef[] = [
  { type: 'sink', label: 'Évier', symbol: 'Év', h: 0.6, color: '#0288d1' },
  { type: 'basin', label: 'Lavabo', symbol: 'Lv', h: 0.6, color: '#0288d1' },
  { type: 'shower', label: 'Douche', symbol: 'Do', h: 0.1, color: '#0288d1' },
  { type: 'bathtub', label: 'Baignoire', symbol: 'Bg', h: 0.2, color: '#0288d1' },
  { type: 'wc', label: 'WC', symbol: 'WC', h: 0.2, color: '#5d4037' },
  { type: 'washer', label: 'Lave-linge', symbol: 'LL', h: 0.6, color: '#0288d1' },
  { type: 'dishwasher', label: 'Lave-vaisselle', symbol: 'LV', h: 0.6, color: '#0288d1' },
  { type: 'manifold_cold', label: 'Nourrice eau froide', symbol: 'NF', h: 0.3, color: '#1565c0' },
  { type: 'manifold_hot', label: 'Nourrice eau chaude', symbol: 'NC', h: 0.3, color: '#c62828' },
  { type: 'valve', label: 'Vanne', symbol: 'V', h: 0.3, color: '#2e7d32' },
  { type: 'water_heater', label: 'Ballon eau chaude', symbol: 'ECS', h: 1.0, color: '#c62828' },
  { type: 'stack', label: 'Chute / descente', symbol: 'Ch', h: 0, color: '#4e342e' },
]

export interface NetworkDef { type: string; label: string; color: string; dash?: string; detail: string }

export const ELEC_NETWORKS: NetworkDef[] = [
  { type: 'light', label: 'Circuit éclairage', color: '#f9a825', detail: '1,5 mm² · 16 A · 8 points max' },
  { type: 'sockets16', label: 'Circuit prises 16 A', color: '#e53935', detail: '1,5 mm² · 16 A · 8 prises max' },
  { type: 'sockets20', label: 'Circuit prises 20 A', color: '#c62828', detail: '2,5 mm² · 20 A · 12 prises max' },
  { type: 'dedicated', label: 'Circuit spécialisé', color: '#6d4c41', detail: '2,5 mm² · 20 A · 1 appareil' },
  { type: 'cooktop', label: 'Circuit plaque de cuisson', color: '#b71c1c', detail: '6 mm² · 32 A · 1 sortie' },
  { type: 'network', label: 'Réseau RJ45', color: '#1e88e5', dash: '4 2', detail: 'Câble cat. 6' },
]

export const PLUMB_NETWORKS: NetworkDef[] = [
  { type: 'cold', label: 'Alimentation eau froide', color: '#1565c0', detail: 'PER / multicouche 16 mm' },
  { type: 'hot', label: 'Alimentation eau chaude', color: '#c62828', detail: 'PER / multicouche 16 mm' },
  { type: 'drain', label: 'Évacuation', color: '#5d4037', dash: '6 3', detail: 'PVC, pente 1 à 3 cm/m' },
]

export const eqDef = (type: string): EquipmentDef | undefined =>
  [...ELEC_EQUIPMENT, ...PLUMB_EQUIPMENT].find((e) => e.type === type)

export const netDef = (type: string): NetworkDef | undefined =>
  [...ELEC_NETWORKS, ...PLUMB_NETWORKS].find((n) => n.type === type)
