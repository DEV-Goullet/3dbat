// Sols scannés qui s'arrêtent à quelques centimètres des murs (sans affichage) : ils sont prolongés jusqu'à la face
// du mur, sinon les surfaces sont sous-estimées et une bande blanche reste visible au pied des murs.
import type { Ring } from 'polygon-clipping'
import type { Project } from './types'
import type { P2 } from './geometry'
import { pointInPoly, roomPoly, wallFrames, type WallFrame } from './arch'
import { add, cross, sub } from './walls'
import { areaOf, op, ringOf, total } from './tidy'

/** Écart le plus grand entre un sol et son mur (m) : au-delà, c'est une vraie différence. */
const REACH = 0.45
const STEP = 0.05

/** Bandes de sol manquantes au pied de ce mur, posées du mur jusqu'un peu dans le sol existant. */
function strips(poly: number[][], f: WallFrame, corner: [boolean, boolean], walls: WallFrame[]): Ring[] {
  // un autre mur de la pièce devant celui-ci : ce qui les sépare n'est pas du sol oublié
  const clear = (q: P2, d: number) => !walls.some((k) => { const den = cross(f.n, k.u); if (k === f || Math.abs(den) < 0.17) return false; const t = -cross(sub(k.a, q), k.u) / den, s = cross(sub(k.a, q), f.n) / den; return t > 0.02 && t < d && s > 0 && s < k.L })
  const n = Math.max(2, Math.ceil(f.L / STEP)), gap = (s: number) => {
    const q = add(f.a, f.u, Math.max(0.005, Math.min(f.L - 0.005, s)))
    for (let d = 0.004; d <= REACH + 0.004; d += 0.01) if (pointInPoly(add(q, f.n, -d), poly)) return clear(q, d) ? d : null
    return null
  }
  const runs: { s0: number; s1: number; d: number }[] = []
  let cur: (typeof runs)[number] | null = null
  for (let i = 0; i <= n; i++) {
    const s = (f.L * i) / n, d = gap(s)
    if (d === null) { cur = null; continue }
    if (cur) { cur.s1 = s; cur.d = Math.max(cur.d, d) } else runs.push((cur = { s0: s, s1: s, d }))
  }
  return runs.filter((r) => r.d > 0.01 && r.s1 - r.s0 > 0.1).map((r): Ring => {
    // jusqu'au coin : les bandes des deux murs s'y rejoignent
    const s0 = corner[0] && r.s0 < 0.3 ? 0 : r.s0, s1 = corner[1] && r.s1 > f.L - 0.3 ? f.L : r.s1
    const a = add(f.a, f.u, s0), b = add(f.a, f.u, s1), c = add(b, f.n, -r.d - 0.02), e = add(a, f.n, -r.d - 0.02)
    return [a, b, c, e].map((q) => [q.x, q.z])
  })
}

/** Contour sans sommets confondus ni alignés. */
function simple(r: Ring): Ring {
  let l = r.slice(0, -1)
  for (let again = true; again && l.length > 3;) {
    again = false
    for (let i = 0; i < l.length; i++) {
      const a = l[(i + l.length - 1) % l.length], v = l[i], b = l[(i + 1) % l.length], L = Math.hypot(b[0] - a[0], b[1] - a[1])
      const off = L < 1e-6 ? 0 : Math.abs((b[0] - a[0]) * (v[1] - a[1]) - (b[1] - a[1]) * (v[0] - a[0])) / L
      if (Math.hypot(v[0] - b[0], v[1] - b[1]) < 0.012 || off < 0.004) { l = l.filter((_, k) => k !== i); again = true; break }
    }
  }
  return l
}

/** Prolonge les sols jusqu'aux murs. Un sol qui y arrive déjà n'est pas touché. Renvoie la surface ajoutée (m²). */
export function fitFloors(p: Project): number {
  const all = wallFrames(p), frames = all.filter((f) => !f.w.free)
  let gained = 0
  p.rooms.forEach((r, i) => {
    const fl = r.floors.find((x) => x.polygon && x.polygon.length >= 3)
    if (!fl?.polygon) return
    const poly = fl.polygon, own = frames.filter((f) => f.i === i), was = ringOf(poly)
    const meets = (f: WallFrame, q: P2) => own.some((k) => k !== f && [k.a, k.b].some((c) => Math.hypot(c.x - q.x, c.z - q.z) < 0.06))
    const mine = all.filter((f) => f.i === i)
    const extra = own.flatMap((f) => strips(poly, f, [meets(f, f.a), meets(f, f.b)], mine))
    if (!extra.length) return
    // le sol d'une autre pièce n'est jamais repris
    const others = p.rooms.flatMap((o, k) => { const q = k === i ? null : roomPoly(o); return q && o.floors.length ? [ringOf(q)] : [] })
    const full = op('union', was, ...extra)
    const near = others.filter((o) => total(op('intersection', o, was)) < 0.001 ? total(op('intersection', full[0]?.[0]?.slice(0, -1) ?? was, o)) > 0.001 : true)
    let ring = full.sort((a, b) => areaOf(b[0]) - areaOf(a[0]))[0]?.[0]
    if (!ring) return
    if (near.length) {
      const parts = extra.flatMap((s) => op('difference', s, ...near).map((m) => m[0].slice(0, -1)))
      if (!parts.length) return
      ring = op('union', was, ...parts).sort((a, b) => areaOf(b[0]) - areaOf(a[0]))[0]?.[0]
      if (!ring) return
    }
    const out = simple(ring), more = areaOf(out) - areaOf(was)
    // une bande au pied des murs ne peut pas agrandir la pièce davantage que cela
    const rim = own.reduce((s, f) => s + f.L, 0) * REACH
    if (out.length < 3 || more < 0.005 || more > rim) return
    const y = poly[0][1]
    fl.polygon = out.map(([x, z]) => [x, y, z])
    gained += more
  })
  return gained
}
