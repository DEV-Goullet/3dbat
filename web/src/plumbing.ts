// Plomberie : sortie d'évacuation au sol ou à travers un mur, pente des évacuations, départs des nourrices.
import type { Equipment, Network, Project } from './types'
import { eqDef } from './types'
import { pointInPoly, roomPoly, wallPieces, wallFrames, type WallFrame, type WallPiece } from './arch'
import { ceilingHeight, type P2 } from './geometry'

/** Hauteur de l'axe d'une sortie murale posée sans autre réglage (m). */
export const WALL_OUT_H = 0.1
export const FLOOR_OUT_H = -0.3
/** Pente par défaut des évacuations (cm par mètre) ; l'usage est de 1 à 3. */
export const SLOPE = 2
export const MIN_OUTS = 2, MAX_OUTS = 12, DEF_OUTS = 4
/** Écart entre deux départs d'une nourrice, et entre deux tubes superposés (m). */
export const OUT_STEP = 0.05, TUBE_STEP = 0.045

export const isManifold = (e: { type: string }) => e.type === 'manifold_cold' || e.type === 'manifold_hot'
/** Sortie d'évacuation qui traverse un mur (les anciens projets n'ont que des sorties au sol). */
export const isWallOut = (e: Equipment) => e.type === 'drain_out' && (e.mount ? e.mount === 'wall' : e.h > 0)
export const isFloorOut = (e: Equipment) => e.type === 'drain_out' && !isWallOut(e)
export const outsOf = (e: Equipment) => Math.max(MIN_OUTS, Math.min(MAX_OUTS, Math.round(e.outs ?? DEF_OUTS)))

// ---- Position par rapport aux murs ----

export interface WallSpot {
  pc: WallPiece
  s: number
  dn: number
  /** côté de la pièce où l'élément est posé : +1 ou -1 le long de la normale */
  side: 1 | -1
  /** écarts des deux faces : celle de la pièce, celle de l'autre côté */
  face: number
  back: number
}

export function wallSpot(p: Project, q: P2, max = 0.4): WallSpot | null {
  let best: WallSpot | null = null, bd = max
  for (const pc of wallPieces(p)) {
    const dx = q.x - pc.a.x, dz = q.z - pc.a.z, s = dx * pc.u.x + dz * pc.u.z, dn = dx * pc.n.x + dz * pc.n.z
    // la face la plus proche décide : dans un angle, un élément posé sur la façade reste sur la façade
    const mid = (pc.off0 + pc.off1) / 2, d = Math.min(Math.abs(dn - pc.off0), Math.abs(dn - pc.off1))
    if (s < pc.s0 - 0.1 || s > pc.s1 + 0.1 || d >= bd) continue
    bd = d
    const side = dn >= mid ? 1 : -1
    best = { pc, s, dn, side, face: side > 0 ? pc.off1 : pc.off0, back: side > 0 ? pc.off0 : pc.off1 }
  }
  return best
}

export const onPiece = (pc: WallPiece, s: number, off: number): P2 => ({ x: pc.a.x + pc.u.x * s + pc.n.x * off, z: pc.a.z + pc.u.z * s + pc.n.z * off })

/** Écarte un point d'une porte ou d'une fenêtre : on ne perce pas une ouverture. */
export function slideOff(p: Project, q: P2, h: number, half: number): P2 {
  const w = wallSpot(p, q)
  if (!w) return q
  const { pc } = w, lo = Math.max(0, pc.s0) + half, hi = Math.min(pc.L, pc.s1) - half
  if (hi < lo) return q
  const bad = pc.segs.filter((g) => g.op && g.op.y0 < h + 0.06 && g.op.y1 > h - 0.06).map((g) => [g.s0 - half, g.s1 + half])
  const ok = (s: number) => s >= lo - 1e-6 && s <= hi + 1e-6 && !bad.some(([a, b]) => s > a + 1e-6 && s < b - 1e-6)
  const c = [Math.min(hi, Math.max(lo, w.s)), ...bad.flat()].filter(ok).sort((a, b) => Math.abs(a - w.s) - Math.abs(b - w.s))
  return c.length ? onPiece(pc, c[0], w.dn) : q
}

export const halfWidth = (e: Equipment) => (isManifold(e) ? (outsOf(e) * OUT_STEP + 0.06) / 2 : { drain_out: 0.08, panel: 0.225, water_heater: 0.25, water_in: 0.15 }[e.type] ?? 0.04)

/** Hauteur sous plafond à cet endroit (m) ; près d'une cloison, celle de la pièce la plus basse. */
export function ceilingOver(p: Project, q: P2): number {
  let h = Infinity
  for (const r of p.rooms) {
    const poly = roomPoly(r)
    if (poly && [[0, 0], [0.15, 0], [-0.15, 0], [0, 0.15], [0, -0.15]].some(([dx, dz]) => pointInPoly({ x: q.x + dx, z: q.z + dz }, poly))) h = Math.min(h, Math.max(2.2, ...r.walls.map((w) => w.height)))
  }
  return Number.isFinite(h) ? h : ceilingHeight(p)
}

/** Mur sur lequel l'élément est posé, et sa position le long de ce mur. */
export function frameAt(p: Project, q: P2, tol = 0.12): { f: WallFrame; s: number } | null {
  let best: { f: WallFrame; s: number } | null = null, bd = tol
  for (const f of wallFrames(p)) {
    const s = (q.x - f.a.x) * f.u.x + (q.z - f.a.z) * f.u.z, d = Math.abs((q.x - f.a.x) * f.n.x + (q.z - f.a.z) * f.n.z)
    if (s > -0.02 && s < f.L + 0.02 && d < bd) { bd = d; best = { f, s } }
  }
  return best
}

/** Où se tient un élément : sur un mur, au plafond, dans la pièce, au ras du sol, ou du sol au plafond (chute). */
export type Place = 'wall' | 'ceiling' | 'free' | 'floor' | 'column'
export function placeOf(p: Project, e: Equipment): Place {
  if (e.type === 'stack') return 'column'
  if (e.type === 'light_ceiling') return 'ceiling'
  if (isFloorOut(e)) return 'floor'
  return isWallOut(e) || (isManifold(e) ? wallSpot(p, e) : frameAt(p, e)) ? 'wall' : 'free'
}
/** Une sortie au sol et une chute n'ont pas de hauteur à régler. */
export const hasHeight = (e: Equipment) => e.type !== 'stack' && !isFloorOut(e)

/** Hauteurs possibles, du sol au plafond. */
export function heightRange(p: Project, e: Equipment): [number, number] {
  const top = ceilingOver(p, e)
  return isWallOut(e) || isManifold(e) ? [0.05, top - 0.1] : [0, top]
}
/** Règle la hauteur, dans les limites de la pièce. Renvoie la limite atteinte, ou null. */
export function setHeight(p: Project, e: Equipment, h: number): string | null {
  if (!hasHeight(e) || !Number.isFinite(h)) return null
  const [lo, hi] = heightRange(p, e), v = Math.round(Math.max(lo, Math.min(hi, h)) * 1000) / 1000
  e.h = v
  return h > hi + 1e-6 ? `${isWallOut(e) || isManifold(e) ? 'Maximum' : 'Plafond'} à ${cm(hi)} cm` : h < lo - 1e-6 ? (lo ? `Minimum ${cm(lo)} cm` : 'Pas plus bas que le sol') : null
}

/** Projection sur le mur le plus proche, sans limite de distance. */
export function toWall(p: Project, q: P2): P2 | null {
  let best: P2 | null = null, bd = Infinity
  for (const f of wallFrames(p)) {
    const s = Math.max(0, Math.min(f.L, (q.x - f.a.x) * f.u.x + (q.z - f.a.z) * f.u.z))
    const c = { x: f.a.x + f.u.x * s, z: f.a.z + f.u.z * s }, d = Math.hypot(c.x - q.x, c.z - q.z)
    if (d < bd) { bd = d; best = c }
  }
  return best
}

/** Déplace un équipement ; les tracés accrochés suivent. */
export function moveEquipment(p: Project, e: Equipment, q: P2) {
  e.x = q.x; e.z = q.z
  for (const n of p.networks ?? []) for (const pt of n.points) if (pt.eq === e.id) { pt.x = q.x; pt.z = q.z }
}

/** Pose un élément à l'endroit voulu : ce qui tient au mur évite les ouvertures, ce qui tient au plafond suit sa hauteur. */
export function placeEquipment(p: Project, e: Equipment, q: P2) {
  if (e.type === 'light_ceiling') {
    // au ras du plafond, il y reste d'une pièce à l'autre ; suspendu, il garde sa hauteur
    const flush = e.h > ceilingOver(p, e) - 0.06
    moveEquipment(p, e, q)
    setHeight(p, e, flush ? ceilingOver(p, e) : e.h)
    return
  }
  const wall = isWallOut(e) || isManifold(e) ? toWall(p, q) : e.type !== 'stack' && !isFloorOut(e) && frameAt(p, q, 0.02) ? q : null
  moveEquipment(p, e, wall ? slideOff(p, wall, e.h, halfWidth(e)) : q)
  if (hasHeight(e)) setHeight(p, e, e.h)
}

/** Passe la sortie d'évacuation au sol ou sur le mur le plus proche. */
export function setMount(p: Project, e: Equipment, mount: 'floor' | 'wall'): boolean {
  if (mount === 'wall' && !wallFrames(p).length) return false
  if (e.mount === mount) return true
  e.mount = mount
  e.h = mount === 'wall' ? WALL_OUT_H : FLOOR_OUT_H
  placeEquipment(p, e, e)
  return true
}

/** La sortie donne-t-elle dehors ? Une colonne de descente y est alors dessinée, sauf refus. */
export const outside = (p: Project, e: Equipment) => isWallOut(e) && !!wallSpot(p, e)?.pc.ext
export const hasColumn = (p: Project, e: Equipment) => outside(p, e) && e.column !== false

// ---- Tracés ----

type Pt = Network['points'][number]
const at = (e: Equipment, q: Pt, r = 0.12) => q.eq === e.id || (!q.eq && Math.hypot(e.x - q.x, e.z - q.z) < r)

/** Abscisse d'un point sur un tracé (m depuis le premier sommet), ou null s'il n'est pas dessus. */
function along(n: Network, q: P2): number | null {
  let L = 0
  for (let i = 1; i < n.points.length; i++) {
    const a = n.points[i - 1], b = n.points[i], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz)
    const t = l > 1e-6 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / (l * l))) : 0
    if (Math.hypot(q.x - a.x - dx * t, q.z - a.z - dz * t) < 0.12) return L + l * t
    L += l
  }
  return null
}
const steps = (n: Network) => { let L = 0; return n.points.map((q, i) => (L += i ? Math.hypot(q.x - n.points[i - 1].x, q.z - n.points[i - 1].z) : 0)) }

export interface DrainRun {
  /** hauteur de l'axe du tuyau à chaque sommet (m) */
  y: number[]
  /** montée depuis la sortie à chaque sommet (m) */
  rise: number[]
  /** sortie ou chute où l'eau finit ; null si le tracé n'aboutit nulle part */
  out: Equipment | null
}

/**
 * Hauteur des évacuations. L'eau descend vers la sortie : le tuyau remonte donc depuis elle, selon la pente de
 * chaque tracé. Une sortie murale fixe la hauteur d'arrivée ; au sol, le tuyau passe assez bas pour les appareils.
 */
export function drainRuns(p: Project): Map<string, DrainRun> {
  const eqs = p.equipments ?? [], nets = (p.networks ?? []).filter((n) => n.type === 'drain' && n.points.length)
  const runs = new Map<string, DrainRun>(), stacks = new Map<string, { out: Equipment; r: number }>()
  const outs = eqs.filter((e) => e.type === 'drain_out'), chutes = eqs.filter((e) => e.type === 'stack')
  const solve = (n: Network, d0: number, r0: number, out: Equipment | null) => {
    const k = (n.slope ?? SLOPE) / 100
    runs.set(n.id, { y: [], rise: steps(n).map((d) => r0 + Math.abs(d - d0) * k), out })
    n.points.forEach((q, i) => { for (const c of chutes) if (out && out !== c && !stacks.has(c.id) && at(c, q)) stacks.set(c.id, { out, r: runs.get(n.id)!.rise[i] }) })
  }
  const reach = (n: Network, list: Equipment[]) => {
    // un bout du tracé d'abord, puis un sommet au milieu
    const idx = [n.points.length - 1, 0, ...n.points.keys()]
    for (const i of idx) { const e = list.find((x) => at(x, n.points[i])); if (e) return { i, e } }
    return null
  }
  const tee = () => {
    for (let go = true; go;) {
      go = false
      for (const n of nets) {
        if (runs.has(n.id)) continue
        for (const i of [n.points.length - 1, 0]) {
          const o = nets.find((x) => x !== n && runs.has(x.id) && along(x, n.points[i]) !== null)
          if (!o) continue
          const d = along(o, n.points[i])!, S = steps(o), R = runs.get(o.id)!, j = Math.max(1, S.findIndex((v) => v >= d - 1e-9)), l = S[j] - S[j - 1]
          // la sortie peut être au milieu du tracé : on suit la pente du tronçon touché
          solve(n, steps(n)[i], l > 1e-6 ? R.rise[j - 1] + ((R.rise[j] - R.rise[j - 1]) * (d - S[j - 1])) / l : R.rise[j], R.out)
          go = true
          break
        }
      }
    }
  }
  for (const n of nets) { const r = reach(n, outs); if (r) solve(n, steps(n)[r.i], 0, r.e) }
  for (const n of nets) {
    if (runs.has(n.id)) continue
    const r = reach(n, chutes)
    if (r) { const s = stacks.get(r.e.id); solve(n, steps(n)[r.i], s?.r ?? 0, s?.out ?? r.e) }
  }
  tee()
  for (const n of nets) if (!runs.has(n.id)) { solve(n, steps(n)[n.points.length - 1], 0, null); tee() }

  // hauteur de départ de chaque sortie
  const base = new Map<string, number>()
  const keyOf = (n: Network, r: DrainRun) => r.out?.id ?? n.id
  for (const n of nets) {
    const r = runs.get(n.id)!
    if (r.out && isWallOut(r.out)) { base.set(r.out.id, r.out.h); continue }
    n.points.forEach((q, i) => {
      const e = eqs.find((x) => DRAINED.includes(x.type) && at(x, q))
      base.set(keyOf(n, r), Math.max(-0.25, Math.min(base.get(keyOf(n, r)) ?? 0.06, e ? e.h - r.rise[i] : 0.06)))
    })
  }
  for (const n of nets) { const r = runs.get(n.id)!, b = base.get(keyOf(n, r)) ?? 0.06; r.y = r.rise.map((v) => b + v) }
  return runs
}

const DRAINED = ['sink', 'basin', 'shower', 'bathtub', 'wc', 'washer', 'dishwasher']
function cm(v: number) { return Math.round(v * 100) }

export interface DrainIssue { level: 'warn' | 'error'; text: string }
/** Une évacuation vers une sortie murale est-elle faisable ? Appareils assez hauts, pas de porte sur le passage. */
export function drainIssues(p: Project, n: Network, run = drainRuns(p).get(n.id)): DrainIssue[] {
  if (!run?.out || !isWallOut(run.out)) return []
  const out: DrainIssue[] = [], base = run.out.h
  n.points.forEach((q, i) => {
    const e = (p.equipments ?? []).find((x) => DRAINED.includes(x.type) && at(x, q))
    if (!e || e.h >= run.y[i] - 0.004) return
    // même tracé, à la pente minimale de 1 cm par mètre
    const low = base + run.rise[i] / Math.max(1, n.slope ?? SLOPE)
    out.push({ level: e.h >= low - 0.004 ? 'warn' : 'error', text: `${eqDef(e.type)?.label} : évacuation à ${cm(e.h)} cm du sol, il faut au moins ${cm(run.y[i])} cm pour garder la pente. ${e.h >= low - 0.004 ? 'Réduisez la pente (1 cm/m au minimum) ou abaissez la sortie.' : "Abaissez ou rapprochez la sortie, ou surélevez l'appareil."}` })
  })
  if (crossesDoor(p, n, run)) out.push({ level: 'error', text: "Le tracé passe devant une porte ou une baie : l'eau ne peut pas descendre sous le sol puis remonter vers une sortie murale. Contournez le passage." })
  return out
}

function crossesDoor(p: Project, n: Network, run: DrainRun) {
  const ops = wallPieces(p).flatMap((pc) => pc.segs.filter((g) => g.op && g.op.y0 < 0.05).map((g) => ({ pc, s0: g.s0, s1: g.s1, y1: g.op!.y1 })))
  for (let i = 1; i < n.points.length; i++) {
    const a = n.points[i - 1], b = n.points[i], k = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.04))
    for (let j = 0; j <= k; j++) {
      const t = j / k, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = run.y[i - 1] + (run.y[i] - run.y[i - 1]) * t
      for (const { pc, s0, s1, y1 } of ops) {
        const s = (x - pc.a.x) * pc.u.x + (z - pc.a.z) * pc.u.z, d = (x - pc.a.x) * pc.n.x + (z - pc.a.z) * pc.n.z
        if (s > s0 + 0.02 && s < s1 - 0.02 && d > pc.off0 - 0.06 && d < pc.off1 + 0.06 && y < y1) return true
      }
    }
  }
  return false
}

// ---- Nourrices ----

export interface Slot { off: number; level: number }
export interface ManifoldPlan {
  e: Equipment
  /** direction de la barre sur le plan */
  u: P2
  /** vers la pièce */
  n: P2
  /** départs dessinés (au moins ceux qui servent) */
  outs: number
  width: number
  /** arrivée d'eau de la nourrice : bout de barre où elle entre */
  feeds: Map<string, number>
  slots: Map<string, Slot>
}

const FEED: Record<string, string> = { cold: 'water_in', hot: 'water_heater' }

/**
 * Répartit les départs d'une nourrice. Les tubes qui partent d'un même côté se superposent, le plus long en bas :
 * aucun ne croise la descente de son voisin.
 */
export function manifoldPlan(p: Project, e: Equipment): ManifoldPlan {
  const type = e.type === 'manifold_hot' ? 'hot' : 'cold', w = wallSpot(p, e)
  const u = w ? w.pc.u : { x: 1, z: 0 }, n = w ? { x: w.pc.n.x * w.side, z: w.pc.n.z * w.side } : { x: 0, z: 1 }
  const eqs = p.equipments ?? [], nets = (p.networks ?? []).filter((x) => x.type === type && x.points.length > 1)
  const feeds = new Map<string, number>(), left: { id: string; L: number }[] = [], right: { id: string; L: number }[] = []
  for (const net of nets) {
    const a = net.points[0], b = net.points[net.points.length - 1], first = at(e, a), last = at(e, b)
    if (!first && !last) continue
    const seq = first ? net.points : [...net.points].reverse(), far = seq[seq.length - 1]
    const side = Math.sign(seq.map((q) => (q.x - e.x) * u.x + (q.z - e.z) * u.z).find((v) => Math.abs(v) > 0.1) ?? 1)
    const fed = eqs.some((x) => (x.type === FEED[type] || (!first && x !== e && x.type === e.type)) && at(x, far))
      || (!far.eq && nets.some((o) => o !== net && !at(e, o.points[0]) && !at(e, o.points[o.points.length - 1]) && along(o, far) !== null))
    if (fed) feeds.set(net.id, side)
    else (side < 0 ? left : right).push({ id: net.id, L: steps(net)[net.points.length - 1] })
  }
  const outs = Math.max(outsOf(e), left.length + right.length), width = outs * OUT_STEP + 0.06
  const off = (i: number) => (i - (outs - 1) / 2) * OUT_STEP
  const slots = new Map<string, Slot>()
  left.sort((x, y) => x.L - y.L).forEach((x, i) => slots.set(x.id, { off: off(i), level: left.length - 1 - i }))
  right.sort((x, y) => x.L - y.L).forEach((x, i) => slots.set(x.id, { off: off(outs - 1 - i), level: right.length - 1 - i }))
  return { e, u, n, outs, width, feeds, slots }
}

export const usedOuts = (p: Project, e: Equipment) => manifoldPlan(p, e).slots.size

/** Après un raccordement : la nourrice gagne des départs si tous sont pris. Renvoie le nouveau nombre, ou null. */
export function growManifold(p: Project, n: Network): number | null {
  for (const e of p.equipments ?? []) {
    if (!isManifold(e) || !manifoldPlan(p, e).slots.has(n.id)) continue
    const used = usedOuts(p, e)
    if (used > outsOf(e) && used <= MAX_OUTS) return (e.outs = used)
  }
  return null
}

export function manifoldIssues(p: Project, e: Equipment): DrainIssue[] {
  const m = manifoldPlan(p, e), out: DrainIssue[] = []
  if (m.slots.size > outsOf(e)) out.push({ level: 'error', text: `${m.slots.size} tubes pour ${outsOf(e)} départs` })
  if (!m.feeds.size) out.push({ level: 'warn', text: e.type === 'manifold_hot' ? "Nourrice non reliée au ballon d'eau chaude" : "Nourrice non reliée à l'arrivée d'eau" })
  return out
}

// ---- Symboles du plan ----

const n3 = (v: number) => (Math.abs(v) < 5e-4 ? '0' : v.toFixed(3))

/** Symbole posé dans le sens du mur : nourrice avec ses départs, sortie murale avec sa flèche. Null : symbole ordinaire. */
export function plumbGlyph(p: Project, e: Equipment, r: number, o: { sw: number; fill?: string } = { sw: 0.02 }): string | null {
  const col = eqDef(e.type)?.color ?? '#000'
  if (isManifold(e)) {
    const m = manifoldPlan(p, e), W = Math.max(r * 3.1, r * (0.7 + 0.42 * m.outs)), H = r * 0.62
    let a = (Math.atan2(m.u.z, m.u.x) * 180) / Math.PI
    if (a > 90.01) a -= 180
    if (a <= -89.99) a += 180
    const rad = (a * Math.PI) / 180, t = -Math.sin(rad) * m.n.x + Math.cos(rad) * m.n.z >= 0 ? 1 : -1
    const ticks = Array.from({ length: m.outs }, (_, i) => { const x = n3(((i + 0.5) / m.outs - 0.5) * (W - r * 0.4)); return `M${x} ${n3(t * H)}V${n3(t * (H + r * 0.42))}` }).join('')
    return `<g transform="rotate(${n3(a)})"><path d="${ticks}" stroke="${col}" stroke-width="${n3(o.sw)}" fill="none"/><rect x="${n3(-W / 2)}" y="${n3(-H)}" width="${n3(W)}" height="${n3(2 * H)}" rx="${n3(r * 0.25)}" fill="#fff" stroke="${col}" stroke-width="${n3(o.sw)}"/><text font-size="${n3(r * 0.85)}" text-anchor="middle" dominant-baseline="central" fill="${col}" font-weight="700">${eqDef(e.type)?.symbol} ${m.outs}</text></g>`
  }
  if (!isWallOut(e)) return null
  const w = wallSpot(p, e)
  if (!w) return null
  const d = { x: -w.pc.n.x * w.side, z: -w.pc.n.z * w.side }, back = Math.abs(w.back - w.dn), c = Math.max(0.055, r * 0.5)
  const col0 = hasColumn(p, e), tip = Math.max(back, r) + (col0 ? 0.03 : r * 0.9), P = (k: number, s = 0) => `${n3(d.x * k - d.z * s)} ${n3(d.z * k + d.x * s)}`
  const ah = r * 0.45
  return `<path d="M0 0L${P(tip)}" stroke="${col}" stroke-width="${n3(o.sw * 1.6)}" fill="none"/>`
    + (col0 ? `<circle cx="${n3(d.x * (tip + c))}" cy="${n3(d.z * (tip + c))}" r="${n3(c)}" fill="#fff" stroke="${col}" stroke-width="${n3(o.sw)}"/><circle cx="${n3(d.x * (tip + c))}" cy="${n3(d.z * (tip + c))}" r="${n3(c * 0.3)}" fill="${col}"/>`
      : `<path d="M${P(tip + ah)}L${P(tip - ah * 0.4, ah * 0.8)}L${P(tip - ah * 0.4, -ah * 0.8)}Z" fill="${col}"/>`)
    + `<rect x="${n3(-r)}" y="${n3(-r)}" width="${n3(2 * r)}" height="${n3(2 * r)}" rx="${n3(r * 0.3)}" fill="${o.fill ?? '#fff'}" stroke="${col}" stroke-width="${n3(o.sw)}"/><text font-size="${n3(r * 0.85)}" text-anchor="middle" dominant-baseline="central" fill="${col}" font-weight="700">SE</text>`
}
