// Dessin d'architecte en SVG (texte) : plan coté, calques techniques, coupes, façades, impression à l'échelle.
import type { Project, Section, LayerKind } from './types'
import { eqDef, netDef, ELEC_EQUIPMENT, PLUMB_EQUIPMENT, ELEC_NETWORKS, PLUMB_NETWORKS } from './types'
import { claustraOf, claustraPosts, doorIntoInside, wallPieces, wallFrames, segQuad, at, roomPoly, roomLabelPoint, floorLevel, nichesOnPiece, type WallPiece, type WallFrame } from './arch'
import { furniturePlanSvg, furnCorners, furnDef } from './furniture'
import { roomMetrics } from './metres'
import type { P2 } from './geometry'

const n3 = (v: number) => +v.toFixed(4)
export const fm = (v: number) => v.toFixed(2).replace('.', ',')
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const pts = (q: P2[]) => q.map((v) => `${n3(v.x)},${n3(v.z)}`).join(' ')
const ROOM_TINTS = ['#EEF5F6', '#F1F5EF', '#F6F2EA', '#F4EFF0', '#EFF0F6', '#F5EFE8']

export interface Box { x: number; y: number; w: number; h: number }

/** Cote d'architecte : lignes d'attache, ligne de cote, traits obliques, valeur. */
export function dimSvg(p1: P2, p2: P2, n: P2, off: number, fs: number, color: string, text?: string, attachFrom = 0.15) {
  const L = Math.hypot(p2.x - p1.x, p2.z - p1.z)
  if (L < 0.03) return ''
  const u = { x: (p2.x - p1.x) / L, z: (p2.z - p1.z) / L }
  const q1 = { x: p1.x + n.x * off, z: p1.z + n.z * off }, q2 = { x: p2.x + n.x * off, z: p2.z + n.z * off }
  const sw = fs * 0.06
  const e = (p: P2, q: P2) => `<line x1="${n3(p.x + n.x * attachFrom * Math.sign(off))}" y1="${n3(p.z + n.z * attachFrom * Math.sign(off))}" x2="${n3(q.x + n.x * fs * 0.35 * Math.sign(off))}" y2="${n3(q.z + n.z * fs * 0.35 * Math.sign(off))}"/>`
  const tk = { x: (u.x + n.x) * 0.7071 * fs * 0.35, z: (u.z + n.z) * 0.7071 * fs * 0.35 }
  const tick = (q: P2) => `<line x1="${n3(q.x - tk.x)}" y1="${n3(q.z - tk.z)}" x2="${n3(q.x + tk.x)}" y2="${n3(q.z + tk.z)}" stroke-width="${n3(sw * 2.2)}"/>`
  let ang = (Math.atan2(u.z, u.x) * 180) / Math.PI
  let side = Math.sign(off) || 1
  if (ang > 90.5 || ang < -89.5) { ang += 180; }
  // texte toujours du côté extérieur de la ligne de cote
  const tx = (q1.x + q2.x) / 2 + n.x * fs * 0.55 * side, tz = (q1.z + q2.z) / 2 + n.z * fs * 0.55 * side
  side = 1
  const label = text ?? fm(L)
  return `<g stroke="${color}" stroke-width="${n3(sw)}" fill="${color}">${Math.abs(off) > 0.01 ? e(p1, q1) + e(p2, q2) : ''}<line x1="${n3(q1.x)}" y1="${n3(q1.z)}" x2="${n3(q2.x)}" y2="${n3(q2.z)}"/>${tick(q1)}${tick(q2)}<text x="${n3(tx)}" y="${n3(tz)}" font-size="${n3(fs * 0.8)}" stroke="#fff" stroke-width="${n3(fs * 0.24)}" stroke-linejoin="round" paint-order="stroke" text-anchor="middle" dominant-baseline="central" transform="rotate(${n3(ang)} ${n3(tx)} ${n3(tz)})">${esc(label)}</text></g>`
}

function pieceOutlinePolys(pc: WallPiece) {
  return pc.segs.filter((s) => s.kind === 'wall').map((s) => segQuad(pc, s.s0, s.s1))
}

export interface PlanOpts {
  fs: number
  sel?: string | null
  ids?: boolean
  print?: boolean
  furniture?: boolean
  dims?: boolean
  tech?: LayerKind | null
  sections?: boolean
}

export function sectionView(sec: Section) {
  const L = Math.hypot(sec.b.x - sec.a.x, sec.b.z - sec.a.z) || 1
  const u = { x: (sec.b.x - sec.a.x) / L, z: (sec.b.z - sec.a.z) / L }
  return { u, v: { x: u.z, z: -u.x }, L }
}

export function planSvg(p: Project, o: PlanOpts): string {
  const fs = o.fs
  const pr = !!o.print
  const out: string[] = []
  const pieces = wallPieces(p)
  const frames = wallFrames(p)
  const dimColor = pr ? '#000' : '#3F7782'
  const wallStroke = pr ? '#000' : '#1A2523'
  const wallFill = pr ? '#4b4b4b' : '#2B3836'

  // Sols
  p.rooms.forEach((r, i) => {
    const poly = roomPoly(r)
    if (!poly) return
    const fill = pr ? (o.tech ? '#fff' : '#fafafa') : ROOM_TINTS[i % ROOM_TINTS.length]
    out.push(`<polygon ${o.ids ? `data-id="${r.id}" class="room"` : ''} points="${poly.map((c) => `${n3(c[0])},${n3(c[2])}`).join(' ')}" fill="${fill}" stroke="${r.id === o.sel ? '#1D8494' : 'none'}" stroke-width="${n3(fs * 0.15)}"/>`)
  })

  // Mobilier (sous les murs)
  if (o.furniture !== false) for (const f of p.furniture ?? []) out.push(furniturePlanSvg(f, { sel: f.id === o.sel, ids: o.ids, print: pr }))

  // Murs : passe contour puis passe remplissage (fusionne visuellement les murs qui se touchent)
  const sw = fs * 0.09
  const polysByWall = new Map<string, P2[][]>()
  for (const pc of pieces) {
    const list = polysByWall.get(pc.wallId) ?? []
    list.push(...pieceOutlinePolys(pc))
    polysByWall.set(pc.wallId, list)
  }
  out.push(`<g fill="${wallStroke}" stroke="${wallStroke}" stroke-width="${n3(sw * 2)}" stroke-linejoin="miter">`)
  for (const list of polysByWall.values()) for (const q of list) out.push(`<polygon points="${pts(q)}"/>`)
  out.push('</g>')
  for (const [id, list] of polysByWall) {
    const sel = id === o.sel
    out.push(`<g ${o.ids ? `data-id="${id}" class="wall"` : ''} fill="${sel ? '#f59e0b' : wallFill}">`)
    for (const q of list) out.push(`<polygon points="${pts(q)}"/>`)
    out.push('</g>')
  }

  // Niches (renfoncements) creusées dans les murs, et corniches en pointillé (au-dessus du plan de coupe)
  for (const pc of pieces) for (const c of nichesOnPiece(p, pc)) {
    const o0 = c.side === 0 ? pc.off0 : pc.off1 - c.d, o1 = c.side === 0 ? pc.off0 + c.d : pc.off1
    const q = segQuad(pc, c.s0, c.s1, o0, o1)
    const sel = c.id === o.sel
    out.push(`<polygon ${o.ids ? `data-id="${c.id}" class="niche"` : ''} points="${pts(q)}" fill="${pr ? '#fff' : '#F6F2EA'}" stroke="${sel ? '#1D8494' : wallStroke}" stroke-width="${n3(fs * (sel ? 0.12 : 0.05))}" stroke-dasharray="${n3(fs * 0.25)} ${n3(fs * 0.12)}"/>`)
  }
  for (const f of frames) {
    const c = p.rooms[f.i].cornice
    if (!c) continue
    const a = { x: f.a.x - f.n.x * c.d, z: f.a.z - f.n.z * c.d }, b = { x: f.b.x - f.n.x * c.d, z: f.b.z - f.n.z * c.d }
    out.push(`<line x1="${n3(a.x)}" y1="${n3(a.z)}" x2="${n3(b.x)}" y2="${n3(b.z)}" stroke="${pr ? '#555' : '#a16207'}" stroke-width="${n3(fs * 0.04)}" stroke-dasharray="${n3(fs * 0.5)} ${n3(fs * 0.15)} ${n3(fs * 0.1)} ${n3(fs * 0.15)}"/>`)
  }

  // Ouvertures
  const thin = fs * 0.05
  const opColor = pr ? '#000' : '#334155'
  for (const pc of pieces) for (const sg of pc.segs) {
    if (sg.kind === 'wall' || !sg.op) continue
    const op = sg.op
    const sel = op.id === o.sel
    const col = sel ? '#1D8494' : opColor
    const g: string[] = []
    const jamb = (s: number) => { const a = at(pc, s, pc.off0), b = at(pc, s, pc.off1); g.push(`<line x1="${n3(a.x)}" y1="${n3(a.z)}" x2="${n3(b.x)}" y2="${n3(b.z)}"/>`) }
    const quad = segQuad(pc, sg.s0, sg.s1)
    g.push(`<polygon points="${pts(quad)}" fill="${o.ids ? 'rgba(255,255,255,0.01)' : 'none'}" stroke="none"/>`)
    jamb(sg.s0); jamb(sg.s1)
    if (sg.kind === 'window') {
      g.push(`<polygon points="${pts(quad)}" fill="${pr ? '#fff' : '#EEF6F7'}"/>`)
      for (const k of [0.38, 0.62]) {
        const off = pc.off0 + (pc.off1 - pc.off0) * k
        const a = at(pc, sg.s0, off), b = at(pc, sg.s1, off)
        g.push(`<line x1="${n3(a.x)}" y1="${n3(a.z)}" x2="${n3(b.x)}" y2="${n3(b.z)}"/>`)
      }
    } else if (sg.kind === 'door') {
      const props = p.openingProps?.[op.id] ?? {}
      const intoInside = doorIntoInside(p, op, pc)
      const offSide = intoInside ? pc.off0 : pc.off1
      const dir = intoInside ? -1 : 1
      const hs = props.hinge === 'end' ? sg.s1 : sg.s0, os = props.hinge === 'end' ? sg.s0 : sg.s1
      const H = at(pc, hs, offSide), J = at(pc, os, offSide)
      const w = sg.s1 - sg.s0
      const E = { x: H.x + pc.n.x * dir * w, z: H.z + pc.n.z * dir * w }
      const cross = (E.x - H.x) * (J.z - H.z) - (E.z - H.z) * (J.x - H.x)
      g.push(`<line x1="${n3(H.x)}" y1="${n3(H.z)}" x2="${n3(E.x)}" y2="${n3(E.z)}" stroke-width="${n3(fs * 0.14)}"/>`)
      g.push(`<path d="M ${n3(E.x)} ${n3(E.z)} A ${n3(w)} ${n3(w)} 0 0 ${cross > 0 ? 1 : 0} ${n3(J.x)} ${n3(J.z)}" fill="none" stroke-dasharray="${n3(fs * 0.25)} ${n3(fs * 0.15)}"/>`)
    } else if (claustraOf(p, op.id)) {
      const cl = claustraOf(p, op.id)!
      const mid = (pc.off0 + pc.off1) / 2
      const a = at(pc, sg.s0, mid), b = at(pc, sg.s1, mid)
      if (cl.base > 0.01) g.push(`<polygon points="${pts(quad)}" fill="${pr ? '#eee' : '#EDE6DA'}" stroke="none"/>`)
      g.push(`<line x1="${n3(a.x)}" y1="${n3(a.z)}" x2="${n3(b.x)}" y2="${n3(b.z)}" stroke-dasharray="${n3(fs * 0.12)} ${n3(fs * 0.12)}"/>`)
      const d = Math.min(0.14, Math.abs(pc.off1 - pc.off0)) / 2
      for (const ps of claustraPosts(sg.s0, sg.s1, cl.posts)) {
        const q = [at(pc, ps.s - ps.w / 2, mid - d), at(pc, ps.s + ps.w / 2, mid - d), at(pc, ps.s + ps.w / 2, mid + d), at(pc, ps.s - ps.w / 2, mid + d)]
        g.push(`<polygon points="${pts(q)}" fill="${pr ? '#888' : '#9A6B3F'}" stroke="${pr ? '#000' : '#5C3B1E'}" stroke-width="${n3(thin * 0.8)}"/>`)
      }
    } else {
      for (const off of [pc.off0, pc.off1]) {
        const a = at(pc, sg.s0, off), b = at(pc, sg.s1, off)
        g.push(`<line x1="${n3(a.x)}" y1="${n3(a.z)}" x2="${n3(b.x)}" y2="${n3(b.z)}" stroke-dasharray="${n3(fs * 0.3)} ${n3(fs * 0.2)}"/>`)
      }
    }
    out.push(`<g ${o.ids ? `data-id="${op.id}" class="op"` : ''} stroke="${col}" stroke-width="${n3(sel ? thin * 2.5 : thin)}" fill="none">${g.join('')}</g>`)
    // étiquette d'ouverture côté pièce
    if (o.dims !== false) {
      const w = sg.s1 - sg.s0
      const txt = sg.kind === 'window' ? `F ${fm(w)}×${fm(op.y1 - op.y0)} all. ${fm(Math.max(0, op.y0))}` : sg.kind === 'door' ? `P ${fm(w)}×${fm(op.y1 - op.y0)}` : claustraOf(p, op.id) ? `Claustra ${fm(w)}` : `B ${fm(w)}`
      const side = op.inside ? pc.off0 - fs * 0.75 : pc.off1 + fs * 0.75
      const c = at(pc, (sg.s0 + sg.s1) / 2, side)
      let ang = (Math.atan2(pc.u.z, pc.u.x) * 180) / Math.PI
      if (ang > 90.5 || ang < -89.5) ang += 180
      out.push(`<text x="${n3(c.x)}" y="${n3(c.z)}" font-size="${n3(fs * 0.62)}" fill="${pr ? '#000' : '#0f766e'}" stroke="#fff" stroke-width="${n3(fs * 0.24)}" stroke-linejoin="round" paint-order="stroke" text-anchor="middle" dominant-baseline="central" transform="rotate(${n3(ang)} ${n3(c.x)} ${n3(c.z)})">${txt}</text>`)
    }
  }

  // Lignes de coupe
  if (o.sections !== false) for (const s of p.sections ?? []) out.push(sectionMarkSvg(s, fs, s.id === o.sel, o.ids, pr))

  // Cotes
  if (o.dims !== false) {
    // cotes intérieures de chaque pièce
    const shown: typeof frames = []
    for (const f of frames) {
      if (shown.some((g) => g.i === f.i && Math.abs(g.u.x * f.u.x + g.u.z * f.u.z) > 0.999 && Math.abs(g.L - f.L) < 0.02)) continue
      shown.push(f)
      const nIn = { x: -f.n.x, z: -f.n.z }
      // profondeur de la pièce face à ce mur : dans un couloir, la cote reste près du mur
      const poly = roomPoly(p.rooms[f.i])
      const depth = poly ? Math.max(...poly.map((v) => (v[0] - f.a.x) * nIn.x + (v[2] - f.a.z) * nIn.z)) : 9
      const off = Math.min(fs * 2.3, depth * 0.22)
      out.push(dimSvg(f.a, f.b, nIn, off, fs, dimColor, undefined, Math.min(fs * 1.6, off * 0.7)))
    }
    // chaînes extérieures (murs extérieurs alignés regroupés)
    const ext = pieces.filter((pc) => pc.ext)
    const totals: { n: P2; L: number }[] = []
    const groups: WallPiece[][] = []
    for (const pc of ext) {
      const g = groups.find((gr) => {
        const r = gr[0]
        if (r.n.x * pc.n.x + r.n.z * pc.n.z < 0.999) return false
        const ra = at(r, 0, r.off1), pa = at(pc, 0, pc.off1)
        return Math.abs((pa.x - ra.x) * r.n.x + (pa.z - ra.z) * r.n.z) < 0.03
      })
      if (g) g.push(pc); else groups.push([pc])
    }
    for (const gr of groups) {
      const r = gr[0]
      const ref = at(r, 0, Math.max(...gr.map((x) => x.off1)))
      const tOf = (q: P2) => (q.x - ref.x) * r.u.x + (q.z - ref.z) * r.u.z
      const P = (t: number) => ({ x: ref.x + r.u.x * t, z: ref.z + r.u.z * t })
      const iv = gr.map((pc) => {
        const t0 = tOf(at(pc, pc.s0, pc.off1)), t1 = tOf(at(pc, pc.s1, pc.off1))
        const brk = [t0, t1]
        for (const sg of pc.segs) if (sg.kind !== 'wall') brk.push(tOf(at(pc, sg.s0, 0)), tOf(at(pc, sg.s1, 0)))
        return { lo: Math.min(t0, t1), hi: Math.max(t0, t1), brk }
      }).sort((x, y) => x.lo - y.lo)
      const runs: { lo: number; hi: number; brk: number[] }[] = []
      for (const v of iv) {
        const last = runs[runs.length - 1]
        if (last && v.lo <= last.hi + 0.05) { last.hi = Math.max(last.hi, v.hi); last.brk.push(...v.brk) }
        else runs.push({ ...v, brk: [...v.brk] })
      }
      for (const run of runs) {
        const b = [...new Set(run.brk.map((t) => Math.round(t * 1000) / 1000))].sort((x, y) => x - y)
        const uniq = b.filter((t, k) => k === 0 || t - b[k - 1] > 0.015)
        if (uniq.length > 2) for (let k = 1; k < uniq.length; k++) out.push(dimSvg(P(uniq[k - 1]), P(uniq[k]), r.n, fs * 2.2, fs, dimColor, undefined, fs * 0.4))
        out.push(dimSvg(P(run.lo), P(run.hi), r.n, uniq.length > 2 ? fs * 4.0 : fs * 2.2, fs, dimColor, undefined, fs * 0.4))
        totals.push({ n: r.n, L: run.hi - run.lo })
      }
    }
    // cotes d'encombrement générales
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
    for (const pc of pieces) for (const q of segQuad(pc, pc.s0, pc.s1)) { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z) }
    if (isFinite(minX)) {
      const dup = (nx: number, nz: number, L: number) => totals.some((t) => t.n.x * nx + t.n.z * nz > 0.999 && Math.abs(t.L - L) < 0.02)
      if (!dup(0, -1, maxX - minX)) out.push(dimSvg({ x: minX, z: minZ }, { x: maxX, z: minZ }, { x: 0, z: -1 }, fs * 6, fs, dimColor, undefined, fs * 0.4))
      if (!dup(-1, 0, maxZ - minZ)) out.push(dimSvg({ x: minX, z: maxZ }, { x: minX, z: minZ }, { x: -1, z: 0 }, fs * 6, fs, dimColor, undefined, fs * 0.4))
    }
  }

  // Étiquettes des pièces (liseré blanc pour rester lisibles au-dessus des traits)
  for (const r of p.rooms) {
    const c = roomLabelPoint(r)
    const m = roomMetrics(r)
    const c1 = pr ? '#000' : '#0F3F48', c2 = pr ? '#222' : '#186A77'
    const poly = roomPoly(r)
    const xs = poly ? poly.map((v) => v[0]) : [0], zs = poly ? poly.map((v) => v[2]) : [0]
    const narrow = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) < fs * 6.5
    const halo = `stroke="#fff" stroke-width="${n3(fs * 0.3)}" stroke-linejoin="round" paint-order="stroke"`
    const area = m.floorArea != null ? fm(m.floorArea) + ' m²' : ''
    if (narrow) {
      out.push(`<g text-anchor="middle" pointer-events="none" ${halo}><text x="${n3(c.x)}" y="${n3(c.z)}" dominant-baseline="central" font-size="${n3(fs * 0.95)}" font-weight="800" fill="${c1}">${esc(r.name)}<tspan font-size="${n3(fs * 0.75)}" font-weight="700" fill="${c2}"> · ${area}</tspan></text></g>`)
      continue
    }
    out.push(`<g text-anchor="middle" font-weight="800" pointer-events="none" ${halo}><text x="${n3(c.x)}" y="${n3(c.z - fs * 0.3)}" font-size="${n3(fs * 1.05)}" fill="${c1}">${esc(r.name)}</text>`)
    out.push(`<text x="${n3(c.x)}" y="${n3(c.z + fs * 0.75)}" font-size="${n3(fs * 0.8)}" font-weight="700" fill="${c2}">${area}</text>`)
    out.push(`<text x="${n3(c.x)}" y="${n3(c.z + fs * 1.65)}" font-size="${n3(fs * 0.65)}" font-weight="400" fill="${c2}">HSP ${fm(m.height)}</text></g>`)
  }

  if (o.tech) out.push(techSvg(p, o.tech, fs, pr))
  return out.join('')
}

export function sectionMarkSvg(s: Section, fs: number, sel: boolean, ids?: boolean, pr?: boolean) {
  const { u, v } = sectionView(s)
  const col = sel ? '#1D8494' : pr ? '#000' : '#6D4BC2'
  const ext = fs * 1.2
  const A = { x: s.a.x - u.x * ext, z: s.a.z - u.z * ext }, B = { x: s.b.x + u.x * ext, z: s.b.z + u.z * ext }
  const facade = s.kind === 'facade'
  const arrow = (q: P2) => {
    const tip = { x: q.x + v.x * fs * 1.6, z: q.z + v.z * fs * 1.6 }
    const l = { x: q.x + v.x * fs * 0.8 - u.x * fs * 0.5, z: q.z + v.z * fs * 0.8 - u.z * fs * 0.5 }
    const r = { x: q.x + v.x * fs * 0.8 + u.x * fs * 0.5, z: q.z + v.z * fs * 0.8 + u.z * fs * 0.5 }
    return `<line x1="${n3(q.x)}" y1="${n3(q.z)}" x2="${n3(tip.x)}" y2="${n3(tip.z)}"/><polygon points="${pts([tip, l, r])}" stroke="none"/>`
  }
  const lbl = (q: P2) => `<text x="${n3(q.x - v.x * fs * 0.9)}" y="${n3(q.z - v.z * fs * 0.9)}" font-size="${n3(fs * 1.1)}" font-weight="800" text-anchor="middle" dominant-baseline="central" stroke="none">${esc(s.name)}</text>`
  return `<g ${ids ? `data-id="${s.id}" class="secmark"` : ''} stroke="${col}" fill="${col}" stroke-width="${n3(fs * 0.08)}">
    <line x1="${n3(A.x)}" y1="${n3(A.z)}" x2="${n3(B.x)}" y2="${n3(B.z)}" stroke="transparent" stroke-width="${n3(fs * 1.2)}"/>
    <line x1="${n3(A.x)}" y1="${n3(A.z)}" x2="${n3(B.x)}" y2="${n3(B.z)}" stroke-dasharray="${facade ? `${n3(fs * 0.3)} ${n3(fs * 0.3)}` : `${n3(fs * 1.2)} ${n3(fs * 0.3)} ${n3(fs * 0.2)} ${n3(fs * 0.3)}`}"/>
    ${arrow(A)}${arrow(B)}${lbl(A)}${lbl(B)}</g>`
}

export function techSvg(p: Project, layer: LayerKind, fs: number, pr = false) {
  const out: string[] = []
  for (const n of p.networks ?? []) {
    if (n.layer !== layer) continue
    const def = netDef(n.type)
    out.push(`<polyline points="${n.points.map((q) => `${n3(q.x)},${n3(q.z)}`).join(' ')}" fill="none" stroke="${def?.color ?? '#000'}" stroke-width="${n3(fs * 0.18)}" stroke-linejoin="round" ${def?.dash ? `stroke-dasharray="${def.dash.split(' ').map((d) => n3(+d * fs * 0.2)).join(' ')}"` : ''}/>`)
  }
  for (const e of p.equipments ?? []) {
    if (e.layer !== layer) continue
    const def = eqDef(e.type)
    const r = fs * 0.75
    const shape = e.layer === 'elec'
      ? `<circle r="${n3(r)}" fill="#fff" stroke="${def?.color ?? '#000'}" stroke-width="${n3(fs * 0.12)}"/>`
      : `<rect x="${n3(-r)}" y="${n3(-r)}" width="${n3(2 * r)}" height="${n3(2 * r)}" rx="${n3(r * 0.3)}" fill="#fff" stroke="${def?.color ?? '#000'}" stroke-width="${n3(fs * 0.12)}"/>`
    out.push(`<g transform="translate(${n3(e.x)} ${n3(e.z)})">${shape}<text font-size="${n3(fs * 0.62)}" text-anchor="middle" dominant-baseline="central" font-weight="700" fill="${def?.color ?? '#000'}">${esc(def?.symbol ?? '?')}</text></g>`)
  }
  void pr
  return out.join('')
}

export function techLegendHtml(p: Project, layer: LayerKind) {
  const used = new Set((p.equipments ?? []).filter((e) => e.layer === layer).map((e) => e.type))
  const usedN = new Set((p.networks ?? []).filter((n) => n.layer === layer).map((n) => n.type))
  const eqs = (layer === 'elec' ? ELEC_EQUIPMENT : PLUMB_EQUIPMENT).filter((d) => used.has(d.type))
  const nets = (layer === 'elec' ? ELEC_NETWORKS : PLUMB_NETWORKS).filter((d) => usedN.has(d.type))
  return eqs.map((d) => `<span class="lg"><b style="border-color:${d.color};color:${d.color};${layer === 'plumb' ? 'border-radius:3px' : ''}">${d.symbol}</b>${d.label}</span>`).join('') +
    nets.map((d) => `<span class="lg"><i style="background:${d.color}"></i>${d.label}</span>`).join('')
}

// ---------------- Coupes et façades ----------------

function clipLine(a: P2, u: P2, q: P2[]): [number, number] | null {
  let area = 0
  for (let i = 0; i < q.length; i++) { const p0 = q[i], p1 = q[(i + 1) % q.length]; area += p0.x * p1.z - p1.x * p0.z }
  const sg = Math.sign(area) || 1
  let lo = -Infinity, hi = Infinity
  for (let i = 0; i < q.length; i++) {
    const p0 = q[i], p1 = q[(i + 1) % q.length]
    const e = { x: p1.x - p0.x, z: p1.z - p0.z }
    const c0 = (e.x * (a.z - p0.z) - e.z * (a.x - p0.x)) * sg
    const cu = (e.x * u.z - e.z * u.x) * sg
    if (Math.abs(cu) < 1e-12) { if (c0 < 0) return null; continue }
    const t = -c0 / cu
    if (cu > 0) lo = Math.max(lo, t); else hi = Math.min(hi, t)
  }
  return lo < hi ? [lo, hi] : null
}

export function sectionSvg(p: Project, sec: Section, fs: number, pr = false): { body: string; box: Box } {
  const { u, v, L } = sectionView(sec)
  const a = sec.a
  const proj = (q: P2) => ({ s: (q.x - a.x) * u.x + (q.z - a.z) * u.z, d: (q.x - a.x) * v.x + (q.z - a.z) * v.z })
  const Y = (h: number) => -h
  const poche = pr ? '#4b4b4b' : '#2B3836'
  const lineC = pr ? '#000' : '#1A2523'
  const seenFill = pr ? '#fff' : '#FBFCFB'
  const sw = fs * 0.05
  const R = (x0: number, x1: number, y0: number, y1: number, extra: string) =>
    `<rect x="${n3(Math.min(x0, x1))}" y="${n3(Y(Math.max(y0, y1)))}" width="${n3(Math.abs(x1 - x0))}" height="${n3(Math.abs(y1 - y0))}" ${extra}/>`
  const seen: { depth: number; svg: string }[] = []
  const cut: string[] = []
  const cutIv: [number, number][] = []
  let sMin = Infinity, sMax = -Infinity, yMax = 0
  const grow = (s0: number, s1: number, y: number) => { sMin = Math.min(sMin, s0, s1); sMax = Math.max(sMax, s0, s1); yMax = Math.max(yMax, y) }
  const inRange = (s0: number, s1: number) => s1 > -0.05 && s0 < L + 0.05
  const cutWin: { x0: number; x1: number; y0: number; y1: number }[] = []

  for (const pc of wallPieces(p)) for (const sg of pc.segs) {
    const q = segQuad(pc, sg.s0, sg.s1)
    const c = clipLine(a, u, q)
    if (c && inRange(c[0], c[1])) {
      const x0 = Math.max(c[0], -0.05), x1 = Math.min(c[1], L + 0.05)
      const st = `fill="${poche}" stroke="${lineC}" stroke-width="${n3(sw * 2)}"`
      cutIv.push([x0, x1])
      grow(x0, x1, pc.h)
      if (sg.kind === 'wall') cut.push(R(x0, x1, 0, pc.h, st))
      else {
        const op = sg.op!
        if (op.y1 < pc.h - 0.005) cut.push(R(x0, x1, op.y1, pc.h, st))
        if (sg.kind === 'window') {
          if (op.y0 > 0.005) cut.push(R(x0, x1, 0, op.y0, st))
          cut.push(R(x0, x1, op.y0, op.y1, `fill="${pr ? '#fff' : '#EEF6F7'}" stroke="${lineC}" stroke-width="${n3(sw)}"`))
          const xm = (x0 + x1) / 2
          cut.push(`<line x1="${n3(xm)}" y1="${n3(Y(op.y0))}" x2="${n3(xm)}" y2="${n3(Y(op.y1))}" stroke="${lineC}" stroke-width="${n3(sw)}"/>`)
          cutWin.push({ x0, x1, y0: op.y0, y1: op.y1 })
        }
      }
      continue
    }
    const pr2 = q.map(proj)
    const ds = pr2.map((x) => x.d)
    if (Math.max(...ds) < 0.01) continue
    const ss = pr2.map((x) => x.s)
    let s0 = Math.min(...ss), s1 = Math.max(...ss)
    if (!inRange(s0, s1)) continue
    s0 = Math.max(s0, -0.05); s1 = Math.min(s1, L + 0.05)
    const depth = ds.reduce((x, y) => x + Math.max(0, y), 0) / ds.length
    const st = `fill="${seenFill}" stroke="${lineC}" stroke-width="${n3(sw)}"`
    let svg = ''
    const faceOn = Math.abs(pc.u.x * u.x + pc.u.z * u.z) > 0.3
    if (sg.kind === 'wall' || !faceOn) svg = R(s0, s1, 0, pc.h, st)
    else {
      const op = sg.op!
      if (op.y1 < pc.h - 0.005) svg += R(s0, s1, op.y1, pc.h, st)
      if (sg.kind === 'window') {
        if (op.y0 > 0.005) svg += R(s0, s1, 0, op.y0, st)
        svg += R(s0, s1, op.y0, op.y1, `fill="${pr ? '#fff' : '#E2F0F2'}" stroke="${lineC}" stroke-width="${n3(sw)}"`)
        svg += R(s0 + 0.05, s1 - 0.05, op.y0 + 0.05, op.y1 - 0.05, `fill="none" stroke="${lineC}" stroke-width="${n3(sw * 0.7)}"`)
        const xm = (s0 + s1) / 2
        svg += `<line x1="${n3(xm)}" y1="${n3(Y(op.y0 + 0.05))}" x2="${n3(xm)}" y2="${n3(Y(op.y1 - 0.05))}" stroke="${lineC}" stroke-width="${n3(sw * 0.7)}"/>`
      } else if (sg.kind === 'door') {
        svg += R(s0, s1, 0, op.y1, `fill="${pr ? '#fff' : '#F6EADF'}" stroke="${lineC}" stroke-width="${n3(sw)}"`)
        svg += R(s0 + 0.05, s1 - 0.05, 0, op.y1 - 0.05, `fill="none" stroke="${lineC}" stroke-width="${n3(sw * 0.7)}"`)
        svg += `<circle cx="${n3(s0 + (s1 - s0) * 0.85)}" cy="${n3(Y(1.0))}" r="${n3(0.025)}" fill="${lineC}"/>`
      } else {
        const cl = claustraOf(p, op.id)
        if (cl) {
          if (cl.base > 0.01) svg += R(s0, s1, 0, cl.base, st)
          for (const ps of claustraPosts(s0, s1, cl.posts)) svg += R(ps.s - ps.w / 2, ps.s + ps.w / 2, cl.base, op.y1, `fill="${pr ? '#ddd' : '#C79A6B'}" stroke="${lineC}" stroke-width="${n3(sw)}"`)
        }
      }
    }
    grow(s0, s1, pc.h)
    seen.push({ depth, svg })
  }

  for (const f of p.furniture ?? []) {
    const q = furnCorners(f)
    const pr2 = q.map(proj)
    const ds = pr2.map((x) => x.d)
    if (Math.max(...ds) < 0) continue
    let s0 = Math.min(...pr2.map((x) => x.s)), s1 = Math.max(...pr2.map((x) => x.s))
    if (!inRange(s0, s1)) continue
    s0 = Math.max(s0, -0.05); s1 = Math.min(s1, L + 0.05)
    const isCut = !!clipLine(a, u, q)
    const y0 = f.y ?? 0
    const depth = isCut ? 0 : ds.reduce((x, y) => x + Math.max(0, y), 0) / ds.length
    grow(s0, s1, y0 + f.h)
    if (f.type === 'mezzanine') {
      seen.push({ depth, svg: R(s0, s1, y0, y0 + 0.2, isCut ? `fill="${poche}" stroke="${lineC}" stroke-width="${n3(sw * 2)}"` : `fill="${pr ? '#ddd' : '#e7d3bf'}" stroke="${lineC}" stroke-width="${n3(sw)}"`) + R(s0, s1, y0 + 0.2, y0 + 1.2, `fill="none" stroke="${lineC}" stroke-width="${n3(sw * 0.8)}"`) })
      continue
    }
    seen.push({ depth, svg: R(s0, s1, y0, y0 + Math.max(0.02, f.h), `fill="${pr ? '#fff' : '#f1f5f9'}" stroke="${lineC}" stroke-width="${n3(isCut ? sw * 1.6 : sw * 0.8)}" rx="0.02"`) })
  }

  // Pièces traversées
  const roomIv: { s0: number; s1: number; name: string; h: number }[] = []
  for (const r of p.rooms) {
    const poly = roomPoly(r)
    if (!poly) continue
    const ts: number[] = []
    for (let i = 0; i < poly.length; i++) {
      const p0 = { x: poly[i][0], z: poly[i][2] }, p1 = { x: poly[(i + 1) % poly.length][0], z: poly[(i + 1) % poly.length][2] }
      const e = { x: p1.x - p0.x, z: p1.z - p0.z }
      const den = u.x * e.z - u.z * e.x
      if (Math.abs(den) < 1e-9) continue
      const w = { x: p0.x - a.x, z: p0.z - a.z }
      const t = (w.x * e.z - w.z * e.x) / den
      const k = (w.x * u.z - w.z * u.x) / den
      if (k >= 0 && k < 1) ts.push(t)
    }
    ts.sort((x, y) => x - y)
    const h = r.walls.length ? r.walls.reduce((s, w) => s + w.height, 0) / r.walls.length : 2.5
    for (let i = 0; i + 1 < ts.length; i += 2) {
      const s0 = Math.max(0, ts[i]), s1 = Math.min(L, ts[i + 1])
      if (s1 - s0 > 0.1) { roomIv.push({ s0, s1, name: r.name, h }); grow(s0, s1, h) }
    }
  }

  if (!isFinite(sMin)) { sMin = 0; sMax = L }
  const out: string[] = []
  const H = Math.max(yMax, 2.4)
  const hasCut = cutIv.length > 0 || roomIv.length > 0
  let c0 = Infinity, c1 = -Infinity
  for (const [x0, x1] of cutIv) { c0 = Math.min(c0, x0); c1 = Math.max(c1, x1) }
  for (const r of roomIv) { c0 = Math.min(c0, r.s0); c1 = Math.max(c1, r.s1) }
  // sol naturel
  out.push(`<line x1="${n3(sMin - 1)}" y1="0" x2="${n3(sMax + 1)}" y2="0" stroke="${lineC}" stroke-width="${n3(sw * 1.5)}"/>`)
  seen.sort((x, y) => y.depth - x.depth)
  out.push(...seen.map((x) => x.svg))
  if (hasCut) {
    const st = `fill="${poche}" stroke="${lineC}" stroke-width="${n3(sw * 2)}"`
    out.push(R(c0, c1, -0.2, 0, st))
    if (roomIv.length) for (const r of roomIv) out.push(R(r.s0 - 0.25, r.s1 + 0.25, r.h, r.h + 0.2, st))
    else out.push(R(c0, c1, H, H + 0.2, st))
  }
  out.push(...cut)
  for (const r of roomIv) out.push(`<text x="${n3((r.s0 + r.s1) / 2)}" y="${n3(Y(1.35))}" font-size="${n3(fs * 0.95)}" font-weight="800" text-anchor="middle" fill="${pr ? '#000' : '#0F3F48'}">${esc(r.name)}</text>`)

  // Cotes
  const dc = pr ? '#000' : '#3F7782'
  const V = (s: number, h: number): P2 => ({ x: s, z: Y(h) })
  const lx = sMin - fs * 1.5
  out.push(dimSvg(V(sMin, 0), V(sMin, H), { x: -1, z: 0 }, fs * 2.2, fs, dc, fm(H), fs * 0.3))
  for (const r of roomIv) out.push(`<text x="${n3((r.s0 + r.s1) / 2)}" y="${n3(Y(1.35) + fs * 1.2)}" font-size="${n3(fs * 0.7)}" text-anchor="middle" fill="${dc}">HSP ${fm(r.h)}</text>`)
  for (const w of cutWin) {
    if (w.y0 > 0.05) out.push(dimSvg(V(w.x1, 0), V(w.x1, w.y0), { x: 1, z: 0 }, fs * 1.4, fs, dc, undefined, fs * 0.2))
    out.push(dimSvg(V(w.x1, w.y0), V(w.x1, w.y1), { x: 1, z: 0 }, fs * 1.4, fs, dc, undefined, fs * 0.2))
  }
  if (cutIv.length) {
    const b = [...new Set(cutIv.flatMap(([x0, x1]) => [x0, x1]).map((t) => Math.round(t * 1000) / 1000))].sort((x, y) => x - y)
    const uq = b.filter((t, k) => k === 0 || t - b[k - 1] > 0.015)
    for (let k = 1; k < uq.length; k++) out.push(dimSvg(V(uq[k - 1], -0.2), V(uq[k], -0.2), { x: 0, z: 1 }, fs * 2, fs, dc, undefined, fs * 0.3))
  }
  // niveaux
  const lvl = (h: number, t: string) => {
    const x = sMax + fs * 1.5, y = Y(h)
    return `<g fill="${dc}" stroke="${dc}" stroke-width="${n3(sw)}"><polygon points="${n3(x)},${n3(y)} ${n3(x - fs * 0.4)},${n3(y - fs * 0.6)} ${n3(x + fs * 0.4)},${n3(y - fs * 0.6)}"/><line x1="${n3(x - fs * 0.6)}" y1="${n3(y)}" x2="${n3(x + fs * 3)}" y2="${n3(y)}"/><text x="${n3(x + fs * 0.6)}" y="${n3(y - fs * 0.8)}" font-size="${n3(fs * 0.75)}" stroke="none">${t}</text></g>`
  }
  out.push(lvl(0, '±0,00'))
  out.push(lvl(H, `+${fm(H)}`))
  void lx
  void floorLevel
  const pad = fs * 4.5
  const box = { x: sMin - pad - fs * 2, y: Y(H + 0.2) - pad, w: sMax - sMin + 2 * pad + fs * 6, h: H + 0.4 + 2 * pad + fs * 2 }
  return { body: out.join(''), box }
}

// ---------------- Élévations intérieures des murs ----------------

export function wallOrient(f: WallFrame) {
  const n = f.n
  if (Math.abs(n.z) >= Math.abs(n.x)) return n.z < 0 ? 'nord' : 'sud'
  return n.x > 0 ? 'est' : 'ouest'
}

export function elevationTitle(p: Project, f: WallFrame) {
  const frames = wallFrames(p).filter((g) => g.i === f.i)
  const same = frames.filter((g) => wallOrient(g) === wallOrient(f))
  const k = same.length > 1 ? ` ${same.indexOf(f) + 1}` : ''
  return `${p.rooms[f.i]?.name ?? ''}, mur ${wallOrient(f)}${k}`
}

export function wallElevationSvg(p: Project, wallId: string, fs: number, pr = false): { body: string; box: Box } {
  const f = wallFrames(p).find((g) => g.w.id === wallId)
  if (!f) return { body: '', box: { x: 0, y: 0, w: 1, h: 1 } }
  const fy = floorLevel(p)
  const right = { x: -f.n.z, z: f.n.x }
  const mirror = f.u.x * right.x + f.u.z * right.z < 0
  const X = (s: number) => (mirror ? f.L - s : s)
  const Y = (h: number) => -h
  const H = f.h, L = f.L
  const lineC = pr ? '#000' : '#1A2523', dc = pr ? '#000' : '#3F7782'
  const sw = fs * 0.05
  const R = (s0: number, s1: number, y0: number, y1: number, extra: string) => {
    const x0 = Math.min(X(s0), X(s1)), x1 = Math.max(X(s0), X(s1))
    return `<rect x="${n3(x0)}" y="${n3(Y(y1))}" width="${n3(x1 - x0)}" height="${n3(y1 - y0)}" ${extra}/>`
  }
  const out: string[] = []
  out.push(`<line x1="${n3(-0.6)}" y1="0" x2="${n3(L + 0.6)}" y2="0" stroke="${lineC}" stroke-width="${n3(sw * 3)}"/>`)
  out.push(R(-0.2, 0, -0.2, H + 0.2, `fill="${pr ? '#4b4b4b' : '#2B3836'}"`), R(L, L + 0.2, -0.2, H + 0.2, `fill="${pr ? '#4b4b4b' : '#2B3836'}"`))
  out.push(R(-0.2, L + 0.2, H, H + 0.2, `fill="${pr ? '#4b4b4b' : '#2B3836'}"`), R(-0.2, L + 0.2, -0.2, 0, `fill="${pr ? '#4b4b4b' : '#2B3836'}"`))
  out.push(R(0, L, 0, H, `fill="${pr ? '#fff' : '#FBFCFB'}" stroke="${lineC}" stroke-width="${n3(sw)}"`))
  const t = 0.7
  // mobilier contre ce mur
  for (const fu of p.furniture ?? []) {
    const q = furnCorners(fu)
    const ds = q.map((c) => (c.x - f.a.x) * -f.n.x + (c.z - f.a.z) * -f.n.z)
    if (Math.min(...ds) > 0.6 || Math.max(...ds) < -0.05) continue
    const ss = q.map((c) => (c.x - f.a.x) * f.u.x + (c.z - f.a.z) * f.u.z)
    const s0 = Math.max(0, Math.min(...ss)), s1 = Math.min(L, Math.max(...ss))
    if (s1 - s0 < 0.05) continue
    const y0 = fu.y ?? 0
    out.push(R(s0, s1, y0, y0 + (fu.type === 'mezzanine' ? 0.2 : fu.h), `fill="${pr ? '#f4f4f4' : '#EAF1F2'}" fill-opacity="0.85" stroke="${lineC}" stroke-width="${n3(sw * 0.8)}" stroke-dasharray="${n3(fs * 0.3)} ${n3(fs * 0.15)}"`))
    const txt = fu.label || furnDef(fu.type).label
    out.push(`<text x="${n3((X(s0) + X(s1)) / 2)}" y="${n3(Y(y0 + Math.min(fu.h, 0.9) / 2))}" font-size="${n3(fs * 0.6)}" text-anchor="middle" dominant-baseline="central" fill="${pr ? '#333' : '#186A77'}">${esc(txt)}</text>`)
  }
  // ouvertures portées par ce mur (de ce côté ou de la pièce voisine)
  const ops: { s0: number; s1: number; y0: number; y1: number; kind: string; id?: string }[] = []
  for (const r of p.rooms) for (const o of [...r.doors, ...r.windows, ...r.openings]) {
    const ax = { x: o.transform[0], z: o.transform[2] }
    const al = Math.hypot(ax.x, ax.z) || 1
    if (Math.abs((ax.x * f.u.x + ax.z * f.u.z) / al) < 0.98) continue
    const c = { x: o.transform[12], z: o.transform[14] }
    const d = (c.x - f.a.x) * f.n.x + (c.z - f.a.z) * f.n.z
    if (d < -0.3 || d > t) continue
    const sc = (c.x - f.a.x) * f.u.x + (c.z - f.a.z) * f.u.z
    const s0 = Math.max(0, sc - o.width / 2), s1 = Math.min(L, sc + o.width / 2)
    if (s1 - s0 < 0.05) continue
    const y0 = o.transform[13] - o.height / 2 - fy
    if (ops.some((x) => Math.min(x.s1, s1) - Math.max(x.s0, s0) > 0.5 * (s1 - s0))) continue
    ops.push({ s0, s1, y0: Math.max(0, y0), y1: Math.min(H, y0 + o.height), kind: o.category, id: o.id })
  }
  for (const n of p.niches ?? []) {
    if (n.wallId !== wallId) continue
    ops.push({ s0: Math.max(0, n.s - n.w / 2), s1: Math.min(L, n.s + n.w / 2), y0: n.b, y1: Math.min(H, n.b + n.h), kind: 'niche' })
  }
  const cor = p.rooms[f.i].cornice
  if (cor) {
    out.push(R(0, L, H - cor.h, H, `fill="${pr ? '#eee' : '#F3EEE4'}" stroke="${lineC}" stroke-width="${n3(sw * 0.8)}"`))
    out.push(R(0, L, H - cor.h * 0.45, H, `fill="none" stroke="${lineC}" stroke-width="${n3(sw * 0.6)}"`))
    out.push(`<text x="${n3(L / 2)}" y="${n3(Y(H - cor.h / 2))}" font-size="${n3(fs * 0.6)}" text-anchor="middle" dominant-baseline="central" fill="${pr ? '#333' : '#a16207'}">Corniche ${fm(cor.h)} × ${fm(cor.d)}</text>`)
  }
  for (const o of ops) {
    if (o.kind === 'niche') {
      out.push(R(o.s0, o.s1, o.y0, o.y1, `fill="${pr ? '#ddd' : '#E6E2DA'}" stroke="${lineC}" stroke-width="${n3(sw * 1.2)}"`))
      out.push(R(o.s0 + 0.04, o.s1 - 0.04, o.y0 + 0.04, o.y1 - 0.04, `fill="none" stroke="${lineC}" stroke-width="${n3(sw * 0.5)}" stroke-dasharray="${n3(fs * 0.2)} ${n3(fs * 0.1)}"`))
      out.push(`<text x="${n3((X(o.s0) + X(o.s1)) / 2)}" y="${n3(Y((o.y0 + o.y1) / 2))}" font-size="${n3(fs * 0.6)}" text-anchor="middle" dominant-baseline="central" fill="${pr ? '#333' : '#78350f'}">Niche</text>`)
    } else if (o.kind === 'window') {
      out.push(R(o.s0, o.s1, o.y0, o.y1, `fill="${pr ? '#fff' : '#E2F0F2'}" stroke="${lineC}" stroke-width="${n3(sw * 1.4)}"`))
      out.push(R(o.s0 + 0.05, o.s1 - 0.05, o.y0 + 0.05, o.y1 - 0.05, `fill="none" stroke="${lineC}" stroke-width="${n3(sw * 0.7)}"`))
      const xm = (X(o.s0) + X(o.s1)) / 2
      out.push(`<line x1="${n3(xm)}" y1="${n3(Y(o.y0 + 0.05))}" x2="${n3(xm)}" y2="${n3(Y(o.y1 - 0.05))}" stroke="${lineC}" stroke-width="${n3(sw * 0.7)}"/>`)
    } else if (o.kind === 'door') {
      out.push(R(o.s0, o.s1, o.y0, o.y1, `fill="${pr ? '#fff' : '#F6EADF'}" stroke="${lineC}" stroke-width="${n3(sw * 1.4)}"`))
      out.push(R(o.s0 + 0.05, o.s1 - 0.05, 0, o.y1 - 0.05, `fill="none" stroke="${lineC}" stroke-width="${n3(sw * 0.7)}"`))
      out.push(`<circle cx="${n3(X(o.s0 + (o.s1 - o.s0) * 0.85))}" cy="${n3(Y(1.0))}" r="0.025" fill="${lineC}"/>`)
    } else {
      out.push(R(o.s0, o.s1, o.y0, o.y1, `fill="${pr ? '#fff' : '#F1F6F3'}" stroke="${lineC}" stroke-width="${n3(sw)}" stroke-dasharray="${n3(fs * 0.3)} ${n3(fs * 0.2)}"`))
      const cl = o.id ? claustraOf(p, o.id) : null
      if (cl) {
        if (cl.base > 0.01) out.push(R(o.s0, o.s1, o.y0, o.y0 + cl.base, `fill="${pr ? '#eee' : '#EDE6DA'}" stroke="${lineC}" stroke-width="${n3(sw)}"`))
        for (const ps of claustraPosts(o.s0, o.s1, cl.posts)) out.push(R(ps.s - ps.w / 2, ps.s + ps.w / 2, o.y0 + cl.base, o.y1, `fill="${pr ? '#ddd' : '#C79A6B'}" stroke="${lineC}" stroke-width="${n3(sw)}"`))
        out.push(`<text x="${n3((X(o.s0) + X(o.s1)) / 2)}" y="${n3(Y(o.y1 - 0.25))}" font-size="${n3(fs * 0.55)}" text-anchor="middle" dominant-baseline="central" fill="${pr ? '#333' : '#5C3B1E'}" stroke="#fff" stroke-width="${n3(fs * 0.2)}" paint-order="stroke">Claustra · ${cl.posts} poteaux</text>`)
      }
    }
  }
  // équipements électriques et plomberie posés sur ce mur
  const eqs: { s: number; h: number }[] = []
  for (const e of p.equipments ?? []) {
    if (e.type === 'light_ceiling') continue
    const d = (e.x - f.a.x) * f.n.x + (e.z - f.a.z) * f.n.z
    const s0 = (e.x - f.a.x) * f.u.x + (e.z - f.a.z) * f.u.z
    if (Math.abs(d) > 0.3 || s0 < -0.05 || s0 > L + 0.05) continue
    const def = eqDef(e.type)
    const r = fs * 0.6
    const col = def?.color ?? '#000'
    const x = X(s0), y = Y(e.h)
    out.push(e.layer === 'elec'
      ? `<circle cx="${n3(x)}" cy="${n3(y)}" r="${n3(r)}" fill="#fff" stroke="${col}" stroke-width="${n3(fs * 0.1)}"/>`
      : `<rect x="${n3(x - r)}" y="${n3(y - r)}" width="${n3(2 * r)}" height="${n3(2 * r)}" rx="${n3(r * 0.3)}" fill="#fff" stroke="${col}" stroke-width="${n3(fs * 0.1)}"/>`)
    out.push(`<text x="${n3(x)}" y="${n3(y)}" font-size="${n3(fs * 0.5)}" text-anchor="middle" dominant-baseline="central" font-weight="700" fill="${col}">${esc(def?.symbol ?? '?')}</text>`)
    out.push(dimSvg({ x: x + r * 1.4, z: 0 }, { x: x + r * 1.4, z: y }, { x: 1, z: 0 }, 0.001, fs * 0.8, col, fm(e.h), 0))
    eqs.push({ s: s0, h: e.h })
  }
  // cotes
  const brk = [0, L, ...ops.flatMap((o) => [o.s0, o.s1]), ...eqs.map((e) => e.s)].map((v) => X(v)).sort((a, b) => a - b)
  const uq = brk.filter((v, k) => k === 0 || v - brk[k - 1] > 0.015)
  if (uq.length > 2) for (let k = 1; k < uq.length; k++) out.push(dimSvg({ x: uq[k - 1], z: 0.2 }, { x: uq[k], z: 0.2 }, { x: 0, z: 1 }, fs * 1.8, fs, dc, undefined, fs * 0.2))
  out.push(dimSvg({ x: 0, z: 0.2 }, { x: L, z: 0.2 }, { x: 0, z: 1 }, uq.length > 2 ? fs * 3.6 : fs * 1.8, fs, dc, undefined, fs * 0.2))
  out.push(dimSvg({ x: -0.2, z: 0 }, { x: -0.2, z: Y(H) }, { x: -1, z: 0 }, fs * 1.8, fs, dc, `HSP ${fm(H)}`, fs * 0.2))
  for (const o of ops) {
    const xr = Math.max(X(o.s0), X(o.s1))
    if (o.y0 > 0.05) out.push(dimSvg({ x: xr, z: 0 }, { x: xr, z: Y(o.y0) }, { x: 1, z: 0 }, fs * 1.1, fs * 0.85, dc, undefined, fs * 0.15))
    out.push(dimSvg({ x: xr, z: Y(o.y0) }, { x: xr, z: Y(o.y1) }, { x: 1, z: 0 }, fs * 1.1, fs * 0.85, dc, undefined, fs * 0.15))
  }
  // repère des côtés
  const ends = mirror ? [f.b, f.a] : [f.a, f.b]
  void ends
  const pad = fs * 3
  return { body: out.join(''), box: { x: -0.2 - pad - fs * 2, y: Y(H + 0.2) - pad, w: L + 0.4 + 2 * pad + fs * 3, h: H + 0.4 + 2 * pad + fs * 4 } }
}

/** Coupes et façades proposées automatiquement autour du bâti. */
export function autoSections(p: Project): Section[] {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
  for (const pc of wallPieces(p)) for (const q of segQuad(pc, pc.s0, pc.s1)) { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z) }
  if (!isFinite(minX)) return []
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2, m = 1.5
  const id = () => crypto.randomUUID()
  return [
    { id: id(), name: 'A', a: { x: maxX + m, z: cz }, b: { x: minX - m, z: cz } },
    { id: id(), name: 'B', a: { x: cx, z: minZ - m }, b: { x: cx, z: maxZ + m } },
    { id: id(), name: 'Façade sud', kind: 'facade', a: { x: minX - m, z: maxZ + 2.5 }, b: { x: maxX + m, z: maxZ + 2.5 } },
    { id: id(), name: 'Façade nord', kind: 'facade', a: { x: maxX + m, z: minZ - 2.5 }, b: { x: minX - m, z: minZ - 2.5 } },
    { id: id(), name: 'Façade est', kind: 'facade', a: { x: maxX + 2.5, z: maxZ + m }, b: { x: maxX + 2.5, z: minZ - m } },
    { id: id(), name: 'Façade ouest', kind: 'facade', a: { x: minX - 2.5, z: minZ - m }, b: { x: minX - 2.5, z: maxZ + m } },
  ]
}

export function planBox(p: Project, fs: number): Box {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
  for (const pc of wallPieces(p)) for (const q of segQuad(pc, pc.s0, pc.s1)) { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z) }
  for (const f of p.furniture ?? []) for (const q of furnCorners(f)) { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z) }
  if (!isFinite(minX)) return { x: -5, y: -5, w: 10, h: 10 }
  const m = fs * 8
  return { x: minX - m, y: minZ - m, w: maxX - minX + 2 * m, h: maxZ - minZ + 2 * m }
}

// ---------------- Impression à l'échelle ----------------

export interface Sheet { title: string; kind: 'plan' | 'section'; build: (fs: number) => { body: string; box: Box }; legend?: string }

const SCALES = [50, 75, 100, 125, 150, 200, 250, 500, 1000]

export function printSheets(p: Project, sheets: Sheet[], paper: 'A4' | 'A3') {
  const [PW, PH] = paper === 'A3' ? [420, 297] : [297, 210]
  const margin = 8, cartH = paper === 'A3' ? 30 : 26
  const aw = PW - 2 * margin, ah = PH - 2 * margin - cartH - 3
  const textMm = paper === 'A3' ? 2.4 : 2.1
  const date = new Date().toLocaleDateString('fr-FR')
  let root = document.getElementById('printRoot')
  if (!root) { root = document.createElement('div'); root.id = 'printRoot'; document.body.appendChild(root) }
  let style = document.getElementById('pageStyle')
  if (!style) { style = document.createElement('style'); style.id = 'pageStyle'; document.head.appendChild(style) }
  style.textContent = `@page { size: ${paper} landscape; margin: 0 } .sheet { width: ${PW}mm; height: ${PH}mm; padding: ${margin}mm }`
  // une seule échelle pour tout le dossier : la plus petite qui fait tenir chaque planche
  let scale = SCALES[0]
  for (const sh of sheets) {
    let need = SCALES[SCALES.length - 1]
    for (const sc of SCALES) {
      const r = sh.build((textMm * sc) / 1000)
      if ((r.box.w * 1000) / sc <= aw && (r.box.h * 1000) / sc <= ah) { need = sc; break }
    }
    scale = Math.max(scale, need)
  }
  root.innerHTML = sheets.map((sh, k) => {
    const res = sh.build((textMm * scale) / 1000)
    const wmm = (res.box.w * 1000) / scale, hmm = (res.box.h * 1000) / scale
    const north = sh.kind === 'plan' ? `<svg class="north" viewBox="-12 -14 24 28" width="11mm" height="13mm"><circle r="10" fill="none" stroke="#000" stroke-width="1"/><polygon points="0,-10 5,6 0,2 -5,6" fill="#000"/><text y="-11.5" font-size="6" text-anchor="middle" font-weight="700">N</text></svg>` : ''
    return `<div class="sheet"><div class="sheet-draw"><svg width="${wmm.toFixed(2)}mm" height="${hmm.toFixed(2)}mm" viewBox="${n3(res.box.x)} ${n3(res.box.y)} ${n3(res.box.w)} ${n3(res.box.h)}" font-family="Inter Variable, Arial, sans-serif">${res.body}</svg></div>
      <div class="cartouche" style="height:${cartH}mm">
        <div class="c-logo">3DBat</div>
        <div class="c-main"><div class="c-proj">${esc(p.name)}</div><div class="c-title">${esc(sh.title)}</div>${sh.legend ? `<div class="c-legend">${sh.legend}</div>` : ''}</div>
        <div class="c-meta"><div>Échelle <b>1:${scale}</b></div><div>Format ${paper}</div><div>${date}</div><div>Planche ${k + 1}/${sheets.length}</div></div>
        ${north}
      </div></div>`
  }).join('')
  document.body.classList.add('printing')
  const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done) }
  window.addEventListener('afterprint', done)
  setTimeout(() => window.print(), 150)
}

export function standardSheets(p: Project, opts: { plan: boolean; furniture: boolean; elec: boolean; plumb: boolean; sections: boolean; facades: boolean; elevations?: boolean }): Sheet[] {
  const out: Sheet[] = []
  if (opts.plan) out.push({ title: 'Plan du niveau, coté', kind: 'plan', build: (fs) => ({ body: planSvg(p, { fs, print: true, furniture: opts.furniture, sections: true }), box: planBox(p, fs) }) })
  if (opts.elec) out.push({ title: 'Plan électricité', kind: 'plan', legend: techLegendHtml(p, 'elec'), build: (fs) => ({ body: planSvg(p, { fs, print: true, furniture: false, dims: false, sections: false, tech: 'elec' }), box: planBox(p, fs) }) })
  if (opts.plumb) out.push({ title: 'Plan plomberie', kind: 'plan', legend: techLegendHtml(p, 'plumb'), build: (fs) => ({ body: planSvg(p, { fs, print: true, furniture: false, dims: false, sections: false, tech: 'plumb' }), box: planBox(p, fs) }) })
  for (const s of p.sections ?? []) {
    const isF = s.kind === 'facade'
    if ((isF && opts.facades) || (!isF && opts.sections)) out.push({ title: isF ? s.name : `Coupe ${s.name}-${s.name}`, kind: 'section', build: (fs) => sectionSvg(p, s, fs, true) })
  }
  if (opts.elevations) for (const f of wallFrames(p)) out.push({ title: `Élévation : ${elevationTitle(p, f)}`, kind: 'section', build: (fs) => wallElevationSvg(p, f.w.id, fs, true) })
  return out
}
