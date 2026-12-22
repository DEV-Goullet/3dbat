import type { Project, LayerKind, Equipment, Network, Room, Furniture } from './types'
import { eqDef, netDef, connectNetwork, NET_SOURCES } from './types'
import { ceilingOver, DEF_OUTS, FLOOR_OUT_H, growManifold, isManifold, placeEquipment, plumbGlyph, WALL_OUT_H } from './plumbing'
import { bounds, snapToWall, dist, makeSurface, type P2 } from './geometry'
import { planSvg, planBox, sectionMarkSvg, dimSvg, fm } from './drawing'
import { newFurniture, snapFurniture } from './furniture'
import { applyBox, boxOf, dragFace, furnAxes, moveFurn, spinFurn, type FurnBox } from './furnedit'
import { adoptObject } from './objects'
import { addNiche, addOpening, removeElement } from './edit'
import { carried, carriedText, dragWall, resetWall, wallDims, wallMode, wallTarget, type WallHandle, type WallTarget } from './walls'
import { addWall, partDepth, snapPart, snapWallPoint } from './build'
import { addPoint, dragPoint, dragSegment, grab, legs, nearestSeg, removePoint, resetRoute, settle, type Grab } from './route'
import { nearestWall, wallFrames, wallPieces, floorLevel, SEL_COLOR, settingsOf, selColorOf } from './arch'

export type Tool =
  | { kind: 'select' }
  | { kind: 'equipment'; type: string; layer: LayerKind }
  | { kind: 'network'; type: string; layer: LayerKind }
  | { kind: 'furniture'; type: string }
  | { kind: 'section' }
  | { kind: 'room' }
  | { kind: 'wall' }
  | { kind: 'opening'; cat: 'door' | 'window' | 'opening'; posts?: number }
  | { kind: 'measure' }
  | { kind: 'niche' }
  | { kind: 'photo'; id: string }

/** Poignées du meuble sur le plan : côtés gauche et droit, dos, devant, rotation. */
type FurnKnob = 's0' | 's1' | 't0' | 't1' | 'r'

const NS = 'http://www.w3.org/2000/svg'
const el = (tag: string, attrs: Record<string, string | number> = {}, parent?: Element) => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  parent?.appendChild(e)
  return e
}

export class PlanEditor {
  svg: SVGSVGElement
  tool: Tool = { kind: 'select' }
  activeLayer: LayerKind | 'archi' = 'archi'
  selected: string | null = null
  showFurniture = true
  onNotice: (msg: string) => void = () => {}
  showLayer: Record<LayerKind, boolean> = { elec: false, plumb: false }
  onNichePlaced: (id: string) => void = () => {}
  private vb = { x: 0, y: 0, w: 10, h: 10 }
  private draft: Network | null = null
  private poly: P2[] | null = null
  private secA: P2 | null = null
  /** mur qu'on dessine : point de départ */
  private wallA: P2 | null = null
  private wallCur: { q: P2; on: boolean } | null = null
  /** partie du mur choisi, entre deux limites */
  part: { s0: number; s1: number } | null = null
  private pull: 0 | 1 | null = null
  /** sommet choisi du tracé choisi */
  vertex: number | null = null
  private route: { g: Grab; k: 'v' | 'm'; i: number; from: P2; at: P2; tap: boolean; text: string; moved: boolean } | null = null
  /** dernier point touché sur le plan */
  lastAt: P2 | null = null
  onPart: (v: { s0: number; s1: number } | null, live: boolean) => void = () => {}
  onWallDelete: (id: string) => void = () => {}
  private measure: { a: P2; b: P2 | null } | null = null
  private cursor: P2 | null = null
  private drag: { id: string; dx: number; dz: number; kind: 'eq' | 'furn' | 'photo'; box?: FurnBox } | null = null
  private dragMoved = false
  /** côté du meuble qu'on tire, ou sa rotation */
  private size: { h: FurnKnob; from: P2; box: FurnBox; text: string; stop: boolean; moved: boolean } | null = null
  /** mur en cours de déplacement, d'allongement ou de rotation */
  private wall: { t: WallTarget; h: WallHandle; from: P2; text: string; stop: boolean; moved: boolean } | null = null
  private pan: { sx: number; sy: number; vx: number; vy: number } | null = null
  private touches = new Map<number, { x: number; y: number }>()
  private pinch: { d: number; wx: number; wz: number; w: number } | null = null
  private lastPolyAt = 0
  onSelect: (id: string | null) => void = () => {}
  /** Pendant le glisser d'un élément, avant l'enregistrement. */
  onDrag: () => void = () => {}
  onToolDone: () => void = () => {}
  onPhotoOpen: (id: string) => void = () => {}
  onPhotoPlaced: (id: string) => void = () => {}

  constructor(private host: HTMLElement, private project: () => Project | null, private changed: () => void) {
    this.svg = el('svg', { class: 'plan' }) as SVGSVGElement
    host.appendChild(this.svg)
    this.svg.addEventListener('pointerdown', (e) => this.down(e))
    this.svg.addEventListener('pointermove', (e) => this.move(e))
    this.svg.addEventListener('pointerup', (e) => this.up(e))
    this.svg.addEventListener('pointercancel', (e) => this.up(e))
    this.svg.addEventListener('dblclick', () => this.finishDraft())
    this.svg.addEventListener('wheel', (e) => this.wheel(e), { passive: false })
    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (!this.host.offsetParent) return
      if (e.key === 'Escape' && this.wall) { this.dropWall(); return }
      if (e.key === 'Escape' && this.size) { this.dropSize(); return }
      if (e.key === 'Escape' && this.route) { this.dropRoute(); return }
      if (e.key === 'Escape' && this.vertex !== null) { this.vertex = null; this.onSelect(this.selected); this.render(); return }
      if (e.key === 'Escape' && this.part) { this.onPart(null, false); return }
      if (e.key === 'Escape') {
        const busy = this.wallA || this.draft || this.poly || this.secA || this.measure
        this.draft = null; this.poly = null; this.secA = null; this.measure = null; this.wallA = null
        if (busy) this.render(); else this.select(null)
      }
      if (e.key === 'Enter') this.finishDraft()
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected) { e.preventDefault(); if (this.vertex !== null && this.selectedNet()) this.cutVertex(); else this.deleteSelected() }
      if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey) this.rotateSelected(e.shiftKey ? 15 : 90)
      if ((e.key === 'd' || e.key === 'D') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.duplicateSelected() }
    })
    new ResizeObserver(() => this.render()).observe(host)
  }

  fit() {
    const p = this.project()
    if (!p) return
    const cw = Math.max(1, this.host.clientWidth), ch = Math.max(1, this.host.clientHeight)
    // la barre d'outils flotte sur le haut du plan : on cadre en dessous
    const bar = this.host.parentElement?.querySelector('.plan-ctrl')?.getBoundingClientRect()
    const top = bar?.height ? Math.min(ch * 0.3, Math.max(0, bar.bottom - this.host.getBoundingClientRect().top)) : 0
    const free = ch * 0.95 - top // l'échelle graphique occupe le bas
    const r = cw / free
    let b = p.rooms.length ? bounds(p) : { minX: -1, minZ: -1, maxX: 10, maxZ: 7 }
    let W = Math.max(b.maxX - b.minX + 4, (b.maxZ - b.minZ + 4) * r)
    // la taille des cotes dépend du zoom, et le zoom des cotes : deux passes suffisent
    if (p.rooms.length) for (let i = 0; i < 3; i++) {
      const q = planBox(p, this.textSize(W))
      b = { minX: q.x, minZ: q.y, maxX: q.x + q.w, maxZ: q.y + q.h }
      W = Math.max(q.w, q.h * r)
    }
    const k = W / cw // mètres par pixel
    this.vb = { x: (b.minX + b.maxX - W) / 2, y: (b.minZ + b.maxZ - free * k) / 2 - top * k, w: W, h: ch * k }
    this.render()
  }

  /** Taille de texte relative au zoom, avec un minimum lisible sur téléphone. */
  private textSize(w: number) { return Math.max(w / 75, (w / Math.max(1, this.host.clientWidth)) * 9.5) }

  setTool(t: Tool) {
    this.tool = t
    this.draft = null
    this.poly = null
    this.secA = null
    this.wallA = null
    this.wallCur = null
    if (t.kind === 'equipment' || t.kind === 'network') this.activeLayer = t.layer
    if (t.kind !== 'measure') this.measure = null
    this.render()
  }

  get drafting() { return !!this.draft || !!this.poly || !!this.wallA }

  private world(e: MouseEvent): P2 {
    const pt = this.svg.createSVGPoint()
    pt.x = e.clientX; pt.y = e.clientY
    const w = pt.matrixTransform(this.svg.getScreenCTM()!.inverse())
    return { x: w.x, z: w.y }
  }

  private nearestEquipment(p: Project, pt: P2, layer: LayerKind, r = 0.3): Equipment | null {
    let best: Equipment | null = null, d = r
    for (const e of p.equipments ?? []) {
      if (e.layer !== layer) continue
      const dd = dist(e, pt)
      if (dd < d) { d = dd; best = e }
    }
    return best
  }

  /** Aimantation pour le dessin : coins existants, grille de 5 cm, angles droits. */
  private snapDraw(p: Project, w: P2, prev?: P2): P2 {
    for (const f of wallFrames(p)) for (const q of [f.a, f.b]) if (dist(q, w) < Math.max(0.12, this.vb.w / 120)) return { ...q }
    if (this.poly && this.poly.length > 2 && dist(this.poly[0], w) < Math.max(0.15, this.vb.w / 100)) return { ...this.poly[0] }
    let q = { x: Math.round(w.x / 0.05) * 0.05, z: Math.round(w.z / 0.05) * 0.05 }
    if (prev) {
      const dx = q.x - prev.x, dz = q.z - prev.z
      const ang = Math.abs(Math.atan2(dz, dx) * 180 / Math.PI) % 90
      if (ang < 7 || ang > 83) q = Math.abs(dx) > Math.abs(dz) ? { x: q.x, z: prev.z } : { x: prev.x, z: q.z }
    }
    return q
  }

  private pinchState() {
    const [a, b] = [...this.touches.values()]
    const r = this.svg.getBoundingClientRect()
    const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top
    return { d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), mx, my, r }
  }

  private down(e: PointerEvent) {
    const p = this.project()
    if (!p) return
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (this.touches.size >= 2) {
        // Deux doigts : zoom et déplacement, on annule ce que le premier doigt venait de commencer
        if (this.poly && Date.now() - this.lastPolyAt < 400) { this.poly.pop(); if (!this.poly.length) this.poly = null }
        if (this.drag && !this.dragMoved) this.drag = null
        if (this.size) this.dropSize()
        if (this.wallA && Date.now() - this.lastPolyAt < 400) this.wallA = null
        this.dropWall()
        this.dropRoute()
        this.pull = null
        this.pan = null
        const st = this.pinchState()
        this.pinch = { d: st.d, wx: this.vb.x + (st.mx / st.r.width) * this.vb.w, wz: this.vb.y + (st.my / st.r.height) * this.vb.h, w: this.vb.w }
        try { this.svg.setPointerCapture(e.pointerId) } catch { /* rien */ }
        return
      }
    }
    const w = this.world(e)
    const t = this.tool
    if (t.kind === 'equipment') {
      const def = eqDef(t.type)!
      const snap = t.type === 'light_ceiling' ? null : snapToWall(p, w)
      const q = snap ?? w
      const eq: Equipment = { id: crypto.randomUUID(), layer: t.layer, type: t.type, x: q.x, z: q.z, h: def.h }
      // près d'un mur, l'évacuation le traverse ; ailleurs, elle part dans le sol
      if (t.type === 'drain_out') { eq.mount = snap ? 'wall' : 'floor'; eq.h = snap ? WALL_OUT_H : FLOOR_OUT_H }
      if (isManifold(eq)) eq.outs = DEF_OUTS
      if (t.type === 'light_ceiling') eq.h = ceilingOver(p, q)
      placeEquipment(p, eq, q)
      p.equipments = [...(p.equipments ?? []), eq]
      this.select(eq.id)
      this.changed()
      return
    }
    if (t.kind === 'network') {
      const near = this.nearestEquipment(p, w, t.layer)
      const q = near ? { x: near.x, z: near.z, eq: near.id } : { ...(snapToWall(p, w, 0.15) ?? w) }
      if (!this.draft) {
        const def = netDef(t.type)!
        const n = (p.networks ?? []).filter((x) => x.type === t.type).length + 1
        this.draft = { id: crypto.randomUUID(), layer: t.layer, type: t.type, name: `${def.label} ${n}`, points: [] }
      }
      this.draft.points.push(q)
      this.render()
      return
    }
    if (t.kind === 'photo') {
      p.photos = [...(p.photos ?? []), { id: t.id, x: w.x, z: w.z, at: new Date().toISOString() }]
      this.setTool({ kind: 'select' })
      this.onToolDone()
      this.select(t.id)
      this.changed()
      this.onPhotoPlaced(t.id)
      return
    }
    if (t.kind === 'furniture') {
      const f = newFurniture(t.type, w.x, w.z)
      adoptObject(p, t.type)
      if (!e.shiftKey) snapFurniture(p, f)
      p.furniture = [...(p.furniture ?? []), f]
      this.setTool({ kind: 'select' })
      this.onToolDone()
      this.select(f.id)
      this.changed()
      return
    }
    if (t.kind === 'section') {
      const q = this.snapDraw(p, w, this.secA ?? undefined)
      if (!this.secA) { this.secA = q; this.render(); return }
      if (dist(q, this.secA) < 0.3) return
      const used = new Set((p.sections ?? []).map((s) => s.name))
      const name = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((c) => !used.has(c)) ?? 'Z'
      const s = { id: crypto.randomUUID(), name, a: this.secA, b: q }
      p.sections = [...(p.sections ?? []), s]
      this.secA = null
      this.setTool({ kind: 'select' })
      this.onToolDone()
      this.select(s.id)
      this.changed()
      return
    }
    if (t.kind === 'measure') {
      if (!this.measure || this.measure.b) { this.measure = { a: this.snapDraw(p, w), b: null }; this.render(); return }
      this.measure.b = this.snapDraw(p, w)
      this.render()
      return
    }
    if (t.kind === 'room') {
      const q = this.snapDraw(p, w, this.poly?.[this.poly.length - 1])
      if (!this.poly) this.poly = []
      if (this.poly.length > 2 && dist(q, this.poly[0]) < 0.02) { this.finishDraft(); return }
      this.poly.push(q)
      this.lastPolyAt = Date.now()
      this.render()
      return
    }
    if (t.kind === 'wall') {
      const { q, on } = snapWallPoint(p, w, this.wallA, this.snapTol()), a = this.wallA
      if (!a) { this.wallA = q; this.wallCur = { q, on }; this.lastPolyAt = Date.now(); this.render(); return }
      // retoucher le dernier point termine
      if (dist(a, q) < 0.1) { this.endWall(null); return }
      const ids = addWall(p, a, q)
      if (!ids.length) { this.onNotice(p.rooms.length ? 'Mur trop court.' : "Dessinez d'abord une pièce."); return }
      // posé contre un autre mur, il est terminé ; sinon on continue depuis son bout
      if (on) { this.endWall(ids[0]); this.changed(); return }
      this.wallA = q
      this.wallCur = null
      this.changed()
      return
    }
    if (t.kind === 'opening') {
      const nw = nearestWall(p, w, 0.8)
      if (!nw) return
      const id = addOpening(p, nw.f.w.id, nw.s, t.cat, t.posts)
      if (!id) { this.onNotice('Pas assez de place sur ce mur.'); return }
      this.setTool({ kind: 'select' })
      this.onToolDone()
      this.select(id)
      this.changed()
      return
    }
    if (t.kind === 'niche') {
      const nw = nearestWall(p, w, 0.8)
      if (!nw) return
      const id = addNiche(p, nw.f.w.id, nw.s)
      if (!id) { this.onNotice('Pas assez de place sur ce mur.'); return }
      this.setTool({ kind: 'select' })
      this.onToolDone()
      this.select(id)
      this.changed()
      this.onNichePlaced(id)
      return
    }
    // limites de la partie choisie
    const ph = (e.target as Element).closest('[data-ph]')?.getAttribute('data-ph')
    if (ph && this.part) { this.pull = ph === '1' ? 1 : 0; this.svg.setPointerCapture(e.pointerId); return }
    this.lastAt = w
    if (this.grabRoute(p, e, w)) return
    // poignées du mur choisi
    const wh = (e.target as Element).closest('[data-wh]')?.getAttribute('data-wh') as WallHandle | undefined
    const wt = wh && this.selected ? wallTarget(p, this.selected, wallMode.alone) : null
    if (wh && wt) {
      this.wall = { t: wt, h: wh, from: w, text: '', stop: false, moved: false }
      this.svg.setPointerCapture(e.pointerId)
      return
    }
    // poignées du meuble choisi
    const fh = (e.target as Element).closest('[data-fh]')?.getAttribute('data-fh') as FurnKnob | undefined, fs = fh && this.selectedFurniture()
    if (fh && fs) {
      this.size = { h: fh, from: w, box: boxOf(fs), text: '', stop: false, moved: false }
      this.svg.setPointerCapture(e.pointerId)
      return
    }
    // sélection / déplacement
    const target = (e.target as Element).closest('[data-id]')
    if (target) {
      const id = this.wallUnder(p, target, w, e.pointerType === 'mouse') ?? target.getAttribute('data-id')!
      const eq = p.equipments?.find((x) => x.id === id)
      const fu = p.furniture?.find((x) => x.id === id)
      const ph = p.photos?.find((x) => x.id === id)
      this.select(id)
      if (eq || fu || ph) {
        const o = (eq ?? fu ?? ph)!
        this.drag = { id, dx: o.x - w.x, dz: o.z - w.z, kind: eq ? 'eq' : fu ? 'furn' : 'photo', box: fu && boxOf(fu) }
        this.dragMoved = false
        this.svg.setPointerCapture(e.pointerId)
        return
      }
      if (!target.classList.contains('room') || id !== target.getAttribute('data-id')) return
    } else this.select(null)
    this.pan = { sx: e.clientX, sy: e.clientY, vx: this.vb.x, vy: this.vb.y }
    this.svg.setPointerCapture(e.pointerId)
  }

  /** Mur visé quand un trait de coupe, un meuble ou un sol passe dessus ou juste à côté. */
  private wallUnder(p: Project, target: Element, q: P2, mouse: boolean): string | null {
    const cut = target.classList.contains('secmark')
    if (this.activeLayer !== 'archi' || (target.classList.contains('furn') && target.getAttribute('data-id') === this.selected) || (!cut && !target.matches('.furn, .room'))) return null
    const tol = (mouse ? 0 : cut ? 9 : 4) * (this.vb.w / Math.max(1, this.svg.clientWidth))
    let best: string | null = null, bd = tol
    for (const k of wallPieces(p)) {
      const s = (q.x - k.a.x) * k.u.x + (q.z - k.a.z) * k.u.z, n = (q.x - k.a.x) * k.n.x + (q.z - k.a.z) * k.n.z
      const d = Math.max(k.s0 - s, s - k.s1, k.off0 - n, n - k.off1, 0)
      if (d <= bd) { bd = d; best = k.wallId }
    }
    return best
  }

  private move(e: PointerEvent) {
    const p = this.project()
    if (!p) return
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this.pinch) {
      if (this.touches.size < 2) return
      const st = this.pinchState()
      this.vb.w = Math.min(400, Math.max(0.5, this.pinch.w * (this.pinch.d / st.d)))
      this.vb.h = this.vb.w * (st.r.height / st.r.width)
      this.vb.x = this.pinch.wx - (st.mx / st.r.width) * this.vb.w
      this.vb.y = this.pinch.wz - (st.my / st.r.height) * this.vb.h
      this.render()
      return
    }
    if (this.pan) {
      const k = this.vb.w / this.svg.clientWidth
      this.vb.x = this.pan.vx - (e.clientX - this.pan.sx) * k
      this.vb.y = this.pan.vy - (e.clientY - this.pan.sy) * k
      this.applyViewBox()
      return
    }
    const w = this.world(e)
    if (this.pull !== null && this.part && this.selected) {
      const f = wallFrames(p).find((x) => x.w.id === this.selected)
      if (!f) return
      const s = snapPart(p, this.selected, (w.x - f.a.x) * f.u.x + (w.z - f.a.z) * f.u.z, Math.min(0.12, 10 * (this.vb.w / Math.max(1, this.svg.clientWidth))))
      this.part = this.pull ? { ...this.part, s1: Math.max(this.part.s0 + 0.05, s) } : { ...this.part, s0: Math.min(this.part.s1 - 0.05, s) }
      this.onPart(this.part, true)
      this.render()
      return
    }
    if (this.tool.kind === 'wall') { this.wallCur = snapWallPoint(p, w, this.wallA, this.snapTol()); this.render(); return }
    if (this.wall) { this.moveWall(p, w); return }
    if (this.size) { this.sizeFurn(p, w, e.shiftKey); return }
    if (this.route) { this.moveRoute(p, w, e); return }
    if (this.drag) {
      this.dragMoved = true
      const raw = { x: w.x + this.drag.dx, z: w.z + this.drag.dz }
      if (this.drag.kind === 'eq') {
        const eq = p.equipments!.find((x) => x.id === this.drag!.id)!
        placeEquipment(p, eq, eq.type === 'light_ceiling' || eq.type === 'drain_out' ? raw : (snapToWall(p, raw) ?? raw))
      } else if (this.drag.kind === 'photo') {
        const ph = p.photos!.find((x) => x.id === this.drag!.id)!
        ph.x = raw.x; ph.z = raw.z
      } else {
        const f = p.furniture!.find((x) => x.id === this.drag!.id)!
        const b = this.drag.box!
        applyBox(f, moveFurn(p, f, b, raw.x - b.x, raw.z - b.z, Math.min(0.06, 9 * this.px()), e.shiftKey, 'open').box)
      }
      this.render()
      this.onDrag()
      return
    }
    if (this.draft || this.poly || this.secA || (this.measure && !this.measure.b)) {
      this.cursor = this.poly ? this.snapDraw(p, w, this.poly[this.poly.length - 1]) : this.secA ? this.snapDraw(p, w, this.secA) : this.measure ? this.snapDraw(p, w) : w
      this.render()
    }
  }

  private up(e: PointerEvent) {
    const p = this.project()
    this.touches.delete(e.pointerId)
    if (this.pinch) {
      if (this.touches.size < 2) this.pinch = null
      this.drag = null; this.pan = null
      return
    }
    if (this.pull !== null) { this.pull = null; this.onPart(this.part, false); return }
    if (this.wall) {
      const { moved } = this.wall
      this.wall = null
      if (moved) { this.changed(); this.onSelect(this.selected) }
      return
    }
    if (this.size) {
      const { moved } = this.size
      this.size = null
      if (moved) { this.changed(); this.onSelect(this.selected) }
      return
    }
    if (this.route) { this.dropPoint(p); return }
    if (this.drag && this.dragMoved) this.changed()
    else if (this.drag?.kind === 'photo') this.onPhotoOpen(this.drag.id)
    this.drag = null
    this.pan = null
  }

  /** Distance d'accrochage du dessin, en mètres : quelques pixels à l'écran. */
  private snapTol() { return Math.max(0.06, Math.min(0.3, 14 * (this.vb.w / Math.max(1, this.svg.clientWidth)))) }
  private endWall(id: string | null) {
    this.setTool({ kind: 'select' })
    this.onToolDone()
    this.select(id)
  }

  // ---- tracé choisi : tirer un sommet ou un tronçon ----

  private selectedNet() { return this.tool.kind === 'select' ? this.project()?.networks?.find((n) => n.id === this.selected && this.showLayer[n.layer]) : undefined }
  /** Poignée ou trait du tracé choisi sous le doigt. */
  private grabRoute(p: Project, e: PointerEvent, w: P2): boolean {
    const n = this.selectedNet(), el = e.target as Element, h = el.closest('[data-nh]')?.getAttribute('data-nh')
    if (!n) return false
    const s = h ? null : el.closest('[data-id]')?.getAttribute('data-id') === n.id ? nearestSeg(n, w) : null
    if (!h && !s) return false
    this.route = { g: grab(p, n), k: h?.[0] === 'v' ? 'v' : 'm', i: h ? +h.slice(1) : s!.i, from: w, at: w, tap: !!h, text: '', moved: false }
    this.svg.setPointerCapture(e.pointerId)
    return true
  }
  private moveRoute(p: Project, w: P2, e: PointerEvent) {
    const r = this.route!, k = this.vb.w / Math.max(1, this.svg.clientWidth), by = { x: w.x - r.from.x, z: w.z - r.from.z }
    if (!r.moved && Math.hypot(by.x, by.z) < (e.pointerType === 'mouse' ? 3 : 6) * k) return
    r.moved = true
    r.at = w
    const tol = e.shiftKey ? 0 : Math.max(0.05, Math.min(0.25, 10 * k))
    if (r.k === 'v') {
      const o = r.g.pts[r.i], l = dragPoint(p, r.g, r.i, { x: o.x + by.x, z: o.z + by.z }, tol)
      this.vertex = r.i
      r.text = [l, legs(r.g.n, r.i)].filter(Boolean).join(' · ')
    } else { this.vertex = null; r.text = dragSegment(p, r.g, r.i, by, tol) ?? '' }
    this.render()
    this.onDrag()
  }
  /** Fin du geste ; sans mouvement, un sommet est choisi et un tronçon reçoit un point. */
  private dropPoint(p: Project | null) {
    const r = this.route
    this.route = null
    if (!r || !p) return
    const n = r.g.n
    if (r.moved) {
      const o = settle(p, n, r.k === 'v' ? r.i : -1)
      this.vertex = o.sel < 0 ? null : o.sel
      if (o.outs) this.onNotice(`Tous les départs étaient pris : la nourrice en a maintenant ${o.outs}.`)
    } else if (r.k === 'v') { this.vertex = this.vertex === r.i ? null : r.i; this.onSelect(this.selected); this.render(); return }
    else if (r.tap) this.vertex = addPoint(n, r.i)
    else return
    this.changed()
    this.onSelect(this.selected)
  }
  private dropRoute() {
    const r = this.route
    this.route = null
    if (!r?.moved) return
    resetRoute(r.g)
    this.render()
    this.onDrag()
  }
  /** Retire le sommet choisi du tracé. */
  cutVertex() {
    const p = this.project(), n = this.selectedNet()
    if (!p || !n || this.vertex === null) return
    if (!removePoint(p, n, this.vertex)) { this.onNotice('Un tracé garde au moins deux points.'); return }
    this.vertex = null
    this.changed()
    this.onSelect(this.selected)
  }
  private drawRouteHandles() {
    const n = this.selectedNet()
    if (!n) return
    const px = this.vb.w / Math.max(1, this.host.clientWidth), touch = matchMedia('(pointer: coarse)').matches, col = netDef(n.type)?.color ?? '#1D8494', sel = selColorOf(n.layer)
    const g = el('g', { class: 'route-handles' }, this.svg), P = n.points, live = this.route?.moved ? this.route : null
    if (!live) for (let i = 0; i + 1 < P.length; i++) {
      const L = dist(P[i], P[i + 1])
      if (L < (touch ? 74 : 54) * px) continue
      const k = el('g', { 'data-nh': `m${i}`, transform: `translate(${(P[i].x + P[i + 1].x) / 2} ${(P[i].z + P[i + 1].z) / 2})`, class: 'nh' }, g)
      el('title', {}, k).textContent = 'Tirer pour décaler, toucher pour ajouter un point'
      el('circle', { r: (touch ? 20 : 13) * px, fill: 'transparent' }, k)
      el('circle', { r: 7.5 * px, fill: '#fff', stroke: col, 'stroke-width': 1.6 * px }, k)
      el('path', { d: `M${-3.4 * px} 0H${3.4 * px}M0 ${-3.4 * px}V${3.4 * px}`, stroke: col, 'stroke-width': 1.7 * px, 'stroke-linecap': 'round' }, k)
    }
    P.forEach((q, i) => {
      const on = this.vertex === i, k = el('g', { 'data-nh': `v${i}`, transform: `translate(${q.x} ${q.z})`, class: 'nh nv' }, g)
      el('title', {}, k).textContent = 'Déplacer ce point'
      el('circle', { r: (touch ? 20 : 13) * px, fill: 'transparent' }, k)
      if (on) el('circle', { r: 13 * px, fill: sel, 'fill-opacity': 0.4 }, k)
      // un point raccordé à un équipement est plein
      el('circle', { r: 7 * px, fill: q.eq ? col : '#fff', stroke: q.eq ? '#fff' : col, 'stroke-width': 2.6 * px }, k)
    })
    if (!live?.text) return
    const s = 13 * px, wd = live.text.length * s * 0.54 + s * 1.4, o = live.k === 'v' ? P[live.i] : null
    const c = o ?? live.at, y = c.z - 46 * px, x = Math.max(this.vb.x + wd / 2 + 6 * px, Math.min(this.vb.x + this.vb.w - wd / 2 - 6 * px, c.x))
    el('rect', { x: x - wd / 2, y: y - s, width: wd, height: s * 2, rx: s * 0.6, fill: '#0B2A30' }, g)
    el('text', { x, y, 'font-size': s, 'font-weight': 600, fill: '#fff', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, g).textContent = live.text
  }

  /** Abandonne le geste en cours sur un mur. */
  private dropWall() {
    const p = this.project(), g = this.wall
    this.wall = null
    if (!p || !g?.moved) return
    resetWall(p, g.t)
    this.render()
    this.onDrag()
  }
  private moveWall(p: Project, w: P2) {
    const g = this.wall!, { a, b, u, n } = g.t.f, k = this.vb.w / Math.max(1, this.svg.clientWidth)
    const m = { x: w.x - g.from.x, z: w.z - g.from.z }
    if (!g.moved && Math.hypot(m.x, m.z) < 3 * k) return
    g.moved = true
    let v: number
    if (g.h === 'm') v = m.x * n.x + m.z * n.z
    else if (g.h[0] === 'e') v = (m.x * u.x + m.z * u.z) * (g.h === 'e1' ? 1 : -1)
    else {
      const c = g.h === 'r0' ? b : a, o = { x: g.from.x - c.x, z: g.from.z - c.z }, q = { x: w.x - c.x, z: w.z - c.z }
      v = Math.max(-1.2, Math.min(1.2, Math.atan2(o.x * q.z - o.z * q.x, o.x * q.x + o.z * q.z)))
    }
    const r = dragWall(p, g.t, g.h, v, Math.min(0.08, 9 * k)), t = wallTarget(p, g.t.id), D = t && wallDims(t)
    const deg = (x: number) => (Math.round(x * 10) / 10).toLocaleString('fr-FR')
    const main = g.h === 'm' ? `${Math.round(Math.abs(r.pose.d) * 100)} cm` : !D ? '' : g.h[0] === 'e' ? `${fm(D.w!)} m` : D.a === null ? '' : `${deg(D.a)}° de travers`
    g.text = [main, r.limit ?? r.label ?? carriedText(p, g.t)].filter(Boolean).join(' · ')
    g.stop = !!r.limit
    this.render()
    this.onDrag()
  }

  /** Poignées du mur choisi : la croix le déplace, les flèches rondes le font pivoter, les carrés l'allongent. */
  private drawWallHandles(p: Project) {
    if (this.tool.kind !== 'select' || this.activeLayer !== 'archi') return
    const f = wallFrames(p).find((x) => x.w.id === this.selected)
    if (!f) return
    if (this.part) { this.drawPart(p, f); return }
    const px = this.vb.w / Math.max(1, this.host.clientWidth), touch = matchMedia('(pointer: coarse)').matches
    const R = 11 * px, hit = (touch ? 22 : 15) * px, gap = 26 * px
    const g = el('g', { class: 'wall-handles' }, this.svg)
    const at = (s: number) => ({ x: f.a.x + f.u.x * s, z: f.a.z + f.u.z * s })
    const deg = (Math.atan2(f.u.z, f.u.x) * 180) / Math.PI
    // pendant le geste : les autres murs qui bougent, en orange
    if (this.wall?.moved) for (const k of carried(p, this.wall.t)) el('path', { d: `M ${k.a.x} ${k.a.z} L ${k.b.x} ${k.b.z}`, stroke: '#E0862C', 'stroke-width': 6 * px, 'stroke-linecap': 'round', 'pointer-events': 'none' }, g)
    const knob = (h: WallHandle, q: P2, label: string, draw: (k: Element) => void) => {
      const k = el('g', { 'data-wh': h, transform: `translate(${q.x} ${q.z})`, class: `wh wh-${h[0]}` }, g)
      el('title', {}, k).textContent = label
      el('circle', { r: hit, fill: 'transparent' }, k)
      draw(k)
    }
    const line = { fill: 'none', 'stroke-width': 1.9 * px, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
    const pth = (k: Element, d: [string, ...number[]][], stroke: string) => el('path', { ...line, stroke, d: d.map(([c, ...n]) => c + n.map((v) => v * px).join(' ')).join('') }, k)
    if (f.L > 60 * px) for (const e of [0, 1] as const) knob(e ? 'r1' : 'r0', at(e ? f.L : 0), 'Faire pivoter', (k) => {
      el('circle', { r: R, fill: '#fff', stroke: SEL_COLOR, 'stroke-width': 2 * px }, k)
      const s = 4.6 * px
      el('path', { ...line, stroke: '#7A3B14', d: `M ${s * 0.87} ${-s * 0.5} A ${s} ${s} 0 1 0 ${s} ${s * 0.25}` }, k)
      pth(k, [['M', 5, -6], ['L', 4.4, -2], ['L', 0.6, -2.8]], '#7A3B14')
    })
    for (const e of [0, 1] as const) knob(e ? 'e1' : 'e0', at(e ? f.L + gap : -gap), 'Allonger ou raccourcir', (k) => {
      const r = el('g', { transform: `rotate(${deg})` }, k)
      el('rect', { x: -R * 0.8, y: -R * 0.8, width: R * 1.6, height: R * 1.6, rx: R * 0.35, fill: '#fff', stroke: '#1D8494', 'stroke-width': 2 * px }, r)
      pth(r, [['M', -4.5, 0], ['L', 4.5, 0], ['M', -2, -2.6], ['L', -4.6, 0], ['L', -2, 2.6], ['M', 2, -2.6], ['L', 4.6, 0], ['L', 2, 2.6]], '#1D8494')
    })
    knob('m', at(f.L / 2), 'Déplacer le mur', (k) => {
      el('circle', { r: R * 1.2, fill: '#B4622B', stroke: '#fff', 'stroke-width': 2 * px }, k)
      const r = el('g', { transform: `rotate(${deg + 90})` }, k)
      pth(r, [['M', -6, 0], ['L', 6, 0], ['M', -3, -3], ['L', -6.2, 0], ['L', -3, 3], ['M', 3, -3], ['L', 6.2, 0], ['L', 3, 3]], '#fff')
    })
    const wd = this.wall
    if (wd?.text) {
      const q = wd.h === 'm' ? at(f.L / 2) : at(wd.h[1] === '0' ? 0 : f.L), s = 13 * px, wdt = wd.text.length * s * 0.56 + s * 1.4
      const x = Math.max(this.vb.x + wdt / 2 + s, Math.min(this.vb.x + this.vb.w - wdt / 2 - s, q.x)), y = q.z - (touch ? 58 : 38) * px
      el('rect', { x: x - wdt / 2, y: y - s, width: wdt, height: s * 2, rx: s * 0.6, fill: wd.stop ? '#B3372B' : '#0B2A30' }, g)
      el('text', { x, y, 'font-size': s, 'font-weight': 600, fill: '#fff', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, g).textContent = wd.text
    }
  }

  /** Mètres par pixel à l'écran. */
  private px() { return this.vb.w / Math.max(1, this.svg.clientWidth) }

  /** Tire un côté du meuble, ou le fait tourner. Maj : sans aimant. */
  private sizeFurn(p: Project, w: P2, free: boolean) {
    const g = this.size!, f = this.selectedFurniture(), k = this.px()
    if (!f) return
    const m = { x: w.x - g.from.x, z: w.z - g.from.z }
    if (!g.moved && Math.hypot(m.x, m.z) < 3 * k) return
    g.moved = true
    applyBox(f, g.box)
    const { u, v } = furnAxes(g.box.rot), cm = (x: number) => (Math.round(x * 1000) / 10).toLocaleString('fr-FR')
    if (g.h === 'r') {
      const o = { x: g.from.x - f.x, z: g.from.z - f.z }, q = { x: w.x - f.x, z: w.z - f.z }
      const r = spinFurn(p, g.box, g.box.rot + (Math.atan2(o.x * q.z - o.z * q.x, o.x * q.x + o.z * q.z) * 180) / Math.PI, free ? 0 : 3)
      applyBox(f, r.box)
      g.text = [`${cm(f.rot / 100)}°`, r.note].filter(Boolean).join(' · ')
    } else {
      const wide = g.h[0] === 's', a = wide ? u : v
      const r = dragFace(p, f, g.box, wide ? (g.h as 's0' | 's1') : 'd', m.x * a.x + m.z * a.z, free ? 0 : Math.min(0.06, 9 * k), g.h === 't0' ? -1 : 1)
      applyBox(f, r.box)
      g.text = [`${cm(wide ? f.w : f.d)} cm`, r.limit ?? r.note].filter(Boolean).join(' · ')
      g.stop = !!r.limit
    }
    this.render()
    this.onDrag()
  }
  private dropSize() {
    const g = this.size, f = this.selectedFurniture()
    this.size = null
    if (!g?.moved || !f) return
    applyBox(f, g.box)
    this.render()
    this.onDrag()
  }

  /** Poignées du meuble choisi : les carrés changent la largeur et la profondeur, la flèche ronde le fait tourner. */
  private drawFurnHandles() {
    const f = this.selectedFurniture()
    if (!f || this.tool.kind !== 'select' || this.activeLayer !== 'archi' || (this.drag && this.dragMoved)) return
    const px = this.px(), touch = matchMedia('(pointer: coarse)').matches, R = 9 * px, hit = (touch ? 20 : 14) * px, gap = (touch ? 24 : 18) * px
    const { u, v } = furnAxes(f.rot), at = (s: number, t: number) => ({ x: f.x + u.x * s + v.x * t, z: f.z + u.z * s + v.z * t })
    const g = el('g', { class: 'furn-handles' }, this.svg)
    // meuble minuscule à l'écran : les poignées gardent leurs distances
    const hs = Math.max(f.w / 2, 14 * px) + gap, ht = Math.max(f.d / 2, 14 * px) + gap
    const line = { fill: 'none', 'stroke-width': 1.8 * px, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
    const knob = (h: FurnKnob, q: P2, label: string, draw: (k: Element) => void) => {
      const k = el('g', { 'data-fh': h, transform: `translate(${q.x} ${q.z}) rotate(${f.rot + (h[0] === 't' ? 90 : 0)})`, class: 'wh fh' }, g)
      el('title', {}, k).textContent = label
      el('circle', { r: hit, fill: 'transparent' }, k)
      draw(k)
    }
    const pull = (k: Element) => {
      el('rect', { x: -R * 0.85, y: -R * 0.85, width: R * 1.7, height: R * 1.7, rx: R * 0.4, fill: '#fff', stroke: '#1D8494', 'stroke-width': 2 * px }, k)
      const c = (n: number) => n * px
      el('path', { ...line, stroke: '#1D8494', d: `M ${c(-4)} 0 L ${c(4)} 0 M ${c(-1.8)} ${c(-2.3)} L ${c(-4.1)} 0 L ${c(-1.8)} ${c(2.3)} M ${c(1.8)} ${c(-2.3)} L ${c(4.1)} 0 L ${c(1.8)} ${c(2.3)}` }, k)
    }
    knob('s0', at(-hs, 0), 'Changer la largeur', pull)
    knob('s1', at(hs, 0), 'Changer la largeur', pull)
    knob('t0', at(0, -ht), 'Changer la profondeur', pull)
    knob('t1', at(0, ht), 'Changer la profondeur', pull)
    const rq = at(hs, ht)
    knob('r', rq, 'Tourner', (k) => {
      el('circle', { r: R * 1.1, fill: '#fff', stroke: SEL_COLOR, 'stroke-width': 2 * px }, k)
      const s = 4.4 * px, c = (n: number) => n * px
      el('path', { ...line, stroke: '#7A3B14', d: `M ${s * 0.87} ${-s * 0.5} A ${s} ${s} 0 1 0 ${s} ${s * 0.25} M ${c(4.8)} ${c(-5.8)} L ${c(4.2)} ${c(-1.9)} L ${c(0.5)} ${c(-2.7)}` }, k)
    })
    const d = this.size
    if (d?.text) {
      const q = d.h === 'r' ? rq : at(d.h === 's0' ? -hs : d.h === 's1' ? hs : 0, d.h === 't0' ? -ht : d.h === 't1' ? ht : 0), s = 13 * px, wd = d.text.length * s * 0.56 + s * 1.4
      const x = Math.max(this.vb.x + wd / 2 + s, Math.min(this.vb.x + this.vb.w - wd / 2 - s, q.x)), y = q.z - (touch ? 58 : 34) * px
      el('rect', { x: x - wd / 2, y: y - s, width: wd, height: s * 2, rx: s * 0.6, fill: d.stop ? '#B3372B' : '#0B2A30', 'pointer-events': 'none' }, g)
      el('text', { x, y, 'font-size': s, 'font-weight': 600, fill: '#fff', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'pointer-events': 'none' }, g).textContent = d.text
    }
  }

  /** Partie du mur choisie : sa zone, sa longueur et ses deux limites à tirer. */
  private drawPart(p: Project, f: ReturnType<typeof wallFrames>[number]) {
    const v = this.part!, px = this.vb.w / Math.max(1, this.host.clientWidth), touch = matchMedia('(pointer: coarse)').matches
    const g = el('g', { class: 'wall-part' }, this.svg), [o0, o1] = partDepth(p, f.w.id, v.s0, v.s1)
    const at = (s: number, o: number) => ({ x: f.a.x + f.u.x * s + f.n.x * o, z: f.a.z + f.u.z * s + f.n.z * o })
    const deg = (Math.atan2(f.u.z, f.u.x) * 180) / Math.PI, om = (o0 + o1) / 2
    el('polygon', { points: [at(v.s0, o0), at(v.s1, o0), at(v.s1, o1), at(v.s0, o1)].map((q) => `${q.x},${q.z}`).join(' '), fill: '#B3372B', stroke: '#fff', 'stroke-width': 1.5 * px }, g)
    for (const e of [0, 1] as const) {
      const q = at(e ? v.s1 : v.s0, om), k = el('g', { 'data-ph': e, transform: `translate(${q.x} ${q.z}) rotate(${deg})`, class: 'wh' }, g), H = Math.max((o1 - o0) / 2 + 7 * px, 13 * px)
      el('title', {}, k).textContent = 'Limite de la partie'
      el('circle', { r: (touch ? 24 : 16) * px, fill: 'transparent' }, k)
      el('path', { d: `M 0 ${-H} V ${H}`, stroke: '#7E2119', 'stroke-width': 2.5 * px, fill: 'none' }, k)
      el('circle', { r: 9 * px, fill: '#fff', stroke: '#B3372B', 'stroke-width': 2.5 * px }, k)
      el('path', { d: `M ${-4.5 * px} 0 H ${4.5 * px} M ${-2 * px} ${-2.6 * px} L ${-4.6 * px} 0 L ${-2 * px} ${2.6 * px} M ${2 * px} ${-2.6 * px} L ${4.6 * px} 0 L ${2 * px} ${2.6 * px}`, stroke: '#7E2119', 'stroke-width': 1.7 * px, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, k)
    }
    const s = 13 * px, text = `${fm(v.s1 - v.s0)} m`, wd = text.length * s * 0.56 + s * 1.4, q = at((v.s0 + v.s1) / 2, om)
    // la mesure se pose à côté du mur, vers l'intérieur de la pièce
    const d = (o1 - o0) / 2 + s * 1.5 + Math.abs(f.n.x) * wd * 0.4, x = q.x - f.n.x * d, y = q.z - f.n.z * d
    el('rect', { x: x - wd / 2, y: y - s, width: wd, height: s * 2, rx: s * 0.6, fill: '#0B2A30' }, g)
    el('text', { x, y, 'font-size': s, 'font-weight': 600, fill: '#fff', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, g).textContent = text
  }

  private wheel(e: WheelEvent) {
    e.preventDefault()
    const w = this.world(e)
    const k = Math.exp(e.deltaY * 0.0015)
    this.vb.x = w.x - (w.x - this.vb.x) * k
    this.vb.y = w.z - (w.z - this.vb.y) * k
    this.vb.w *= k; this.vb.h *= k
    this.applyViewBox()
    this.render()
  }

  zoom(k: number) {
    const cx = this.vb.x + this.vb.w / 2, cy = this.vb.y + this.vb.h / 2
    this.vb.w *= k; this.vb.h *= k
    this.vb.x = cx - this.vb.w / 2; this.vb.y = cy - this.vb.h / 2
    this.render()
  }

  finishDraft() {
    const p = this.project()
    if (!p) return
    if (this.tool.kind === 'wall') { if (this.wallA) this.endWall(null); return }
    if (this.poly) {
      const pts = this.poly
      this.poly = null
      if (pts.length >= 3) {
        const H = 2.5
        const base = p.rooms.length ? floorLevel(p) : 0
        const walls = pts.map((a, i) => makeSurface('wall', a, pts[(i + 1) % pts.length], H, base))
        const room: Room = {
          id: crypto.randomUUID(), name: `Pièce ${p.rooms.length + 1}`, walls, doors: [], windows: [], openings: [],
          floors: [{ id: crypto.randomUUID(), category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, base, 0, 1], polygon: pts.map((q) => [q.x, base, q.z]) }],
          objects: [],
        }
        p.rooms.push(room)
        this.selected = room.id
        this.changed()
        this.onSelect(room.id)
        if (p.rooms.length === 1) this.fit()
        return
      }
      this.render()
      return
    }
    if (!this.draft) return
    if (this.draft.points.length >= 2) {
      // chaque circuit part de son tableau, chaque conduite de sa source ou vers sa sortie
      const r = connectNetwork(p, this.draft)
      if (r === 'missing') this.onNotice(NET_SOURCES[this.draft.type]?.missing ?? '')
      else if (r === 'linked') this.onNotice(this.draft.layer === 'elec' ? 'Circuit raccordé au tableau électrique.' : this.draft.type === 'drain' ? 'Évacuation raccordée à sa sortie.' : 'Conduite raccordée à sa source.')
      p.networks = [...(p.networks ?? []), this.draft]
      const outs = growManifold(p, this.draft)
      if (outs) this.onNotice(`Tous les départs étaient pris : la nourrice en a maintenant ${outs}.`)
      this.selected = this.draft.id
      this.draft = null
      this.changed()
      this.onSelect(this.selected)
    } else {
      this.draft = null
      this.render()
    }
  }

  select(id: string | null) {
    if (id !== this.selected) { this.part = null; this.vertex = null }
    this.selected = id
    this.onSelect(id)
    this.render()
  }

  /** Recentre le plan sur un point s'il est hors de la vue. */
  reveal(pt: P2) {
    const { x, y, w, h } = this.vb, mx = w * 0.06, my = h * 0.1
    if (pt.x > x + mx && pt.x < x + w - mx && pt.z > y + my && pt.z < y + h - my) return
    this.vb.x = pt.x - w / 2
    this.vb.y = pt.z - h / 2
    this.render()
  }

  selectedFurniture(): Furniture | undefined {
    return this.project()?.furniture?.find((f) => f.id === this.selected)
  }

  rotateSelected(deg: number) {
    const f = this.selectedFurniture()
    if (!f) return
    f.rot = ((f.rot + deg) % 360 + 360) % 360
    this.changed()
  }

  duplicateSelected() {
    const p = this.project()
    const f = this.selectedFurniture()
    if (!p || !f) return
    const c = { ...f, id: crypto.randomUUID(), x: f.x + 0.3, z: f.z + 0.3 }
    p.furniture = [...(p.furniture ?? []), c]
    this.select(c.id)
    this.changed()
  }

  deleteSelected() {
    const p = this.project()
    if (!p || !this.selected) return
    const id = this.selected
    if (p.rooms.some((r) => r.walls.some((w) => w.id === id))) { this.onWallDelete(id); return }
    if (p.rooms.some((r) => r.id === id)) {
      if (!confirm('Supprimer cette pièce et ses murs ?')) return
      p.rooms = p.rooms.filter((r) => r.id !== id)
    }
    p.equipments = (p.equipments ?? []).filter((e) => e.id !== id)
    p.networks = (p.networks ?? []).filter((n) => n.id !== id)
    p.furniture = (p.furniture ?? []).filter((f) => f.id !== id)
    p.sections = (p.sections ?? []).filter((s) => s.id !== id)
    if (p.photos) p.photos = p.photos.filter((x) => x.id !== id)
    removeElement(p, id)
    for (const n of p.networks) for (const pt of n.points) if (pt.eq === id) delete pt.eq
    this.select(null)
    this.changed()
  }

  /** Remonte le plan si la fiche posée en bas de l'écran cache le mur choisi (top : haut de la fiche à l'écran). */
  keepWallAbove(id: string, top: number) {
    const p = this.project(), f = p && wallFrames(p).find((x) => x.w.id === id)
    if (!f || !this.svg) return
    const b = this.svg.getBoundingClientRect(), k = this.vb.w / Math.max(1, b.width), y0 = Math.min(f.a.z, f.b.z), y1 = Math.max(f.a.z, f.b.z)
    // sous la barre d'outils en haut, au-dessus de la fiche en bas
    const lo = this.vb.y + 92 * k, hi = this.vb.y + (top - b.top - 40) * k
    if (hi <= lo || y1 <= hi) return
    this.vb.y += y1 - y0 < hi - lo ? y1 - hi : (y0 + y1) / 2 - (lo + hi) / 2
    this.render()
  }

  private applyViewBox() {
    if (!this.host.clientWidth || !this.host.clientHeight) return
    const r = this.host.clientWidth / Math.max(1, this.host.clientHeight)
    this.vb.h = this.vb.w / r
    this.svg.setAttribute('viewBox', `${this.vb.x} ${this.vb.y} ${this.vb.w} ${this.vb.h}`)
  }

  render() {
    const p = this.project()
    this.svg.innerHTML = ''
    this.applyViewBox()
    if (!p) return
    const fs = this.textSize(this.vb.w)
    const archi = this.activeLayer === 'archi'
    const layerOpacity = (l: LayerKind) => (archi || this.activeLayer === l ? 1 : 0.25)
    const layerShown = (l: LayerKind) => this.showLayer[l]
    // symboles discrets : taille liée au zoom, sans dépasser une taille réelle d'appareillage
    const sr = Math.min(fs * 0.55, 0.11)

    const g = el('g', { class: archi ? 'archi' : 'archi locked', opacity: archi ? 1 : 0.55 }, this.svg)
    g.innerHTML = planSvg(p, { fs, sel: this.selected, ids: archi, furniture: this.showFurniture })

    // Brouillons
    const c = this.cursor
    if (this.poly) {
      const ptsL = [...this.poly, ...(c ? [c] : [])]
      el('polyline', { points: ptsL.map((q) => `${q.x},${q.z}`).join(' '), fill: 'rgba(16,185,129,0.12)', stroke: '#1D8494', 'stroke-width': fs * 0.25, 'stroke-linejoin': 'round' }, this.svg)
      for (const q of this.poly) el('circle', { cx: q.x, cy: q.z, r: fs * 0.35, fill: '#1D8494' }, this.svg)
      const last = this.poly[this.poly.length - 1]
      if (c && last) {
        const t = el('text', { x: (c.x + last.x) / 2, y: (c.z + last.z) / 2 - fs * 0.8, 'font-size': fs, fill: '#0F3F48', 'font-weight': 800, 'text-anchor': 'middle' }, this.svg)
        t.textContent = fm(dist(c, last))
      }
    }
    if (this.tool.kind === 'wall' && this.wallCur) {
      const { q, on } = this.wallCur, a = this.wallA, px = this.vb.w / Math.max(1, this.host.clientWidth)
      if (a) {
        el('line', { x1: a.x, y1: a.z, x2: q.x, y2: q.z, stroke: '#1D8494', 'stroke-opacity': 0.45, 'stroke-width': Math.max(settingsOf(p).wallInt ?? 0.1, 5 * px) }, this.svg)
        el('circle', { cx: a.x, cy: a.z, r: 5 * px, fill: '#1D8494' }, this.svg)
        const s = 13 * px, text = `${fm(dist(a, q))} m`, wd = text.length * s * 0.56 + s * 1.4, x = (a.x + q.x) / 2, y = (a.z + q.z) / 2
        if (dist(a, q) > 0.05) {
          el('rect', { x: x - wd / 2, y: y - s, width: wd, height: s * 2, rx: s * 0.6, fill: '#0B2A30' }, this.svg)
          el('text', { x, y, 'font-size': s, 'font-weight': 600, fill: '#fff', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, this.svg).textContent = text
        }
      }
      el('circle', { cx: q.x, cy: q.z, r: (on ? 8 : 5) * px, fill: on ? '#fff' : '#1D8494', stroke: '#1D8494', 'stroke-width': 3 * px }, this.svg)
    }
    if (this.secA && c) {
      const tmp = { id: 'tmp', name: '?', a: this.secA, b: c }
      const gg = el('g', {}, this.svg)
      gg.innerHTML = sectionMarkSvg(tmp, fs, true)
    }

    if (this.measure) {
      const a = this.measure.a, b = this.measure.b ?? c
      if (b && dist(a, b) > 0.02) {
        const L = dist(a, b), n = { x: -(b.z - a.z) / L, z: (b.x - a.x) / L }
        const gm = el('g', { 'pointer-events': 'none' }, this.svg)
        gm.innerHTML = dimSvg(a, b, n, 0.001, fs * 1.4, '#6D4BC2', `${fm(L)} m`, 0) + `<circle cx="${a.x}" cy="${a.z}" r="${fs * 0.3}" fill="#6D4BC2"/><circle cx="${b.x}" cy="${b.z}" r="${fs * 0.3}" fill="#6D4BC2"/>`
      }
    }
    // Réseaux
    const drawNet = (n: Network, draft = false) => {
      const def = netDef(n.type)
      const pts = [...n.points]
      if (draft && this.cursor) pts.push(this.cursor)
      const sel = n.id === this.selected
      if (!layerShown(n.layer) && !draft) return
      const g2 = el('g', { 'data-id': n.id, opacity: layerOpacity(n.layer), class: 'net' }, this.svg)
      el('polyline', { points: pts.map((q) => `${q.x},${q.z}`).join(' '), fill: 'none', stroke: 'transparent', 'stroke-width': fs * 1.2 }, g2)
      if (sel) el('polyline', { points: pts.map((q) => `${q.x},${q.z}`).join(' '), fill: 'none', stroke: selColorOf(n.layer), 'stroke-opacity': 0.5, 'stroke-width': sr * 1.6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, g2)
      el('polyline', {
        points: pts.map((q) => `${q.x},${q.z}`).join(' '), fill: 'none', stroke: def?.color ?? '#000',
        'stroke-width': sel ? sr * 0.5 : sr * 0.28, 'stroke-dasharray': def?.dash ? def.dash.split(' ').map((d) => +d * sr * 0.25).join(' ') : '',
        'stroke-linejoin': 'round',
      }, g2)
    }
    for (const n of p.networks ?? []) drawNet(n)
    if (this.draft) drawNet(this.draft, true)
    // Équipements
    for (const e of p.equipments ?? []) {
      const def = eqDef(e.type)
      if (!layerShown(e.layer)) continue
      const isSrc = Object.values(NET_SOURCES).some((s) => s.types.includes(e.type))
      const r = isSrc ? sr * 1.35 : sr
      const g2 = el('g', { 'data-id': e.id, transform: `translate(${e.x} ${e.z})`, opacity: layerOpacity(e.layer), class: 'eq' }, this.svg)
      if (e.id === this.selected) el('circle', { r: r * 1.75, fill: selColorOf(e.layer), 'fill-opacity': 0.35, stroke: selColorOf(e.layer), 'stroke-width': r * 0.25 }, g2)
      const glyph = plumbGlyph(p, e, r, { sw: r * (e.id === this.selected ? 0.4 : 0.2), fill: '#fff' })
      if (glyph) { const gg = el('g', {}, g2); gg.innerHTML = glyph; continue }
      const shape = e.layer === 'elec'
        ? el('circle', { r, fill: isSrc ? (def?.color ?? '#000') + '26' : '#fff', stroke: def?.color ?? '#000', 'stroke-width': r * 0.2 }, g2)
        : el('rect', { x: -r, y: -r, width: 2 * r, height: 2 * r, rx: r * 0.3, fill: isSrc ? (def?.color ?? '#000') + '26' : '#fff', stroke: def?.color ?? '#000', 'stroke-width': r * 0.2 }, g2)
      if (e.id === this.selected) shape.setAttribute('stroke-width', String(r * 0.45))
      const sym = def?.symbol ?? '?'
      const t = el('text', { 'font-size': r * (sym.length > 2 ? 0.62 : sym.length > 1 ? 0.85 : 1.05), 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: def?.color ?? '#000', 'font-weight': 700 }, g2)
      t.textContent = def?.symbol ?? '?'
    }
    // Photos épinglées
    for (const ph of p.photos ?? []) {
      const r = sr * 1.7
      const g2 = el('g', { 'data-id': ph.id, transform: `translate(${ph.x} ${ph.z})`, class: 'photo-pin' }, this.svg)
      el('path', { d: `M0 ${r * 1.9} L${-r * 0.55} ${r * 0.7} A${r} ${r} 0 1 1 ${r * 0.55} ${r * 0.7} Z`, transform: `translate(0 ${-r * 1.9})`, fill: ph.id === this.selected ? SEL_COLOR : '#1D8494', stroke: '#fff', 'stroke-width': r * (ph.id === this.selected ? 0.35 : 0.18) }, g2)
      const cy = -r * 1.9
      el('rect', { x: -r * 0.55, y: cy - r * 0.35, width: r * 1.1, height: r * 0.72, rx: r * 0.14, fill: '#fff' }, g2)
      el('circle', { cx: 0, cy: cy + r * 0.01, r: r * 0.22, fill: '#1D8494' }, g2)
      el('rect', { x: -r * 0.22, y: cy - r * 0.5, width: r * 0.44, height: r * 0.18, rx: r * 0.05, fill: '#fff' }, g2)
    }
    this.drawWallHandles(p)
    this.drawFurnHandles()
    this.drawRouteHandles()
    // Échelle graphique
    const step = this.vb.w > 30 ? 5 : this.vb.w > 12 ? 2 : 1
    const sx = this.vb.x + this.vb.w * 0.04, sy = this.vb.y + this.vb.h * 0.95
    // cartouche opaque : en zoomant, le dessin passe dessous sans brouiller l'échelle
    el('rect', { x: sx - fs * 0.6, y: sy - fs * 1.6, width: 2 * step + fs * 1.2, height: fs * 2.3, rx: fs * 0.4, fill: '#fff', 'fill-opacity': 0.94 }, this.svg)
    for (let i = 0; i < 2; i++) el('rect', { x: sx + i * step, y: sy - fs * 0.2, width: step, height: fs * 0.4, fill: i % 2 ? '#fff' : '#13201E', stroke: '#13201E', 'stroke-width': fs * 0.06 }, this.svg)
    const st = el('text', { x: sx + step, y: sy - fs * 0.7, 'font-size': fs * 0.8, 'text-anchor': 'middle', fill: '#13201E', 'font-weight': 700 }, this.svg)
    st.textContent = `${2 * step} m`
  }
}
