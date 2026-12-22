// Corriger un tracé de réseau sans le refaire : déplacer un sommet, décaler un tronçon, ajouter ou retirer un point.
import type { Equipment, Network, Project } from './types'
import { eqDef } from './types'
import { snapToWall, type P2 } from './geometry'
import { wallFrames } from './arch'
import { ceilingOver, growManifold } from './plumbing'

type Pt = Network['points'][number]
const dist = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.z - b.z)
const cp = (q: Pt): Pt => ({ ...q })

/** Point du tronçon a-b le plus proche de q. */
function onSeg(q: P2, a: P2, b: P2) {
  const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz, t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / l2)) : 0
  const c = { x: a.x + dx * t, z: a.z + dz * t }
  return { c, t, d: dist(c, q) }
}
/** Tronçon d'un tracé le plus proche de q. */
export function nearestSeg(n: Network, q: P2): { i: number; t: number; c: P2; d: number } | null {
  let best: { i: number; t: number; c: P2; d: number } | null = null
  for (let i = 0; i + 1 < n.points.length; i++) { const r = onSeg(q, n.points[i], n.points[i + 1]); if (!best || r.d < best.d) best = { i, ...r } }
  return best
}

/** Piquages d'autres tracés sur celui-ci : ils suivent quand on le déplace. */
interface Twig { n: Network; end: number; x: number; z: number; seg: number; t: number }
/** Tracé tel qu'il était au début du geste. */
export interface Grab { n: Network; pts: Pt[]; twigs: Twig[] }

export function grab(p: Project, n: Network): Grab {
  const twigs: Twig[] = []
  for (const o of p.networks ?? []) if (o !== n && o.type === n.type && o.points.length > 1) for (const end of [0, o.points.length - 1]) {
    const q = o.points[end], s = q.eq ? null : nearestSeg(n, q)
    if (s && s.d < 0.12) twigs.push({ n: o, end, x: q.x, z: q.z, seg: s.i, t: s.t })
  }
  return { n, pts: n.points.map(cp), twigs }
}
/** Remet le tracé et ses piquages comme au début du geste. */
export function resetRoute(g: Grab) {
  g.n.points = g.pts.map(cp)
  for (const w of g.twigs) Object.assign(w.n.points[w.end], { x: w.x, z: w.z })
}
/** at donne, pour un tronçon d'origine, les deux points où il se trouve maintenant. */
function carry(g: Grab, at: (seg: number) => [P2, P2]) {
  for (const w of g.twigs) {
    const [a, b] = at(w.seg), [a0, b0] = [g.pts[w.seg], g.pts[w.seg + 1]]
    if (dist(a, a0) < 1e-6 && dist(b, b0) < 1e-6) continue
    Object.assign(w.n.points[w.end], { x: a.x + (b.x - a.x) * w.t, z: a.z + (b.z - a.z) * w.t })
  }
}

const eqName = (e: Equipment) => (eqDef(e.type)?.label ?? 'Équipement').replace(/ \(.*\)/, '')
/** Autre tracé du même type sur lequel ce bout peut se piquer. */
function tee(p: Project, n: Network, q: P2, tol: number): P2 | null {
  let best: P2 | null = null, bd = tol
  for (const o of p.networks ?? []) if (o !== n && o.type === n.type) { const s = nearestSeg(o, q); if (s && s.d < bd) { bd = s.d; best = s.c } }
  return best
}

type Line = { o: P2; d: P2 }
const project = (q: P2, l: Line): P2 => { const t = (q.x - l.o.x) * l.d.x + (q.z - l.o.z) * l.d.z; return { x: l.o.x + l.d.x * t, z: l.o.z + l.d.z * t } }
function cross(a: Line, b: Line): P2 | null {
  const k = a.d.x * b.d.z - a.d.z * b.d.x
  if (Math.abs(k) < 0.2) return null
  const t = ((b.o.x - a.o.x) * b.d.z - (b.o.z - a.o.z) * b.d.x) / k
  return { x: a.o.x + a.d.x * t, z: a.o.z + a.d.z * t }
}
/** Directions du bâti à cet endroit : celles du mur le plus proche. */
function axes(p: Project, q: P2): P2[] {
  let u: P2 = { x: 1, z: 0 }, bd = Infinity
  for (const f of wallFrames(p)) { const d = onSeg(q, f.a, f.b).d; if (d < bd) { bd = d; u = f.u } }
  return [u, { x: -u.z, z: u.x }]
}

/**
 * Déplace un sommet. Il s'accroche aux équipements du calque, au tracé voisin (piquage), au mur, puis à l'équerre
 * de ses voisins. tol : distance d'accrochage en mètres, 0 pour un déplacement libre.
 */
export function dragPoint(p: Project, g: Grab, i: number, q: P2, tol: number): string | null {
  resetRoute(g)
  const n = g.n, pt = n.points[i], near = [n.points[i - 1], n.points[i + 1]].filter(Boolean), end = i === 0 || i === n.points.length - 1
  let label: string | null = null, c: P2 = q, eq: string | undefined
  if (tol) {
    let e: Equipment | null = null, bd = Math.max(0.12, tol * 1.4)
    for (const x of p.equipments ?? []) if (x.layer === n.layer && !n.points.some((o, j) => j !== i && o.eq === x.id) && dist(x, q) < bd) { bd = dist(x, q); e = x }
    const t = !e && end ? tee(p, n, q, tol) : null
    if (e) { c = e; eq = e.id; label = `Raccordé : ${eqName(e)}` }
    else if (t) { c = t; label = 'Piquage sur le tracé voisin' }
    else {
      const w = snapToWall(p, q, tol), A = axes(p, q)
      const guides = near.flatMap((o) => A.map((d): Line => ({ o, d }))).filter((l) => dist(project(q, l), q) < tol).sort((a, b) => dist(project(q, a), q) - dist(project(q, b), q))
      if (w) {
        label = 'Dans le mur'
        c = w
        const f = wallFrames(p).map((f) => ({ f, d: onSeg(w, f.a, f.b).d })).sort((a, b) => a.d - b.d)[0]?.f
        const k = f && guides.map((l) => cross({ o: f.a, d: f.u }, l)).find((k) => k && dist(k, w) < tol && onSeg(k, f.a, f.b).d < 1e-6)
        if (k) c = k
      } else if (guides.length) {
        const k = guides.slice(1).map((l) => cross(guides[0], l)).find((k) => k && dist(k, q) < tol * 1.5)
        c = k ?? project(q, guides[0])
        label = "À l'équerre"
      }
    }
  }
  pt.x = c.x; pt.z = c.z
  if (eq) pt.eq = eq; else delete pt.eq
  carry(g, (s) => [n.points[s], n.points[s + 1]])
  return label
}

/** Décale un tronçon en gardant ses angles. Les bouts raccordés restent en place, reliés par un nouveau coude. */
export function dragSegment(p: Project, g: Grab, i: number, by: P2, tol: number): string | null {
  resetRoute(g)
  const n = g.n, A = n.points[i], B = n.points[i + 1], L = dist(A, B)
  if (L < 1e-6) return null
  const u = { x: (B.x - A.x) / L, z: (B.z - A.z) / L }, v = { x: -u.z, z: u.x }
  let d = by.x * v.x + by.z * v.z, label: string | null = null
  if (tol) {
    let bd = tol, to = d
    for (const f of wallFrames(p)) {
      if (Math.abs(f.u.x * u.x + f.u.z * u.z) < 0.995) continue
      const o = (f.a.x - A.x) * v.x + (f.a.z - A.z) * v.z, k = Math.abs(o - d), m = onSeg({ x: (A.x + B.x) / 2 + v.x * d, z: (A.z + B.z) / 2 + v.z * d }, f.a, f.b).d
      if (k < bd && m < tol * 2) { bd = k; to = o; label = 'Dans le mur' }
    }
    if (Math.abs(d) < Math.min(bd, tol)) { to = 0; label = null }
    d = to
  }
  if (Math.abs(d) < 1e-6) return null
  const off = (q: P2): Pt => ({ x: q.x + v.x * d, z: q.z + v.z * d })
  /** Nouvelle place d'un bout du tronçon : [point gardé, point décalé]. */
  const move = (q: Pt, prev: Pt | undefined): Pt[] => {
    if (q.eq || (!prev && tee(p, n, q, 0.12))) return [q, off(q)]
    if (!prev) return [off(q)]
    const l = dist(q, prev)
    if (l < 1e-6) return [off(q)]
    const w = { x: (q.x - prev.x) / l, z: (q.z - prev.z) / l }, c = w.x * v.x + w.z * v.z
    return Math.abs(c) > 0.35 ? [{ x: q.x + (w.x * d) / c, z: q.z + (w.z * d) / c }] : [q, off(q)]
  }
  const a = move(A, n.points[i - 1]), b = move(B, n.points[i + 2]).reverse()
  n.points = [...n.points.slice(0, i), ...a, ...b, ...n.points.slice(i + 2)]
  const j = i + a.length - 1, more = a.length - 1 + b.length - 1
  carry(g, (s) => (s < i ? [n.points[s], n.points[s + 1]] : s === i ? [n.points[j], n.points[j + 1]] : [n.points[s + more], n.points[s + 1 + more]]))
  return label
}

/** Ajoute un sommet sur un tronçon et renvoie son rang. Sans tronçon précisé, au milieu du plus long. */
export function addPoint(n: Network, i = -1, at?: P2): number {
  if (i < 0) { let L = -1; for (let k = 0; k + 1 < n.points.length; k++) { const l = dist(n.points[k], n.points[k + 1]); if (l > L) { L = l; i = k } } }
  const a = n.points[i], b = n.points[i + 1], c = at ? onSeg(at, a, b).c : { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }
  n.points.splice(i + 1, 0, { x: c.x, z: c.z })
  return i + 1
}
/** Retire un sommet ; un tracé garde au moins ses deux bouts. */
export function removePoint(p: Project, n: Network, i: number): boolean {
  if (n.points.length < 3 || !n.points[i]) return false
  const g = grab(p, n)
  n.points.splice(i, 1)
  for (const w of g.twigs) { const s = nearestSeg(n, w); if (s && s.d > 1e-6) Object.assign(w.n.points[w.end], s.c) }
  return true
}

/** Fin de geste : retire les sommets confondus, ajoute un départ à la nourrice si besoin. Renvoie le rang du sommet suivi. */
export function settle(p: Project, n: Network, keep = -1): { sel: number; outs: number | null } {
  for (let i = n.points.length - 1; i > 0 && n.points.length > 2; i--) {
    const a = n.points[i - 1], b = n.points[i]
    if (dist(a, b) > 0.015 || (a.eq && b.eq && a.eq !== b.eq)) continue
    n.points.splice(b.eq && !a.eq ? i - 1 : i, 1)
    if (keep >= i) keep--
  }
  return { sel: keep, outs: growManifold(p, n) }
}

export const hasRunHeight = (n: Network) => n.type !== 'drain'
/** Hauteur de passage du tracé ; null : automatique. Renvoie la limite atteinte, ou null. */
export function setRunHeight(p: Project, n: Network, h: number | null): string | null {
  if (h === null || !Number.isFinite(h)) { delete n.h; return null }
  const hi = Math.min(...n.points.map((q) => ceilingOver(p, q))) - 0.04
  n.h = Math.round(Math.max(0.02, Math.min(hi, h)) * 1000) / 1000
  return h > hi + 1e-6 ? `Maximum ${Math.round(hi * 100)} cm sous ce plafond` : h < 0.02 - 1e-6 ? 'Pas plus bas que le sol' : null
}
/** Longueur au sol des tronçons de part et d'autre d'un sommet, pour la bulle. */
export const legs = (n: Network, i: number) => [n.points[i - 1], n.points[i + 1]].filter(Boolean).map((q) => `${dist(q, n.points[i]).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`).join(' et ')
