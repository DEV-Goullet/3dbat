// Assistant travaux (choix des travaux pièce par pièce), chiffrage par lots, planning et devis PDF.
import type { Project, Room } from './types'
import { roomMetrics, networkLength } from './metres'
import { ic } from './icons'
import { wallTwins } from './wallinfo'

export type FloorKind = 'none' | 'laminate' | 'parquet' | 'tile' | 'vinyl'
export type TileKind = 'none' | 'half' | 'full'

export interface RoomWorks {
  paintWalls?: boolean
  paintCeiling?: boolean
  wallpaper?: boolean
  floor?: FloorKind
  removeFloor?: boolean
  skirting?: boolean
  cornice?: boolean
  tiling?: TileKind
  doors?: boolean
  windows?: boolean
  /** couleur de peinture des murs (vue 3D après travaux) */
  wallColor?: string
}

export interface QuoteExtra { id: string; lot: string; label: string; qty: number; unit: string; price: number }

export interface QuoteData {
  client?: string
  clientAddress?: string
  site?: string
  number?: string
  date?: string
  tva?: number
  validity?: number
  deposit?: number
  /** prix unitaires HT modifiés pour ce projet */
  prices?: Record<string, number>
  /** quantités modifiées à la main */
  qty?: Record<string, number>
  /** lignes retirées du devis */
  off?: string[]
  extra?: QuoteExtra[]
  planning?: boolean
  /** joindre le plan coté et les images 3D avant / après */
  annex?: boolean
}

export interface Company { name?: string; address?: string; siret?: string; phone?: string; email?: string; insurance?: string }

interface Ouvrage { lot: string; label: string; unit: string; price: number; perDay?: number }

/** Prix indicatifs HT, fourniture et pose (France, 2026). Modifiables dans le devis. */
export const CATALOG: Record<string, Ouvrage> = {
  'prep.protect': { lot: 'prep', label: 'Protection des sols et des accès, nettoyage de fin de chantier', unit: 'm²', price: 4, perDay: 120 },
  'demo.floor': { lot: 'prep', label: "Dépose de l'ancien revêtement de sol et évacuation", unit: 'm²', price: 12, perDay: 40 },
  'demo.wallpaper': { lot: 'prep', label: 'Décollage du papier peint', unit: 'm²', price: 8, perDay: 45 },
  'wall.diag': { lot: 'prep', label: 'Diagnostic plomb et amiante avant travaux', unit: 'u', price: 290 },
  'wall.crack': { lot: 'prep', label: 'Traitement des fissures (ouverture, bande, enduit)', unit: 'm²', price: 35, perDay: 20 },
  'wall.damp': { lot: 'prep', label: 'Traitement de l\u2019humidité (recherche de cause, traitement, enduit)', unit: 'm²', price: 75, perDay: 10 },
  'wall.mold': { lot: 'prep', label: 'Traitement anti-moisissures et salpêtre', unit: 'm²', price: 16, perDay: 40 },
  'wall.render': { lot: 'prep', label: 'Reprise d\u2019enduit et rebouchage', unit: 'm²', price: 30, perDay: 25 },
  'demo.joinery': { lot: 'prep', label: 'Dépose des menuiseries remplacées', unit: 'u', price: 60, perDay: 6 },
  'elec.circuit': { lot: 'elec', label: 'Création de circuit (câble, gaine ICTA, protection au tableau)', unit: 'u', price: 140, perDay: 3 },
  'elec.socket': { lot: 'elec', label: 'Prise de courant 16 A encastrée', unit: 'u', price: 75, perDay: 10 },
  'elec.socket_double': { lot: 'elec', label: 'Prise double 16 A encastrée', unit: 'u', price: 95, perDay: 9 },
  'elec.socket_32a': { lot: 'elec', label: 'Sortie de câble 32 A (plaque de cuisson)', unit: 'u', price: 180, perDay: 5 },
  'elec.switch': { lot: 'elec', label: 'Interrupteur encastré', unit: 'u', price: 65, perDay: 10 },
  'elec.light': { lot: 'elec', label: 'Point lumineux (DCL) plafond ou applique', unit: 'u', price: 85, perDay: 8 },
  'elec.rj45': { lot: 'elec', label: 'Prise RJ45 cat. 6', unit: 'u', price: 90, perDay: 8 },
  'elec.appliance': { lot: 'elec', label: 'Alimentation appareil (lave-linge, four…)', unit: 'u', price: 120, perDay: 6 },
  'elec.panel': { lot: 'elec', label: 'Tableau électrique équipé (différentiels, disjoncteurs)', unit: 'u', price: 1200, perDay: 1 },
  'plumb.supply': { lot: 'plumb', label: 'Alimentation eau froide et eau chaude (PER sous gaine)', unit: 'm', price: 25, perDay: 30 },
  'plumb.drain': { lot: 'plumb', label: 'Évacuation PVC avec pente', unit: 'm', price: 45, perDay: 15 },
  'plumb.sink': { lot: 'plumb', label: 'Évier posé et raccordé', unit: 'u', price: 350, perDay: 2 },
  'plumb.basin': { lot: 'plumb', label: 'Lavabo posé et raccordé', unit: 'u', price: 320, perDay: 2 },
  'plumb.shower': { lot: 'plumb', label: 'Douche (receveur, mitigeur, paroi) posée', unit: 'u', price: 650, perDay: 1 },
  'plumb.bathtub': { lot: 'plumb', label: 'Baignoire posée et raccordée', unit: 'u', price: 750, perDay: 1 },
  'plumb.wc': { lot: 'plumb', label: 'WC posé et raccordé', unit: 'u', price: 380, perDay: 2 },
  'plumb.washer': { lot: 'plumb', label: 'Attente lave-linge', unit: 'u', price: 180, perDay: 4 },
  'plumb.dishwasher': { lot: 'plumb', label: 'Attente lave-vaisselle', unit: 'u', price: 180, perDay: 4 },
  'plumb.manifold': { lot: 'plumb', label: 'Nourrice de distribution', unit: 'u', price: 220, perDay: 3 },
  'plumb.water_heater': { lot: 'plumb', label: "Ballon d'eau chaude posé et raccordé", unit: 'u', price: 1100, perDay: 1 },
  'plumb.valve': { lot: 'plumb', label: "Vanne d'arrêt", unit: 'u', price: 60, perDay: 10 },
  'tile.wall': { lot: 'tile', label: 'Faïence murale posée (colle, joints)', unit: 'm²', price: 70, perDay: 8 },
  'paint.ceiling': { lot: 'paint', label: 'Peinture plafonds : préparation, impression, 2 couches', unit: 'm²', price: 32, perDay: 30 },
  'paint.walls': { lot: 'paint', label: 'Peinture murs : préparation, impression, 2 couches', unit: 'm²', price: 28, perDay: 35 },
  'paint.cornice': { lot: 'paint', label: 'Corniche moulurée posée et peinte', unit: 'm', price: 38, perDay: 15 },
  'floor.laminate': { lot: 'floor', label: 'Sol stratifié posé sur sous-couche', unit: 'm²', price: 42, perDay: 25 },
  'floor.parquet': { lot: 'floor', label: 'Parquet contrecollé posé', unit: 'm²', price: 85, perDay: 18 },
  'floor.tile': { lot: 'floor', label: 'Carrelage de sol posé (colle, joints)', unit: 'm²', price: 75, perDay: 10 },
  'floor.vinyl': { lot: 'floor', label: 'Sol vinyle (lames LVT) posé', unit: 'm²', price: 45, perDay: 25 },
  'floor.skirting': { lot: 'floor', label: 'Plinthes posées', unit: 'm', price: 14, perDay: 40 },
  'join.door': { lot: 'join', label: 'Bloc-porte intérieur posé', unit: 'u', price: 420, perDay: 3 },
  'join.french': { lot: 'join', label: 'Porte-fenêtre deux vantaux posée', unit: 'u', price: 1600, perDay: 2 },
  'join.window': { lot: 'join', label: 'Fenêtre PVC double vitrage posée', unit: 'u', price: 950, perDay: 2 },
}

/** Lots, dans l'ordre où le chantier se déroule. */
export const LOTS: { id: string; label: string; ico: string }[] = [
  { id: 'prep', label: 'Préparation et dépose', ico: 'hammer' },
  { id: 'elec', label: 'Électricité', ico: 'zap' },
  { id: 'plumb', label: 'Plomberie', ico: 'drop' },
  { id: 'join', label: 'Menuiseries', ico: 'door' },
  { id: 'tile', label: 'Faïence', ico: 'grid' },
  { id: 'paint', label: 'Peinture et corniches', ico: 'roller' },
  { id: 'floor', label: 'Sols', ico: 'layers' },
  { id: 'misc', label: 'Divers', ico: 'clipboard' },
]

export const FLOORS: { id: FloorKind; label: string }[] = [
  { id: 'none', label: 'Garder' }, { id: 'laminate', label: 'Stratifié' }, { id: 'parquet', label: 'Parquet' },
  { id: 'tile', label: 'Carrelage' }, { id: 'vinyl', label: 'Vinyle' },
]

const WET = /bain|douche|wc|toilet|cuisine|kitchen|bathroom|eau/i

/** Hauteur de la faïence « mi-hauteur » (m) */
export const TILE_H = 1.2

export const PALETTE: { c: string; label: string }[] = [
  { c: '#F2EEE6', label: 'Blanc cassé' }, { c: '#DED3C3', label: 'Grège' }, { c: '#C9D3C0', label: 'Vert sauge' },
  { c: '#C8D9DF', label: 'Bleu brume' }, { c: '#E8C7B3', label: 'Terracotta clair' }, { c: '#E9DDB4', label: 'Jaune paille' },
  { c: '#B9B9C8', label: 'Gris lavande' }, { c: '#8FA3A8', label: 'Bleu orage' },
]

export function wallColorOf(r: Room, w: RoomWorks): string {
  if (w.wallColor) return w.wallColor
  if (/bain|douche|eau|bathroom/i.test(r.name)) return '#C8D9DF'
  if (/chambre|bedroom/i.test(r.name)) return '#C9D3C0'
  if (/cuisine|kitchen/i.test(r.name)) return '#E8C7B3'
  if (/séjour|sejour|salon|living/i.test(r.name)) return '#DED3C3'
  return '#F2EEE6'
}

export function defaultWorks(r: Room): RoomWorks {
  return { paintWalls: true, paintCeiling: true, floor: 'none', skirting: false, cornice: !!r.cornice, tiling: 'none' }
}

export const PRESETS: { id: string; label: string; hint: string; works: (r: Room) => RoomWorks }[] = [
  { id: 'fresh', label: 'Rafraîchir', hint: 'peinture', works: (r) => ({ ...defaultWorks(r) }) },
  { id: 'renov', label: 'Rénover', hint: 'peinture et sol', works: (r) => ({ ...defaultWorks(r), floor: WET.test(r.name) ? 'tile' : 'laminate', removeFloor: true, skirting: !WET.test(r.name) }) },
  { id: 'full', label: 'Refaire à neuf', hint: 'tout', works: (r) => ({ ...defaultWorks(r), wallpaper: true, floor: WET.test(r.name) ? 'tile' : 'parquet', removeFloor: true, skirting: !WET.test(r.name), tiling: /bain|douche|bathroom/i.test(r.name) ? 'full' : /cuisine|kitchen/i.test(r.name) ? 'half' : 'none', doors: true }) },
  { id: 'none', label: 'Rien', hint: 'pas de travaux', works: () => ({ paintWalls: false, paintCeiling: false, floor: 'none', tiling: 'none' }) },
]

export function worksOf(p: Project, r: Room): RoomWorks {
  return p.works?.[r.id] ?? defaultWorks(r)
}

export function hasWorks(w: RoomWorks): boolean {
  return !!(w.paintWalls || w.paintCeiling || w.wallpaper || (w.floor && w.floor !== 'none') || w.removeFloor || w.skirting || w.cornice || (w.tiling && w.tiling !== 'none') || w.doors || w.windows)
}

export interface QLine { key: string; lot: string; label: string; unit: string; qty: number; autoQty: number; price: number; defPrice: number; total: number; on: boolean; note: string; extra?: boolean; perDay?: number }

const PRICE_LIB = 'bat3d.prices'
export function priceLibrary(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(PRICE_LIB) ?? '{}') } catch { return {} }
}
export function rememberPrice(key: string, v: number | null) {
  const lib = priceLibrary()
  if (v == null) delete lib[key]; else lib[key] = v
  localStorage.setItem(PRICE_LIB, JSON.stringify(lib))
  settingsChanged()
}

// Entreprise et prix : gardés sur l'appareil et copiés dans le compte Google (le plus récent gagne).
export const settingsSync = { push: null as null | ((at: string, data: unknown) => void) }
function settingsChanged() {
  const at = new Date().toISOString()
  localStorage.setItem('bat3d.settingsAt', at)
  settingsSync.push?.(at, { company: company(), prices: priceLibrary() })
}
export function mergeSettings(remote: { at: string; data: unknown } | null): 'pulled' | 'push' | 'same' {
  const local = localStorage.getItem('bat3d.settingsAt') ?? ''
  if (remote && remote.at > local) {
    const d = remote.data as { company?: Company; prices?: Record<string, number> }
    localStorage.setItem('bat3d.company', JSON.stringify(d.company ?? {}))
    localStorage.setItem(PRICE_LIB, JSON.stringify(d.prices ?? {}))
    localStorage.setItem('bat3d.settingsAt', remote.at)
    return 'pulled'
  }
  if (local && (!remote || local > remote.at)) { settingsSync.push?.(local, { company: company(), prices: priceLibrary() }); return 'push' }
  return 'same'
}

export function company(): Company {
  try { return JSON.parse(localStorage.getItem('bat3d.company') ?? '{}') } catch { return {} }
}
export function saveCompany(c: Company) { localStorage.setItem('bat3d.company', JSON.stringify(c)); settingsChanged() }

export function quoteLines(p: Project): QLine[] {
  const q = p.quote ?? {}
  const lib = priceLibrary()
  const acc = new Map<string, { qty: number; rooms: string[] }>()
  const add = (key: string, qty: number, room?: string) => {
    if (!(qty > 0)) return
    const a = acc.get(key) ?? { qty: 0, rooms: [] }
    a.qty += qty
    if (room && !a.rooms.includes(room)) a.rooms.push(room)
    acc.set(key, a)
  }
  const doorSeen = new Set<string>()
  for (const r of p.rooms) {
    const w = worksOf(p, r)
    const m = roomMetrics(r)
    const floor = m.floorArea ?? 0
    const wallIds = new Set(r.walls.map((x) => x.id))
    const niche = (p.niches ?? []).filter((n) => wallIds.has(n.wallId)).reduce((a, n) => a + 2 * n.d * (n.w + n.h), 0)
    const tileArea = w.tiling === 'full' ? m.wallNet : w.tiling === 'half' ? m.wallNet * Math.min(1, TILE_H / (m.height || 2.5)) : 0
    const paintArea = Math.max(0, m.wallNet + niche - tileArea)
    if (hasWorks(w)) add('prep.protect', floor, r.name)
    if (w.removeFloor) add('demo.floor', floor, r.name)
    if (w.wallpaper) add('demo.wallpaper', paintArea, r.name)
    if (w.paintWalls) add('paint.walls', paintArea, r.name)
    if (w.paintCeiling) add('paint.ceiling', floor, r.name)
    if (w.cornice) add('paint.cornice', m.perimeter * 1.1, r.name)
    if (w.floor && w.floor !== 'none') add(`floor.${w.floor}`, floor * 1.08, r.name)
    if (w.skirting) add('floor.skirting', m.skirting * 1.08, r.name)
    if (tileArea) add('tile.wall', tileArea * 1.1, r.name)
    if (w.doors) for (const d of r.doors) if (!doorSeen.has(d.id)) { doorSeen.add(d.id); add(p.openingProps?.[d.id]?.french ? 'join.french' : 'join.door', 1, r.name); add('demo.joinery', 1, r.name) }
    if (w.windows && r.windows.length) { add('join.window', r.windows.length, r.name); add('demo.joinery', r.windows.length, r.name) }
  }
  // problèmes relevés sur les fiches de murs (cloisons communes comptées une fois)
  const seenWall = new Set<string>()
  let diag = false
  for (const r of p.rooms) for (const wl of r.walls) {
    const info = p.wallInfo?.[wl.id]
    if (!info?.issues?.length || seenWall.has(wl.id)) continue
    seenWall.add(wl.id)
    wallTwins(p, wl.id).forEach((t) => seenWall.add(t))
    const area = wl.width * wl.height
    const has = (x: string) => info.issues!.includes(x)
    if (has('Fissure')) add('wall.crack', area * 0.3, r.name)
    if (has('Humidité')) add('wall.damp', area * 0.4, r.name)
    if (has('Moisissure') || has('Salpêtre')) add('wall.mold', area, r.name)
    if (has('Enduit qui se décolle') || has('Trous / chocs')) add('wall.render', area * 0.5, r.name)
    if (has('Plomb possible (avant 1949)') || has('Amiante possible (avant 1997)')) diag = true
  }
  if (diag) add('wall.diag', 1)
  const eq = p.equipments ?? []
  const count = (t: string) => eq.filter((e) => e.type === t).length
  for (const t of ['socket', 'socket_double', 'socket_32a', 'switch', 'rj45', 'appliance', 'panel']) add(`elec.${t}`, count(t))
  add('elec.light', count('light_ceiling') + count('light_wall'))
  for (const t of ['sink', 'basin', 'shower', 'bathtub', 'wc', 'washer', 'dishwasher', 'water_heater', 'valve']) add(`plumb.${t}`, count(t))
  add('plumb.manifold', count('manifold_cold') + count('manifold_hot'))
  for (const n of p.networks ?? []) {
    const L = networkLength(p, n).total
    if (n.layer === 'elec') add('elec.circuit', 1)
    else add(n.type === 'drain' ? 'plumb.drain' : 'plumb.supply', L)
  }
  const off = new Set(q.off ?? [])
  const lines: QLine[] = []
  for (const [key, a] of acc) {
    const o = CATALOG[key]
    if (!o) continue
    const autoQty = round(a.qty, o.unit === 'u' ? 0 : 1)
    const qty = q.qty?.[key] ?? autoQty
    const defPrice = lib[key] ?? o.price
    const price = q.prices?.[key] ?? defPrice
    const on = !off.has(key)
    lines.push({ key, lot: o.lot, label: o.label, unit: o.unit, qty, autoQty, price, defPrice, total: on ? qty * price : 0, on, note: a.rooms.length && a.rooms.length <= 4 ? a.rooms.join(', ') : a.rooms.length ? `${a.rooms.length} pièces` : '', perDay: o.perDay })
  }
  for (const x of q.extra ?? []) {
    const on = !off.has(x.id)
    lines.push({ key: x.id, lot: x.lot, label: x.label, unit: x.unit, qty: x.qty, autoQty: x.qty, price: x.price, defPrice: x.price, total: on ? x.qty * x.price : 0, on, note: '', extra: true })
  }
  const order = Object.keys(CATALOG)
  const lotIdx = (l: string) => LOTS.findIndex((x) => x.id === l)
  lines.sort((a, b) => lotIdx(a.lot) - lotIdx(b.lot) || (a.extra ? 1 : 0) - (b.extra ? 1 : 0) || order.indexOf(a.key) - order.indexOf(b.key))
  return lines
}

export function totals(p: Project, lines = quoteLines(p)) {
  const ht = lines.reduce((a, l) => a + l.total, 0)
  const rate = p.quote?.tva ?? 10
  const tva = ht * rate / 100
  return { ht, rate, tva, ttc: ht + tva, deposit: (ht + tva) * (p.quote?.deposit ?? 30) / 100 }
}

/** Ordre des travaux et durée estimée (1 compagnon, journées de 7 h). */
export function planning(p: Project, lines = quoteLines(p)) {
  const steps: { lot: string; label: string; days: number }[] = []
  const LOT_STEP: Record<string, string> = {
    prep: 'Protéger, déposer, évacuer', elec: 'Électricité (saignées, gaines, appareillage)', plumb: 'Plomberie (réseaux, appareils)',
    join: 'Menuiseries', tile: 'Faïence', paint: 'Peinture (plafonds puis murs)', floor: 'Sols et plinthes', misc: 'Divers',
  }
  for (const lot of LOTS) {
    const ls = lines.filter((l) => l.lot === lot.id && l.on)
    if (!ls.length) continue
    const days = ls.reduce((a, l) => a + (l.perDay ? l.qty / l.perDay : 0.5), 0)
    steps.push({ lot: lot.id, label: LOT_STEP[lot.id], days: Math.max(0.5, Math.ceil(days * 2) / 2) })
  }
  return { steps, days: steps.reduce((a, s) => a + s.days, 0) }
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d
export const eur = (v: number) => v.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })
const num = (v: number, unit: string) => v.toLocaleString('fr-FR', { maximumFractionDigits: unit === 'u' ? 0 : 2 })
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

// ---------- Écran ----------

export function renderQuote(host: HTMLElement, p: Project, save: () => void, open3d?: () => void) {
  const rerender = () => { save(); renderQuote(host, p, save, open3d) }
  p.quote ??= {}
  const q = p.quote
  const lines = quoteLines(p)
  const t = totals(p, lines)
  const plan = planning(p, lines)
  const chip = (on: boolean, attrs: string, label: string) => `<button class="chip${on ? ' active' : ''}" ${attrs}>${label}</button>`

  const roomCards = p.rooms.map((r) => {
    const w = worksOf(p, r)
    const m = roomMetrics(r)
    return `<div class="qw-room" data-room="${r.id}">
      <div class="qw-rh"><b>${esc(r.name)}</b><span>${m.floorArea != null ? num(m.floorArea, 'm²') + ' m²' : ''}</span>
        <div class="qw-presets">${PRESETS.map((pr) => `<button class="btn ghost sm" data-preset="${pr.id}" title="${pr.hint}">${pr.label}</button>`).join('')}</div></div>
      <div class="qw-g"><span class="qw-l">${ic('roller', 15)} Peinture</span>
        ${chip(!!w.paintWalls, 'data-w="paintWalls"', 'Murs')}${chip(!!w.paintCeiling, 'data-w="paintCeiling"', 'Plafond')}${chip(!!w.wallpaper, 'data-w="wallpaper"', 'Décoller le papier peint')}${chip(!!w.cornice, 'data-w="cornice"', 'Corniche')}</div>
      ${w.paintWalls ? `<div class="qw-g"><span class="qw-l">Teinte des murs</span>${PALETTE.map((x) => `<button class="qw-color${wallColorOf(r, w) === x.c ? ' active' : ''}" data-color="${x.c}" title="${x.label}" style="background:${x.c}"></button>`).join('')}<span class="note qw-cn">${PALETTE.find((x) => x.c === wallColorOf(r, w))?.label ?? ''}</span></div>` : ''}
      <div class="qw-g"><span class="qw-l">${ic('layers', 15)} Sol</span>
        ${FLOORS.map((f) => chip((w.floor ?? 'none') === f.id, `data-floor="${f.id}"`, f.label)).join('')}
        ${w.floor && w.floor !== 'none' ? chip(!!w.removeFloor, 'data-w="removeFloor"', "Déposer l'ancien") + chip(!!w.skirting, 'data-w="skirting"', 'Plinthes') : ''}</div>
      <div class="qw-g"><span class="qw-l">${ic('grid', 15)} Faïence</span>
        ${chip((w.tiling ?? 'none') === 'none', 'data-tile="none"', 'Aucune')}${chip(w.tiling === 'half', 'data-tile="half"', 'Mi-hauteur')}${chip(w.tiling === 'full', 'data-tile="full"', 'Toute hauteur')}</div>
      ${r.doors.length || r.windows.length ? `<div class="qw-g"><span class="qw-l">${ic('door', 15)} Menuiseries</span>
        ${r.doors.length ? chip(!!w.doors, 'data-w="doors"', `Changer ${r.doors.length > 1 ? `les ${r.doors.length} portes` : 'la porte'}`) : ''}${r.windows.length ? chip(!!w.windows, 'data-w="windows"', `Changer ${r.windows.length > 1 ? `les ${r.windows.length} fenêtres` : 'la fenêtre'}`) : ''}</div>` : ''}
    </div>`
  }).join('')

  const lotBlocks = LOTS.map((lot) => {
    const ls = lines.filter((l) => l.lot === lot.id)
    const sub = ls.reduce((a, l) => a + l.total, 0)
    return `<div class="q-lot" data-lot="${lot.id}">
      <div class="q-loth">${ic(lot.ico, 16)}<b>${lot.label}</b><span class="q-sub">${ls.length ? eur(sub) : ''}</span><button class="btn ghost sm" data-addline="${lot.id}">${ic('plus', 14)}Ligne</button></div>
      ${ls.length ? `<table class="q-table"><tr><th></th><th>Désignation</th><th class="num">Quantité</th><th>Unité</th><th class="num">Prix unit. HT</th><th class="num">Total HT</th></tr>
      ${ls.map((l) => `<tr class="${l.on ? '' : 'off'}" data-key="${l.key}">
        <td><input type="checkbox" data-on ${l.on ? 'checked' : ''} title="Inclure dans le devis"></td>
        <td>${l.extra ? `<input class="q-lbl" data-label value="${esc(l.label)}">` : esc(l.label)}${l.note ? `<div class="note">${esc(l.note)}</div>` : ''}</td>
        <td class="num"><input type="number" step="any" min="0" data-qty value="${round(l.qty, 2)}"${!l.extra && l.qty !== l.autoQty ? ` class="edited" title="Calculé : ${num(l.autoQty, l.unit)}"` : ''}></td>
        <td>${l.extra ? `<input class="q-unit" data-unit value="${esc(l.unit)}">` : l.unit}</td>
        <td class="num"><input type="number" step="any" min="0" data-price value="${l.price}"${!l.extra && l.price !== CATALOG[l.key]?.price ? ' class="edited"' : ''}></td>
        <td class="num"><b>${eur(l.total)}</b>${l.extra ? `<button class="q-del" data-del title="Supprimer">${ic('x', 14)}</button>` : ''}</td></tr>`).join('')}</table>` : ''}
    </div>`
  }).filter((_, i) => lines.some((l) => l.lot === LOTS[i].id) || LOTS[i].id === 'misc').join('')

  const c = company()
  host.innerHTML = `
    <div class="q-wrap">
      <div class="q-main">
        <div class="q-step"><span>1</span><div><h2>Assistant travaux</h2><p class="note">Pour chaque pièce, touchez les travaux à faire. Les quantités sont calculées d'après le plan.</p></div></div>
        <div class="qw-all"><button class="btn primary sm" id="q3d">${ic('cube', 15)}Voir avant / après en 3D</button><span>Toutes les pièces :</span>${PRESETS.map((pr) => `<button class="btn secondary sm" data-presetall="${pr.id}">${pr.label} <small>${pr.hint}</small></button>`).join('')}</div>
        ${roomCards || '<p class="note">Aucune pièce dans ce projet.</p>'}
        <div class="q-step"><span>2</span><div><h2>Chiffrage</h2><p class="note">Prix indicatifs HT, fourniture et pose. Touchez un prix ou une quantité pour l'ajuster : vos prix sont retenus pour les prochains devis. Électricité et plomberie suivent les calques du plan.</p></div></div>
        ${lotBlocks}
        <div class="q-step"><span>3</span><div><h2>Client et entreprise</h2></div></div>
        <div class="q-form">
          <label>Client<input data-q="client" value="${esc(q.client ?? '')}" placeholder="Nom du client"></label>
          <label>Adresse du client<input data-q="clientAddress" value="${esc(q.clientAddress ?? '')}"></label>
          <label>Adresse du chantier<input data-q="site" value="${esc(q.site ?? '')}" placeholder="Si différente"></label>
          <label>N° de devis<input data-q="number" value="${esc(q.number ?? defaultNumber())}"></label>
          <label>Validité (jours)<input data-q="validity" type="number" min="1" value="${q.validity ?? 90}"></label>
          <label>Acompte (%)<input data-q="deposit" type="number" min="0" max="100" value="${q.deposit ?? 30}"></label>
        </div>
        <div class="q-company">
          <div><b>${esc(c.name || 'Votre entreprise')}</b><div class="note">${esc([c.address, c.siret ? 'SIRET ' + c.siret : '', c.insurance ? 'Décennale : ' + c.insurance : ''].filter(Boolean).join(' · ') || 'Nom, adresse, SIRET et assurance décennale apparaissent sur le devis.')}</div></div>
          <button class="btn secondary" id="qCompany">${ic('briefcase', 16)}Mon entreprise</button>
        </div>
        <div class="q-mini"><span>Total TTC <b>${eur(t.ttc)}</b></span><button class="btn primary" data-pdf>${ic('filedown', 16)}PDF</button></div>
      </div>
      <aside class="q-side">
        <div class="q-total">
          <div class="q-tl">Total HT<b>${eur(t.ht)}</b></div>
          <div class="q-tva">TVA ${[5.5, 10, 20].map((r) => chip(t.rate === r, `data-tva="${r}"`, `${String(r).replace('.', ',')} %`)).join('')}</div>
          <div class="q-tl small">TVA ${String(t.rate).replace('.', ',')} %<span>${eur(t.tva)}</span></div>
          <div class="q-tl big">Total TTC<b>${eur(t.ttc)}</b></div>
          <div class="q-tl small">Acompte ${q.deposit ?? 30} %<span>${eur(t.deposit)}</span></div>
          <button class="btn primary lg" id="qPdf">${ic('filedown', 18)}Devis PDF</button>
          <label class="chk"><input type="checkbox" id="qPlan" ${q.planning !== false ? 'checked' : ''}> Joindre le planning</label>
          <label class="chk"><input type="checkbox" id="qAnnex" ${q.annex !== false ? 'checked' : ''}> Joindre le plan et la 3D avant / après</label>
        </div>
        <div class="q-plan">
          <h3>${ic('clipboard', 16)} Ordre des travaux</h3>
          ${plan.steps.length ? `<ol>${plan.steps.map((s) => `<li><div><span>${s.label}</span><b>${fmtDays(s.days)}</b></div></li>`).join('')}</ol><p class="note">Environ <b>${fmtDays(plan.days)}</b> de travail pour un compagnon, hors séchage et livraisons.</p>` : '<p class="note">Choisissez des travaux pour voir le planning.</p>'}
        </div>
      </aside>
    </div>`

  // --- Assistant ---
  const setWorks = (rid: string, fn: (w: RoomWorks) => RoomWorks) => {
    const r = p.rooms.find((x) => x.id === rid)!
    p.works = { ...(p.works ?? {}), [rid]: fn({ ...worksOf(p, r) }) }
    // les quantités recalculées remplacent les retouches de quantité
    q.qty = {}
    rerender()
  }
  host.querySelectorAll<HTMLElement>('.qw-room').forEach((card) => {
    const rid = card.dataset.room!
    card.querySelectorAll<HTMLButtonElement>('[data-w]').forEach((b) => b.addEventListener('click', () => setWorks(rid, (w) => { const k = b.dataset.w as keyof RoomWorks; (w as Record<string, unknown>)[k] = !w[k]; return w })))
    card.querySelectorAll<HTMLButtonElement>('[data-floor]').forEach((b) => b.addEventListener('click', () => setWorks(rid, (w) => ({ ...w, floor: b.dataset.floor as FloorKind, ...(b.dataset.floor === 'none' ? { removeFloor: false, skirting: false } : w.floor === 'none' || !w.floor ? { removeFloor: true } : {}) }))))
    card.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) => b.addEventListener('click', () => setWorks(rid, (w) => ({ ...w, wallColor: b.dataset.color }))))
    card.querySelectorAll<HTMLButtonElement>('[data-tile]').forEach((b) => b.addEventListener('click', () => setWorks(rid, (w) => ({ ...w, tiling: b.dataset.tile as TileKind }))))
    card.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      const pr = PRESETS.find((x) => x.id === b.dataset.preset)!
      setWorks(rid, () => pr.works(p.rooms.find((x) => x.id === rid)!))
    }))
  })
  host.querySelector<HTMLButtonElement>('#q3d')?.addEventListener('click', () => open3d?.())
  host.querySelectorAll<HTMLButtonElement>('[data-presetall]').forEach((b) => b.addEventListener('click', () => {
    const pr = PRESETS.find((x) => x.id === b.dataset.presetall)!
    p.works = Object.fromEntries(p.rooms.map((r) => [r.id, pr.works(r)]))
    q.qty = {}
    rerender()
  }))

  // --- Lignes ---
  host.querySelectorAll<HTMLTableRowElement>('tr[data-key]').forEach((tr) => {
    const key = tr.dataset.key!
    const line = lines.find((l) => l.key === key)!
    const ex = q.extra?.find((x) => x.id === key)
    tr.querySelector<HTMLInputElement>('[data-on]')!.addEventListener('change', (e) => {
      const off = new Set(q.off ?? [])
      if ((e.target as HTMLInputElement).checked) off.delete(key); else off.add(key)
      q.off = [...off]
      rerender()
    })
    tr.querySelector<HTMLInputElement>('[data-qty]')!.addEventListener('change', (e) => {
      const v = Math.max(0, +(e.target as HTMLInputElement).value || 0)
      if (ex) ex.qty = v
      else { q.qty = { ...(q.qty ?? {}) }; if (Math.abs(v - line.autoQty) < 1e-9) delete q.qty[key]; else q.qty[key] = v }
      rerender()
    })
    tr.querySelector<HTMLInputElement>('[data-price]')!.addEventListener('change', (e) => {
      const v = Math.max(0, +(e.target as HTMLInputElement).value || 0)
      if (ex) ex.price = v
      else {
        q.prices = { ...(q.prices ?? {}) }
        q.prices[key] = v
        rememberPrice(key, v === CATALOG[key]?.price ? null : v)
      }
      rerender()
    })
    tr.querySelector<HTMLInputElement>('[data-label]')?.addEventListener('change', (e) => { ex!.label = (e.target as HTMLInputElement).value; rerender() })
    tr.querySelector<HTMLInputElement>('[data-unit]')?.addEventListener('change', (e) => { ex!.unit = (e.target as HTMLInputElement).value || 'u'; rerender() })
    tr.querySelector<HTMLButtonElement>('[data-del]')?.addEventListener('click', () => { q.extra = (q.extra ?? []).filter((x) => x.id !== key); rerender() })
  })
  host.querySelectorAll<HTMLButtonElement>('[data-addline]').forEach((b) => b.addEventListener('click', () => {
    q.extra = [...(q.extra ?? []), { id: 'x' + Math.random().toString(36).slice(2, 9), lot: b.dataset.addline!, label: 'Nouvelle prestation', qty: 1, unit: 'u', price: 0 }]
    rerender()
    const ins = host.querySelectorAll<HTMLInputElement>('.q-lbl')
    const last = ins[ins.length - 1]
    last?.focus(); last?.select()
  }))

  // --- Client, TVA, PDF ---
  host.querySelectorAll<HTMLInputElement>('[data-q]').forEach((i) => i.addEventListener('change', () => {
    const k = i.dataset.q as keyof QuoteData
    ;(q as Record<string, unknown>)[k] = i.type === 'number' ? +i.value : i.value
    rerender()
  }))
  host.querySelectorAll<HTMLButtonElement>('[data-tva]').forEach((b) => b.addEventListener('click', () => { q.tva = +b.dataset.tva!; rerender() }))
  host.querySelector<HTMLInputElement>('#qPlan')!.addEventListener('change', (e) => { q.planning = (e.target as HTMLInputElement).checked; save() })
  host.querySelector<HTMLInputElement>('#qAnnex')!.addEventListener('change', (e) => { q.annex = (e.target as HTMLInputElement).checked; save() })
  host.querySelector<HTMLButtonElement>('#qCompany')!.addEventListener('click', () => openCompany(() => renderQuote(host, p, save, open3d)))
  host.querySelectorAll<HTMLButtonElement>('#qPdf, [data-pdf]').forEach((b) => b.addEventListener('click', () => {
    if (!q.number) { q.number = defaultNumber(); save() }
    printQuote(p)
  }))
}

const fmtDays = (d: number) => `${String(d).replace('.', ',')} j`

function defaultNumber() {
  const d = new Date()
  return `D${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}${String(d.getHours()).padStart(2, '0')}`
}

function openCompany(done: () => void) {
  const c = company()
  const back = document.createElement('div')
  back.className = 'ne-back'
  const f = (k: keyof Company, label: string, ph = '') => `<label>${label}<input data-c="${k}" value="${esc(c[k] ?? '')}" placeholder="${ph}"></label>`
  back.innerHTML = `<div class="ne-sheet pl-sheet" role="dialog"><div class="ne-head"><h3>${ic('briefcase')} Mon entreprise</h3><button class="ne-x" title="Fermer">${ic('x')}</button></div>
    <div class="ne-body"><div class="q-form one">
      ${f('name', 'Nom ou raison sociale')}${f('address', 'Adresse', 'N°, rue, code postal, ville')}${f('siret', 'SIRET', '14 chiffres')}
      ${f('phone', 'Téléphone')}${f('email', 'E-mail')}${f('insurance', 'Assurance décennale', 'Assureur, n° de contrat, zone couverte')}
    </div><p class="note">Ces informations restent sur cet appareil et apparaissent en tête du devis.</p>
    <div class="ne-foot"><span class="spacer"></span><button class="btn primary" id="cSave">${ic('check', 16)}Enregistrer</button></div></div></div>`
  const close = () => back.remove()
  back.querySelector('.ne-x')!.addEventListener('click', close)
  back.querySelector('#cSave')!.addEventListener('click', () => {
    const n: Company = {}
    back.querySelectorAll<HTMLInputElement>('[data-c]').forEach((i) => { if (i.value.trim()) n[i.dataset.c as keyof Company] = i.value.trim() })
    saveCompany(n)
    close()
    done()
  })
  document.body.append(back)
}

// ---------- Devis imprimé ----------

export function quoteHtml(p: Project, annex?: { plan: string; before: string; after: string }): string {
  const q = p.quote ?? {}
  const lines = quoteLines(p).filter((l) => l.on && l.qty > 0)
  const t = totals(p, quoteLines(p))
  const c = company()
  const date = new Date()
  const until = new Date(date.getTime() + (q.validity ?? 90) * 864e5)
  const d = (x: Date) => x.toLocaleDateString('fr-FR')
  const nl = (s?: string) => esc(s ?? '').replace(/,\s*(\d{5})/, '<br>$1')
  const plan = planning(p)
  const tvaNote = t.rate === 10 ? "TVA à 10 % : travaux d'amélioration dans un logement achevé depuis plus de 2 ans. Le client remet l'attestation simplifiée avant la facturation."
    : t.rate === 5.5 ? "TVA à 5,5 % : travaux d'amélioration de la performance énergétique dans un logement achevé depuis plus de 2 ans, sous réserve d'éligibilité. Attestation à fournir." : ''
  let k = 0
  const body = LOTS.map((lot) => {
    const ls = lines.filter((l) => l.lot === lot.id)
    if (!ls.length) return ''
    k++
    const sub = ls.reduce((a, l) => a + l.total, 0)
    return `<tr class="lot"><td>${k}</td><td colspan="4">${lot.label}</td><td class="num">${eur(sub)}</td></tr>` +
      ls.map((l, i) => `<tr><td>${k}.${i + 1}</td><td>${esc(l.label)}${l.note ? `<div class="sm">${esc(l.note)}</div>` : ''}</td><td class="num">${num(l.qty, l.unit)}</td><td>${esc(l.unit)}</td><td class="num">${eur(l.price)}</td><td class="num">${eur(l.total)}</td></tr>`).join('')
  }).join('')
  return `<div class="q-doc">
    <header class="qd-head">
      <div class="qd-co"><div class="qd-name">${esc(c.name || 'Entreprise')}</div><div>${nl(c.address)}</div>${c.phone ? `<div>${esc(c.phone)}</div>` : ''}${c.email ? `<div>${esc(c.email)}</div>` : ''}${c.siret ? `<div>SIRET ${esc(c.siret)}</div>` : ''}</div>
      <div class="qd-title"><div class="qd-h">DEVIS</div><div>N° <b>${esc(q.number ?? '')}</b></div><div>Date : ${d(date)}</div><div>Valable jusqu'au ${d(until)}</div></div>
    </header>
    <div class="qd-parties">
      <div><div class="qd-k">Client</div><b>${esc(q.client || '')}</b><div>${nl(q.clientAddress)}</div></div>
      <div><div class="qd-k">Chantier</div><b>${esc(p.name)}</b><div>${nl(q.site || q.clientAddress)}</div></div>
    </div>
    <table class="qd-t"><thead><tr><th>N°</th><th>Désignation</th><th class="num">Qté</th><th>Unité</th><th class="num">P.U. HT</th><th class="num">Total HT</th></tr></thead><tbody>${body}</tbody></table>
    <div class="qd-sum">
      <div><span>Total HT</span><b>${eur(t.ht)}</b></div>
      <div><span>TVA ${String(t.rate).replace('.', ',')} %</span><b>${eur(t.tva)}</b></div>
      <div class="ttc"><span>Total TTC</span><b>${eur(t.ttc)}</b></div>
      <div><span>Acompte à la signature (${q.deposit ?? 30} %)</span><b>${eur(t.deposit)}</b></div>
    </div>
    ${q.planning !== false && plan.steps.length ? `<div class="qd-plan"><div class="qd-k">Déroulement prévu</div><ol>${plan.steps.map((s) => `<li>${s.label} <span>(${fmtDays(s.days)})</span></li>`).join('')}</ol><div class="sm">Durée indicative : ${fmtDays(plan.days)} de travail, hors séchage, livraisons et aléas.</div></div>` : ''}
    <div class="qd-legal">
      <p>Devis gratuit. Prix en euros, fourniture et pose. Solde à la réception des travaux. ${tvaNote}</p>
      ${c.insurance ? `<p>Assurance décennale : ${esc(c.insurance)}.</p>` : ''}
      <p>Quantités établies d'après le relevé 3D du logement, à confirmer lors de la visite technique.</p>
    </div>
    <div class="qd-sign"><div>L'entreprise</div><div>Le client : date et signature, précédées de la mention « Bon pour accord »</div></div>
  </div>${annex ? `
  <div class="q-doc qd-annex">
    <div class="qd-ah"><b>Annexe 1</b> · Plan coté du logement <span>${esc(q.number ?? '')}</span></div>
    <div class="qd-planimg">${annex.plan}</div>
    <div class="sm">Plan établi d'après le relevé 3D, cotes en mètres. Échelle indicative.</div>
  </div>
  <div class="q-doc qd-annex">
    <div class="qd-ah"><b>Annexe 2</b> · Le logement avant et après les travaux <span>${esc(q.number ?? '')}</span></div>
    <div class="qd-shot"><img src="${annex.before}" alt=""><span>Avant travaux</span></div>
    <div class="qd-shot"><img src="${annex.after}" alt=""><span class="a">Après travaux</span></div>
    <div class="sm">Images de principe : teintes et matériaux indicatifs.</div>
  </div>` : ''}`
}

export async function printQuote(p: Project) {
  let annex: { plan: string; before: string; after: string } | undefined
  if (p.quote?.annex !== false && p.rooms.length) {
    const { planSvg, planBox } = await import('./drawing')
    const { snapshot3d } = await import('./view3d')
    const b0 = planBox(p, 0.2)
    const fs = Math.max(0.08, (2.4 * (b0.w * 1000 / 186)) / 1000)
    const box = planBox(p, fs)
    const plan = `<svg viewBox="${box.x} ${box.y} ${box.w} ${box.h}" width="100%" preserveAspectRatio="xMidYMid meet" font-family="Arial, sans-serif">${planSvg(p, { fs, print: true, furniture: true, sections: false })}</svg>`
    try { annex = { plan, before: snapshot3d(p, false), after: snapshot3d(p, true) } } catch { annex = undefined }
  }
  let root = document.getElementById('printRoot')
  if (!root) { root = document.createElement('div'); root.id = 'printRoot'; document.body.appendChild(root) }
  let style = document.getElementById('pageStyle')
  if (!style) { style = document.createElement('style'); style.id = 'pageStyle'; document.head.appendChild(style) }
  style.textContent = '@page { size: A4 portrait; margin: 12mm 12mm 14mm }'
  root.innerHTML = quoteHtml(p, annex)
  document.body.classList.add('printing')
  const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done) }
  window.addEventListener('afterprint', done)
  setTimeout(() => window.print(), 150)
}
