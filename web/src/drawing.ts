// Dessin d'architecte en SVG (texte) : plan coté, calques techniques, coupes, façades, impression à l'échelle.
import { sectionDims, sectionName, setSection } from './planedit'
import type { Project, Section, LayerKind } from './types'
import { isFloorOut, plumbGlyph } from './plumbing'
import { eqDef, netDef, ELEC_EQUIPMENT, PLUMB_EQUIPMENT, ELEC_NETWORKS, PLUMB_NETWORKS } from './types'
import { SEL_COLOR, claustraOf, claustraPosts, doorLeaves, frameIn, frenchOf, frenchParts, pointInPoly, wallPieces, wallFrames, segQuad, at, roomPoly, roomLabelPoint, floorLevel, nichesOnPiece, type WallPiece, type WallFrame } from './arch'
import { furniturePlanSvg, furnCorners, furnDef } from './furniture'
import { roomMetrics } from './metres'
import type { P2 } from './geometry'
import { piecesOfWall } from './wallinfo'
import { DimLayout, textBox, textWidth } from './dimlayout'

const n3 = (v: number) => +v.toFixed(4)

/** Porte-fenêtre vue de face entre s0 et s1 ; same : le dessin suit le sens du mur (sinon la poignée passe de l'autre côté). */
function frenchSvg(p: Project, id: string, s0: number, s1: number, h: number, same: boolean, R: (s0: number, s1: number, y0: number, y1: number, extra: string) => string, line: string, sw: number, pr: boolean): string {
  const f = frenchParts(s1 - s0, h, frenchOf(p, id)!), main = ((p.openingProps?.[id]?.hinge === 'end') === same) ? 1 : 0
  const thin = `stroke="${line}" stroke-width="${n3(sw * 0.7)}"`, body = `fill="${pr ? '#fff' : '#FBFAF7'}"`, pane = `fill="${pr ? '#f2f2f2' : '#D9ECEF'}" ${thin}`
  const box = (q: { s0: number; s1: number; y0: number; y1: number }, extra: string) => R(s0 + q.s0, s0 + q.s1, q.y0, q.y1, extra)
  let out = R(s0, s1, 0, h, `${body} stroke="${line}" stroke-width="${n3(sw * 1.4)}"`)
  for (const q of f.transom) out += box(q, pane)
  f.leaves.forEach((l, i) => {
    out += box({ s0: l.s0, s1: l.s1, y0: 0.01, y1: Math.max(...l.rails.map((q) => q.y1)) }, `${body} ${thin}`)
    out += box(l.glass, pane)
    for (const q of l.bars) out += box(q, `${body} ${thin}`)
    for (const q of l.panels) out += box(q, `fill="none" ${thin}`)
    if (i === main) { const x = i ? l.s0 + 0.045 : l.s1 - 0.045, to = x + (i ? 0.12 : -0.12); out += box({ s0: Math.min(x, to), s1: Math.max(x, to), y0: 1.05, y1: 1.07 }, `fill="${line}"`) }
  })
  return out
}
export const fm = (v: number) => v.toFixed(2).replace('.', ',')
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const pts = (q: P2[]) => q.map((v) => `${n3(v.x)},${n3(v.z)}`).join(' ')
const ROOM_TINTS = ['#EEF5F6', '#F1F5EF', '#F6F2EA', '#F4EFF0', '#EFF0F6', '#F5EFE8']

export interface Box { x: number; y: number; w: number; h: number }

/** Cote d'architecte : lignes d'attache, ligne de cote, traits obliques, valeur.
 *  textAt impose la position de la valeur ; null la masque. */
export function dimSvg(p1: P2, p2: P2, n: P2, off: number, fs: number, color: string, text?: string, attachFrom = 0.15, textAt?: P2 | null) {
  const L = Math.hypot(p2.x - p1.x, p2.z - p1.z)
  if (L < 0.03) return ''
  const u = { x: (p2.x - p1.x) / L, z: (p2.z - p1.z) / L }
  const q1 = { x: p1.x + n.x * off, z: p1.z + n.z * off }, q2 = { x: p2.x + n.x * off, z: p2.z + n.z * off }
  const sw = fs * 0.06
  const e = (p: P2, q: P2) => `<line x1="${n3(p.x + n.x * attachFrom * Math.sign(off))}" y1="${n3(p.z + n.z * attachFrom * Math.sign(off))}" x2="${n3(q.x + n.x * fs * 0.35 * Math.sign(off))}" y2="${n3(q.z + n.z * fs * 0.35 * Math.sign(off))}"/>`
  const tk = { x: (u.x + n.x) * 0.7071 * fs * 0.35, z: (u.z + n.z) * 0.7071 * fs * 0.35 }
  const tick = (q: P2) => `<line x1="${n3(q.x - tk.x)}" y1="${n3(q.z - tk.z)}" x2="${n3(q.x + tk.x)}" y2="${n3(q.z + tk.z)}" stroke-width="${n3(sw * 2.2)}"/>`
  let ang = (Math.atan2(u.z, u.x) * 180) / Math.PI
  const side = Math.sign(off) || 1
  if (ang > 90.5 || ang < -89.5) { ang += 180; }
  // texte toujours du côté extérieur de la ligne de cote
  const tx = textAt?.x ?? (q1.x + q2.x) / 2 + n.x * fs * 0.55 * side, tz = textAt?.z ?? (q1.z + q2.z) / 2 + n.z * fs * 0.55 * side
  const label = text ?? fm(L)
  return `<g stroke="${color}" stroke-width="${n3(sw)}" fill="${color}">${Math.abs(off) > 0.01 ? e(p1, q1) + e(p2, q2) : ''}<line x1="${n3(q1.x)}" y1="${n3(q1.z)}" x2="${n3(q2.x)}" y2="${n3(q2.z)}"/>${tick(q1)}${tick(q2)}${textAt === null ? '' : `<text x="${n3(tx)}" y="${n3(tz)}" font-size="${n3(fs * 0.8)}" stroke="#fff" stroke-width="${n3(fs * 0.24)}" stroke-linejoin="round" paint-order="stroke" text-anchor="middle" dominant-baseline="central" transform="rotate(${n3(ang)} ${n3(tx)} ${n3(tz)})">${esc(label)}</text>`}</g>`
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
    out.push(`<polygon ${o.ids ? `data-id="${r.id}" class="room"` : ''} points="${poly.map((c) => `${n3(c[0])},${n3(c[2])}`).join(' ')}" fill="${fill}" stroke="none"/>`)
    if (r.id === o.sel) out.push(`<polygon pointer-events="none" points="${poly.map((c) => `${n3(c[0])},${n3(c[2])}`).join(' ')}" fill="${SEL_COLOR}" fill-opacity="0.16" stroke="${SEL_COLOR}" stroke-width="${n3(fs * 0.3)}"/>`)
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
    out.push(`<g ${o.ids ? `data-id="${id}" class="wall"` : ''} fill="${wallFill}">`)
    for (const q of list) out.push(`<polygon points="${pts(q)}"/>`)
    out.push('</g>')
  }
  if (o.sel) for (const pc of piecesOfWall(p, o.sel)) for (const q of pieceOutlinePolys(pc)) out.push(`<polygon pointer-events="none" points="${pts(q)}" fill="${SEL_COLOR}"/>`)

  // Niches (renfoncements) creusées dans les murs, et corniches en pointillé (au-dessus du plan de coupe)
  for (const pc of pieces) for (const c of nichesOnPiece(p, pc)) {
    const o0 = c.side === 0 ? pc.off0 : pc.off1 - c.d, o1 = c.side === 0 ? pc.off0 + c.d : pc.off1
    const q = segQuad(pc, c.s0, c.s1, o0, o1)
    const sel = c.id === o.sel
    out.push(`<polygon ${o.ids ? `data-id="${c.id}" class="niche"` : ''} points="${pts(q)}" fill="${pr ? '#fff' : '#F6F2EA'}" stroke="${sel ? SEL_COLOR : wallStroke}" stroke-width="${n3(fs * (sel ? 0.12 : 0.05))}" stroke-dasharray="${n3(fs * 0.25)} ${n3(fs * 0.12)}"/>`)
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
    const col = sel ? SEL_COLOR : opColor
    const g: string[] = []
    const jamb = (s: number) => { const a = at(pc, s, pc.off0), b = at(pc, s, pc.off1); g.push(`<line x1="${n3(a.x)}" y1="${n3(a.z)}" x2="${n3(b.x)}" y2="${n3(b.z)}"/>`) }
    const quad = segQuad(pc, sg.s0, sg.s1)
    g.push(`<polygon points="${pts(quad)}" fill="${o.ids ? 'rgba(255,255,255,0.01)' : 'none'}" stroke="none"/>`)
    jamb(sg.s0); jamb(sg.s1)
    if (sg.kind === 'window') {
      g.push(`<polygon points="${pts(quad)}" fill="${pr ? '#fff' : '#EEF6F7'}"/>`)
      const fr = frameIn(p, op, pc), half = fr.set ? fr.half : (pc.off1 - pc.off0) * 0.12
      for (const off of [fr.mid - half, fr.mid + half]) {
        const a = at(pc, sg.s0, off), b = at(pc, sg.s1, off)
        g.push(`<line x1="${n3(a.x)}" y1="${n3(a.z)}" x2="${n3(b.x)}" y2="${n3(b.z)}"/>`)
      }
    } else if (sg.kind === 'door' && sg.dup) {
      // battant dessiné sur l'autre face
    } else if (sg.kind === 'door') {
      for (const { H, E, J, w } of doorLeaves(p, op, pc, sg.s0, sg.s1)) {
        const cross = (E.x - H.x) * (J.z - H.z) - (E.z - H.z) * (J.x - H.x)
        g.push(`<line x1="${n3(H.x)}" y1="${n3(H.z)}" x2="${n3(E.x)}" y2="${n3(E.z)}" stroke-width="${n3(fs * 0.14)}"/>`)
        g.push(`<path d="M ${n3(E.x)} ${n3(E.z)} A ${n3(w)} ${n3(w)} 0 0 ${cross > 0 ? 1 : 0} ${n3(J.x)} ${n3(J.z)}" fill="none" stroke-dasharray="${n3(fs * 0.25)} ${n3(fs * 0.15)}"/>`)
      }
      if (frenchOf(p, op.id)) {
        // seuil : trait du dormant, comme pour une fenêtre
        const fr = frameIn(p, op, pc)
        for (const off of [fr.mid - fr.half, fr.mid + fr.half]) { const a = at(pc, sg.s0, off), b = at(pc, sg.s1, off); g.push(`<line x1="${n3(a.x)}" y1="${n3(a.z)}" x2="${n3(b.x)}" y2="${n3(b.z)}"/>`) }
      }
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
    out.push(`<g ${o.ids ? `data-id="${op.id}" class="op"` : ''} stroke="${col}" stroke-width="${n3(sel ? thin * 3.5 : thin)}" fill="none">${g.join('')}</g>`)
  }

  // Lignes de coupe (les façades se consultent dans leur onglet : leur repère n'encombre pas le plan)
  if (o.sections !== false) for (const s of p.sections ?? []) if (s.kind !== 'facade' || s.id === o.sel) out.push(sectionMarkSvg(s, fs, s.id === o.sel, o.ids, pr))

  // Cotes et étiquettes : les noms de pièces sont prioritaires, le reste se place autour
  const labels = roomLabels(p, pieces, fs)
  if (o.dims !== false) out.push(planDims(p, pieces, frames, labels, o, dimColor).body)

  // Étiquettes des pièces (liseré blanc pour rester lisibles au-dessus des traits)
  const halo = `stroke="#fff" stroke-width="${n3(fs * 0.3)}" stroke-linejoin="round" paint-order="stroke"`
  for (const { c, lines } of labels) {
    out.push(`<g text-anchor="middle" pointer-events="none" ${halo}>`)
    for (const l of lines) {
      const main = pr ? '#000' : '#0F3F48', soft = pr ? '#222' : '#186A77'
      const extra = l.extra ? `<tspan font-size="${n3(l.size * 0.79)}" font-weight="700" fill="${soft}">${esc(l.extra)}</tspan>` : ''
      out.push(`<text x="${n3(c.x)}" y="${n3(c.z + l.dy)}" dominant-baseline="central" font-size="${n3(l.size)}" font-weight="${l.weight}" fill="${l.weight === 800 ? main : soft}">${esc(l.txt)}${extra}</text>`)
    }
    out.push('</g>')
  }

  if (o.tech) out.push(techSvg(p, o.tech, fs, pr))
  return out.join('')
}

interface LabelLine { txt: string; extra?: string; size: number; weight: number; dy: number }
interface RoomLabel { c: P2; lines: LabelLine[]; boxes: P2[][] }

/** Nom, surface et hauteur de chaque pièce : version la plus complète qui tient sans toucher un mur ni une autre pièce. */
function roomLabels(p: Project, pieces: WallPiece[], fs: number): RoomLabel[] {
  const lay = new DimLayout()
  for (const pc of pieces) for (const q of pieceOutlinePolys(pc)) lay.addWall(q)
  const X = { x: 1, z: 0 }
  const polys = p.rooms.map(roomPoly)
  const span = (pl: number[][] | null, k: number) => (pl ? [Math.min(...pl.map((v) => v[k])), Math.max(...pl.map((v) => v[k]))] : [0, 0])
  // les petites pièces choisissent en premier : elles ont le moins de place
  const order = p.rooms.map((r, i) => ({ r, i, m: roomMetrics(r) })).sort((a, b) => (a.m.floorArea ?? 0) - (b.m.floorArea ?? 0))
  const res: RoomLabel[] = []
  for (const { r, i, m } of order) {
    const poly = polys[i]
    const [x0, x1] = span(poly, 0), [z0, z1] = span(poly, 2)
    const area = m.floorArea != null ? fm(m.floorArea) + ' m²' : ''
    const name = (size: number, dy = 0): LabelLine => ({ txt: r.name, size: fs * size, weight: 800, dy: fs * dy })
    const full = [name(1.05, -0.65), { txt: area, size: fs * 0.8, weight: 700, dy: fs * 0.48 }, { txt: `HSP ${fm(m.height)}`, size: fs * 0.65, weight: 400, dy: fs * 1.42 }]
    const inline = [{ ...name(0.95), extra: ` · ${area}` }]
    const two = [name(0.9, -0.5), { txt: area, size: fs * 0.72, weight: 700, dy: fs * 0.5 }]
    const narrow = Math.min(x1 - x0, z1 - z0) < fs * 6.5
    const variants: LabelLine[][] = [...(narrow ? [inline] : [full]), two, [name(0.85)], [name(0.68)]]
    const boxesAt = (c: P2, ls: LabelLine[]) => ls.map((l) => textBox({ x: c.x, z: c.z + l.dy }, X, l.txt + (l.extra ?? ''), l.size))
    // d'abord entièrement dans la pièce ; en dernier recours, le nom seul peut mordre sur un passage
    const free = (c: P2, ls: LabelLine[], strict: boolean) => boxesAt(c, ls).every((b) => !lay.textBlocked(b) && (!poly || !strict || b.every((q, k) => {
      const w = b[(k + 1) % 4]
      return pointInPoly(q, poly) && pointInPoly({ x: (q.x + w.x) / 2, z: (q.z + w.z) / 2 }, poly)
    })))
    const home = roomLabelPoint(r)
    const spots = [home]
    if (poly) for (let a = 1; a < 16; a++) for (let b = 1; b < 16; b++) {
      const q = { x: x0 + ((x1 - x0) * a) / 16, z: z0 + ((z1 - z0) * b) / 16 }
      if (pointInPoly(q, poly)) spots.push(q)
    }
    spots.sort((a, b) => Math.hypot(a.x - home.x, a.z - home.z) - Math.hypot(b.x - home.x, b.z - home.z))
    for (const [lines, strict] of [...variants.map((v): [LabelLine[], boolean] => [v, true]), [[name(0.68)], false] as [LabelLine[], boolean]]) {
      const c = spots.find((q) => free(q, lines, strict))
      if (!c) continue
      const boxes = boxesAt(c, lines)
      boxes.forEach((b) => lay.addText(b))
      res.push({ c, lines, boxes })
      break
    }
  }
  return res
}

/** Direction dominante des murs : un logement scanné de travers est coté dans son propre axe. */
function mainAxis(frames: WallFrame[]): { u: P2; v: P2 } {
  let best: WallFrame | null = null, score = 0
  for (const f of frames) {
    const s = frames.reduce((k, g) => {
      const d = Math.abs(f.u.x * g.u.x + f.u.z * g.u.z)
      return k + (d > 0.999 || d < 0.04 ? g.L : 0)
    }, 0) + f.L * 0.01
    if (s > score) { score = s; best = f }
  }
  let u = best?.u ?? { x: 1, z: 0 }
  if (Math.abs(u.z) > Math.abs(u.x)) u = { x: -u.z, z: u.x }
  if (u.x < 0) u = { x: -u.x, z: -u.z }
  return { u, v: { x: -u.z, z: u.x } }
}

/** Toutes les cotes du plan et les étiquettes d'ouvertures, placées sans superposition. */
function planDims(p: Project, pieces: WallPiece[], frames: WallFrame[], labels: RoomLabel[], o: PlanOpts, color: string): { body: string; lay: DimLayout } {
  const fs = o.fs
  const out: string[] = []
  const lay = new DimLayout()
  const polys = p.rooms.map(roomPoly)
  const inRoom = (q: P2) => polys.some((pl) => !!pl && pointInPoly(q, pl))
  for (const pc of pieces) for (const q of pieceOutlinePolys(pc)) lay.addWall(q)
  for (const l of labels) l.boxes.forEach((b) => lay.addText(b))
  // lettres des lignes de coupe
  if (o.sections !== false) for (const s of p.sections ?? []) {
    if (s.kind === 'facade' && s.id !== o.sel) continue
    const { u, v } = sectionView(s)
    for (const [q, k] of [[s.a, -1.2], [s.b, 1.2]] as const) lay.addText(textBox({ x: q.x + (u.x * k - v.x * 0.9) * fs, z: q.z + (u.z * k - v.z * 0.9) * fs }, { x: 1, z: 0 }, s.name, fs * 1.1))
  }
  // textes dessinés sur les meubles : repère du réfrigérateur, nom de la mezzanine
  if (o.furniture !== false) for (const f of p.furniture ?? []) {
    const u = { x: Math.cos((f.rot * Math.PI) / 180), z: Math.sin((f.rot * Math.PI) / 180) }
    if (f.type === 'fridge') lay.addText(textBox({ x: f.x, z: f.z }, u, 'R', Math.min(f.w, f.d) * 0.35))
    if (f.type === 'mezzanine') lay.addText(textBox({ x: f.x + u.z * f.d * 0.2, z: f.z - u.x * f.d * 0.2 }, u, `Mezzanine +${fm(f.y ?? 2.6)}`, Math.min(0.3, f.w * 0.08)))
  }
  const size = fs * 0.8
  const mv = (q: P2, d: P2, k: number): P2 => ({ x: q.x + d.x * k, z: q.z + d.z * k })

  /** Meilleure position de la valeur sur la ligne q1-q2, ou null si elle ne tient pas. */
  const placeText = (q1: P2, q2: P2, n: P2, spots: number[], overflow: 'none' | 'start' | 'end' | 'both' = 'none', taken?: DimLayout) => {
    const L = Math.hypot(q2.x - q1.x, q2.z - q1.z)
    const u = { x: (q2.x - q1.x) / L, z: (q2.z - q1.z) / L }
    const label = fm(L), w = textWidth(label, size)
    const fits = L > w + fs * 0.2
    const ss = fits ? spots.map((k) => Math.min(L - w / 2 - fs * 0.1, Math.max(w / 2 + fs * 0.1, k * L))) : [...(overflow === 'end' || overflow === 'both' ? [L + w / 2 + fs * 0.35] : []), ...(overflow === 'start' || overflow === 'both' ? [-w / 2 - fs * 0.35] : [])]
    let best: { at: P2; box: P2[]; cost: number } | null = null
    for (const [i, s] of ss.entries()) for (const side of [1, -1]) {
      const c = mv(mv(q1, u, s), n, fs * 0.55 * side)
      const box = textBox(c, u, label, size)
      if (lay.textBlocked(box) || taken?.textBlocked(box)) continue
      const cost = lay.textCrossings(box) * 3 + i * 0.4 + (side < 0 ? 0.6 : 0)
      if (!best || cost < best.cost) best = { at: c, box, cost }
    }
    return best
  }
  const commit = (p1: P2, p2: P2, n: P2, off: number, attach: number, t: { at: P2; box: P2[] } | null) => {
    out.push(dimSvg(p1, p2, n, off, fs, color, undefined, attach, t ? t.at : null))
    lay.addLine(mv(p1, n, off), mv(p2, n, off))
    lay.addLine(mv(p1, n, attach), mv(p1, n, off)); lay.addLine(mv(p2, n, attach), mv(p2, n, off))
    if (t) lay.addText(t.box)
  }

  // ---- Chaînes extérieures (murs extérieurs alignés regroupés) ----
  const totals: { n: P2; L: number }[] = []
  // un mur « extérieur » qui regarde une autre pièce n'est pas une façade : ses cotes tomberaient dans le logement
  const reach = Math.max(0.6, fs * 2.2)
  const facade = (pc: WallPiece) => {
    let k = 0
    for (const a of [0.1, 0.3, 0.5, 0.7, 0.9]) if ([0.1, 0.4, 0.7, 1].some((d) => inRoom(at(pc, pc.s0 + (pc.s1 - pc.s0) * a, pc.off1 + reach * d)))) k++
    return k <= 2
  }
  const groups: WallPiece[][] = []
  for (const pc of pieces.filter((x) => x.ext && facade(x))) {
    const g = groups.find((gr) => {
      const r = gr[0]
      if (r.n.x * pc.n.x + r.n.z * pc.n.z < 0.999) return false
      const ra = at(r, 0, r.off1), pa = at(pc, 0, pc.off1)
      return Math.abs((pa.x - ra.x) * r.n.x + (pa.z - ra.z) * r.n.z) < 0.03
    })
    if (g) g.push(pc); else groups.push([pc])
  }
  const runs: { r: WallPiece; P: (t: number) => P2; lo: number; hi: number; brk: number[] }[] = []
  for (const gr of groups) {
    const r = gr[0]
    const ref = at(r, 0, Math.max(...gr.map((x) => x.off1)))
    const tOf = (q: P2) => (q.x - ref.x) * r.u.x + (q.z - ref.z) * r.u.z
    const P = (t: number) => mv(ref, r.u, t)
    const iv = gr.map((pc) => {
      const t0 = tOf(at(pc, pc.s0, pc.off1)), t1 = tOf(at(pc, pc.s1, pc.off1))
      const brk: number[] = []
      for (const sg of pc.segs) if (sg.kind !== 'wall') brk.push(tOf(at(pc, sg.s0, 0)), tOf(at(pc, sg.s1, 0)))
      return { lo: Math.min(t0, t1), hi: Math.max(t0, t1), brk }
    }).sort((x, y) => x.lo - y.lo)
    let last: (typeof runs)[number] | null = null
    for (const v of iv) {
      if (last && v.lo <= last.hi + 0.05) { last.hi = Math.max(last.hi, v.hi); last.brk.push(...v.brk) }
      else runs.push(last = { r, P, ...v })
    }
  }
  runs.sort((x, y) => (y.hi - y.lo) - (x.hi - x.lo))
  for (const { r, P, lo, hi, brk } of runs) {
    // repères trop serrés pour ce zoom : on les fusionne, les valeurs affichées restent exactes
    const uniq = [lo]
    for (const t of brk.sort((x, y) => x - y)) if (t - uniq[uniq.length - 1] > Math.max(0.015, fs * 0.6) && hi - t > Math.max(0.015, fs * 0.6)) uniq.push(t)
    uniq.push(hi)
    const row = (ts: number[], off: number) => {
      const a = mv(P(ts[0]), r.n, off), b = mv(P(ts[ts.length - 1]), r.n, off)
      if (lay.lineOnWall(a, b) || lay.lineOnText(a, b)) return null
      if ([0.05, 0.25, 0.5, 0.75, 0.95].some((k) => inRoom({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }))) return null
      let cost = lay.lineCrossings(a, b) * 0.5
      const texts: ({ at: P2; box: P2[]; cost: number } | null)[] = []
      const taken = new DimLayout()
      // les segments larges d'abord, les bouts trop courts ensuite (valeur rejetée au-delà de la chaîne)
      const order = ts.slice(1).map((_, k) => k).sort((x, y) => (ts[y + 1] - ts[y]) - (ts[x + 1] - ts[x]))
      for (const k of order) {
        const over = ts.length < 3 ? 'none' : k === 0 ? 'start' : k === ts.length - 2 ? 'end' : 'none'
        const t = placeText(mv(P(ts[k]), r.n, off), mv(P(ts[k + 1]), r.n, off), r.n, [0.5], over, taken)
        texts[k] = t
        if (t) taken.addText(t.box)
        cost += t ? t.cost : 4
      }
      for (const t of ts) {
        const e = [mv(P(t), r.n, fs * 0.4), mv(P(t), r.n, off)] as const
        if (lay.lineOnText(...e)) cost += 4
        cost += lay.lineCrossings(...e) * 0.5
      }
      return { ts, off, texts, cost, shown: texts.filter(Boolean).length }
    }
    const pick = (ts: number[], offs: number[]) => {
      let best: NonNullable<ReturnType<typeof row>> | null = null, bc = Infinity
      offs.forEach((off, i) => { const c = row(ts, off); if (c && c.shown && c.cost + i * 1.2 < bc) { best = c; bc = c.cost + i * 1.2 } })
      return best as NonNullable<ReturnType<typeof row>> | null
    }
    const draw = (c: NonNullable<ReturnType<typeof row>>) => c.texts.forEach((t, k) => commit(P(c.ts[k]), P(c.ts[k + 1]), r.n, c.off, fs * 0.4, t))
    const levels = [2.2, 3.4, 4.6, 5.8].map((k) => k * fs)
    const chain = uniq.length > 2 ? pick(uniq, levels) : null
    if (chain) draw(chain)
    const base = chain ? chain.off + fs * 1.8 : fs * 2.2
    const total = pick([lo, hi], [0, 1.2, 2.4].map((k) => base + k * fs))
    if (total) { draw(total); totals.push({ n: r.n, L: hi - lo }) }
  }

  // ---- Encombrement général, dans l'axe du logement ----
  const { u, v } = mainAxis(frames)
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity
  for (const pc of pieces) for (const q of segQuad(pc, pc.s0, pc.s1)) {
    const a = q.x * u.x + q.z * u.z, b = q.x * v.x + q.z * v.z
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b)
  }
  if (isFinite(a0)) {
    const W = (a: number, b: number): P2 => ({ x: u.x * a + v.x * b, z: u.z * a + v.z * b })
    const overall = (p1: P2, p2: P2, n: P2) => {
      const L = Math.hypot(p2.x - p1.x, p2.z - p1.z)
      if (totals.some((t) => Math.abs(t.n.x * n.x + t.n.z * n.z) > 0.999 && Math.abs(t.L - L) < 0.02)) return
      for (const k of [6, 7.2, 8.4]) {
        const q1 = mv(p1, n, k * fs), q2 = mv(p2, n, k * fs)
        if (lay.lineOnText(q1, q2)) continue
        const t = placeText(q1, q2, n, [0.5, 0.35, 0.65])
        if (t) { commit(p1, p2, n, k * fs, fs * 0.4, t); return }
      }
    }
    overall(W(a0, b0), W(a1, b0), { x: -v.x, z: -v.z })
    overall(W(a0, b1), W(a0, b0), { x: -u.x, z: -u.z })
  }

  // ---- Cotes intérieures ----
  const kept: WallFrame[] = []
  for (const f of [...frames].sort((x, y) => Number(y.w.id === o.sel) - Number(x.w.id === o.sel))) {
    if (!kept.some((g) => g.i === f.i && Math.abs(g.u.x * f.u.x + g.u.z * f.u.z) > 0.999 && Math.abs(g.L - f.L) < 0.02)) kept.push(f)
  }
  const interior = (f: WallFrame) => {
    const nIn = { x: -f.n.x, z: -f.n.z }
    const poly = polys[f.i]
    const forced = f.w.id === o.sel
    // profondeur de la pièce face à ce mur : dans un couloir, la cote reste près du mur
    const depth = poly ? Math.max(...poly.map((q) => (q[0] - f.a.x) * nIn.x + (q[2] - f.a.z) * nIn.z)) : 9
    const off = Math.min(fs * 2.3, depth * 0.22)
    let best: { off: number; t: { at: P2; box: P2[] }; cost: number } | null = null
    for (const [i, k] of [1, 1.5, 0.7, 2.2, 3, 0.45].entries()) {
      const d = off * k
      if (d > depth * 0.8) continue
      const q1 = mv(f.a, nIn, d), q2 = mv(f.b, nIn, d)
      if (!forced) {
        if (lay.lineOnText(q1, q2)) continue
        if (poly && [0.04, 0.3, 0.5, 0.7, 0.96].some((s) => !pointInPoly({ x: q1.x + (q2.x - q1.x) * s, z: q1.z + (q2.z - q1.z) * s }, poly))) continue
      }
      const t = placeText(q1, q2, nIn, [0.5, 0.36, 0.64, 0.22, 0.78], forced ? 'both' : 'none')
      if (!t) continue
      const cost = t.cost + i * 0.7
      if (!best || cost < best.cost) best = { off: d, t, cost }
    }
    if (best) commit(f.a, f.b, nIn, best.off, Math.min(fs * 1.6, best.off * 0.7), best.t)
    else if (forced) commit(f.a, f.b, nIn, off, Math.min(fs * 1.6, off * 0.7), { at: mv(mv({ x: (f.a.x + f.b.x) / 2, z: (f.a.z + f.b.z) / 2 }, nIn, off), nIn, fs * 0.55), box: [] })
  }
  const sel = kept.filter((f) => f.w.id === o.sel)
  const rest = kept.filter((f) => f.w.id !== o.sel).sort((x, y) => y.L - x.L)
  const main = Math.max(1.5, fs * 5)
  sel.forEach(interior)
  rest.filter((f) => f.L >= main).forEach(interior)

  // ---- Étiquettes d'ouvertures : une seule par ouverture, même si le scan la découpe ou la voit des deux pièces ----
  const ops = pieces.flatMap((pc) => pc.segs.filter((sg) => sg.kind !== 'wall' && sg.op).map((sg) => ({ pc, sg, op: sg.op!, w: sg.s1 - sg.s0, c: at(pc, (sg.s0 + sg.s1) / 2, (pc.off0 + pc.off1) / 2) })))
    .sort((x, y) => Number(y.op.id === o.sel) - Number(x.op.id === o.sel) || y.w - x.w)
  const done: typeof ops = []
  for (const e of ops) {
    const { pc, sg, op, w, c } = e
    if (op.id !== o.sel && w < 0.3) continue
    if (done.some((d) => d.op.id === op.id || (d.op.kind === op.kind && Math.abs(d.pc.u.x * pc.u.x + d.pc.u.z * pc.u.z) > 0.98 && Math.hypot(d.c.x - c.x, d.c.z - c.z) < 0.6))) continue
    done.push(e)
    const dims = `${fm(w)}×${fm(op.y1 - op.y0)}`
    const variants = sg.kind === 'window' ? [`F ${dims} all. ${fm(Math.max(0, op.y0))}`, `F ${dims}`, `F ${fm(w)}`]
      : sg.kind === 'door' ? (frenchOf(p, op.id) ? [`PF ${dims}`, `PF ${fm(w)}`] : [`P ${dims}`, `P ${fm(w)}`])
        : claustraOf(p, op.id) ? [`Claustra ${fm(w)}`] : [`B ${fm(w)}`]
    const inner = pc.off0 - fs * 0.75, outer = pc.off1 + fs * 0.75
    const sides = op.inside ? [inner, outer] : [outer, inner]
    let best: { txt: string; c: P2; box: P2[] } | null = null, bc = Infinity
    variants.forEach((txt, i) => sides.forEach((side, j) => [0.5, 0.3, 0.7].forEach((k, l) => {
      const q = at(pc, sg.s0 + w * k, side)
      const box = textBox(q, pc.u, txt, fs * 0.62)
      if (lay.textBlocked(box)) return
      const cost = lay.textCrossings(box) * 2 + i * 2.5 + j * 1.5 + l * 0.5
      if (cost < bc) { bc = cost; best = { txt, c: q, box } }
    })))
    if (!best) continue
    const b = best as { txt: string; c: P2; box: P2[] }
    lay.addText(b.box)
    let ang = (Math.atan2(pc.u.z, pc.u.x) * 180) / Math.PI
    if (ang > 90.5 || ang < -89.5) ang += 180
    out.push(`<text x="${n3(b.c.x)}" y="${n3(b.c.z)}" font-size="${n3(fs * 0.62)}" fill="${o.print ? '#000' : '#0f766e'}" stroke="#fff" stroke-width="${n3(fs * 0.24)}" stroke-linejoin="round" paint-order="stroke" text-anchor="middle" dominant-baseline="central" transform="rotate(${n3(ang)} ${n3(b.c.x)} ${n3(b.c.z)})">${b.txt}</text>`)
  }
  rest.filter((f) => f.L < main).forEach(interior)
  return { body: out.join(''), lay }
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
    const glyph = plumbGlyph(p, e, r, { sw: fs * 0.12 })
    if (glyph) { out.push(`<g transform="translate(${n3(e.x)} ${n3(e.z)})">${glyph}</g>`); continue }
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

/** Chaîne de cotes horizontale : les valeurs trop serrées descendent d'un rang, avec un trait de rappel. */
function chainH(xs: number[], y: number, off: number, fs: number, color: string, attach: number): { svg: string; tiers: number } {
  const b = [...xs].sort((p, q) => p - q)
  const uq = b.filter((t, k) => k === 0 || t - b[k - 1] > 0.015)
  const n = { x: 0, z: 1 }
  const segs = uq.slice(1).map((x1, k) => ({ x0: uq[k], x1, w: x1 - uq[k] })).filter((g) => g.w >= 0.03)
  const rows: [number, number][][] = [[], [], [], []]
  let svg = '', tiers = 0
  const pos = new Map<(typeof segs)[number], { x: number; tier: number } | null>()
  for (const g of [...segs].sort((p, q) => q.w - p.w)) {
    const c = (g.x0 + g.x1) / 2, w = textWidth(fm(g.w), fs * 0.8) + fs * 0.3
    let put: { x: number; tier: number } | null = null
    for (let tier = 0; tier < rows.length && !put; tier++) {
      if (tier === 0 && w > g.w) continue
      for (const x of tier === 0 ? [c] : [c, c - fs * 0.8, c + fs * 0.8, c - fs * 1.6, c + fs * 1.6]) {
        if (rows[tier].some(([l, r]) => x - w / 2 < r && x + w / 2 > l)) continue
        put = { x, tier }
        rows[tier].push([x - w / 2, x + w / 2])
        break
      }
    }
    pos.set(g, put)
    if (put) tiers = Math.max(tiers, put.tier)
  }
  const yl = y + off
  // traits de rappel sous les valeurs, puis les cotes
  for (const g of segs) {
    const t = pos.get(g)
    if (t?.tier) svg += `<line x1="${n3((g.x0 + g.x1) / 2)}" y1="${n3(yl)}" x2="${n3(t.x)}" y2="${n3(yl + fs * (0.2 + t.tier * 0.95))}" stroke="${color}" stroke-width="${n3(fs * 0.04)}"/>`
  }
  for (const g of segs) {
    const t = pos.get(g)
    svg += dimSvg({ x: g.x0, z: y }, { x: g.x1, z: y }, n, off, fs, color, undefined, attach, t ? { x: t.x, z: yl + fs * (0.55 + t.tier * 0.95) } : null)
  }
  return { svg, tiers }
}

/** Cote verticale placée au premier endroit libre parmi les abscisses proposées ; masquée si rien ne convient. */
function dimV(lay: DimLayout, xs: { x: number; from: number }[], y0: number, y1: number, fs: number, color: string, label = fm(Math.abs(y1 - y0))): string {
  const L = Math.abs(y1 - y0)
  if (L < 0.03) return ''
  const top = Math.min(y0, y1), size = fs * 0.8, w = textWidth(label, size)
  const ys = L > w + fs * 0.2 ? [0.5, 0.35, 0.65, 0.2, 0.8].map((k) => Math.min(top + L - w / 2 - fs * 0.1, Math.max(top + w / 2 + fs * 0.1, top + L * k))) : [top - w / 2 - fs * 0.35, top + L + w / 2 + fs * 0.35]
  let best: { x: number; from: number; at: P2; box: P2[] } | null = null, bc = Infinity
  xs.forEach(({ x, from }, i) => {
    if (lay.lineOnText({ x, z: y0 }, { x, z: y1 })) return
    for (const [j, y] of ys.entries()) for (const side of [1, -1]) {
      const c = { x: x + side * fs * 0.55, z: y }
      const box = textBox(c, { x: 0, z: 1 }, label, size)
      if (lay.textBlocked(box)) continue
      const cost = i * 1.2 + j * 0.4 + (side < 0 ? 0.3 : 0) + lay.textCrossings(box) * 3 + lay.lineCrossings({ x, z: y0 }, { x, z: y1 }) * 2
      if (cost < bc) { bc = cost; best = { x, from, at: c, box } }
    }
  })
  if (!best) return ''
  const b = best as { x: number; from: number; at: P2; box: P2[] }
  lay.addText(b.box)
  lay.addLine({ x: b.x, z: y0 }, { x: b.x, z: y1 })
  const d = b.x - b.from, n = { x: Math.sign(d) || 1, z: 0 }
  return dimSvg({ x: b.from, z: y0 }, { x: b.from, z: y1 }, n, Math.max(0.001, Math.abs(d)), fs, color, label, fs * 0.15, b.at)
}

export function sectionSvg(p: Project, sec: Section, fs: number, pr = false): { body: string; box: Box } {
  const { u, v, L } = sectionView(sec)
  const a = sec.a
  const proj = (q: P2) => ({ s: (q.x - a.x) * u.x + (q.z - a.z) * u.z, d: (q.x - a.x) * v.x + (q.z - a.z) * v.z })
  const Y = (h: number) => -h
  const V = (s: number, h: number): P2 => ({ x: s, z: Y(h) })
  const poche = pr ? '#4b4b4b' : '#2B3836'
  const lineC = pr ? '#000' : '#1A2523'
  const seenFill = pr ? '#fff' : '#FBFCFB'
  const sw = fs * 0.05
  const R = (x0: number, x1: number, y0: number, y1: number, extra: string) =>
    `<rect x="${n3(Math.min(x0, x1))}" y="${n3(Y(Math.max(y0, y1)))}" width="${n3(Math.abs(x1 - x0))}" height="${n3(Math.abs(y1 - y0))}" ${extra}/>`
  const seen: { depth: number; svg: string }[] = []
  const cut: string[] = []
  const cutIv: [number, number][] = []
  const cutSolid: P2[][] = []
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
      if (sg.kind === 'wall') { cut.push(R(x0, x1, 0, pc.h, st)); cutSolid.push([V(x0, 0), V(x1, 0), V(x1, pc.h), V(x0, pc.h)]) }
      else {
        const op = sg.op!
        if (op.y1 < pc.h - 0.005) cut.push(R(x0, x1, op.y1, pc.h, st))
        if (sg.kind === 'window') {
          if (op.y0 > 0.005) cut.push(R(x0, x1, 0, op.y0, st))
          cut.push(R(x0, x1, op.y0, op.y1, `fill="${pr ? '#fff' : '#EEF6F7'}" stroke="${lineC}" stroke-width="${n3(sw)}"`))
          const fr = frameIn(p, op, pc), k = (fr.mid - pc.off0) / (pc.off1 - pc.off0)
          const xm = c[0] + (c[1] - c[0]) * (pc.n.x * u.x + pc.n.z * u.z >= 0 ? k : 1 - k)
          cut.push(`<line x1="${n3(xm)}" y1="${n3(Y(op.y0))}" x2="${n3(xm)}" y2="${n3(Y(op.y1))}" stroke="${lineC}" stroke-width="${n3(sw)}"/>`)
          cutWin.push({ x0, x1, y0: op.y0, y1: op.y1 })
        } else if (sg.kind === 'door' && !sg.dup && frenchOf(p, op.id)) {
          const fr = frameIn(p, op, pc), k = (fr.mid - pc.off0) / (pc.off1 - pc.off0)
          const xm = c[0] + (c[1] - c[0]) * (pc.n.x * u.x + pc.n.z * u.z >= 0 ? k : 1 - k)
          cut.push(R(x0, x1, 0, op.y1, `fill="${pr ? '#fff' : '#EEF6F7'}" stroke="${lineC}" stroke-width="${n3(sw)}"`))
          cut.push(`<line x1="${n3(xm)}" y1="${n3(Y(0))}" x2="${n3(xm)}" y2="${n3(Y(op.y1))}" stroke="${lineC}" stroke-width="${n3(sw)}"/>`)
          cutWin.push({ x0, x1, y0: 0, y1: op.y1 })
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
      } else if (sg.kind === 'door' && frenchOf(p, op.id)) {
        svg += frenchSvg(p, op.id, s0, s1, op.y1, pc.u.x * u.x + pc.u.z * u.z > 0, R, lineC, sw, pr)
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
    if (roomIv.length) for (const r of roomIv) {
      // la dalle couvre les murs coupés de chaque côté, même épais
      const mur = cutIv.filter(([x0, x1]) => x1 - x0 < 1.5), g = mur.filter(([x0, x1]) => x0 < r.s0 + 0.02 && x1 > r.s0 - 0.05).map(([x0]) => x0), d = mur.filter(([x0, x1]) => x1 > r.s1 - 0.02 && x0 < r.s1 + 0.05).map(([, x1]) => x1)
      out.push(R(Math.min(r.s0 - 0.25, ...g), Math.max(r.s1 + 0.25, ...d), r.h, r.h + 0.2, st))
    }
    else out.push(R(c0, c1, H, H + 0.2, st))
  }
  out.push(...cut)
  const lay = new DimLayout()
  for (const w of cutSolid) lay.addWall(w)
  // repères de niveau, à droite du dessin
  for (const [h, t] of [[0, '±0,00'], [H, `+${fm(H)}`]] as const) lay.addText(textBox({ x: sMax + fs * 2.1 + textWidth(t, fs * 0.75) / 2, z: Y(h) - fs * 1.05 }, { x: 1, z: 0 }, t, fs * 0.8))
  const names: { r: (typeof roomIv)[number]; x: number; y: number }[] = []
  for (const r of [...roomIv].sort((x, y) => (y.s1 - y.s0) - (x.s1 - x.s0))) {
    let put = false
    for (const row of [0, 1, -1, 2, -2]) for (const k of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      if (put) continue
      const x = r.s0 + (r.s1 - r.s0) * k, y = Y(1.35) + row * fs * 2.3
      if (y + fs * 1.6 > 0 || y - fs * 1.1 < Y(r.h)) continue
      const X = { x: 1, z: 0 }
      const bs = [textBox({ x, z: y - fs * 0.33 }, X, r.name, fs * 0.98), textBox({ x, z: y + fs * 0.95 }, X, `HSP ${fm(r.h)}`, fs * 0.7)]
      if (bs.some((q) => lay.textBlocked(q))) continue
      bs.forEach((q) => lay.addText(q))
      names.push({ r, x, y })
      put = true
    }
  }
  const halo = `stroke="#fff" stroke-width="${n3(fs * 0.25)}" stroke-linejoin="round" paint-order="stroke"`
  for (const { r, x, y } of names) out.push(`<text ${halo} x="${n3(x)}" y="${n3(y)}" font-size="${n3(fs * 0.95)}" font-weight="800" text-anchor="middle" fill="${pr ? '#000' : '#0F3F48'}">${esc(r.name)}</text>`)

  // Cotes
  const dc = pr ? '#000' : '#3F7782'
  const lx = sMin - fs * 1.5
  out.push(dimSvg(V(sMin, 0), V(sMin, H), { x: -1, z: 0 }, fs * 2.2, fs, dc, fm(H), fs * 0.3))
  for (const { r, x, y } of names) out.push(`<text ${halo} x="${n3(x)}" y="${n3(y + fs * 1.2)}" font-size="${n3(fs * 0.7)}" text-anchor="middle" fill="${dc}">HSP ${fm(r.h)}</text>`)
  for (const w of cutWin) {
    const xs = [1.4, 2.6, 3.8].flatMap((k) => [{ x: w.x1 + fs * k, from: w.x1 }, { x: w.x0 - fs * k, from: w.x0 }])
    if (w.y0 > 0.05) out.push(dimV(lay, xs, 0, Y(w.y0), fs, dc))
    out.push(dimV(lay, xs, Y(w.y0), Y(w.y1), fs, dc))
  }
  let tiers = 0
  if (cutIv.length) {
    // murs coupés qui se touchent ou se recouvrent : une seule épaisseur
    const un: [number, number][] = []
    for (const [x0, x1] of [...cutIv].sort((x, y) => x[0] - y[0])) {
      const last = un[un.length - 1]
      if (last && x0 <= last[1] + 0.03) last[1] = Math.max(last[1], x1); else un.push([x0, x1])
    }
    const c = chainH(un.flat(), 0.2, fs * 2, fs, dc, fs * 0.3)
    out.push(c.svg)
    tiers = c.tiers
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
  const box = { x: sMin - pad - fs * 2, y: Y(H + 0.2) - pad, w: sMax - sMin + 2 * pad + fs * 6, h: H + 0.4 + 2 * pad + fs * (2 + tiers) }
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
  const k = same.length > 1 ? ` ${same.findIndex((g) => g.w.id === f.w.id) + 1}` : ''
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
  // textes et cotes déjà posés : rien ne doit s'y superposer
  const lay = new DimLayout()
  const HX = { x: 1, z: 0 }
  const furnTxt: { x: number; y0: number; h: number; w: number; txt: string }[] = []
  // mobilier contre ce mur, dans la pièce regardée : celui qu'on devine derrière une baie n'en fait pas partie
  const polys = p.rooms.map(roomPoly), inside = (i: number, q: P2) => { const pl = polys[i]; return !!pl && pointInPoly(q, pl) }
  for (const fu of p.furniture ?? []) {
    if (!inside(f.i, fu) && polys.some((_, i) => i !== f.i && inside(i, fu))) continue
    if ((fu.x - f.a.x) * f.n.x + (fu.z - f.a.z) * f.n.z > 0) continue
    const q = furnCorners(fu)
    const ds = q.map((c) => (c.x - f.a.x) * -f.n.x + (c.z - f.a.z) * -f.n.z)
    if (Math.min(...ds) > 0.6 || Math.max(...ds) < -0.05) continue
    const ss = q.map((c) => (c.x - f.a.x) * f.u.x + (c.z - f.a.z) * f.u.z)
    const s0 = Math.max(0, Math.min(...ss)), s1 = Math.min(L, Math.max(...ss))
    if (s1 - s0 < 0.05) continue
    const y0 = fu.y ?? 0
    out.push(R(s0, s1, y0, y0 + (fu.type === 'mezzanine' ? 0.2 : fu.h), `fill="${pr ? '#f4f4f4' : '#EAF1F2'}" fill-opacity="0.85" stroke="${lineC}" stroke-width="${n3(sw * 0.8)}" stroke-dasharray="${n3(fs * 0.3)} ${n3(fs * 0.15)}"`))
    furnTxt.push({ x: (X(s0) + X(s1)) / 2, y0, h: fu.h, w: s1 - s0, txt: fu.label || furnDef(fu.type).label })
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
    lay.addText(textBox({ x: L / 2, z: Y(H - cor.h / 2) }, HX, `Corniche ${fm(cor.h)} × ${fm(cor.d)}`, fs * 0.6))
    out.push(`<text x="${n3(L / 2)}" y="${n3(Y(H - cor.h / 2))}" font-size="${n3(fs * 0.6)}" text-anchor="middle" dominant-baseline="central" fill="${pr ? '#333' : '#a16207'}">Corniche ${fm(cor.h)} × ${fm(cor.d)}</text>`)
  }
  for (const o of ops) {
    if (o.kind === 'niche') {
      out.push(R(o.s0, o.s1, o.y0, o.y1, `fill="${pr ? '#ddd' : '#E6E2DA'}" stroke="${lineC}" stroke-width="${n3(sw * 1.2)}"`))
      out.push(R(o.s0 + 0.04, o.s1 - 0.04, o.y0 + 0.04, o.y1 - 0.04, `fill="none" stroke="${lineC}" stroke-width="${n3(sw * 0.5)}" stroke-dasharray="${n3(fs * 0.2)} ${n3(fs * 0.1)}"`))
      lay.addText(textBox({ x: (X(o.s0) + X(o.s1)) / 2, z: Y((o.y0 + o.y1) / 2) }, HX, 'Niche', fs * 0.6))
      out.push(`<text x="${n3((X(o.s0) + X(o.s1)) / 2)}" y="${n3(Y((o.y0 + o.y1) / 2))}" font-size="${n3(fs * 0.6)}" text-anchor="middle" dominant-baseline="central" fill="${pr ? '#333' : '#78350f'}">Niche</text>`)
    } else if (o.kind === 'window') {
      out.push(R(o.s0, o.s1, o.y0, o.y1, `fill="${pr ? '#fff' : '#E2F0F2'}" stroke="${lineC}" stroke-width="${n3(sw * 1.4)}"`))
      out.push(R(o.s0 + 0.05, o.s1 - 0.05, o.y0 + 0.05, o.y1 - 0.05, `fill="none" stroke="${lineC}" stroke-width="${n3(sw * 0.7)}"`))
      const xm = (X(o.s0) + X(o.s1)) / 2
      out.push(`<line x1="${n3(xm)}" y1="${n3(Y(o.y0 + 0.05))}" x2="${n3(xm)}" y2="${n3(Y(o.y1 - 0.05))}" stroke="${lineC}" stroke-width="${n3(sw * 0.7)}"/>`)
    } else if (o.kind === 'door' && o.id && frenchOf(p, o.id)) {
      const pc = wallPieces(p).find((q) => q.segs.some((g) => g.op?.id === o.id && !g.dup))
      out.push(frenchSvg(p, o.id, o.s0, o.s1, o.y1, !pc || pc.u.x * f.u.x + pc.u.z * f.u.z > 0, R, lineC, sw, pr))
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
        lay.addText(textBox({ x: (X(o.s0) + X(o.s1)) / 2, z: Y(o.y1 - 0.25) }, HX, `Claustra · ${cl.posts} poteaux`, fs * 0.55))
        out.push(`<text x="${n3((X(o.s0) + X(o.s1)) / 2)}" y="${n3(Y(o.y1 - 0.25))}" font-size="${n3(fs * 0.55)}" text-anchor="middle" dominant-baseline="central" fill="${pr ? '#333' : '#5C3B1E'}" stroke="#fff" stroke-width="${n3(fs * 0.2)}" paint-order="stroke">Claustra · ${cl.posts} poteaux</text>`)
      }
    }
  }
  // équipements électriques et plomberie posés sur ce mur
  const eqs: { s: number; h: number; x: number; y: number; r: number; col: string }[] = []
  const others = wallFrames(p).filter((g) => g.w.id !== wallId)
  /** un autre mur est plus près : l'équipement est posé sur lui */
  const elsewhere = (e: P2, d: number) => others.some((g) => {
    const s = (e.x - g.a.x) * g.u.x + (e.z - g.a.z) * g.u.z
    return s > -0.02 && s < g.L + 0.02 && Math.abs((e.x - g.a.x) * g.n.x + (e.z - g.a.z) * g.n.z) < Math.abs(d) - 0.01
  })
  for (const e of p.equipments ?? []) {
    if (e.type === 'light_ceiling' || isFloorOut(e)) continue
    const d = (e.x - f.a.x) * f.n.x + (e.z - f.a.z) * f.n.z
    const s0 = (e.x - f.a.x) * f.u.x + (e.z - f.a.z) * f.u.z
    if (Math.abs(d) > 0.3 || s0 < -0.05 || s0 > L + 0.05 || elsewhere(e, d)) continue
    const def = eqDef(e.type)
    const r = fs * 0.6
    const col = def?.color ?? '#000'
    const x = X(s0), y = Y(e.h)
    out.push(e.layer === 'elec'
      ? `<circle cx="${n3(x)}" cy="${n3(y)}" r="${n3(r)}" fill="#fff" stroke="${col}" stroke-width="${n3(fs * 0.1)}"/>`
      : `<rect x="${n3(x - r)}" y="${n3(y - r)}" width="${n3(2 * r)}" height="${n3(2 * r)}" rx="${n3(r * 0.3)}" fill="#fff" stroke="${col}" stroke-width="${n3(fs * 0.1)}"/>`)
    out.push(`<text x="${n3(x)}" y="${n3(y)}" font-size="${n3(fs * 0.5)}" text-anchor="middle" dominant-baseline="central" font-weight="700" fill="${col}">${esc(def?.symbol ?? '?')}</text>`)
    lay.addText([{ x: x - r, z: y - r }, { x: x + r, z: y - r }, { x: x + r, z: y + r }, { x: x - r, z: y + r }])
    eqs.push({ s: s0, h: e.h, x, y, r, col })
  }
  // cotes
  const brk = [0, L, ...ops.flatMap((o) => [o.s0, o.s1]), ...eqs.map((e) => e.s)].map((v) => X(v)).sort((a, b) => a - b)
  const uq = brk.filter((v, k) => k === 0 || v - brk[k - 1] > 0.015)
  let tiers = 0
  if (uq.length > 2) { const c = chainH(uq, 0.2, fs * 1.8, fs, dc, fs * 0.2); out.push(c.svg); tiers = c.tiers }
  const totalOff = uq.length > 2 ? fs * (3.6 + tiers * 0.95) : fs * 1.8
  out.push(dimSvg({ x: 0, z: 0.2 }, { x: L, z: 0.2 }, { x: 0, z: 1 }, totalOff, fs, dc, undefined, fs * 0.2))
  out.push(dimSvg({ x: -0.2, z: 0 }, { x: -0.2, z: Y(H) }, { x: -1, z: 0 }, fs * 1.8, fs, dc, `HSP ${fm(H)}`, fs * 0.2))
  for (const o of ops) {
    const xl = Math.min(X(o.s0), X(o.s1)), xr = Math.max(X(o.s0), X(o.s1))
    const xs = [{ x: xr + fs * 1.1, from: xr }, { x: xl - fs * 1.1, from: xl }, { x: xr - fs * 0.9, from: xr }, { x: xl + fs * 0.9, from: xl }, { x: (xl + xr) / 2, from: xr }].filter((c) => c.x > fs * 0.6 && c.x < L - fs * 0.6)
    if (!xs.length) xs.push({ x: xr + fs * 1.1, from: xr })
    if (o.y0 > 0.05) out.push(dimV(lay, xs, 0, Y(o.y0), fs * 0.85, dc))
    out.push(dimV(lay, xs, Y(o.y0), Y(o.y1), fs * 0.85, dc))
  }
  // hauteur de pose des équipements : une seule fois quand deux voisins sont à la même hauteur
  const eqDone: { x: number; h: number }[] = []
  for (const e of [...eqs].sort((a, b) => a.x - b.x)) {
    if (eqDone.some((d) => Math.abs(d.h - e.h) < 0.005 && Math.abs(d.x - e.x) < fs * 4)) continue
    eqDone.push({ x: e.x, h: e.h })
    out.push(dimV(lay, [1.4, -1.4, 2.6, -2.6].map((k) => ({ x: e.x + e.r * k, from: e.x + e.r * k })), 0, e.y, fs * 0.8, e.col, fm(e.h)))
  }
  for (const m of furnTxt) {
    if (textWidth(m.txt, fs * 0.6) > m.w + fs * 0.2) continue
    // une porte ou une baie dessinée par-dessus le meuble cache son nom
    const seen = (yy: number) => !ops.some((o) => (o.kind === 'opening' || o.kind === 'door') && Math.min(X(o.s0), X(o.s1)) < m.x && Math.max(X(o.s0), X(o.s1)) > m.x && Y(o.y1) < yy && Y(o.y0) > yy)
    const y = [0.5, 0.25, 0.75].map((k) => Y(m.y0 + Math.min(m.h, 0.9) * k)).find((yy) => seen(yy) && !lay.textBlocked(textBox({ x: m.x, z: yy }, HX, m.txt, fs * 0.6)) && !lay.textCrossings(textBox({ x: m.x, z: yy }, HX, m.txt, fs * 0.6)))
    if (y === undefined) continue
    lay.addText(textBox({ x: m.x, z: y }, HX, m.txt, fs * 0.6))
    out.push(`<text x="${n3(m.x)}" y="${n3(y)}" font-size="${n3(fs * 0.6)}" text-anchor="middle" dominant-baseline="central" fill="${pr ? '#333' : '#186A77'}">${esc(m.txt)}</text>`)
  }
  // repère des côtés
  const ends = mirror ? [f.b, f.a] : [f.a, f.b]
  void ends
  const pad = fs * 3
  return { body: out.join(''), box: { x: -0.2 - pad - fs * 2, y: Y(H + 0.2) - pad, w: L + 0.4 + 2 * pad + fs * 3, h: H + 0.4 + 2 * pad + fs * (4 + tiers) } }
}

/** Coupes et façades proposées automatiquement autour du bâti. */
const SEC_OUT = 1.5
const FACADE_OUT = 2.5
/** Emprise des murs le long d'une direction. */
function extent(p: Project, d: P2): [number, number] {
  let lo = Infinity, hi = -Infinity
  for (const pc of wallPieces(p)) for (const q of segQuad(pc, pc.s0, pc.s1)) { const k = q.x * d.x + q.z * d.z; lo = Math.min(lo, k); hi = Math.max(hi, k) }
  return [lo, hi]
}
/**
 * Position, le long de `n`, d'une ligne de direction `d` : au plus près de `c`, sans longer l'épaisseur d'un mur
 * (la coupe montrerait un bloc plein).
 */
function clearOf(p: Project, d: P2, n: P2, c: number): number {
  const [lo, hi] = extent(p, n), [start] = extent(p, d)
  const quads = wallPieces(p).flatMap((pc) => pc.segs.filter((g) => g.kind === 'wall').map((g) => ({ q: segQuad(pc, g.s0, g.s1), t: pc.t })))
  const from = (k: number): P2 => ({ x: n.x * k + d.x * start, z: n.z * k + d.z * start })
  const along = (k: number) => quads.reduce((x, { q, t }) => { const r = clipLine(from(k), d, q); return x + (r ? Math.max(0, r[1] - r[0] - 1.6 * t) : 0) }, 0)
  let best = c, bs = Infinity
  for (let i = 0; i * 0.05 < (hi - lo) * 0.4; i++) for (const k of i ? [c + i * 0.05, c - i * 0.05] : [c]) {
    if (k < lo || k > hi) continue
    const s = Math.max(along(k), along(k - 0.04), along(k + 0.04))
    if (s < bs - 0.01) { bs = s; best = k }
    if (bs < 0.01) return best
  }
  return best
}

/** Remet une coupe ou une façade d'équerre avec les murs, en gardant son sens et, au mieux, sa place. */
export function straightenSection(p: Project, s: Section) {
  const { u, v } = mainAxis(wallFrames(p)), L = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) || 1, w = { x: (s.b.x - s.a.x) / L, z: (s.b.z - s.a.z) / L }
  const d = [u, v, { x: -u.x, z: -u.z }, { x: -v.x, z: -v.z }].reduce((m, q) => (q.x * w.x + q.z * w.z > m.x * w.x + m.z * w.z + 1e-9 ? q : m))
  // vers l'arrière de la vue
  const n = { x: -d.z, z: d.x }, m = { x: (s.a.x + s.b.x) / 2, z: (s.a.z + s.b.z) / 2 }
  const [d0, d1] = extent(p, d), [n0, n1] = extent(p, n)
  if (!isFinite(d0)) return
  const k = s.kind === 'facade' ? n1 + FACADE_OUT : clearOf(p, d, n, Math.max(n0, Math.min(n1, m.x * n.x + m.z * n.z)))
  const c = m.x * d.x + m.z * d.z, whole = s.kind === 'facade' || L > (d1 - d0) * 0.8
  const [e0, e1] = whole ? [d0 - SEC_OUT, d1 + SEC_OUT] : [c - L / 2, c + L / 2]
  const at0 = (e: number): P2 => ({ x: d.x * e + n.x * k, z: d.z * e + n.z * k })
  s.a = at0(e0); s.b = at0(e1)
}

/** Copie parallèle, à 50 cm environ, là où elle ne longe pas l'épaisseur d'un mur. */
export function duplicateSection(p: Project, id: string): Section | null {
  const s = p.sections?.find((x) => x.id === id)
  if (!s) return null
  const c: Section = { ...s, id: crypto.randomUUID(), a: { ...s.a }, b: { ...s.b }, name: s.kind === 'facade' ? `${s.name} (copie)` : sectionName(p) }
  const d = sectionDims(p, s), side = d.pos < d.max / 2 ? 1 : -1
  let to = d.pos + 0.5 * side
  // la position se compte depuis le bord du logement
  if (s.kind !== 'facade') {
    const [lo] = extent(p, d.n), ok = [0.5 * side, -0.5 * side, side, -side].filter((k) => d.pos + k > 0.1 && d.pos + k < d.max - 0.1).map((k) => clearOf(p, d.u, d.n, lo + d.pos + k) - lo)
    to = ok.find((k) => Math.abs(k - d.pos) > 0.25) ?? to
  }
  setSection(p, c, 'pos', to)
  p.sections = [...p.sections!, c]
  return c
}

export function autoSections(p: Project): Section[] {
  // dans l'axe des murs : un logement scanné de travers n'est pas coupé en biais
  const { u, v } = mainAxis(wallFrames(p)), [a0, a1] = extent(p, u), [b0, b1] = extent(p, v)
  if (!isFinite(a0)) return []
  const W = (a: number, b: number): P2 => ({ x: u.x * a + v.x * b, z: u.z * a + v.z * b })
  const m = SEC_OUT, f = FACADE_OUT, cb = clearOf(p, u, v, (b0 + b1) / 2), ca = clearOf(p, v, u, (a0 + a1) / 2)
  const id = () => crypto.randomUUID()
  return [
    { id: id(), name: 'A', a: W(a1 + m, cb), b: W(a0 - m, cb) },
    { id: id(), name: 'B', a: W(ca, b0 - m), b: W(ca, b1 + m) },
    { id: id(), name: 'Façade sud', kind: 'facade', a: W(a0 - m, b1 + f), b: W(a1 + m, b1 + f) },
    { id: id(), name: 'Façade nord', kind: 'facade', a: W(a1 + m, b0 - f), b: W(a0 - m, b0 - f) },
    { id: id(), name: 'Façade est', kind: 'facade', a: W(a1 + f, b1 + m), b: W(a1 + f, b0 - m) },
    { id: id(), name: 'Façade ouest', kind: 'facade', a: W(a0 - f, b0 - m), b: W(a0 - f, b1 + m) },
  ]
}

export function planBox(p: Project, fs: number, dims = true): Box {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
  const add = (q: P2) => { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z) }
  const pieces = wallPieces(p)
  for (const pc of pieces) segQuad(pc, pc.s0, pc.s1).forEach(add)
  for (const f of p.furniture ?? []) furnCorners(f).forEach(add)
  if (!isFinite(minX)) return { x: -5, y: -5, w: 10, h: 10 }
  // les cotes d'un logement tourné débordent davantage : on mesure ce qui est réellement dessiné
  if (dims) planDims(p, pieces, wallFrames(p), roomLabels(p, pieces, fs), { fs }, '').lay.points().forEach(add)
  const m = fs * (dims ? 1.2 : 3)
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
  if (opts.elec) out.push({ title: 'Plan électricité', kind: 'plan', legend: techLegendHtml(p, 'elec'), build: (fs) => ({ body: planSvg(p, { fs, print: true, furniture: false, dims: false, sections: false, tech: 'elec' }), box: planBox(p, fs, false) }) })
  if (opts.plumb) out.push({ title: 'Plan plomberie', kind: 'plan', legend: techLegendHtml(p, 'plumb'), build: (fs) => ({ body: planSvg(p, { fs, print: true, furniture: false, dims: false, sections: false, tech: 'plumb' }), box: planBox(p, fs, false) }) })
  for (const s of p.sections ?? []) {
    const isF = s.kind === 'facade'
    if ((isF && opts.facades) || (!isF && opts.sections)) out.push({ title: isF ? s.name : `Coupe ${s.name}-${s.name}`, kind: 'section', build: (fs) => sectionSvg(p, s, fs, true) })
  }
  if (opts.elevations) for (const f of wallFrames(p)) out.push({ title: `Élévation : ${elevationTitle(p, f)}`, kind: 'section', build: (fs) => wallElevationSvg(p, f.w.id, fs, true) })
  return out
}
