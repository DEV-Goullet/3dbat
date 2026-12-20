import type { Project, Room, Network, Equipment } from './types'
import { defaultSettings, netDef } from './types'
import { polygonArea, polylineLength, ceilingHeight } from './geometry'

export interface RoomMetrics {
  floorArea: number | null
  wallGross: number
  openings: number
  wallNet: number
  perimeter: number
  height: number
  skirting: number
  ceiling: number | null
}

export function roomMetrics(r: Room): RoomMetrics {
  const area = (s: { width: number; height: number }) => s.width * s.height
  const wallGross = r.walls.reduce((a, w) => a + area(w), 0)
  const openings = [...r.doors, ...r.windows, ...r.openings].reduce((a, s) => a + area(s), 0)
  const perimeter = r.walls.reduce((a, w) => a + w.width, 0)
  const height = r.walls.length ? r.walls.reduce((a, w) => a + w.height, 0) / r.walls.length : 0
  const doorW = [...r.doors, ...r.openings].reduce((a, s) => a + s.width, 0)
  const polys = r.floors.map((f) => f.polygon).filter((p): p is number[][] => !!p && p.length >= 3)
  const floorArea = polys.length ? polys.reduce((a, p) => a + polygonArea(p), 0) : null
  return {
    floorArea, wallGross, openings, wallNet: Math.max(0, wallGross - openings), perimeter, height,
    skirting: Math.max(0, perimeter - doorW), ceiling: floorArea,
  }
}

export interface BomLine { item: string; qty: number; unit: string; note?: string }

export function finishesBom(p: Project): BomLine[] {
  const s = { ...defaultSettings, ...p.settings }
  let wallNet = 0, floor = 0, skirting = 0
  for (const r of p.rooms) {
    const m = roomMetrics(r)
    wallNet += m.wallNet; floor += m.floorArea ?? 0; skirting += m.skirting
  }
  const waste = 1 + s.floorWaste / 100
  return [
    { item: 'Peinture murs', qty: (wallNet * s.coats) / s.paintCoverage, unit: 'L', note: `${s.coats} couches, ${s.paintCoverage} m²/L, ${wallNet.toFixed(1)} m²` },
    { item: 'Peinture plafonds', qty: (floor * s.coats) / s.paintCoverage, unit: 'L', note: `${floor.toFixed(1)} m²` },
    { item: 'Revêtement de sol', qty: floor * waste, unit: 'm²', note: `chute ${s.floorWaste} %` },
    { item: 'Plinthes', qty: skirting * waste, unit: 'm', note: `chute ${s.floorWaste} %` },
    { item: 'Sous-couche sol', qty: floor * waste, unit: 'm²' },
  ]
}

// ---- Électricité ----

const CABLE: Record<string, string> = {
  light: 'Câble 3G1,5 mm²', sockets16: 'Câble 3G1,5 mm²', sockets20: 'Câble 3G2,5 mm²',
  dedicated: 'Câble 3G2,5 mm²', cooktop: 'Câble 3G6 mm²', network: 'Câble RJ45 cat. 6',
}
const BREAKER: Record<string, string> = {
  light: 'Disjoncteur 16 A', sockets16: 'Disjoncteur 16 A', sockets20: 'Disjoncteur 20 A',
  dedicated: 'Disjoncteur 20 A', cooktop: 'Disjoncteur 32 A',
}
const MAX_POINTS: Record<string, number> = { light: 8, sockets16: 8, sockets20: 12, dedicated: 1, cooktop: 1 }

/** Longueur de câble d'un circuit : tracé horizontal + descentes vers chaque équipement. */
export function networkLength(p: Project, n: Network) {
  const s = { ...defaultSettings, ...p.settings }
  const H = ceilingHeight(p)
  const horiz = polylineLength(n.points)
  const eqs = (p.equipments ?? []).filter((e) => n.points.some((pt) => pt.eq === e.id))
  let vertical = 0
  if (n.layer === 'elec' && s.ceilingRoute) {
    eqs.forEach((e, i) => {
      const drop = Math.max(0, H - e.h)
      vertical += i === eqs.length - 1 ? drop : 2 * drop
    })
  } else if (n.layer === 'plumb') {
    vertical = eqs.reduce((a, e) => a + Math.abs(e.h - 0.1), 0)
  }
  const raw = horiz + vertical
  return { horiz, vertical, raw, total: raw * (1 + s.cableMargin / 100), equipments: eqs }
}

export interface Check { level: 'ok' | 'warn' | 'error'; text: string }

export function networkChecks(p: Project, n: Network): Check[] {
  const out: Check[] = []
  const { equipments, horiz } = networkLength(p, n)
  if (n.layer === 'elec') {
    const max = MAX_POINTS[n.type]
    const count = equipments.filter((e) => e.type !== 'panel').reduce((a, e) => a + (e.type === 'socket_double' ? 2 : 1), 0)
    if (max !== undefined) {
      out.push(count > max
        ? { level: 'error', text: `${count} points pour ${max} maximum (repère NF C 15-100)` }
        : { level: 'ok', text: `${count} point(s) sur ${max} maximum` })
    }
    if (!equipments.some((e) => e.type === 'panel')) out.push({ level: 'warn', text: 'Circuit non relié au tableau électrique' })
  } else if (n.type === 'drain') {
    const minDrop = horiz * 0.01, maxDrop = horiz * 0.03
    out.push({ level: 'ok', text: `Dénivelé nécessaire : ${(minDrop * 100).toFixed(1)} à ${(maxDrop * 100).toFixed(1)} cm sur ${horiz.toFixed(2)} m` })
    const wc = equipments.some((e) => e.type === 'wc')
    if (wc && horiz > 1.0) out.push({ level: 'warn', text: 'WC à plus de 1 m de la chute : vérifier faisabilité (Ø 100 mm)' })
    if (!equipments.some((e) => e.type === 'stack')) out.push({ level: 'warn', text: 'Évacuation non raccordée à une chute' })
  } else {
    if (!equipments.some((e) => e.type.startsWith('manifold') || e.type === 'water_heater' || e.type === 'valve'))
      out.push({ level: 'warn', text: 'Alimentation non reliée à une nourrice ou au ballon' })
  }
  return out
}

function drainDiameter(p: Project, n: Network) {
  const { equipments } = networkLength(p, n)
  if (equipments.some((e) => e.type === 'wc')) return 'PVC Ø 100 mm'
  if (equipments.some((e) => ['shower', 'bathtub', 'washer', 'dishwasher', 'sink'].includes(e.type))) return 'PVC Ø 40 mm'
  return 'PVC Ø 32 mm'
}

export function technicalBom(p: Project): { elec: BomLine[]; plumb: BomLine[] } {
  const elec = new Map<string, BomLine>()
  const plumb = new Map<string, BomLine>()
  const add = (m: Map<string, BomLine>, item: string, qty: number, unit: string) => {
    const l = m.get(item) ?? { item, qty: 0, unit }
    l.qty += qty
    m.set(item, l)
  }
  for (const n of p.networks ?? []) {
    const L = networkLength(p, n)
    if (n.layer === 'elec') {
      add(elec, CABLE[n.type] ?? 'Câble', L.total, 'm')
      if (n.type !== 'network') add(elec, 'Gaine ICTA Ø 20 mm', L.total, 'm')
      if (BREAKER[n.type]) add(elec, BREAKER[n.type], 1, 'u')
    } else {
      if (n.type === 'drain') {
        add(plumb, drainDiameter(p, n), L.total, 'm')
        add(plumb, 'Coudes PVC', Math.max(0, n.points.length - 2), 'u')
      } else {
        add(plumb, n.type === 'hot' ? 'Tube PER 16 mm rouge (EC)' : 'Tube PER 16 mm bleu (EF)', L.total, 'm')
        add(plumb, 'Raccords à sertir 16 mm', L.equipments.length * 2, 'u')
      }
    }
  }
  const eqs: Equipment[] = p.equipments ?? []
  const count = (t: string) => eqs.filter((e) => e.type === t).length
  const boxes = eqs.filter((e) => e.layer === 'elec' && e.type !== 'panel').length
  if (boxes) add(elec, "Boîtes d'encastrement", boxes, 'u')
  if (count('socket') + count('socket_double')) add(elec, 'Prises 16 A', count('socket') + 2 * count('socket_double'), 'u')
  if (count('switch')) add(elec, 'Interrupteurs', count('switch'), 'u')
  if (count('light_ceiling') + count('light_wall')) add(elec, 'Points lumineux (DCL)', count('light_ceiling') + count('light_wall'), 'u')
  const elecNets = (p.networks ?? []).filter((n) => n.layer === 'elec' && n.type !== 'network').length
  if (elecNets) add(elec, 'Interrupteur différentiel 30 mA (1 pour 8 circuits)', Math.ceil(elecNets / 8), 'u')
  const points = eqs.filter((e) => e.layer === 'plumb' && !['manifold_cold', 'manifold_hot', 'valve', 'water_heater', 'stack'].includes(e.type)).length
  if (points) add(plumb, "Robinets d'arrêt", points, 'u')
  if (count('manifold_cold') + count('manifold_hot')) add(plumb, 'Nourrices', count('manifold_cold') + count('manifold_hot'), 'u')
  return { elec: [...elec.values()], plumb: [...plumb.values()] }
}

export { netDef }
