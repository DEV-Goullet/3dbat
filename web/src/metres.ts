import { eqDef } from './types'
import { drainIssues, drainRuns, hasColumn, isManifold, isWallOut, manifoldIssues, outsOf } from './plumbing'
import type { Project, Room, Network, Equipment } from './types'
import { defaultSettings, netDef } from './types'
import { openingTwins } from './edit'
import { polygonArea, polylineLength, ceilingHeight } from './geometry'
import { at, CIRCULATION, claustraOf, doorIntoInside, frenchOf, pointInPoly, roomPoly, wallPieces } from './arch'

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
  // une cloison libre a ses deux faces dans la pièce
  const faces = (w: { free?: boolean }) => (w.free ? 2 : 1)
  const wallGross = r.walls.reduce((a, w) => a + area(w) * faces(w), 0)
  const openings = [...r.doors, ...r.windows, ...r.openings].reduce((a, s) => a + area(s), 0)
  const perimeter = r.walls.reduce((a, w) => a + w.width * faces(w), 0)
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
  let wallNet = 0, floor = 0, skirting = 0, cornice = 0
  for (const r of p.rooms) {
    const m = roomMetrics(r)
    wallNet += m.wallNet; floor += m.floorArea ?? 0; skirting += m.skirting
    if (r.cornice) cornice += m.perimeter
  }
  // Niches : fond + 4 tableaux à peindre en plus
  let nicheArea = 0
  for (const n of p.niches ?? []) nicheArea += 2 * n.d * (n.w + n.h)
  wallNet += nicheArea
  const waste = 1 + s.floorWaste / 100
  const extra: BomLine[] = cornice ? [{ item: 'Corniches (moulure de plafond)', qty: cornice * 1.1, unit: 'm', note: 'chute 10 %' }] : []
  return [...extra,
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
      const drop = n.h == null ? Math.max(0, H - e.h) : Math.abs(n.h - e.h)
      vertical += i === eqs.length - 1 ? drop : 2 * drop
    })
  } else if (n.layer === 'plumb') {
    vertical = eqs.reduce((a, e) => a + Math.abs(e.h - (n.h ?? 0.1)), 0)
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
    const run = drainRuns(p).get(n.id)
    if (!run?.out) out.push({ level: 'warn', text: "Évacuation non raccordée à une chute ou à une sortie" })
    out.push(...drainIssues(p, n, run))
  } else {
    for (const e of equipments) if (isManifold(e)) out.push(...manifoldIssues(p, e).filter((i) => i.level === 'error'))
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
  const points = eqs.filter((e) => e.layer === 'plumb' && !['manifold_cold', 'manifold_hot', 'valve', 'water_heater', 'stack', 'drain_out'].includes(e.type)).length
  if (points) add(plumb, "Robinets d'arrêt", points, 'u')
  for (const e of eqs) {
    if (isManifold(e)) add(plumb, `${eqDef(e.type)!.label}, ${outsOf(e)} départs avec vanne`, 1, 'u')
    if (isWallOut(e)) add(plumb, "Percement de mur et fourreau pour l'évacuation", 1, 'u')
    if (hasColumn(p, e)) add(plumb, 'Raccordement sur colonne de descente extérieure', 1, 'u')
  }
  return { elec: [...elec.values()], plumb: [...plumb.values()] }
}

export { netDef }

// ---- Gros œuvre, cloisons et menuiseries (d'après les murs épais) ----


export interface JoineryRow { ref: string; kind: string; room: string; w: number; h: number; sill: number; where: string }

export interface DoorLead { outside: boolean; /** ce qui l'a fait reconnaître */ why: string }

/**
 * Où mène chaque porte : l'extérieur (ou le palier), ou une autre pièce, même si elle n'a pas été scannée.
 * Un scan partiel laisse des portes intérieures sur le bord du plan : elles ne donnent pas pour autant dehors.
 */
export function doorLeads(p: Project): Map<string, DoorLead> {
  const out = new Map<string, DoorLead>(), polys = p.rooms.map(roomPoly)
  const open = new Map<number, { id: string; w: number; far: number }[]>()
  let cx = 0, cz = 0, n = 0
  for (const pl of polys) for (const q of pl ?? []) { cx += q[0]; cz += q[2]; n++ }
  for (const pc of wallPieces(p)) for (const sg of pc.segs) {
    const id = sg.op?.id
    if (!id || sg.kind !== 'door' || sg.dup || out.has(id)) continue
    const own = p.openingProps?.[id]?.outside, w = sg.op!.surf.width, mid = (sg.s0 + sg.s1) / 2, hall = CIRCULATION.test(p.rooms[pc.roomIdx]?.name ?? '')
    if (own !== undefined) out.set(id, { outside: own, why: 'Choisi par vous.' })
    else if (!pc.ext) out.set(id, { outside: false, why: 'Entre deux pièces.' })
    else if ([0.3, 0.6, 0.9].some((d) => { const q = at(pc, mid, pc.off1 + d); return polys.some((pl, k) => k !== pc.roomIdx && pl && pointInPoly(q, pl)) })) out.set(id, { outside: false, why: 'Une pièce se trouve juste derrière.' })
    else if (frenchOf(p, id)) out.set(id, { outside: true, why: '' })
    else if (w < 0.78) out.set(id, { outside: false, why: `Porte intérieure supposée : ${Math.round(w * 100)} cm, c'est étroit pour une entrée.` })
    else if (hall && !doorIntoInside(p, sg.op!, pc)) out.set(id, { outside: false, why: "Porte intérieure supposée : elle s'ouvre vers une pièce non scannée." })
    else {
      const c = at(pc, mid, 0)
      out.set(id, { outside: true, why: '' })
      if (hall) open.set(pc.roomIdx, [...(open.get(pc.roomIdx) ?? []), { id, w, far: Math.hypot(c.x - cx / n, c.z - cz / n) }])
    }
  }
  // une entrée ou un couloir n'a qu'une porte d'entrée : la plus large, à largeur égale la plus loin du centre
  for (const [k, l] of open) {
    const r = p.rooms[k], known = [...out].some(([id, d]) => d.outside && p.openingProps?.[id]?.outside && r.doors.some((o) => o.id === id))
    const wide = Math.max(...l.map((d) => d.w)), first = known ? undefined : l.filter((d) => d.w > wide - 0.03).sort((a, b) => b.far - a.far)[0]
    for (const d of l) if (d !== first) out.set(d.id, { outside: false, why: "Porte intérieure supposée : une autre porte de cette pièce est l'entrée." })
  }
  return out
}

export function joinery(p: Project): JoineryRow[] {
  const leads = doorLeads(p)
  const seen = new Set<string>()
  const rows: JoineryRow[] = []
  const count: Record<string, number> = { door: 0, french: 0, window: 0, opening: 0 }
  for (const pc of wallPieces(p)) for (const sg of pc.segs) {
    if (!sg.op || sg.dup || seen.has(sg.op.id)) continue
    seen.add(sg.op.id)
    const room = p.rooms.find((r) => [...r.doors, ...r.windows, ...r.openings].some((s) => s.id === sg.op!.id))
    const k = sg.kind === 'door' && frenchOf(p, sg.op.id) ? 'french' : sg.kind as 'door' | 'window' | 'opening'
    count[k]++
    rows.push({
      ref: `${k === 'french' ? 'PF' : k === 'door' ? 'P' : k === 'window' ? 'F' : 'B'}${count[k]}`,
      kind: k === 'french' ? 'Porte-fenêtre 2 vantaux' : k === 'door' ? 'Porte' : k === 'window' ? 'Fenêtre' : claustraOf(p, sg.op.id) ? `Claustra (${claustraOf(p, sg.op.id)!.posts} poteaux bois)` : 'Baie libre',
      room: room?.name ?? '',
      w: sg.s1 - sg.s0, h: sg.op.y1 - sg.op.y0, sill: Math.max(0, sg.op.y0),
      where: (leads.get(sg.op.id)?.outside ?? pc.ext) ? 'extérieur' : 'cloison',
    })
  }
  return rows
}

/** Où mène cette porte ; la copie scannée depuis la pièce voisine donne la même réponse. */
export function doorLead(p: Project, id: string): DoorLead {
  const all = doorLeads(p)
  return all.get(id) ?? openingTwins(p, id).map((t) => all.get(t)).find((x) => !!x) ?? { outside: false, why: '' }
}

export function structureBom(p: Project): BomLine[] {
  let partition = 0, partitionT = 0, ext = 0, extT = 0
  for (const pc of wallPieces(p)) {
    let a = (pc.s1 - pc.s0) * pc.h
    for (const sg of pc.segs) if (sg.op) a -= (sg.s1 - sg.s0) * Math.max(0, Math.min(pc.h, sg.op.y1) - Math.max(0, sg.op.y0))
    if (pc.ext) { ext += a; extT = Math.max(extT, pc.t) } else { partition += a; partitionT = Math.max(partitionT, pc.t) }
  }
  const j = joinery(p)
  const lines: BomLine[] = []
  if (partition) lines.push({ item: 'Cloisons entre pièces (une face)', qty: partition, unit: 'm²', note: `épaisseur jusqu'à ${Math.round(partitionT * 100)} cm, ouvertures déduites` })
  if (partition) lines.push({ item: 'Plaques de plâtre cloisons (2 faces)', qty: partition * 2 * 1.1, unit: 'm²', note: 'chute 10 %' })
  if (ext) lines.push({ item: 'Murs extérieurs (face intérieure, doublage)', qty: ext, unit: 'm²', note: `épaisseur ${Math.round(extT * 100)} cm, ouvertures déduites` })
  const n = (k: string, where?: string) => j.filter((r) => r.kind === k && (!where || r.where === where)).length
  if (n('Porte', 'cloison')) lines.push({ item: 'Portes intérieures', qty: n('Porte', 'cloison'), unit: 'u' })
  if (n('Porte', 'extérieur')) lines.push({ item: 'Portes donnant sur l\'extérieur ou le palier', qty: n('Porte', 'extérieur'), unit: 'u' })
  if (n('Porte-fenêtre 2 vantaux')) lines.push({ item: 'Portes-fenêtres deux vantaux', qty: n('Porte-fenêtre 2 vantaux'), unit: 'u', note: 'détail dans le tableau des menuiseries' })
  if (n('Fenêtre')) lines.push({ item: 'Fenêtres', qty: n('Fenêtre'), unit: 'u', note: 'détail dans le tableau des menuiseries' })
  for (const nc of p.niches ?? []) lines.push({ item: `Niche${nc.label && !nc.label.startsWith('Détectée') ? ' ' + nc.label : ''}`, qty: 1, unit: 'u', note: `${Math.round(nc.w * 100)} × ${Math.round(nc.h * 100)} cm, profondeur ${Math.round(nc.d * 100)} cm, à ${Math.round(nc.b * 100)} cm du sol` })
  if ((p.furniture ?? []).length) lines.push({ item: 'Mobilier et équipements posés', qty: (p.furniture ?? []).length, unit: 'u' })
  return lines
}
