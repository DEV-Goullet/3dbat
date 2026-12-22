// Correction d'un meuble : tirer ses faces, le déplacer, taper ses mesures, changer son type. Calculs purs, sans affichage.
// Repère du meuble : s le long de la largeur, t le long de la profondeur (dos en -, face en +), y depuis le sol.
import type { Furniture, Project } from './types'
import { wallFrames } from './arch'
import type { P2 } from './geometry'
import { furnCorners, furnDef, snapFurniture } from './furniture'

export type FurnHandle = 's0' | 's1' | 'y0' | 'y1' | 'd' | 'move' | 'lift'
export type FurnDim = 'w' | 'h' | 'd' | 'b'
export type FurnBox = Pick<Furniture, 'x' | 'z' | 'w' | 'd' | 'h' | 'rot' | 'y'>
export interface FurnEdit { box: FurnBox; note?: string; limit?: string }

/** Plus petite largeur, profondeur ou hauteur qu'on puisse obtenir en tirant. */
export const MIN_SIDE = 0.1
const MAX_SIDE = 12
const mm = (v: number) => Math.round(v * 1000) / 1000

export const boxOf = (f: Furniture): FurnBox => ({ x: f.x, z: f.z, w: f.w, d: f.d, h: f.h, rot: f.rot, y: f.y })
export function applyBox(f: Furniture, b: FurnBox) { Object.assign(f, b); if (!f.y) f.y = undefined }
export const sameBox = (a: FurnBox, b: FurnBox) => (['x', 'z', 'w', 'd', 'h', 'rot'] as const).every((k) => Math.abs(a[k] - b[k]) < 1e-6) && Math.abs((a.y ?? 0) - (b.y ?? 0)) < 1e-6

export function furnAxes(rot: number): { u: P2; v: P2 } {
  const r = (rot * Math.PI) / 180
  return { u: { x: Math.cos(r), z: Math.sin(r) }, v: { x: -Math.sin(r), z: Math.cos(r) } }
}
const dot = (a: P2, b: P2) => a.x * b.x + a.z * b.z
/** Emprise d'un autre meuble dans le repère de celui-ci (origine au centre). */
function spanIn(b: FurnBox, o: Furniture) {
  const { u, v } = furnAxes(b.rot), q = furnCorners(o).map((c) => ({ x: c.x - b.x, z: c.z - b.z }))
  const s = q.map((c) => dot(c, u)), t = q.map((c) => dot(c, v))
  return { s0: Math.min(...s), s1: Math.max(...s), t0: Math.min(...t), t1: Math.max(...t), y0: o.y ?? 0, y1: (o.y ?? 0) + o.h }
}
const parallel = (a: number, b: number) => Math.abs(Math.sin(((a - b) * Math.PI) / 90)) < 0.07

/** Murs vus depuis le meuble : à gauche et à droite (axe s), derrière et devant (axe t). Position de la face, en mètres. */
function wallLines(p: Project, b: FurnBox) {
  const { u, v } = furnAxes(b.rot), s: number[] = [], t: number[] = []
  for (const f of wallFrames(p)) {
    const a = { x: f.a.x - b.x, z: f.a.z - b.z }, e = { x: f.b.x - b.x, z: f.b.z - b.z }
    // seulement la face tournée vers le meuble
    if (dot(a, f.n) < -0.02) continue
    const along = (k: P2, half: number) => Math.min(dot(a, k), dot(e, k)) < half && Math.max(dot(a, k), dot(e, k)) > -half
    if (Math.abs(dot(f.u, u)) < 0.05 && along(v, b.d / 2)) s.push((dot(a, u) + dot(e, u)) / 2)
    if (Math.abs(dot(f.u, v)) < 0.05 && along(u, b.w / 2)) t.push((dot(a, v) + dot(e, v)) / 2)
  }
  return { s, t }
}

/** Hauteur sous plafond à l'endroit du meuble. */
export function ceilingAt(p: Project, b: FurnBox): number {
  let best = Infinity, h = 0
  for (const f of wallFrames(p)) {
    const s = Math.max(0, Math.min(f.L, dot({ x: b.x - f.a.x, z: b.z - f.a.z }, f.u)))
    const q = { x: f.a.x + f.u.x * s - b.x, z: f.a.z + f.u.z * s - b.z }, d = Math.hypot(q.x, q.z) + (dot(q, f.n) < -0.02 ? 1 : 0)
    if (d < best) { best = d; h = f.h }
  }
  return h || 2.5
}

/** Face qu'on tire pour la profondeur : l'autre reste contre le mur. 1 : devant, -1 : derrière. */
export function depthSide(p: Project, b: FurnBox): 1 | -1 {
  const { t } = wallLines(p, b)
  const gap = (e: number) => Math.min(Infinity, ...t.map((x) => Math.abs(x - e)))
  const back = gap(-b.d / 2), front = gap(b.d / 2)
  return front < 0.15 && front < back - 0.02 ? -1 : 1
}

export const handlesOfFurn = (f: Furniture): FurnHandle[] => (f.type === 'rug' ? ['s0', 's1', 'd', 'move'] : f.type === 'mezzanine' ? ['s0', 's1', 'd', 'move', 'lift'] : ['s0', 's1', 'y0', 'y1', 'd', 'move', 'lift'])
export const dimsOfFurn = (f: Furniture): FurnDim[] => (f.type === 'mezzanine' ? ['w', 'd', 'b'] : f.type === 'rug' ? ['w', 'd'] : ['w', 'h', 'd', 'b'])

interface Mark { at: number; label: string }
function nearest(marks: Mark[], v: number, tol: number): Mark | null {
  let best: Mark | null = null
  for (const m of marks) if (Math.abs(m.at - v) <= tol && (!best || Math.abs(m.at - v) < Math.abs(best.at - v) - 1e-9)) best = m
  return best
}
const nameOf = (o: Furniture) => (o.label || furnDef(o.type).label).toLowerCase()

/** Un mur sépare les deux meubles : ils ne s'alignent pas l'un sur l'autre. */
function apart(p: Project, b: FurnBox, o: Furniture) {
  const d = { x: o.x - b.x, z: o.z - b.z }
  return wallFrames(p).some((f) => {
    const k = d.x * f.u.z - d.z * f.u.x, a = { x: f.a.x - b.x, z: f.a.z - b.z }
    if (Math.abs(k) < 1e-9) return false
    const t = (a.x * f.u.z - a.z * f.u.x) / k, s = (a.x * d.z - a.z * d.x) / k
    return t > 0 && t < 1 && s > 0 && s < f.L
  })
}

/** Repères d'aimantation : murs, sol, plafond et meubles voisins alignés. */
function marksFor(p: Project, f: Furniture, b: FurnBox) {
  const w = wallLines(p, b)
  const s: Mark[] = w.s.map((at) => ({ at, label: 'contre le mur' })), t: Mark[] = w.t.map((at) => ({ at, label: 'contre le mur' }))
  const y: Mark[] = [{ at: 0, label: 'au sol' }, { at: ceilingAt(p, b), label: 'au plafond' }]
  for (const o of p.furniture ?? []) {
    if (o.id === f.id || o.type === 'rug' || o.type === 'mezzanine' || !parallel(o.rot, b.rot)) continue
    const q = spanIn(b, o), side = Math.max(q.s0 - b.w / 2, -b.w / 2 - q.s1), deep = Math.max(q.t0 - b.d / 2, -b.d / 2 - q.t1)
    if (side > 1.2 || deep > 0.3 || apart(p, b, o)) continue
    const label = `aligné sur ${nameOf(o)}`
    s.push({ at: q.s0, label }, { at: q.s1, label })
    t.push({ at: q.t0, label }, { at: q.t1, label })
    y.push({ at: q.y0, label }, { at: q.y1, label })
  }
  return { s, t, y }
}

/** Largeur ou profondeur changée en gardant la face opposée en place. */
function stretch(b: FurnBox, axis: 'w' | 'd', side: 1 | -1, size: number): FurnBox {
  const { u, v } = furnAxes(b.rot), k = axis === 'w' ? u : v, e = ((size - b[axis]) / 2) * side
  return { ...b, [axis]: size, x: b.x + k.x * e, z: b.z + k.z * e }
}

/** Tire une face du meuble de `by` mètres vers l'extérieur du repère (s, y ou t croissant). tol : distance d'aimantation. */
export function dragFace(p: Project, f: Furniture, b: FurnBox, h: Exclude<FurnHandle, 'move' | 'lift'>, by: number, tol: number): FurnEdit {
  const m = marksFor(p, f, b)
  const snap = (marks: Mark[], v: number) => { const n = nearest(marks, v, tol); return n ? { v: n.at, note: n.label } : { v: mm(v), note: undefined } }
  if (h === 'y0' || h === 'y1') {
    const y0 = b.y ?? 0, y1 = y0 + b.h, top = Math.max(ceilingAt(p, b), y1)
    const r = snap(m.y, (h === 'y0' ? y0 : y1) + by)
    const lo = h === 'y0' ? 0 : y0 + Math.min(MIN_SIDE, b.h), hi = h === 'y0' ? y1 - Math.min(MIN_SIDE, b.h) : top
    const v = Math.max(lo, Math.min(hi, r.v)), out = v !== r.v
    const box = h === 'y0' ? { ...b, y: v, h: y1 - v } : { ...b, h: v - y0 }
    return { box, note: out ? undefined : r.note, limit: !out ? undefined : v === 0 ? 'au sol' : v === top && h === 'y1' ? 'au plafond' : 'taille minimale' }
  }
  const axis = h === 'd' ? 'd' : 'w', side = h === 'd' ? depthSide(p, b) : h === 's1' ? 1 : -1
  const r = snap(h === 'd' ? m.t : m.s, (side * b[axis]) / 2 + by)
  const want = r.v * side + b[axis] / 2, size = Math.max(Math.min(MIN_SIDE, b[axis]), Math.min(MAX_SIDE, want))
  return { box: stretch(b, axis, side, size), note: size === want ? r.note : undefined, limit: size === want ? undefined : size < want ? 'taille maximale' : 'taille minimale' }
}

/** Mesure tapée. anchor : côté qui reste en place pour la largeur (0 : centre). */
export function setFurnDim(p: Project, b: FurnBox, k: FurnDim, v: number, anchor: -1 | 0 | 1 = 0, keepTop = false): FurnEdit {
  const y0 = b.y ?? 0, top = Math.max(ceilingAt(p, b), y0 + b.h)
  if (k === 'b') { const y = Math.max(0, Math.min(top - Math.min(b.h, top), v)); return { box: { ...b, y }, limit: y < v ? 'Le meuble toucherait le plafond.' : undefined } }
  if (k === 'h') {
    const h = Math.max(0.02, Math.min(keepTop ? y0 + b.h : top - y0, v))
    return { box: keepTop ? { ...b, y: y0 + b.h - h, h } : { ...b, h }, limit: h < v ? (keepTop ? 'Le meuble touche déjà le sol.' : 'Hauteur limitée au plafond.') : h > v ? 'Mesure trop petite.' : undefined }
  }
  const size = Math.max(0.05, Math.min(MAX_SIDE, v)), limit = size > v ? 'Mesure trop petite.' : size < v ? 'Mesure trop grande.' : undefined
  if (k === 'd') return { box: stretch(b, 'd', depthSide(p, b), size), limit }
  return { box: anchor ? stretch(b, 'w', -anchor as 1 | -1, size) : { ...b, w: size }, limit }
}

/** Déplace le meuble au sol. Il se plaque au mur proche, puis s'aligne sur ses voisins (free : aucun aimant). */
export function moveFurn(p: Project, f: Furniture, b: FurnBox, dx: number, dz: number, tol: number, free = false): FurnEdit {
  const g: Furniture = { ...f, ...b, x: mm(b.x + dx), z: mm(b.z + dz) }
  if (free) return { box: boxOf(g) }
  let note = snapFurniture(p, g, 0.2) ? 'contre le mur' : undefined
  const n = boxOf(g), side = slideSnap(p, f, n, tol)
  if (side) { const { u } = furnAxes(n.rot); n.x += u.x * side.by; n.z += u.z * side.by; note = side.label }
  return { box: n, note }
}
function slideSnap(p: Project, f: Furniture, b: FurnBox, tol: number) {
  let best: { by: number; label: string } | null = null
  const { s } = marksFor(p, f, b)
  for (const e of [-b.w / 2, b.w / 2]) { const m = nearest(s, e, tol); if (m && (!best || Math.abs(m.at - e) < Math.abs(best.by))) best = { by: m.at - e, label: m.label } }
  return best
}

/** Meuble suspendu : glisse le long de son mur (ds) et en hauteur (dy). */
export function slideFurn(p: Project, f: Furniture, b: FurnBox, ds: number, dy: number, tol: number, free = false): FurnEdit {
  const { u } = furnAxes(b.rot), top = Math.max(ceilingAt(p, b), (b.y ?? 0) + b.h)
  const n: FurnBox = { ...b, x: b.x + u.x * mm(ds), z: b.z + u.z * mm(ds), y: mm((b.y ?? 0) + dy) }
  let note: string | undefined
  if (!free) {
    const side = slideSnap(p, f, n, tol)
    if (side) { n.x += u.x * side.by; n.z += u.z * side.by; note = side.label }
    const { y } = marksFor(p, f, n)
    let v: { by: number; label: string } | null = null
    for (const e of [n.y!, n.y! + n.h]) { const m = nearest(y, e, tol); if (m && (!v || Math.abs(m.at - e) < Math.abs(v.by))) v = { by: m.at - e, label: m.label } }
    if (v) { n.y! += v.by; note ??= v.label }
  }
  n.y = Math.max(0, Math.min(top - n.h, n.y!))
  return { box: n, note }
}
/** Monte ou descend le meuble sans changer ses dimensions. Son haut ou son bas s'aligne sur les voisins, même en retour d'angle. */
export function liftFurn(p: Project, f: Furniture, b: FurnBox, dy: number, tol: number): FurnEdit {
  const y0 = b.y ?? 0, room = Math.max(ceilingAt(p, b), y0 + b.h), marks: { y: number; top: boolean; label: string }[] = [{ y: 0, top: false, label: 'au sol' }, { y: room, top: true, label: 'au plafond' }]
  for (const o of p.furniture ?? []) {
    if (o.id === f.id || o.type === 'rug' || o.type === 'mezzanine') continue
    const q = spanIn(b, o)
    const gap = Math.max(q.s0 - b.w / 2, -b.w / 2 - q.s1, q.t0 - b.d / 2, -b.d / 2 - q.t1)
    if (gap > 1.2 || apart(p, b, o)) continue
    marks.push({ y: q.y1, top: true, label: `haut aligné sur ${nameOf(o)}` }, { y: q.y0, top: false, label: `bas aligné sur ${nameOf(o)}` })
    if (gap < 0) marks.push({ y: q.y1, top: false, label: `posé sur ${nameOf(o)}` })
  }
  const want = mm(y0 + dy)
  let y = want, near = tol, note: string | undefined
  for (const m of marks) {
    const at = m.top ? m.y - b.h : m.y, gap = Math.abs(at - want)
    if (at >= -1e-9 && at + b.h <= room + 1e-9 && (gap < near - 1e-9 || (!note && gap <= near && tol > 0))) { near = gap; y = at; note = m.label }
  }
  const v = Math.max(0, Math.min(room - b.h, y))
  return { box: { ...b, y: v }, note: v === y ? note : undefined, limit: v === y ? undefined : v === 0 ? 'au sol' : 'au plafond' }
}

/** Suspendu et adossé à un mur : il se déplace dans le plan du mur. */
export function isHung(p: Project, f: Furniture) {
  if ((f.y ?? 0) < 0.3 || f.type === 'mezzanine') return false
  return wallLines(p, f).t.some((t) => Math.abs(Math.abs(t) - f.d / 2) < 0.15)
}

/** Quart de tour sur place ; adossé, le meuble reste contre son mur. */
export function turnFurn(p: Project, b: FurnBox): FurnBox {
  const { t } = wallLines(p, b), wall = t.find((x) => Math.abs(Math.abs(x) - b.d / 2) < 0.15), n = { ...b, rot: (((b.rot + 90) % 360) + 360) % 360 }
  if (wall === undefined) return n
  const { v } = furnAxes(b.rot), by = wall - Math.sign(wall) * (b.w / 2 + 0.005)
  return { ...n, x: b.x + v.x * by, z: b.z + v.z * by }
}

// ---- type du meuble ----

/** Éléments de cuisine qu'une colonne remplace, ou raccourcit quand ils passent dessous. */
const KITCHEN = new Set(['counter', 'wall_cabinet', 'cooktop_unit', 'wardrobe', 'box'])
export const canBeColumn = (f: Furniture) => KITCHEN.has(f.type) || f.type === 'fridge'

/**
 * Transforme le meuble en colonne de fours d'un seul tenant, posée au sol. Le haut mesuré par le scan est gardé.
 * Les éléments que le scan avait séparés (bas, four) sont repris dans la colonne ; un plan de travail qui passe dessous s'arrête à son bord.
 */
export function toColumn(p: Project, f: Furniture): { removed: number; cut: number } {
  const top = (f.y ?? 0) + f.h, back = (-depthSide(p, f)) as 1 | -1, H = ceilingAt(p, f)
  f.type = 'oven_column'
  f.label = undefined
  f.y = undefined
  f.h = Math.min(Math.max(H, 1.5), top >= 1.5 ? top : 2.1)
  if (f.d < 0.55) applyBox(f, stretch(f, 'd', -back as 1 | -1, 0.6))
  if (back === 1) f.rot = (f.rot + 180) % 360 // la façade regarde la pièce
  return clearColumn(p, f)
}
function clearColumn(p: Project, f: Furniture) {
  let cut = 0
  const gone = new Set<string>()
  for (const o of p.furniture ?? []) {
    if (o.id === f.id || !KITCHEN.has(o.type) || !parallel(o.rot, f.rot)) continue
    const q = spanIn(f, o), a = -f.w / 2, z = f.w / 2
    if (Math.min(q.t1, f.d / 2) - Math.max(q.t0, -f.d / 2) < 0.1 || Math.min(q.s1, z) - Math.max(q.s0, a) < 0.005 || q.y0 >= f.h) continue
    const left = a - q.s0, right = q.s1 - z
    if (left < 0.1 && right < 0.1) { gone.add(o.id); continue }
    // au milieu d'un long élément : on ne devine pas, il reste tel quel
    if (left >= 0.1 && right >= 0.1) continue
    const { u } = furnAxes(f.rot), s0 = left >= 0.1 ? q.s0 : z, s1 = left >= 0.1 ? a : q.s1, quarter = Math.abs(dot(furnAxes(o.rot).u, u)) < 0.5
    const by = (s0 + s1) / 2 - (q.s0 + q.s1) / 2
    o[quarter ? 'd' : 'w'] = s1 - s0
    o.x += u.x * by
    o.z += u.z * by
    cut++
  }
  if (gone.size) p.furniture = p.furniture!.filter((o) => !gone.has(o.id))
  return { removed: gone.size, cut }
}

/** Change le type en gardant les dimensions mesurées. Rend ce qui a changé autour, pour l'annoncer. */
export function setFurnType(p: Project, f: Furniture, type: string): { removed: number; cut: number } {
  if (type === f.type) return { removed: 0, cut: 0 }
  if (type === 'oven_column') return toColumn(p, f)
  const def = furnDef(type)
  if (def.y && !f.y) { f.y = Math.max(0, Math.min(def.y, ceilingAt(p, f) - def.h)); f.h = def.h }
  f.type = type
  if (type === 'rug') { f.h = def.h; f.y = undefined }
  return { removed: 0, cut: 0 }
}
export function columnNote(r: { removed: number; cut: number }) {
  const a = r.removed > 1 ? `${r.removed} éléments du scan repris dans la colonne.` : r.removed ? 'Un élément du scan repris dans la colonne.' : ''
  const b = r.cut > 1 ? `${r.cut} meubles voisins raccourcis.` : r.cut ? 'Meuble voisin raccourci.' : ''
  return [a, b].filter(Boolean).join(' ')
}
