// Gestes du plan 2D sur les ouvertures, les niches et les lignes de coupe, et choix de l'élément touché.
// Sans affichage : les mêmes limites que la 3D (edit.ts), testables seules.
import type { Project, Section } from './types'
import type { P2 } from './geometry'
import { applyRect, dimsOf, dragRect, editTarget, moveToWall, type EditTarget, type Rect } from './edit'
import { nearestWall, segQuad, wallFrames, wallPieces } from './arch'
import { mainAxis } from './walls'

const dot = (a: P2, b: P2) => a.x * b.x + a.z * b.z
const cmTxt = (v: number) => `${Math.round(v * 100)} cm`
const DEG = Math.PI / 180

/** Côtés d'un mur tels qu'on les voit sur le plan : l vers son début, r vers sa fin. */
export function sideNames(u: P2): { l: string; r: string } {
  const [a, b] = Math.abs(u.x) >= Math.abs(u.z) ? ['À gauche', 'À droite'] : ['En haut', 'En bas']
  return (Math.abs(u.x) >= Math.abs(u.z) ? u.x : u.z) >= 0 ? { l: a, r: b } : { l: b, r: a }
}

// ---------- Ouvertures et niches ----------

export type OpenHandle = 'move' | 's0' | 's1'

/** Glisser d'une ouverture ou d'une niche le long de son mur, ou jusqu'à un autre mur. */
export class OpenDrag {
  text = ''
  stop = false
  moved = false
  private t: EditTarget
  private last: Rect
  private home: { t: EditTarget; from: P2 }
  private saved: string
  /** mur d'accueil quand l'élément a quitté le sien */
  private host: string | null = null

  private constructor(private p: Project, readonly id: string, readonly h: OpenHandle, private from: P2, t: EditTarget) {
    this.t = t
    this.last = t.rect
    this.home = { t, from }
    this.saved = JSON.stringify([p.rooms, p.niches])
  }
  static start(p: Project, id: string, h: OpenHandle, from: P2): OpenDrag | null {
    const t = editTarget(p, id)
    return t && new OpenDrag(p, id, h, from, t)
  }

  /** Remet le projet comme avant le geste. */
  reset() {
    const [rooms, niches] = JSON.parse(this.saved)
    this.p.rooms = rooms
    this.p.niches = niches ?? undefined
  }

  /** L'élément est-il encore devant son mur ? */
  private onWall(t: EditTarget, w: P2, leave: number) {
    const q = { x: w.x - t.pc.a.x, z: w.z - t.pc.a.z }, s = dot(q, t.pc.u), o = dot(q, t.pc.n)
    return s > t.lim.s0 - leave && s < t.lim.s1 + leave && o > t.pc.off0 - leave && o < t.pc.off1 + leave
  }
  private full(t: EditTarget) { return t.lim.s1 - t.lim.s0 < t.rect.s1 - t.rect.s0 + 0.02 }
  private changeWall(w: P2, px: number): boolean {
    // qui remplit son mur ne peut qu'en sortir : il s'en détache tout de suite
    const leave = this.full(this.t) ? Math.max(0.12, 8 * px) : Math.max(0.35, 22 * px)
    if (this.onWall(this.t, w, leave)) return true
    const back = this.onWall(this.home.t, w, 0.05), nw = back ? null : nearestWall(this.p, w, Math.max(0.2, 14 * px))
    if (!back && (!nw || nw.f.w.id === this.host)) return true
    const before = JSON.stringify([this.p.rooms, this.p.niches])
    this.reset()
    if (back) { this.t = this.home.t; this.from = this.home.from; this.last = this.t.rect; this.host = null; return true }
    const t = moveToWall(this.p, this.id, nw!.f.w.id, nw!.s) ? editTarget(this.p, this.id) : null
    if (!t) { [this.p.rooms, this.p.niches] = JSON.parse(before); return false }
    this.t = t
    this.last = t.rect
    this.host = nw!.f.w.id
    const m = (t.rect.s0 + t.rect.s1) / 2
    this.from = { x: t.pc.a.x + t.pc.u.x * m, z: t.pc.a.z + t.pc.u.z * m }
    return true
  }

  /** px : mètres par pixel à l'écran. */
  move(w: P2, px: number) {
    this.moved = true
    const fits = this.h !== 'move' || this.changeWall(w, px), t = this.t
    const r = dragRect(t, this.h, (w.x - this.from.x) * t.pc.u.x + (w.z - this.from.z) * t.pc.u.z, 0, 0, Math.min(0.06, 9 * px), this.last)
    this.last = r.rect
    applyRect(this.p, t, r.rect)
    const D = dimsOf(t, r.rect), n = sideNames(t.pc.u), left = n.l === 'À gauche' || n.l === 'En haut'
    const ends = [`${n.l} ${cmTxt(D.l)}`, `${n.r.toLowerCase()} ${cmTxt(D.r)}`]
    if (!left) { ends[0] = `${n.r} ${cmTxt(D.r)}`; ends[1] = `${n.l.toLowerCase()} ${cmTxt(D.l)}` }
    const limit = !fits ? 'Pas assez de place sur ce mur' : r.limit && this.h === 'move' && this.full(t) ? 'Remplit tout le mur : tirez vers un autre mur' : r.limit
    this.text = [this.h === 'move' ? ends.join(' · ') : `Largeur ${cmTxt(D.w)}`, limit ?? r.guides[0]?.label].filter(Boolean).join(' · ')
    this.stop = !!limit
  }
}

// ---------- Lignes de coupe ----------

export type SecHandle = 'm' | 'a' | 'b'
const MIN_SEC = 0.5

/** Position, longueur et angle d'une ligne de coupe par rapport au logement. */
export function sectionDims(p: Project, s: Section) {
  const L = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) || 1, u = { x: (s.b.x - s.a.x) / L, z: (s.b.z - s.a.z) / L }
  // perpendiculaire tournée vers la droite ou le bas du plan : la position se compte dans ce sens
  let n = { x: -u.z, z: u.x }
  const side = Math.abs(n.x) >= Math.abs(n.z)
  if ((side ? n.x : n.z) < 0) n = { x: -n.x, z: -n.z }
  let lo = Infinity, hi = -Infinity
  for (const pc of wallPieces(p)) for (const q of segQuad(pc, pc.s0, pc.s1)) { const d = dot(q, n); lo = Math.min(lo, d); hi = Math.max(hi, d) }
  if (!isFinite(lo)) lo = hi = dot(s.a, n)
  // direction des murs la plus proche de l'horizontale du plan
  const raw = mainAxis(wallFrames(p)) ?? 0, axis = raw - (Math.PI / 2) * Math.round(raw / (Math.PI / 2))
  const angle = ((((Math.atan2(u.z, u.x) - axis) / DEG) % 180) + 180) % 180
  return { L, u, n, pos: dot(s.a, n) - lo, max: hi - lo, from: side ? 'gauche' : 'haut', angle: angle > 179.95 ? 0 : angle, axis }
}

/** Écart, en degrés, d'une coupe ou d'une façade avec les murs du logement ; 0 si elle est d'équerre. */
export function sectionSkew(p: Project, s: Section): number {
  const a = sectionDims(p, s).angle % 90, d = Math.min(a, 90 - a)
  return d > 1 && wallFrames(p).length ? d : 0
}

/** Première lettre libre pour nommer une coupe. */
export function sectionName(p: Project): string {
  const used = new Set((p.sections ?? []).map((s) => s.name))
  return 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((c) => !used.has(c)) ?? 'Z'
}

export function setSection(p: Project, s: Section, k: 'pos' | 'len' | 'angle', v: number): string | null {
  const d = sectionDims(p, s), m = { x: (s.a.x + s.b.x) / 2, z: (s.a.z + s.b.z) / 2 }
  if (k === 'pos') {
    const facade = s.kind === 'facade', to = facade ? v : Math.max(0, Math.min(d.max, v)), q = to - d.pos
    for (const e of [s.a, s.b]) { e.x += d.n.x * q; e.z += d.n.z * q }
    return Math.abs(to - v) > 0.004 ? 'Au bord du logement' : null
  }
  let u = d.u, L = d.L
  if (k === 'len') L = Math.max(MIN_SEC, Math.min(100, v))
  else {
    // au plus court : le sens du regard ne se retourne pas
    const a = ((((v - d.angle) % 180) + 270) % 180 - 90) * DEG, c = Math.cos(a), i = Math.sin(a)
    u = { x: u.x * c - u.z * i, z: u.x * i + u.z * c }
  }
  s.a = { x: m.x - (u.x * L) / 2, z: m.z - (u.z * L) / 2 }
  s.b = { x: m.x + (u.x * L) / 2, z: m.z + (u.z * L) / 2 }
  return k === 'len' && Math.abs(L - v) > 0.004 ? `Limité à ${cmTxt(L)}` : null
}

export class SectionDrag {
  text = ''
  stop = false
  moved = false
  private start: { a: P2; b: P2 }
  private pos: number
  private n: P2
  constructor(private p: Project, readonly s: Section, readonly h: SecHandle, private from: P2) {
    this.start = { a: { ...s.a }, b: { ...s.b } }
    const d = sectionDims(p, s)
    this.pos = d.pos
    this.n = d.n
  }
  reset() { this.s.a = { ...this.start.a }; this.s.b = { ...this.start.b } }
  move(w: P2) {
    this.moved = true
    const m = { x: w.x - this.from.x, z: w.z - this.from.z }, { s, p } = this
    this.reset()
    if (this.h === 'm') {
      const limit = setSection(p, s, 'pos', Math.round((this.pos + dot(m, this.n)) * 100) / 100), d = sectionDims(p, s)
      this.text = `À ${cmTxt(d.pos)} ${d.from === 'gauche' ? 'de la gauche' : 'du haut'}${limit ? ` · ${limit}` : ''}`
      this.stop = !!limit
      return
    }
    // un bout tiré tourne autour de l'autre ; il s'accroche aux directions du logement
    const fix = this.h === 'a' ? this.start.b : this.start.a, o = this.start[this.h], q = { x: o.x + m.x - fix.x, z: o.z + m.z - fix.z }
    const axis = sectionDims(p, s).axis, raw = Math.atan2(q.z, q.x), step = 45 * DEG, near = axis + Math.round((raw - axis) / step) * step
    const a = Math.abs(raw - near) < 4 * DEG ? near : raw, L = Math.max(MIN_SEC, Math.round(Math.hypot(q.x, q.z) * Math.cos(raw - a) * 100) / 100)
    s[this.h] = { x: fix.x + Math.cos(a) * L, z: fix.z + Math.sin(a) * L }
    this.text = `${(Math.round(L * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} m · ${Math.round(sectionDims(p, s).angle)}°`
  }
}

// ---------- Élément touché ----------

export type HitKind = 'op' | 'niche' | 'eq' | 'photo' | 'net' | 'wall' | 'furn' | 'secmark' | 'room'
export interface Hit { id: string; kind: HitKind; /** distance au doigt, en pixels (0 : dessous) */ d: number; /** meuble trop petit pour s'effacer devant un mur voisin */ small?: boolean }

const FINE: HitKind[] = ['op', 'niche', 'eq', 'photo', 'net']
const rank = (k: HitKind) => (FINE.includes(k) ? 0 : k === 'secmark' ? 2 : k === 'room' ? 3 : 1)

/**
 * Éléments visés, du plus probable au moins probable. hits : ce qui est sous le doigt (du dessus au dessous),
 * puis ce qui est autour, du plus proche au plus loin. Le premier est choisi ; retoucher passe au suivant.
 */
export function rankHits(hits: Hit[], touch: boolean): Hit[] {
  const under = hits.filter((h) => h.d === 0).sort((a, b) => rank(a.kind) - rank(b.kind)), top = under[0]
  const reach = (k: HitKind) => {
    if (rank(k) === 3 || (top && rank(top.kind) === 0)) return 0
    if (!touch) return rank(k) === 0 && (!top || rank(top.kind) >= 2) ? 4 : 0
    if (!top || top.kind === 'room') return rank(k) === 0 ? 14 : 8
    if (top.kind === 'secmark') return rank(k) === 0 ? 12 : 8
    if (top.kind === 'furn' && !top.small) return k === 'furn' || k === 'secmark' ? 0 : 5
    return 0
  }
  // les petits éléments l'emportent à distance presque égale
  const near = hits.filter((h) => h.d > 0 && h.d <= reach(h.kind)).sort((a, b) => a.d + rank(a.kind) * 4 - b.d - rank(b.kind) * 4)
  const seen = new Set<string>()
  return [...near, ...under].filter((h) => !seen.has(h.id) && !!seen.add(h.id))
}
