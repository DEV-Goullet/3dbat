// Modification directe des ouvertures et des niches (sans affichage) : ce qu'on peut saisir, jusqu'où,
// sur quoi ça s'accroche, et l'écriture dans le projet. Utilisé par la 3D, le plan et les tests.
import type { French, Niche, Project, Surface } from './types'
import { center, makeSurface } from './geometry'
import { at, doorIntoInside, floorLevel, FRENCH, frenchOf, nichesOnPiece, samePlace, wallFrames, wallPieces, type WallPiece } from './arch'

export type OpCat = 'door' | 'window' | 'opening'
/** Ce qu'on choisit à l'écran : la porte-fenêtre est enregistrée comme une porte garnie de deux vantaux vitrés. */
export type OpKind = OpCat | 'french'
export interface Rect { s0: number; s1: number; y0: number; y1: number; d: number }
export type Handle = 's0' | 's1' | 'y0' | 'y1' | 'move' | 'd'
export type DimKey = 'w' | 'h' | 'b' | 'd' | 'l' | 'r'
export interface Blocker { s0: number; s1: number; y0: number; y1: number; name: string }
export interface Guide { axis: 's' | 'y'; at: number; from: number; to: number; label: string }

export interface EditTarget {
  id: string
  kind: OpCat | 'niche'
  name: string
  roomName: string
  /** tronçon qui porte l'élément : repère s (le long du mur), y (depuis le sol), n (épaisseur) */
  pc: WallPiece
  /** murs à redessiner quand l'élément change */
  walls: string[]
  rect: Rect
  lim: { s0: number; s1: number; H: number; d: number }
  /** côté du mur creusé par la niche */
  side: 0 | 1
  /** voisins à ne pas recouvrir */
  blockers: Blocker[]
  /** hauteurs sur lesquelles s'aligner */
  levels: { y: number; s0: number; s1: number; label: string }[]
  widths: { w: number; label: string }[]
  /** la même ouverture vue de la pièce voisine */
  twins: string[]
}

export interface EditResult { rect: Rect; guides: Guide[]; limit: string | null }

export const OP_NAME: Record<OpKind | 'niche', string> = { french: 'Porte-fenêtre', door: 'Porte', window: 'Fenêtre', opening: 'Baie libre', niche: 'Niche' }
const LE: Record<OpCat | 'niche', string> = { door: 'la porte', window: 'la fenêtre', opening: 'la baie', niche: 'la niche' }
const MIN = { op: { w: 0.3, h: 0.2 }, niche: { w: 0.05, h: 0.05 } }
const EPS = 1e-4
const cm = (v: number) => Math.round(v * 100) / 100
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const dot = (a: { x: number; z: number }, b: { x: number; z: number }) => a.x * b.x + a.z * b.z
const sOf = (pc: WallPiece, q: { x: number; z: number }) => (q.x - pc.a.x) * pc.u.x + (q.z - pc.a.z) * pc.u.z

const surfaces = (p: Project) => p.rooms.flatMap((r) => [...r.doors, ...r.windows, ...r.openings])
export const surfaceOf = (p: Project, id: string): Surface | undefined => surfaces(p).find((s) => s.id === id)

/** La même ouverture enregistrée dans la pièce voisine (chaque pièce scannée a sa propre copie). */
export function openingTwins(p: Project, id: string): string[] {
  const s = surfaceOf(p, id)
  if (!s) return []
  return surfaces(p).filter((o) => o !== s && samePlace(s, o)).map((o) => o.id)
}

/** La porte dessinée pour cet identifiant : elle-même, ou celle de la pièce voisine. */
function shownDoor(p: Project, id: string) {
  const all = wallPieces(p).flatMap((pc) => pc.segs.filter((sg) => sg.kind === 'door').map((sg) => ({ pc, sg, op: sg.op! })))
  const own = all.filter((d) => d.op.id === id)
  const main = own.find((d) => !d.sg.dup)
  if (main) return main
  const ids = new Set(own.length ? own.map((d) => d.sg.dup) : openingTwins(p, id))
  return all.find((d) => !d.sg.dup && ids.has(d.op.id)) ?? null
}
/** Passe la charnière de l'autre côté. */
export function flipHinge(p: Project, id: string) {
  const d = shownDoor(p, id), k = d?.op.id ?? id, all = (p.openingProps ??= {})
  all[k] = { ...all[k], hinge: all[k]?.hinge === 'end' ? 'start' : 'end' }
}
/** Fait ouvrir la porte de l'autre côté du mur. */
export function flipSide(p: Project, id: string) {
  const d = shownDoor(p, id), k = d?.op.id ?? id, all = (p.openingProps ??= {})
  all[k] = { ...all[k], out: !(d ? d.op.inside !== doorIntoInside(p, d.op, d.pc) : all[k]?.out) }
}

/** Prépare la modification d'une ouverture ou d'une niche ; null si l'élément n'est porté par aucun mur. */
export function editTarget(p: Project, id: string): EditTarget | null {
  const niche = p.niches?.find((n) => n.id === id)
  const all = wallPieces(p)
  const twins = niche ? [] : openingTwins(p, id)
  // une niche appartient à son mur ou à l'autre face de la cloison, pas au mur aligné de la pièce d'à côté
  const nf = niche && wallFrames(p).find((x) => x.w.id === niche.wallId)
  let mine = niche ? all.filter((pc) => nf && (pc.wallId === niche.wallId || dot(pc.n, nf.n) < -0.9) && nichesOnPiece(p, pc).some((c) => c.id === id)) : all.filter((pc) => pc.segs.some((g) => g.op?.id === id))
  if (!mine.length && !niche) {
    // la copie affichée est celle de la pièce voisine
    const t = twins.find((x) => all.some((pc) => pc.segs.some((g) => g.op?.id === x)))
    if (t) return { ...editTarget(p, t)!, id, twins }
    return null
  }
  if (!mine.length) return null
  const pc = mine[0]
  // un élément à cheval sur deux tronçons du même mur se modifie d'un seul tenant
  mine = mine.filter((q) => Math.abs(dot(q.u, pc.u)) > 0.98 && Math.abs((q.a.x - pc.a.x) * pc.n.x + (q.a.z - pc.a.z) * pc.n.z) < 0.7)
  const span = (q: WallPiece, a: number, b: number): [number, number] => {
    const x = sOf(pc, at(q, a, 0)), y = sOf(pc, at(q, b, 0))
    return [Math.min(x, y), Math.max(x, y)]
  }
  let kind: OpCat | 'niche' = 'niche', side: 0 | 1 = 0
  const rect: Rect = { s0: Infinity, s1: -Infinity, y0: 0, y1: 0, d: 0 }
  const lim = { s0: Infinity, s1: -Infinity, H: pc.h, d: 0 }
  const blockers: Blocker[] = [], along: WallPiece[] = []
  const grow = (s0: number, s1: number) => { rect.s0 = Math.min(rect.s0, s0); rect.s1 = Math.max(rect.s1, s1) }
  for (const q of mine) {
    const [l0, l1] = span(q, Math.max(0, q.s0), Math.min(q.L, q.s1))
    lim.s0 = Math.min(lim.s0, l0); lim.s1 = Math.max(lim.s1, l1); lim.H = Math.min(lim.H, q.h)
    for (const g of q.segs) {
      if (!g.op) continue
      const [s0, s1] = span(q, g.s0, g.s1)
      if (g.op.id === id) { kind = g.op.kind; grow(s0, s1); rect.y0 = Math.max(0, g.op.y0); rect.y1 = Math.min(q.h, g.op.y1) }
      else blockers.push({ s0, s1, y0: niche ? g.op.y0 : -Infinity, y1: niche ? g.op.y1 : Infinity, name: LE[g.op.kind] })
    }
  }
  // une ouverture peut glisser sur tout son mur, au-delà de la partie commune avec la pièce voisine
  if (!niche) {
    const f = wallFrames(p).find((x) => x.w.id === pc.wallId)
    const a = f && sOf(pc, f.a), b = f && sOf(pc, f.b)
    for (const q of f ? all : []) {
      if (mine.includes(q) || Math.abs(dot(q.u, pc.u)) < 0.98) continue
      const off = (q.a.x - pc.a.x) * pc.n.x + (q.a.z - pc.a.z) * pc.n.z
      if (q.wallId !== pc.wallId && (dot(q.n, pc.n) > 0 || off < -0.06 || off > 0.6)) continue
      const [l0, l1] = span(q, Math.max(0, q.s0), Math.min(q.L, q.s1)), lo = Math.max(l0, Math.min(a!, b!)), hi = Math.min(l1, Math.max(a!, b!))
      if (hi - lo < 0.02) continue
      along.push(q)
      lim.s0 = Math.min(lim.s0, lo); lim.s1 = Math.max(lim.s1, hi); lim.H = Math.max(rect.y1, Math.min(lim.H, q.h))
      for (const g of q.segs) if (g.op && !twins.includes(g.op.id)) { const [s0, s1] = span(q, g.s0, g.s1); blockers.push({ s0, s1, y0: -Infinity, y1: Infinity, name: LE[g.op.kind] }) }
    }
  }
  // largeur réelle : le dessin néglige les quelques centimètres qui dépassent sur le tronçon voisin
  const own = niche ? undefined : surfaceOf(p, id)
  if (own) { const c = sOf(pc, center(own)); grow(Math.max(lim.s0, c - own.width / 2), Math.min(lim.s1, c + own.width / 2)) }
  const cuts = [...mine, ...along].flatMap((q) => nichesOnPiece(p, q).map((c) => ({ q, c })))
  if (niche) {
    for (const { q, c } of cuts) if (c.id === id) {
      grow(...span(q, c.s0, c.s1))
      rect.y0 = Math.max(0, c.y0); rect.y1 = Math.min(q.h, c.y1); rect.d = c.d
      side = (dot(q.n, pc.n) > 0 ? c.side : 1 - c.side) as 0 | 1
    }
    lim.d = pc.t - 0.02
  }
  for (const { q, c } of cuts) {
    if (c.id === id) continue
    const [s0, s1] = span(q, c.s0, c.s1)
    if (niche && ((dot(q.n, pc.n) > 0 ? c.side : 1 - c.side) !== side)) continue
    blockers.push({ s0, s1, y0: c.y0, y1: c.y1, name: LE.niche })
  }
  // bords d'autres ouvertures à la même hauteur ou de même largeur, celles du même mur d'abord
  const levels: EditTarget['levels'] = [], widths: EditTarget['widths'] = []
  for (const q of [...mine, ...all.filter((x) => !mine.includes(x))]) for (const g of q.segs) {
    if (!g.op || g.op.id === id || twins.includes(g.op.id)) continue
    const same = mine.includes(q)
    const [s0, s1] = same ? span(q, g.s0, g.s1) : [rect.s0, rect.s1]
    const who = LE[g.op.kind] + (same ? '' : ` (${p.rooms[q.roomIdx]?.name ?? 'autre pièce'})`)
    if (g.op.y0 > 0.02) levels.push({ y: g.op.y0, s0, s1, label: `Aligné sur ${who}` })
    if (g.op.y1 < lim.H - 0.02) levels.push({ y: g.op.y1, s0, s1, label: `Aligné sur ${who}` })
    if (g.op.kind === kind) widths.push({ w: g.s1 - g.s0, label: `Même largeur que ${who}` })
  }
  const roomName = p.rooms.find((r) => niche ? r.walls.some((w) => w.id === niche.wallId) : [...r.doors, ...r.windows, ...r.openings].some((o) => o.id === id))?.name ?? ''
  const name = niche ? (niche.label && !niche.label.startsWith('Détectée') ? niche.label : 'Niche') : kind === 'opening' && p.openingProps?.[id]?.posts ? 'Claustra' : OP_NAME[kind === 'door' && frenchOf(p, id) ? 'french' : kind]
  return { id, kind, name, roomName, pc, walls: [...new Set([...mine, ...along].map((q) => q.wallId))], rect, lim, side, blockers, levels, widths, twins }
}

/** Poignées utiles : une porte reste posée au sol, seule une niche a une profondeur. */
export function handlesOf(t: EditTarget): Handle[] {
  return t.kind === 'door' ? ['s0', 's1', 'y1', 'move'] : t.kind === 'niche' ? ['s0', 's1', 'y0', 'y1', 'move', 'd'] : ['s0', 's1', 'y0', 'y1', 'move']
}

const minOf = (t: EditTarget) => (t.kind === 'niche' ? MIN.niche : MIN.op)
const gapOf = (t: EditTarget) => (t.kind === 'niche' ? 0.02 : 0.05)
const hitY = (b: Blocker, y0: number, y1: number) => b.y0 < y1 - EPS && b.y1 > y0 + EPS
const hitS = (b: Blocker, s0: number, s1: number) => b.s0 < s1 - EPS && b.s1 > s0 + EPS

/** Place libre autour de l'élément, le long du mur et en hauteur (un contact déjà existant est toléré). */
function room(t: EditTarget, r: Rect, y0 = r.y0, y1 = r.y1) {
  const g = gapOf(t), mid = (r.s0 + r.s1) / 2, my = (r.y0 + r.y1) / 2
  const o = { s0: t.lim.s0, s1: t.lim.s1, y0: 0, y1: t.lim.H, n: { s0: 'le mur', s1: 'le mur', y0: 'le sol', y1: 'le plafond' } }
  for (const b of t.blockers) {
    if (hitY(b, y0, y1)) {
      if ((b.s0 + b.s1) / 2 < mid) { if (b.s1 + g > o.s0) { o.s0 = b.s1 + g; o.n.s0 = b.name } }
      else if (b.s0 - g < o.s1) { o.s1 = b.s0 - g; o.n.s1 = b.name }
    } else if (hitS(b, r.s0, r.s1)) {
      if ((b.y0 + b.y1) / 2 < my) { if (b.y1 + g > o.y0) { o.y0 = b.y1 + g; o.n.y0 = b.name } }
      else if (b.y0 - g < o.y1) { o.y1 = b.y0 - g; o.n.y1 = b.name }
    }
  }
  o.s0 = Math.min(o.s0, r.s0); o.s1 = Math.max(o.s1, r.s1); o.y0 = Math.min(o.y0, r.y0); o.y1 = Math.max(o.y1, r.y1)
  return o
}
const FULL = 'Aucune place libre à côté : réduisez la largeur'
const stop = (n: string) => `Bloqué par ${n}`

/**
 * Élément après un déplacement de poignée depuis son état de départ (t.rect).
 * ds, dy, dd : déplacement en mètres ; tol : distance d'accrochage ; prev : dernier état valable.
 */
export function dragRect(t: EditTarget, h: Handle, ds: number, dy: number, dd: number, tol: number, prev: Rect = t.rect): EditResult {
  const a = t.rect, r: Rect = { ...a }, m = minOf(t), guides: Guide[] = []
  let limit: string | null = null
  const level = (y: number, shift = 0) => {
    let best: EditTarget['levels'][number] | null = null
    for (const l of t.levels) if (Math.abs(l.y - y - shift) < (best ? Math.abs(best.y - y - shift) - EPS : tol)) best = l
    return best
  }
  const guideY = (l: EditTarget['levels'][number]) => guides.push({ axis: 'y', at: l.y, from: Math.min(l.s0, r.s0), to: Math.max(l.s1, r.s1), label: l.label })
  if (h === 'd') {
    r.d = clamp(cm(a.d + dd), Math.min(0.02, a.d), Math.max(t.lim.d, a.d))
    if (a.d + dd > t.lim.d + 0.01) limit = 'Le mur n’est pas plus épais'
    return { rect: r, guides, limit }
  }
  const free = room(t, a)
  if (h === 's0' || h === 's1') {
    const left = h === 's0', fixed = left ? a.s1 : a.s0
    let w = left ? fixed - (a.s0 + ds) : a.s1 + ds - fixed
    const wide = left ? fixed - free.s0 : free.s1 - fixed
    const eq = t.widths.filter((x) => Math.abs(x.w - w) < tol && x.w <= wide + EPS).sort((x, y) => Math.abs(x.w - w) - Math.abs(y.w - w))[0]
    if (w > wide - EPS) { if (w > wide + 0.01) limit = stop(free.n[h]); w = wide }
    else if (eq) { w = eq.w; guides.push({ axis: 'y', at: a.y1, from: left ? fixed - w : fixed, to: left ? fixed : fixed + w, label: eq.label }) }
    else w = Math.min(wide, cm(w))
    w = Math.max(Math.min(m.w, a.s1 - a.s0), w)
    if (left) r.s0 = fixed - w; else r.s1 = fixed + w
    return { rect: r, guides, limit }
  }
  if (h === 'y0' || h === 'y1') {
    const low = h === 'y0'
    let y = a[h] + dy
    const l = level(y)
    y = l ? l.y : cm(y)
    const min = Math.min(m.h, a.y1 - a.y0)
    const lo = low ? free.y0 : a.y0 + min, hi = low ? a.y1 - min : free.y1
    if (low ? y < lo - 0.01 : y > hi + 0.01) limit = low && free.y0 < EPS ? 'Posé au sol' : stop(free.n[h])
    r[h] = clamp(y, lo, hi)
    if (l && Math.abs(r[h] - l.y) < EPS) guideY(l)
    return { rect: r, guides, limit }
  }
  // déplacement : la hauteur ne change que si on s'en écarte franchement
  const w = a.s1 - a.s0, H = a.y1 - a.y0
  if (t.kind !== 'door' && Math.abs(dy) > tol) {
    const lb = level(a.y0 + dy), lt = level(a.y1 + dy)
    const l = lb && (!lt || Math.abs(lb.y - a.y0 - dy) <= Math.abs(lt.y - a.y1 - dy)) ? lb : lt
    const y = l ? (l === lb ? l.y : l.y - H) : cm(a.y0 + dy)
    r.y0 = clamp(y, 0, Math.max(0, t.lim.H - H)); r.y1 = r.y0 + H
    if (l && Math.min(Math.abs(r.y0 - l.y), Math.abs(r.y1 - l.y)) < EPS) guideY(l)
  }
  const f = room(t, a, r.y0, r.y1), full = f.s1 - f.s0 < w + 0.015
  let s = a.s0 + ds
  const centers = [{ c: (t.lim.s0 + t.lim.s1) / 2, label: 'Centré sur le mur' }]
  if (f.n.s0 !== 'le mur' || f.n.s1 !== 'le mur') centers.push({ c: (f.s0 + f.s1) / 2, label: 'Centré dans l’espace libre' })
  const ct = centers.find((x) => Math.abs(x.c - w / 2 - s) < tol)
  s = ct ? ct.c - w / 2 : t.lim.s0 + cm(s - t.lim.s0)
  if (s < f.s0 - 0.01) limit = full ? FULL : stop(f.n.s0)
  if (s + w > f.s1 + 0.01) limit = full ? FULL : stop(f.n.s1)
  r.s0 = clamp(s, f.s0, Math.max(f.s0, f.s1 - w)); r.s1 = r.s0 + w
  if (ct && Math.abs(r.s0 - s) < EPS) guides.push({ axis: 's', at: ct.c, from: 0, to: t.lim.H, label: ct.label })
  const was = (b: Blocker) => hitS(b, a.s0, a.s1) && hitY(b, a.y0, a.y1)
  if (t.blockers.some((b) => !was(b) && hitS(b, r.s0, r.s1) && hitY(b, r.y0, r.y1))) return { rect: { ...prev }, guides: [], limit: 'Place déjà occupée' }
  return { rect: r, guides, limit }
}

/** Cote tapée (m). anchor : bord qui ne bouge pas quand on change la largeur ou la hauteur. */
export function setDim(t: EditTarget, k: DimKey, v: number, anchor: 's0' | 's1' | 'y1' | 'mid' = 'mid'): EditResult {
  const a = t.rect, r: Rect = { ...a }, m = minOf(t), f = room(t, a)
  const w = a.s1 - a.s0, h = a.y1 - a.y0
  if (k === 'w') {
    const lo = anchor === 's0' ? a.s0 : f.s0, hi = anchor === 's1' ? a.s1 : f.s1
    const nw = clamp(v, Math.min(m.w, w), hi - lo)
    const s = anchor === 's0' ? a.s0 : anchor === 's1' ? a.s1 - nw : (a.s0 + a.s1 - nw) / 2
    r.s0 = clamp(s, lo, hi - nw); r.s1 = r.s0 + nw
  } else if (k === 'h') {
    if (anchor === 'y1') r.y0 = clamp(a.y1 - v, f.y0, a.y1 - Math.min(m.h, h))
    else r.y1 = clamp(a.y0 + v, a.y0 + Math.min(m.h, h), f.y1)
  } else if (k === 'b') { r.y0 = clamp(v, f.y0, f.y1 - h); r.y1 = r.y0 + h }
  else if (k === 'd') r.d = clamp(v, 0.02, t.lim.d)
  else {
    const s = k === 'l' ? t.lim.s0 + v : t.lim.s1 - v - w
    r.s0 = clamp(s, f.s0, f.s1 - w); r.s1 = r.s0 + w
  }
  const got = dimsOf(t, r)[k]
  return { rect: r, guides: [], limit: Math.abs(got - v) > 0.004 ? `Limité à ${Math.round(got * 100)} cm` : null }
}

export function dimsOf(t: EditTarget, r: Rect): Record<DimKey, number> {
  return { w: r.s1 - r.s0, h: r.y1 - r.y0, b: r.y0, d: r.d, l: r.s0 - t.lim.s0, r: t.lim.s1 - r.s1 }
}

/** Écrit l'élément dans le projet, des deux côtés de la cloison pour une ouverture. */
export function applyRect(p: Project, t: EditTarget, r: Rect) {
  const mid = (r.s0 + r.s1) / 2
  if (t.kind === 'niche') {
    const n = p.niches?.find((x) => x.id === t.id), f = n && wallFrames(p).find((x) => x.w.id === n.wallId)
    if (!n || !f) return
    const q = at(t.pc, mid, 0)
    n.s = (q.x - f.a.x) * f.u.x + (q.z - f.a.z) * f.u.z
    n.w = r.s1 - r.s0; n.h = r.y1 - r.y0; n.b = r.y0; n.d = r.d
    return
  }
  const fy = floorLevel(p)
  for (const id of [t.id, ...t.twins]) {
    const o = surfaceOf(p, id)
    if (!o) continue
    const k = mid - sOf(t.pc, center(o))
    o.transform[12] += t.pc.u.x * k
    o.transform[14] += t.pc.u.z * k
    o.transform[13] = fy + (r.y0 + r.y1) / 2
    o.width = r.s1 - r.s0
    o.height = r.y1 - r.y0
  }
}

/** Emplacement libre de largeur w le plus proche de l'abscisse s, ou null si le mur est plein. */
function freeSpot(busy: { s0: number; s1: number }[], L: number, s: number, w: number, min: number): { s0: number; w: number } | null {
  const E = 0.05
  let best: { s0: number; w: number } | null = null, bd = Infinity, from = E
  for (const b of [...busy].sort((x, y) => x.s0 - y.s0).concat({ s0: L, s1: L })) {
    const to = b.s0 - E, ww = Math.min(w, to - from)
    if (ww >= min) {
      const s0 = clamp(s - ww / 2, from, to - ww), d = Math.abs(s0 + ww / 2 - s) + (w - ww)
      if (d < bd) { bd = d; best = { s0, w: ww } }
    }
    from = Math.max(from, b.s1 + E)
  }
  return best
}

/** Ce qui occupe déjà un mur, vu depuis son propre repère. */
function busyOn(p: Project, wallId: string, y0: number, y1: number, forNiche: boolean) {
  const f = wallFrames(p).find((x) => x.w.id === wallId)
  if (!f) return []
  const out: { s0: number; s1: number }[] = []
  const add = (pc: WallPiece, a: number, b: number) => {
    const s = [at(pc, a, 0), at(pc, b, 0)].map((q) => (q.x - f.a.x) * f.u.x + (q.z - f.a.z) * f.u.z)
    out.push({ s0: Math.min(...s), s1: Math.max(...s) })
  }
  for (const pc of wallPieces(p)) {
    if (Math.abs(dot(pc.u, f.u)) < 0.98) continue
    const off = (pc.a.x - f.a.x) * f.n.x + (pc.a.z - f.a.z) * f.n.z
    if (pc.wallId !== wallId && (dot(pc.n, f.n) > 0 || off < -0.06 || off > 0.6)) continue
    for (const g of pc.segs) if (g.op && (!forNiche || (g.op.y0 < y1 && g.op.y1 > y0))) add(pc, g.s0, g.s1)
    for (const c of nichesOnPiece(p, pc)) if (c.y0 < y1 && c.y1 > y0) add(pc, c.s0, c.s1)
  }
  return out.filter((b) => b.s1 > 0 && b.s0 < f.L)
}

const NEW_OP = (cat: OpKind, posts?: number) => (cat === 'french' ? { w: 1.4, min: 1, h: 2.15, b: 0 } : cat === 'door' ? { w: 0.83, min: 0.6, h: 2.04, b: 0 } : cat === 'window' ? { w: 1.2, min: 0.4, h: 1.25, b: 0.95 } : posts ? { w: 1.5, min: 0.4, h: 9, b: 0 } : { w: 0.9, min: 0.6, h: 2.1, b: 0 })
/** Pourquoi une ouverture ne peut pas être ajoutée sur ce mur : ce qu'il faut, et ce qui reste. */
export function noRoomFor(p: Project, wallId: string, cat: OpKind | 'niche', posts?: number): string {
  const f = wallFrames(p).find((x) => x.w.id === wallId)
  if (!f) return 'Pas assez de place sur ce mur.'
  const min = cat === 'niche' ? 0.1 : NEW_OP(cat, posts).min, busy = cat === 'niche' ? busyOn(p, wallId, nicheAt(f.h).b, nicheAt(f.h).b + nicheAt(f.h).h, true) : busyOn(p, wallId, 0, f.h, false)
  let from = 0.05, best = 0
  for (const b of busy.sort((x, y) => x.s0 - y.s0).concat({ s0: f.L, s1: f.L })) { best = Math.max(best, b.s0 - 0.05 - from); from = Math.max(from, b.s1 + 0.05) }
  const what = cat === 'opening' && posts ? 'un claustra' : { french: 'une porte-fenêtre', door: 'une porte', window: 'une fenêtre', opening: 'une baie', niche: 'une niche' }[cat]
  return `Il faut au moins ${Math.round(min * 100)} cm libres pour ${what}. ${best < 0.01 ? 'Ce mur est plein.' : `Il en reste ${Math.floor(best * 100)} sur ce mur.`}`
}
const nicheAt = (H: number) => ({ h: Math.min(0.4, H - 0.2), b: Math.min(1.2, Math.max(0, H - 0.6)) })

/** Ajoute une ouverture au plus près de l'abscisse s ; null si la place manque. */
export function addOpening(p: Project, wallId: string, s: number, kind: OpKind, posts?: number): string | null {
  const f = wallFrames(p).find((x) => x.w.id === wallId)
  if (!f) return null
  const spec = NEW_OP(kind, posts), cat = kind === 'french' ? 'door' : kind
  const spot = freeSpot(busyOn(p, wallId, 0, f.h, false), f.L, s, spec.w, spec.min)
  if (!spot) return null
  const q = (k: number) => ({ x: f.a.x + f.u.x * k, z: f.a.z + f.u.z * k })
  const h = Math.min(spec.h, f.h - 0.05 - spec.b)
  const surf = makeSurface(cat, q(spot.s0), q(spot.s0 + spot.w), Math.max(MIN.op.h, h), floorLevel(p) + spec.b)
  surf.parentId = wallId
  put(p.rooms[f.i], cat, surf)
  if (posts) (p.openingProps ??= {})[surf.id] = { posts }
  if (kind === 'french') (p.openingProps ??= {})[surf.id] = { french: { ...FRENCH } }
  return surf.id
}

export function addNiche(p: Project, wallId: string, s: number): string | null {
  const f = wallFrames(p).find((x) => x.w.id === wallId)
  if (!f) return null
  const { h, b } = nicheAt(f.h)
  const spot = freeSpot(busyOn(p, wallId, b, b + h, true), f.L, s, 0.6, 0.1)
  if (!spot) return null
  const n: Niche = { id: crypto.randomUUID(), wallId, s: spot.s0 + spot.w / 2, w: spot.w, h, b, d: 0.15, label: 'Étagère encastrée' }
  p.niches = [...(p.niches ?? []), n]
  return n.id
}

/** Porte l'élément sur un autre mur, au plus près de l'abscisse s, sans changer sa taille ; false si la place manque. */
export function moveToWall(p: Project, id: string, wallId: string, s: number, twins = new Set(openingTwins(p, id))): boolean {
  const f = wallFrames(p).find((x) => x.w.id === wallId), n = p.niches?.find((x) => x.id === id), o = n ? undefined : surfaceOf(p, id)
  if (!f || (!n && !o)) return false
  const w = n ? n.w : o!.width, y0 = n ? n.b : Math.max(0, o!.transform[13] - o!.height / 2 - floorLevel(p)), h = Math.min(n ? n.h : o!.height, f.h - y0)
  if (h < (n ? MIN.niche.h : MIN.op.h)) return false
  const spot = freeSpot(busyOn(p, wallId, y0, y0 + h, !!n), f.L, s, w, w - EPS)
  if (!spot) return false
  const mid = spot.s0 + spot.w / 2
  if (n) {
    n.wallId = wallId; n.s = mid; n.h = h
    // une cloison plus mince ne se laisse pas traverser
    const t = editTarget(p, id)
    if (!t) return false
    n.d = Math.min(n.d, Math.max(0.02, t.lim.d))
    return true
  }
  const cat = o!.category as OpCat, at0 = (k: number) => ({ x: f.a.x + f.u.x * k, z: f.a.z + f.u.z * k })
  for (const r of p.rooms) {
    r.doors = r.doors.filter((x) => x !== o && !twins.has(x.id))
    r.windows = r.windows.filter((x) => x !== o && !twins.has(x.id))
    r.openings = r.openings.filter((x) => x !== o && !twins.has(x.id))
  }
  put(p.rooms[f.i], cat, { ...o!, ...makeSurface(cat, at0(mid - w / 2), at0(mid + w / 2), h, floorLevel(p) + y0), id, parentId: wallId })
  return true
}

const listOf = (r: Project['rooms'][number], c: OpCat) => (c === 'door' ? r.doors : c === 'window' ? r.windows : r.openings)
function put(r: Project['rooms'][number], c: OpCat, s: Surface) { s.category = c; listOf(r, c).push(s) }

/** Change une fenêtre en porte, une porte en baie… des deux côtés de la cloison. */
export function setKind(p: Project, id: string, kind: OpKind) {
  const t = editTarget(p, id), cat = kind === 'french' ? 'door' : kind
  if (!t || t.kind === 'niche' || (t.kind === cat && !!frenchOf(p, id) === (kind === 'french'))) return
  for (const k of [id, ...t.twins]) for (const r of p.rooms) for (const c of ['door', 'window', 'opening'] as const) {
    const l = listOf(r, c), i = l.findIndex((o) => o.id === k)
    if (i >= 0 && c !== cat) { put(r, cat, l.splice(i, 1)[0]); break }
  }
  // une porte descend jusqu'au sol
  if (cat === 'door' && t.rect.y0 > 0) applyRect(p, t, { ...t.rect, y0: 0 })
  if (cat !== 'opening' && p.openingProps) for (const k of [id, ...t.twins]) if (p.openingProps[k]) { delete p.openingProps[k].posts; delete p.openingProps[k].base }
  setFrench(p, id, kind === 'french' ? {} : null)
  // deux vantaux demandent plus de place qu'une porte simple
  const n = kind === 'french' ? editTarget(p, id) : null
  if (n && n.rect.s1 - n.rect.s0 < NEW_OP('french').min) applyRect(p, n, setDim(n, 'w', NEW_OP('french').w).rect)
}

/** Règle une porte-fenêtre, des deux côtés de la cloison ; null en refait une porte simple. */
export function setFrench(p: Project, id: string, patch: Partial<French> | null) {
  const cur = frenchOf(p, id) ?? FRENCH
  for (const k of [id, ...openingTwins(p, id)]) {
    if (!patch) { if (p.openingProps?.[k]) delete p.openingProps[k].french; continue }
    const all = (p.openingProps ??= {})
    all[k] = { ...all[k], french: { ...cur, ...patch } }
  }
}

/** Ajoute une imposte au-dessus des vantaux, ou la retire : les vantaux gardent leur hauteur tant que le mur le permet. */
export function toggleTransom(p: Project, id: string) {
  const t = editTarget(p, id), f = frenchOf(p, id)
  if (!t || !f) return
  const h = t.rect.y1 - t.rect.y0
  if (f.transom > 0) { applyRect(p, t, setDim(t, 'h', h - f.transom).rect); setFrench(p, id, { transom: 0 }); return }
  const r = setDim(t, 'h', Math.min(h + 0.6, t.lim.H - 0.05 - t.rect.y0)).rect, up = Math.max(h, r.y1 - r.y0)
  if (up > h) applyRect(p, t, r)
  setFrench(p, id, { transom: Math.round(Math.max(0.3, up - h) * 100) / 100 })
}

export function removeElement(p: Project, id: string) {
  const ids = new Set([id, ...openingTwins(p, id)])
  p.niches = (p.niches ?? []).filter((n) => n.id !== id)
  for (const r of p.rooms) {
    r.doors = r.doors.filter((s) => !ids.has(s.id))
    r.windows = r.windows.filter((s) => !ids.has(s.id))
    r.openings = r.openings.filter((s) => !ids.has(s.id))
  }
}

/** Copie sur le même mur, à côté de l'original ; null si la place manque. */
export function duplicate(p: Project, id: string): string | null {
  const t = editTarget(p, id)
  if (!t) return null
  const w = t.rect.s1 - t.rect.s0, G = 0.1
  const all = [...t.blockers.filter((b) => hitY(b, t.rect.y0, t.rect.y1)), t.rect]
  const ok = (s: number) => s >= t.lim.s0 - EPS && s + w <= t.lim.s1 + EPS && !all.some((b) => b.s0 < s + w + gapOf(t) - EPS && b.s1 > s - gapOf(t) + EPS)
  const s = all.flatMap((b) => [b.s1 + G, b.s0 - G - w]).filter(ok).sort((x, y) => Math.abs(x - t.rect.s0) - Math.abs(y - t.rect.s0))[0]
  if (s === undefined) return null
  const nid = crypto.randomUUID()
  if (t.kind === 'niche') p.niches!.push({ ...p.niches!.find((n) => n.id === id)!, id: nid })
  else {
    const o = surfaceOf(p, id)!, r = p.rooms.find((x) => listOf(x, t.kind as OpCat).includes(o))!
    put(r, t.kind, { ...o, id: nid, transform: [...o.transform] })
    if (p.openingProps?.[id]) p.openingProps[nid] = { ...p.openingProps[id] }
  }
  applyRect(p, { ...t, id: nid, twins: [] }, { ...t.rect, s0: s, s1: s + w })
  return nid
}

/** Copie sur le même mur, sinon sur le mur le plus proche qui a la place (la même pièce d'abord). */
export function duplicateNear(p: Project, id: string): { id: string; elsewhere: boolean } | null {
  const same = duplicate(p, id)
  if (same) return { id: same, elsewhere: false }
  const t = editTarget(p, id), n = p.niches?.find((x) => x.id === id), o = surfaceOf(p, id)
  if (!t || (!n && !o)) return null
  const c = at(t.pc, (t.rect.s0 + t.rect.s1) / 2, 0), home = p.rooms.findIndex((r) => (n ? r.walls.some((w) => w.id === n.wallId) : listOf(r, t.kind as OpCat).includes(o!)))
  const far = (f: { a: { x: number; z: number }; u: { x: number; z: number }; L: number; i: number }) => {
    const s = clamp((c.x - f.a.x) * f.u.x + (c.z - f.a.z) * f.u.z, 0, f.L)
    return { s, d: Math.hypot(f.a.x + f.u.x * s - c.x, f.a.z + f.u.z * s - c.z) + (f.i === home ? 0 : 100) }
  }
  const nid = crypto.randomUUID()
  if (n) p.niches!.push({ ...n, id: nid })
  else put(p.rooms[home], t.kind as OpCat, { ...o!, id: nid, transform: [...o!.transform] })
  const w = t.rect.s1 - t.rect.s0
  for (const f of wallFrames(p).filter((x) => x.L > w && !t.walls.includes(x.w.id)).map((f) => ({ f, ...far(f) })).sort((a, b) => a.d - b.d)) {
    if (!moveToWall(p, nid, f.f.w.id, f.s, new Set())) continue
    if (p.openingProps?.[id]) p.openingProps[nid] = { ...p.openingProps[id] }
    return { id: nid, elsewhere: true }
  }
  if (n) p.niches = p.niches!.filter((x) => x.id !== nid)
  else { const l = listOf(p.rooms[home], t.kind as OpCat); l.splice(l.findIndex((x) => x.id === nid), 1) }
  return null
}
