import type { Project, LayerKind, Equipment, Network, Room, Furniture } from './types'
import { eqDef, netDef, connectNetwork, NET_SOURCES } from './types'
import { ceilingOver, DEF_OUTS, FLOOR_OUT_H, frameAt, growManifold, isManifold, placeEquipment, placeOf, plumbGlyph, WALL_OUT_H } from './plumbing'
import { bounds, snapToWall, dist, makeSurface, type P2 } from './geometry'
import { duplicateSection, planSvg, planBox, sectionMarkSvg, dimSvg, fm } from './drawing'
import { furnCorners, isOval, isRound, newFurniture, snapFurniture } from './furniture'
import { applyBox, boxOf, dragFace, furnAxes, moveFurn, spinFurn, type FurnBox } from './furnedit'
import { adoptObject } from './objects'
import { addNiche, addOpening, applyRect, dimsOf, dragRect, duplicateNear, noRoomFor, editTarget, removeElement, surfaceOf } from './edit'
import { OpenDrag, rankHits, setSection, sideNames, SectionDrag, sectionDims, sectionName, type Hit, type HitKind, type OpenHandle, type SecHandle } from './planedit'
import { carried, carriedText, dragWall, resetWall, wallDims, wallMode, wallTarget, type WallHandle, type WallTarget } from './walls'
import { addWall, partDepth, snapPart, snapWallPoint } from './build'
import { at, nearestWall, roomLabelPoint, roomPoly, wallFrames, floorLevel, SEL_COLOR, settingsOf, selColorOf } from './arch'
import { duplicateGroup, duplicateOne, groupBox, groupKind, GroupMove, inBand, isLoose, removeGroup, turnGroup } from './group'
import { RoomMove, roomPivot } from './rooms'
import { archKind, archShapes, sameElement } from './groupwalls'
import { addPoint, dragPoint, dragSegment, grab, legs, nearestSeg, removePoint, resetRoute, settle, type Grab } from './route'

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

/** Déplacement demandé depuis le départ ; rend celui obtenu, et ce qu'on en dit. */
type KeyMove = (x: number, z: number) => { x: number; z: number; text: string; stop?: boolean }
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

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
  /** plusieurs éléments choisis ensemble ; `selected` est alors vide */
  multi: string[] = []
  /** chaque toucher ajoute ou retire un élément (bouton « Plusieurs », pour le doigt) */
  multiMode = false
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
  onWallDuplicate: (id: string) => void = () => {}
  onRoomDuplicate: (id: string) => void = () => {}
  onRoomTurn: (id: string, deg: number) => void = () => {}
  private measure: { a: P2; b: P2 | null } | null = null
  private cursor: P2 | null = null
  private drag: { id: string; dx: number; dz: number; kind: 'eq' | 'furn' | 'photo'; box?: FurnBox } | null = null
  private dragMoved = false
  /** côté du meuble qu'on tire, ou sa rotation */
  private size: { h: FurnKnob; from: P2; box: FurnBox; text: string; stop: boolean; moved: boolean } | null = null
  /** mur en cours de déplacement, d'allongement ou de rotation */
  private wall: { t: WallTarget; h: WallHandle; from: P2; text: string; stop: boolean; moved: boolean } | null = null
  /** ouverture, niche ou ligne de coupe en cours de déplacement */
  private slide: { g: OpenDrag | SectionDrag; from: P2 } | null = null
  /** toucher en cours : tant que le doigt ne bouge pas, le relever peut choisir un autre élément au même endroit */
  private tap: { x: number; y: number; next: string | null; again: boolean } | null = null
  /** pièce entière tirée par sa croix ou sa flèche */
  private room: { g: RoomMove; turn: boolean; from: P2; text: string; moved: boolean } | null = null
  /** toucher ou geste sur un groupe : le déplacer, tracer un cadre, ou déplacer la vue */
  private press: { x: number; y: number; from: P2; at: P2; kind: 'move' | 'band' | 'pan'; moved: boolean; tap: () => void; add: string | null; g: GroupMove | null; text: string; stop?: boolean } | null = null
  /** déplacement aux flèches, du premier appui jusqu'à ce que la touche soit relevée */
  private keys: { on: string; x: number; z: number; go: KeyMove; at: () => P2 | null; text: string; stop: boolean } | null = null
  /** éléments superposés au dernier point touché, dans l'ordre où ils sont proposés ; vide après un déplacement */
  stack: string[] = []
  private lastTap: { x: number; y: number; at: number } | null = null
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
      const arrow = ARROWS[e.key]
      if (arrow && !e.defaultPrevented && !e.altKey && !e.ctrlKey && !e.metaKey && !document.querySelector('.ne-back')) {
        const m = e.shiftKey ? 0.1 : 0.01
        if (this.nudge(arrow[0] * m, arrow[1] * m)) e.preventDefault()
        return
      }
      if (e.key === 'Escape' && this.keys) { this.keys.go(0, 0); this.keys = null; this.render(); this.onDrag(); return }
      if (e.key !== 'Shift') this.settle()
      if (e.key === 'Escape' && (this.wall || this.slide)) { this.dropWall(); this.dropSlide(); return }
      if (e.key === 'Escape' && this.press?.moved) { this.dropPress(); return }
      if (e.key === 'Escape' && this.size) { this.dropSize(); return }
      if (e.key === 'Escape' && this.room) { this.dropRoom(); return }
      if (e.key === 'Escape' && this.route) { this.dropRoute(); return }
      if (e.key === 'Escape' && this.vertex !== null) { this.vertex = null; this.onSelect(this.selected); this.render(); return }
      if (e.key === 'Escape' && this.part) { this.onPart(null, false); return }
      if (e.key === 'Escape') {
        const busy = this.wallA || this.draft || this.poly || this.secA || this.measure
        this.draft = null; this.poly = null; this.secA = null; this.measure = null; this.wallA = null
        if (busy) this.render(); else this.select(null)
      }
      if (e.key === 'Enter') this.finishDraft()
      if ((e.key === 'Delete' || e.key === 'Backspace') && (this.selected || this.multi.length)) { e.preventDefault(); if (this.vertex !== null && this.selectedNet()) this.cutVertex(); else this.deleteSelected() }
      if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey) this.rotateSelected(e.shiftKey ? 15 : 90)
      if ((e.key === 'd' || e.key === 'D') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.duplicateSelected() }
    })
    window.addEventListener('keyup', (e) => { if (ARROWS[e.key]) this.settle() })
    window.addEventListener('blur', () => this.settle())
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
    if (t.kind !== 'select' && (this.multi.length || this.multiMode)) this.select(null)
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
    this.settle()
    const p = this.project()
    if (!p) return
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (this.touches.size >= 2) {
        // Deux doigts : zoom et déplacement, on annule ce que le premier doigt venait de commencer
        if (this.poly && Date.now() - this.lastPolyAt < 400) { this.poly.pop(); if (!this.poly.length) this.poly = null }
        if (this.drag && !this.dragMoved) this.drag = null
        if (this.size) this.dropSize()
        this.dropRoom()
        if (this.wallA && Date.now() - this.lastPolyAt < 400) this.wallA = null
        this.dropPress()
        this.dropWall()
        this.dropSlide()
        this.tap = null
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
      const s = { id: crypto.randomUUID(), name: sectionName(p), a: this.secA, b: q }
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
      if (!nw) { this.onNotice('Touchez un mur pour la poser.'); return }
      const id = addOpening(p, nw.f.w.id, nw.s, t.cat, t.posts)
      if (!id) { this.onNotice(noRoomFor(p, nw.f.w.id, t.cat, t.posts)); return }
      this.shrunk(p, id, t.cat)
      this.setTool({ kind: 'select' })
      this.onToolDone()
      this.select(id)
      this.changed()
      return
    }
    if (t.kind === 'niche') {
      const nw = nearestWall(p, w, 0.8)
      if (!nw) { this.onNotice('Touchez un mur pour la poser.'); return }
      const id = addNiche(p, nw.f.w.id, nw.s)
      if (!id) { this.onNotice(noRoomFor(p, nw.f.w.id, 'niche')); return }
      this.setTool({ kind: 'select' })
      this.onToolDone()
      this.select(id)
      this.changed()
      this.onNichePlaced(id)
      return
    }
    if (this.downGroup(p, e, w)) return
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
    // poignées d'une ouverture ou d'une ligne de coupe
    const oh = (e.target as Element).closest('[data-oh]')?.getAttribute('data-oh') as OpenHandle | undefined
    const sh = (e.target as Element).closest('[data-sh]')?.getAttribute('data-sh') as SecHandle | undefined
    if (this.selected && (oh || sh) && this.startSlide(p, this.selected, w, oh, sh)) {
      const under = this.hitsAt(p, e)
      this.tap = oh === 'move' || sh === 'm' ? this.tapAt(e, under) : null
      if (this.tap) this.stack = under.filter((h) => h.kind !== 'room').map((h) => h.id)
      this.svg.setPointerCapture(e.pointerId)
      return
    }
    // croix et flèche de la pièce choisie
    const rk = (e.target as Element).closest('[data-rk]')?.getAttribute('data-rk')
    if (rk && p.rooms.some((r) => r.id === this.selected)) {
      this.room = { g: new RoomMove(p, this.selected!), turn: rk === 'turn', from: w, text: '', moved: false }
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
    const hits = this.hitsAt(p, e), held = hits.find((h) => h.id === this.selected && h.kind !== 'room' && h.kind !== 'wall')
    const tap = (this.tap = this.tapAt(e, hits)), wait = !!held || tap.again
    if (!wait || held?.kind === 'photo') tap.next = null
    this.stack = hits.filter((h) => h.kind !== 'room').map((h) => h.id)
    // l'élément déjà choisi se glisse même si un autre le recouvre ; relever sans bouger choisit celui du dessus
    const hit = held ?? hits[0]
    if (!hit) this.select(null)
    else {
      const id = hit.id
      const eq = p.equipments?.find((x) => x.id === id)
      const fu = p.furniture?.find((x) => x.id === id)
      const ph = p.photos?.find((x) => x.id === id)
      if (!tap.next) this.select(id)
      if (tap.next && !held) { /* le toucher choisira l'élément suivant ; glisser déplace la vue */ } else if (eq || fu || ph) {
        const o = (eq ?? fu ?? ph)!
        this.drag = { id, dx: o.x - w.x, dz: o.z - w.z, kind: eq ? 'eq' : fu ? 'furn' : 'photo', box: fu && boxOf(fu) }
        this.dragMoved = false
        this.svg.setPointerCapture(e.pointerId)
        return
      }
      else if (hit.kind !== 'room') { this.startSlide(p, id, w); this.svg.setPointerCapture(e.pointerId); return }
    }
    this.pan = { sx: e.clientX, sy: e.clientY, vx: this.vb.x, vy: this.vb.y }
    this.svg.setPointerCapture(e.pointerId)
  }

  /** Éléments sous le doigt, puis autour de lui, dans l'ordre où ils seront proposés. */
  private hitsAt(p: Project, e: PointerEvent): Hit[] {
    const touch = e.pointerType !== 'mouse', px = this.vb.w / Math.max(1, this.svg.clientWidth), seen = new Map<string, Hit>()
    const look = (x: number, y: number, d: number) => {
      for (const n of document.elementsFromPoint(x, y)) {
        const g = this.svg.contains(n) ? n.closest('[data-id]') : null, id = g?.getAttribute('data-id')
        if (!g || !id || seen.has(id)) continue
        const kind = (['op', 'niche', 'eq', 'net', 'wall', 'furn', 'secmark', 'room'] as HitKind[]).find((k) => g.classList.contains(k)) ?? 'photo'
        const f = kind === 'furn' ? p.furniture?.find((q) => q.id === id) : undefined
        seen.set(id, { id, kind, d, small: !!f && Math.min(f.w, f.d) < 28 * px })
      }
    }
    look(e.clientX, e.clientY, 0)
    // un meuble haut n'est dessiné que par son contour : il compte aussi quand on touche l'intérieur
    const m = this.world(e)
    if (this.showFurniture && this.activeLayer === 'archi') for (const f of p.furniture ?? []) {
      const c = Math.cos((f.rot * Math.PI) / 180), s = Math.sin((f.rot * Math.PI) / 180), x = m.x - f.x, z = m.z - f.z
      if (!seen.has(f.id) && Math.abs(x * c + z * s) < f.w / 2 && Math.abs(z * c - x * s) < f.d / 2) seen.set(f.id, { id: f.id, kind: 'furn', d: 0, small: Math.min(f.w, f.d) < 28 * px })
    }
    for (const d of touch ? [3, 6, 9, 12, 14] : [2, 4]) for (let k = 0; k < 12; k++) look(e.clientX + d * Math.cos((k * Math.PI) / 6), e.clientY + d * Math.sin((k * Math.PI) / 6), d)
    // deux appareillages côte à côte : celui dont le centre est le plus proche
    const gap = (h: Hit) => { const q = p.equipments?.find((x) => x.id === h.id); return q ? dist(q, m) : 0 }
    const l = rankHits([...seen.values()], touch), eqs = l.filter((h) => h.kind === 'eq').sort((a, b) => gap(a) - gap(b))
    return l.map((h) => (h.kind === 'eq' ? eqs.shift()! : h))
  }

  /** Retoucher au même endroit passe à l'élément suivant, comme dans la 3D. */
  private tapAt(e: PointerEvent, hits: Hit[]) {
    const i = hits.findIndex((h) => h.id === this.selected), t = this.lastTap, r = e.pointerType === 'mouse' ? 5 : 14
    const again = !!t && Math.hypot(t.x - e.clientX, t.y - e.clientY) < r && Date.now() - t.at > 250
    const next = i < 0 ? null : again ? hits[(i + 1) % hits.length].id : hits[0].id
    return { x: e.clientX, y: e.clientY, next: next === this.selected ? null : next, again }
  }

  // ---- flèches du clavier ----

  /** Déplace ce qui est choisi, en mètres. Rend faux si rien ne peut bouger ainsi. */
  nudge(dx: number, dz: number): boolean {
    const p = this.project()
    if (!p || this.tool.kind !== 'select' || this.part || this.drag || this.wall || this.slide || this.size || this.route || this.room || this.press) return false
    const on = this.multi.length ? this.multi.join() : `${this.selected}:${this.vertex}`
    if (this.keys?.on !== on) {
      this.settle()
      const k = this.keyMove(p)
      if (!k) return false
      this.keys = { ...k, on, x: 0, z: 0, text: '', stop: false }
    }
    const k = this.keys!, r = k.go(k.x + dx, k.z + dz)
    k.x = r.x; k.z = r.z; k.text = r.text; k.stop = !!r.stop
    this.render()
    this.onDrag()
    return true
  }
  /** Enregistre le déplacement aux flèches : un seul « Annuler » le défait, même touche maintenue. */
  settle() {
    const k = this.keys, p = this.project(), n = this.selectedNet()
    if (!k) return
    this.keys = null
    if (p && n && this.vertex !== null) { const o = settle(p, n, this.vertex); this.vertex = o.sel < 0 ? null : o.sel }
    this.changed()
    this.onSelect(this.selected)
    this.render()
  }
  /** Façon de bouger de ce qui est choisi ; null s'il n'y a rien à déplacer. Une ouverture suit son mur, un mur et une coupe avancent de face. */
  private keyMove(p: Project): { go: KeyMove; at: () => P2 | null } | null {
    const id = this.selected, moved = (x: number, z: number) => `Déplacé de ${fm(Math.hypot(x, z))} m`
    // composante du déplacement dans la seule direction possible ; à l'équerre de celle-ci, rien ne bouge
    const along = (u: P2, x: number, z: number) => { const v = x * u.x + z * u.z; return Math.abs(v) < 0.35 * Math.hypot(x, z) ? 0 : Math.sign(v) * Math.hypot(x, z) }
    const net = this.selectedNet()
    if (net && this.vertex !== null) {
      const g = grab(p, net), i = this.vertex, o = { ...net.points[i] }
      return { go: (x, z) => { if (x || z) dragPoint(p, g, i, { x: o.x + x, z: o.z + z }, 0); else resetRoute(g); return { x, z, text: moved(x, z) } }, at: () => net.points[i] ?? null }
    }
    const ids = this.multi.length ? this.multi : id && isLoose(p, id) ? [id] : null
    if (ids) {
      const g = new GroupMove(p, ids), e = ids.length === 1 ? p.equipments?.find((q) => q.id === ids[0]) : undefined
      const f = e && placeOf(p, e) === 'wall' ? frameAt(p, e, 0.25)?.f : undefined
      // au mur, l'équipement glisse le long de celui-ci ; pour l'en détacher, on le tire
      if (e && f) return {
        go: (x, z) => {
          const v = along(f.u, x, z), q = { x: f.u.x * v, z: f.u.z * v }
          g.move(q.x, q.z, 0)
          return { ...q, text: v ? moved(q.x, q.z) : 'Il glisse le long de son mur' }
        },
        at: () => e,
      }
      return {
        go: (x, z) => { const r = g.move(x, z, 0); return { ...r.by, text: r.stop ? r.note! : [moved(r.by.x, r.by.z), r.note].filter(Boolean).join(' · '), stop: r.stop } },
        at: () => { const b = groupBox(p, ids); return b && { x: (b.x0 + b.x1) / 2, z: b.z0 } },
      }
    }
    if (!id) return null
    if (p.rooms.some((r) => r.id === id && roomPoly(r))) {
      const g = new RoomMove(p, id), c = g.pivot
      return { go: (x, z) => { const { by } = g.move(x, z, 0); return { ...by, text: moved(by.x, by.z) } }, at: () => ({ x: c.x + g.step.by.x, z: c.z + g.step.by.z }) }
    }
    const t = editTarget(p, id)
    if (t) {
      const u = t.pc.u, n = sideNames(u)
      let last = t.rect
      return {
        go: (x, z) => {
          const r = dragRect(t, 'move', along(u, x, z), 0, 0, 0, last), v = r.rect.s0 - t.rect.s0, D = dimsOf(t, r.rect)
          last = r.rect
          applyRect(p, t, r.rect)
          return { x: u.x * v, z: u.z * v, text: r.limit ?? `${n.l} ${Math.round(D.l * 100)} cm · ${n.r.toLowerCase()} ${Math.round(D.r * 100)} cm`, stop: !!r.limit }
        },
        at: () => at(t.pc, (last.s0 + last.s1) / 2, t.pc.off0),
      }
    }
    const s = p.sections?.find((q) => q.id === id)
    if (s) {
      const d = sectionDims(p, s), a = { ...s.a }, b = { ...s.b }
      return {
        go: (x, z) => {
          s.a = { ...a }; s.b = { ...b }
          const limit = setSection(p, s, 'pos', d.pos + along(d.n, x, z)), c = sectionDims(p, s), v = c.pos - d.pos
          return { x: d.n.x * v, z: d.n.z * v, text: limit ?? `À ${Math.round(c.pos * 100)} cm ${c.from === 'gauche' ? 'de la gauche' : 'du haut'}`, stop: !!limit }
        },
        at: () => ({ x: (s.a.x + s.b.x) / 2, z: (s.a.z + s.b.z) / 2 }),
      }
    }
    const w = wallTarget(p, id, wallMode.alone)
    if (!w) return null
    let v = 0
    return {
      go: (x, z) => {
        const r = dragWall(p, w, 'm', along(w.f.n, x, z), 0)
        v = r.pose.d
        return { x: w.f.n.x * v, z: w.f.n.z * v, text: r.limit ?? [moved(v, 0), carriedText(p, w)].filter(Boolean).join(' · '), stop: !!r.limit }
      },
      at: () => ({ x: (w.f.a.x + w.f.b.x) / 2 + w.f.n.x * v, z: (w.f.a.z + w.f.b.z) / 2 + w.f.n.z * v }),
    }
  }
  private drawNudge() {
    const k = this.keys, q = k?.text ? k.at() : null
    if (q) this.pill(el('g', { 'pointer-events': 'none' }, this.svg), q, k!.text, k!.stop)
  }

  // ---- plusieurs éléments à la fois ----

  /** Commence un choix de plusieurs éléments, avec celui qui est déjà choisi. */
  startMulti() {
    if (this.tool.kind !== 'select') { this.setTool({ kind: 'select' }); this.onToolDone() }
    this.setGroup(this.selected ? [this.selected] : this.multi, true)
  }
  /** Choisit ces éléments ensemble. Un seul, hors du mode « Plusieurs » : choix ordinaire. */
  setGroup(ids: string[], mode = this.multiMode) {
    const p = this.project(), l = p ? [...new Set(ids)].filter((id) => groupKind(p, id)) : []
    if (!mode && l.length < 2) { this.select(l[0] ?? null); return }
    this.part = null; this.vertex = null
    this.selected = null
    this.multi = l
    this.multiMode = mode
    this.onSelect(null)
    this.render()
  }
  /** Ajoute un élément au choix, ou l'en retire. */
  toggle(id: string | null) {
    const p = this.project()
    if (!p || !id) return
    if (!groupKind(p, id)) {
      if (!p.rooms.some((r) => r.id === id)) this.onNotice('Les lignes de coupe se déplacent une par une.')
      return
    }
    const now = this.multi.length || !this.selected ? this.multi : [this.selected]
    // une cloison a deux faces, une porte deux pièces : c'est un seul élément
    const same = sameElement(p, id)
    this.setGroup(now.some((x) => same.includes(x)) ? now.filter((x) => !same.includes(x)) : [...now, id])
  }

  /** Un geste sur le groupe est en cours sur le plan : Échap l'annule. */
  get grouping() { return !!this.press?.moved }
  private downGroup(p: Project, e: PointerEvent, w: P2): boolean {
    const add = e.shiftKey || e.ctrlKey || e.metaKey, on = this.multi.length > 0 || this.multiMode, el0 = e.target as Element
    if (!on && (!add || el0.closest('[data-fh],[data-wh],[data-oh],[data-sh],[data-nh],[data-ph]'))) return false
    const knob = !!el0.closest('[data-gm]'), hits = this.hitsAt(p, e), top = hits.find((h) => groupKind(p, h.id)), chosen = new Set(this.multi.flatMap((id) => sameElement(p, id)))
    // Maj sur l'élément déjà choisi seul : le geste ordinaire, sans aimant
    if (!on && (top ? top.id === this.selected : hits[0]?.id === this.selected && hits[0]?.kind !== 'room')) return false
    const member = knob || hits.some((h) => chosen.has(h.id)), toggles = add || this.multiMode
    const kind = member || (top && add && !this.multiMode) ? 'move' : toggles ? 'band' : 'pan'
    const tap = () => {
      // la croix cache parfois un élément : la toucher l'ajoute, sans jamais en retirer
      if (knob) { if (toggles && top && !this.multi.includes(top.id)) this.toggle(top.id); return }
      if (toggles) this.toggle(top?.id ?? hits[0]?.id ?? null)
      else this.select(hits[0]?.id ?? null)
    }
    this.press = { x: e.clientX, y: e.clientY, from: w, at: w, kind, moved: false, tap, add: member ? null : top?.id ?? null, g: null, text: '' }
    if (kind === 'pan') this.pan = { sx: e.clientX, sy: e.clientY, vx: this.vb.x, vy: this.vb.y }
    this.svg.setPointerCapture(e.pointerId)
    return true
  }
  private movePress(p: Project, e: PointerEvent) {
    const g = this.press!
    if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < (e.pointerType === 'mouse' ? 3 : 7)) return
    const first = !g.moved
    g.moved = true
    g.at = this.world(e)
    if (g.kind === 'pan') return
    if (g.kind === 'move') {
      if (first) {
        if (g.add) this.setGroup([...(this.selected ? [this.selected] : this.multi), g.add])
        g.g = new GroupMove(p, this.selected ? [this.selected] : this.multi)
      }
      const r = g.g!.move(g.at.x - g.from.x, g.at.z - g.from.z, e.shiftKey ? 0 : Math.min(0.06, 9 * this.px()))
      g.text = r.stop && this.multi.some((id) => archKind(p, id)) ? r.note! : [`Déplacé de ${fm(Math.hypot(r.by.x, r.by.z))} m`, r.note].filter(Boolean).join(' · ')
      g.stop = r.stop
      this.onDrag()
    }
    this.render()
  }
  private upPress(e: PointerEvent) {
    const g = this.press!, p = this.project()
    if (e.type === 'pointercancel') { this.dropPress(); return }
    this.press = null
    this.pan = null
    if (!g.moved) { g.tap(); return }
    if (g.kind === 'move') { this.changed(); this.onSelect(this.selected) }
    else if (g.kind === 'band' && p) {
      const l = this.activeLayer
      const got = inBand(p, g.from, g.at, (k) => this.showLayer[k] && (l === 'archi' || l === k), this.showFurniture && l === 'archi')
      this.setGroup([...(this.selected ? [this.selected] : this.multi), ...got])
    }
  }
  private dropPress() {
    const g = this.press
    this.press = null
    if (!g) return
    this.pan = null
    g.g?.reset()
    this.render()
    if (g.g) this.onDrag()
  }

  /** Éléments choisis ensemble : leur contour, le cadre du groupe et la croix qui le déplace. */
  private drawGroup(p: Project) {
    const px = this.px(), touch = matchMedia('(pointer: coarse)').matches, on = new Set(this.multi)
    const g = el('g', { class: 'group-sel' }, this.svg), off = { 'pointer-events': 'none' }
    if (on.size) {
      const look = { ...off, fill: SEL_COLOR, 'fill-opacity': 0.22, stroke: SEL_COLOR, 'stroke-width': 2.2 * px, 'stroke-linejoin': 'round' }
      for (const f of p.furniture ?? []) if (on.has(f.id) && this.showFurniture) {
        if (isOval(f.type)) el('ellipse', { ...look, rx: f.w / 2, ry: f.d / 2, transform: `translate(${f.x} ${f.z}) rotate(${f.rot})` }, g)
        else el('polygon', { ...look, points: furnCorners(f).map((q) => `${q.x},${q.z}`).join(' ') }, g)
      }
      for (const q of archShapes(p, this.multi)) el('polygon', { ...look, 'fill-opacity': 0.55, points: q.map((c) => `${c.x},${c.z}`).join(' ') }, g)
      for (const q of p.photos ?? []) if (on.has(q.id)) el('circle', { ...off, cx: q.x, cy: q.z, r: 7 * px, fill: SEL_COLOR, 'fill-opacity': 0.35, stroke: SEL_COLOR, 'stroke-width': 2 * px }, g)
      const b = groupBox(p, this.multi)
      if (b) {
        const m = 12 * px, x = b.x0 - m, y = b.z0 - m, w = b.x1 - b.x0 + 2 * m, h = b.z1 - b.z0 + 2 * m
        el('rect', { ...off, x, y, width: w, height: h, rx: 6 * px, fill: 'none', stroke: '#B4622B', 'stroke-width': 1.5 * px, 'stroke-dasharray': `${6 * px} ${4 * px}` }, g)
        // la croix se tient au-dessus du cadre, sinon dessous, toujours dans la vue
        const R = 12 * px, gap = (touch ? 26 : 20) * px, lim = (v: number, a: number, z: number) => Math.max(a, Math.min(z, v))
        // assez bas pour que le message du geste reste sous la barre d'outils
        const roof = this.vb.y + (touch ? 132 : 112) * px, up = y - gap > roof, q = { x: lim(x + w / 2, this.vb.x + 2 * R, this.vb.x + this.vb.w - 2 * R), z: lim(up ? y - gap : y + h + gap, roof, this.vb.y + this.vb.h - 3 * R) }
        const k = el('g', { 'data-gm': 1, transform: `translate(${q.x} ${q.z})`, class: 'wh' }, g), c = (n: number) => n * px
        el('title', {}, k).textContent = 'Déplacer tout le groupe'
        el('circle', { r: (touch ? 24 : 16) * px, fill: 'transparent' }, k)
        el('circle', { r: R, fill: '#B4622B', stroke: '#fff', 'stroke-width': 2 * px }, k)
        const arm = [0, 90, 180, 270].map((a) => { const t = (a * Math.PI) / 180, P = (s: number, o: number) => `${c(s * Math.cos(t) - o * Math.sin(t))} ${c(s * Math.sin(t) + o * Math.cos(t))}`; return `M 0 0 L ${P(6.5, 0)} M ${P(4.3, -2.2)} L ${P(6.5, 0)} L ${P(4.3, 2.2)}` }).join(' ')
        el('path', { d: arm, fill: 'none', stroke: '#fff', 'stroke-width': 1.7 * px, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, k)
        if (this.press?.text) this.pill(el('g', off, g), q, this.press.text, !!this.press.stop)
      }
    } else if (this.press?.kind === 'move' && this.press.text) this.pill(el('g', off, g), this.press.at, this.press.text, !!this.press.stop)
    const d = this.press
    if (d?.kind === 'band' && d.moved) el('rect', { ...off, x: Math.min(d.from.x, d.at.x), y: Math.min(d.from.z, d.at.z), width: Math.abs(d.at.x - d.from.x), height: Math.abs(d.at.z - d.from.z), fill: '#1D8494', 'fill-opacity': 0.12, stroke: '#1D8494', 'stroke-width': 1.5 * px, 'stroke-dasharray': `${5 * px} ${3 * px}` }, g)
  }

  /** Une ouverture posée plus étroite que d'habitude, faute de place : on le dit. */
  private shrunk(p: Project, id: string, cat: 'door' | 'window' | 'opening') {
    const w = surfaceOf(p, id)?.width ?? 9, std = { door: 0.83, window: 1.2, opening: 0.9 }[cat]
    if (w < std - 0.005) this.onNotice(`Largeur réduite à ${Math.round(w * 100)} cm : c'est la place libre sur ce mur.`)
  }

  private startSlide(p: Project, id: string, w: P2, oh: OpenHandle = 'move', sh: SecHandle = 'm') {
    const s = p.sections?.find((x) => x.id === id), g = s ? new SectionDrag(p, s, sh, w) : OpenDrag.start(p, id, oh, w)
    this.slide = g && { g, from: w }
    return !!g
  }
  private dropSlide() {
    const g = this.slide?.g
    this.slide = null
    if (!g?.moved) return
    g.reset()
    this.render()
    this.onDrag()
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
    if (this.press) { this.movePress(p, e); if (this.press.kind !== 'pan') return }
    if (this.pan) {
      if (this.tap && Math.hypot(e.clientX - this.tap.x, e.clientY - this.tap.y) > 7) this.tap = null
      const k = this.vb.w / this.svg.clientWidth
      this.vb.x = this.pan.vx - (e.clientX - this.pan.sx) * k
      this.vb.y = this.pan.vy - (e.clientY - this.pan.sy) * k
      this.applyViewBox()
      return
    }
    // un doigt qui tremble ne déplace rien
    if (this.tap && Math.hypot(e.clientX - this.tap.x, e.clientY - this.tap.y) > (e.pointerType === 'mouse' ? 3 : 7)) this.tap = null
    if (this.tap && (this.drag || this.slide)) return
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
    if (this.slide) { this.slide.g.move(w, this.vb.w / Math.max(1, this.svg.clientWidth)); this.render(); this.onDrag(); return }
    if (this.size) { this.sizeFurn(p, w, e.shiftKey); return }
    if (this.room) { this.moveRoom(w, e.shiftKey); return }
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
    if (this.press) { this.upPress(e); return }
    if (this.pull !== null) { this.pull = null; this.onPart(this.part, false); return }
    const tap = this.tap
    this.tap = null
    if (tap) this.lastTap = e.type === 'pointerup' ? { x: e.clientX, y: e.clientY, at: Date.now() } : null
    if (this.slide) {
      const { moved } = this.slide.g
      if (moved && e.type === 'pointercancel') { this.dropSlide(); return }
      this.slide = null
      if (moved) { this.stack = []; this.changed(); this.onSelect(this.selected); return }
    }
    if (tap?.next && e.type === 'pointerup' && !this.wall) { this.drag = null; this.pan = null; this.select(tap.next); return }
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
    if (this.room) {
      if (this.room.moved && e.type === 'pointercancel') { this.dropRoom(); return }
      const { moved } = this.room
      this.room = null
      if (moved) { this.changed(); this.onSelect(this.selected) }
      return
    }
    if (this.route) { this.dropPoint(p); return }
    if (this.drag && this.dragMoved) { this.stack = []; this.changed() }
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

  /** Pastille de texte au-dessus d'un geste, gardée dans la vue. */
  private pill(g: Element, q: P2, text: string, stop: boolean) {
    const px = this.vb.w / Math.max(1, this.host.clientWidth), s = Math.min(13 * px, (this.vb.w - 16 * px) / (text.length * 0.56 + 3.4)), w = text.length * s * 0.56 + s * 1.4
    const x = Math.max(this.vb.x + w / 2 + s, Math.min(this.vb.x + this.vb.w - w / 2 - s, q.x)), y = q.z - (matchMedia('(pointer: coarse)').matches ? 58 : 38) * px
    el('rect', { x: x - w / 2, y: y - s, width: w, height: s * 2, rx: s * 0.6, fill: stop ? '#B3372B' : '#0B2A30' }, g)
    el('text', { x, y, 'font-size': s, 'font-weight': 600, fill: '#fff', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, g).textContent = text
  }

  /** Poignées de l'ouverture, de la niche ou de la ligne de coupe choisie : la croix la déplace, les carrés règlent ses bouts. */
  private drawSlideHandles(p: Project) {
    if (this.tool.kind !== 'select' || this.activeLayer !== 'archi' || !this.selected) return
    const s = p.sections?.find((x) => x.id === this.selected), t = s ? null : editTarget(p, this.selected)
    if (!s && !t) return
    const px = this.vb.w / Math.max(1, this.host.clientWidth), touch = matchMedia('(pointer: coarse)').matches, R = 10 * px
    const g = el('g', { class: 'slide-handles' }, this.svg)
    const knob = (attr: string, h: string, q: P2, u: P2, label: string, main: boolean) => {
      const k = el('g', { [attr]: h, transform: `translate(${q.x} ${q.z}) rotate(${(Math.atan2(u.z, u.x) * 180) / Math.PI})`, class: 'wh' }, g)
      el('title', {}, k).textContent = label
      el('circle', { r: (touch ? 20 : 14) * px, fill: 'transparent' }, k)
      if (main) el('circle', { r: R, fill: '#B4622B', stroke: '#fff', 'stroke-width': 2 * px }, k)
      else el('rect', { x: -R * 0.8, y: -R * 0.8, width: R * 1.6, height: R * 1.6, rx: R * 0.35, fill: '#fff', stroke: '#1D8494', 'stroke-width': 2 * px }, k)
      const a = 5 * px, b = 2.6 * px
      el('path', { d: `M ${-a} 0 H ${a} M ${-a + b} ${-b} L ${-a} 0 L ${-a + b} ${b} M ${a - b} ${-b} L ${a} 0 L ${a - b} ${b}`, fill: 'none', stroke: main ? '#fff' : '#1D8494', 'stroke-width': 1.9 * px, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, k)
    }
    let c: P2
    if (t) {
      const { pc, rect: r } = t, o = (pc.off0 + pc.off1) / 2, gap = 22 * px
      c = at(pc, (r.s0 + r.s1) / 2, o)
      knob('data-oh', 's0', at(pc, r.s0 - gap, o), pc.u, 'Tirer ce bord', false)
      knob('data-oh', 's1', at(pc, r.s1 + gap, o), pc.u, 'Tirer ce bord', false)
      knob('data-oh', 'move', c, pc.u, 'Déplacer le long du mur, ou vers un autre mur', true)
    } else {
      const d = sectionDims(p, s!), [k0, k1] = this.visible(s!.a, d.u, d.L, 24 * px), q = (k: number) => ({ x: s!.a.x + d.u.x * k, z: s!.a.z + d.u.z * k })
      // la croix reste dans la partie visible de la ligne, les bouts un peu en retrait des flèches
      c = q((k0 + k1) / 2)
      const inset = Math.min(20 * px, (k1 - k0) / 5)
      knob('data-sh', 'a', q(k0 + inset), d.u, 'Allonger ou faire pivoter', false)
      knob('data-sh', 'b', q(k1 - inset), d.u, 'Allonger ou faire pivoter', false)
      knob('data-sh', 'm', c, d.n, 'Déplacer la ligne de coupe', true)
    }
    const sl = this.slide?.g
    if (sl?.moved && sl.text) this.pill(g, c, sl.text, sl.stop)
  }
  /** Partie d'une ligne qui se voit à l'écran, barre d'outils exclue. */
  private visible(a: P2, u: P2, L: number, m: number): [number, number] {
    const bar = this.host.parentElement?.querySelector('.plan-ctrl')?.getBoundingClientRect(), k = this.vb.w / Math.max(1, this.svg.clientWidth)
    const top = bar?.height ? Math.max(0, bar.bottom - this.host.getBoundingClientRect().top) * k : 0
    // sur téléphone, la fiche repliée couvre le bas du plan
    const sheet = this.host.parentElement?.querySelector('.inspector.folded h4')?.getBoundingClientRect(), low = sheet ? Math.max(0, this.host.getBoundingClientRect().bottom - sheet.top) * k : 0
    let k0 = 0, k1 = L
    for (const [o, d, lo, hi] of [[a.x, u.x, this.vb.x + m, this.vb.x + this.vb.w - m], [a.z, u.z, this.vb.y + top + m, this.vb.y + this.vb.h - low - m]]) {
      if (Math.abs(d) < 1e-9) continue
      const s = [(lo - o) / d, (hi - o) / d].sort((x, y) => x - y)
      k0 = Math.max(k0, s[0]); k1 = Math.min(k1, s[1])
    }
    return k1 - k0 > m ? [k0, k1] : [0, L]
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
    if (wd?.text) this.pill(g, wd.h === 'm' ? at(f.L / 2) : at(wd.h[1] === '0' ? 0 : f.L), wd.text, wd.stop)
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
      g.text = [`${isRound(f.type) ? 'Ø ' : ''}${cm(wide ? f.w : f.d)} cm`, r.limit ?? r.note].filter(Boolean).join(' · ')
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
    const wide = isRound(f.type) ? 'Changer le diamètre' : 'Changer la largeur', deep = isRound(f.type) ? wide : 'Changer la profondeur'
    knob('s0', at(-hs, 0), wide, pull)
    knob('s1', at(hs, 0), wide, pull)
    knob('t0', at(0, -ht), deep, pull)
    knob('t1', at(0, ht), deep, pull)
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

  // ---- pièce entière ----

  private moveRoom(w: P2, free: boolean) {
    const d = this.room!, k = this.px(), m = { x: w.x - d.from.x, z: w.z - d.from.z }
    if (!d.moved && Math.hypot(m.x, m.z) < 4 * k) return
    d.moved = true
    if (d.turn) {
      const c = d.g.pivot, o = { x: d.from.x - c.x, z: d.from.z - c.z }, q = { x: w.x - c.x, z: w.z - c.z }
      const r = d.g.turn((Math.atan2(o.x * q.z - o.z * q.x, o.x * q.x + o.z * q.z) * 180) / Math.PI, free)
      d.text = [`Tournée de ${(Math.round(r.deg * 10) / 10).toLocaleString('fr-FR')}°`, r.note].filter(Boolean).join(' · ')
    } else {
      const r = d.g.move(m.x, m.z, free ? 0 : Math.min(0.15, 10 * k))
      d.text = [`Déplacée de ${fm(Math.hypot(r.by.x, r.by.z))} m`, r.note].filter(Boolean).join(' · ')
    }
    this.render()
    this.onDrag()
  }
  private dropRoom() {
    const d = this.room
    this.room = null
    if (!d) return
    d.g.reset()
    this.render()
    if (d.moved) this.onDrag()
  }
  /** Croix au milieu de la pièce choisie, sous son nom, et flèche ronde vers un coin. */
  private drawRoomHandles(p: Project) {
    const r = p.rooms.find((x) => x.id === this.selected), c = r && roomPivot(r)
    if (!r || !c || this.tool.kind !== 'select' || this.activeLayer !== 'archi') return
    const px = this.px(), touch = matchMedia('(pointer: coarse)').matches, R = 12 * px, n = (v: number) => v * px
    const g = el('g', { class: 'room-handles' }, this.svg), line = { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
    const poly = roomPoly(r)!, d = this.room
    // sous l'étiquette, ou au bord bas de la pièce si elle est trop petite
    const low = Math.max(...poly.map((v) => v[2])), right = Math.max(...poly.map((v) => v[0])), lab = roomLabelPoint(r)
    const M = { x: lab.x, z: Math.max(lab.z + n(46), Math.min(lab.z + 0.75, low - n(30))) }
    const T = d?.turn ? this.roomSpin(d) : { x: Math.max(right + n(touch ? 26 : 20), M.x + n(60)), z: M.z }
    const knob = (k: string, q: P2, label: string) => {
      const e = el('g', { 'data-rk': k, transform: `translate(${q.x} ${q.z})`, class: 'wh' }, g)
      el('title', {}, e).textContent = label
      el('circle', { r: n(touch ? 24 : 16), fill: 'transparent' }, e)
      return e
    }
    if (!d?.turn) {
      const e = knob('move', M, 'Déplacer toute la pièce')
      el('circle', { r: R, fill: '#B4622B', stroke: '#fff', 'stroke-width': n(2) }, e)
      const arm = [0, 90, 180, 270].map((a) => { const t = (a * Math.PI) / 180, P = (s: number, o: number) => `${n(s * Math.cos(t) - o * Math.sin(t))} ${n(s * Math.sin(t) + o * Math.cos(t))}`; return `M 0 0 L ${P(6.5, 0)} M ${P(4.3, -2.2)} L ${P(6.5, 0)} L ${P(4.3, 2.2)}` }).join(' ')
      el('path', { ...line, d: arm, stroke: '#fff', 'stroke-width': n(1.7) }, e)
    }
    if (!d || d.turn) {
      const e = knob('turn', T, 'Tourner toute la pièce'), s = n(4.6)
      el('circle', { r: n(10.5), fill: '#fff', stroke: SEL_COLOR, 'stroke-width': n(2) }, e)
      el('path', { ...line, stroke: '#7A3B14', 'stroke-width': n(1.8), d: `M ${s * 0.87} ${-s * 0.5} A ${s} ${s} 0 1 0 ${s} ${s * 0.25} M ${n(4.9)} ${n(-6)} L ${n(4.3)} ${n(-2)} L ${n(0.5)} ${n(-2.8)}` }, e)
    }
    if (d?.text) this.pill(el('g', { 'pointer-events': 'none' }, g), d.turn ? T : M, d.text, false)
  }
  private roomSpin(d: NonNullable<PlanEditor['room']>): P2 {
    const a = (d.g.step.deg * Math.PI) / 180, c = d.g.pivot, o = { x: d.from.x - c.x, z: d.from.z - c.z }
    return { x: c.x + o.x * Math.cos(a) - o.z * Math.sin(a), z: c.z + o.x * Math.sin(a) + o.z * Math.cos(a) }
  }
  /** Fait glisser le plan si la fiche posée dessus cache la croix de la pièce choisie. */
  showCross() {
    const c = this.svg.querySelector('[data-rk="move"] circle')?.getBoundingClientRect(), q = this.host.parentElement?.querySelector('.inspector')?.getBoundingClientRect()
    if (!c || !q?.height || this.room || this.pan || this.drag || c.left > q.right || c.right < q.left) return
    const over = c.bottom + 6 - q.top
    if (over <= 0 || c.top > this.host.getBoundingClientRect().bottom) return
    this.vb = { ...this.vb, y: this.vb.y + over * this.px() }
    this.render()
  }
  /** Recadre le plan si cette pièce sort de la vue (une copie posée à côté, par exemple). */
  showRoom(id: string) {
    const r = this.project()?.rooms.find((x) => x.id === id), P = r && roomPoly(r), wrap = this.host.parentElement, h = this.host.getBoundingClientRect()
    if (!P || !h.width || !h.height) return
    // zone libre du plan, entre la barre d'outils et la fiche ou le message posés dessus
    const covers = [wrap?.querySelector('.inspector'), document.querySelector('.toast')].flatMap((e) => { const q = e?.getBoundingClientRect(); return q?.height && q.top > h.top && q.top < h.bottom && q.left < h.right && q.right > h.left ? [q.top] : [] })
    const top = Math.max(h.top, wrap?.querySelector('.plan-ctrl')?.getBoundingClientRect().bottom ?? 0) + 8, low = Math.min(h.bottom, ...covers) - 8
    const xs = P.map((v) => v[0]), zs = P.map((v) => v[2]), k0 = this.px(), w = h.width - 16, free = low - top
    if (free < 60) return
    // les deux poignées dépassent un peu de la pièce
    const x0 = Math.min(...xs) - 0.3, x1 = Math.max(...xs) + 0.3 + 40 * k0, z0 = Math.min(...zs) - 0.3, z1 = Math.max(...zs) + 0.3
    const k = Math.max(k0, (x1 - x0) / w, (z1 - z0) / free), inside = (lo: number, hi: number, a: number, b: number) => (lo < a ? lo - a : hi > b ? hi - b : 0)
    // même centre si la vue doit s'élargir, puis glissement juste suffisant
    let x = this.vb.x + (this.vb.w - h.width * k) / 2, y = this.vb.y + (this.vb.h - h.height * k) / 2
    x += inside(x0, x1, x + 8 * k, x + (8 + w) * k)
    y += inside(z0, z1, y + (top - h.top) * k, y + (low - h.top) * k)
    if (k === k0 && x === this.vb.x && y === this.vb.y) return
    this.vb = { x, y, w: h.width * k, h: h.height * k }
    this.render()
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
    this.multi = []
    this.multiMode = false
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
    const f = this.selectedFurniture(), p = this.project()
    if (p && this.multi.length) {
      if (turnGroup(p, this.multi, deg)) this.changed(); else this.onNotice('Seuls des meubles peuvent tourner ensemble.')
      return
    }
    if (p && this.selected && p.rooms.some((r) => r.id === this.selected)) { this.onRoomTurn(this.selected, deg); return }
    if (!f) return
    f.rot = ((f.rot + deg) % 360 + 360) % 360
    this.changed()
  }

  duplicateSelected() {
    const p = this.project()
    if (p && this.selected && p.rooms.some((r) => r.walls.some((w) => w.id === this.selected))) { this.onWallDuplicate(this.selected); return }
    if (p && this.selected && p.rooms.some((r) => r.id === this.selected)) { this.onRoomDuplicate(this.selected); return }
    if (p && this.multi.length) {
      const l = duplicateGroup(p, this.multi)
      if (!l.length) { this.onNotice('Rien à copier : une photo ne se duplique pas, et la copie d’un mur a besoin de place.'); return }
      this.setGroup(l)
      this.changed()
      return
    }
    const sec = p && this.selected ? duplicateSection(p, this.selected) : null
    if (sec) { this.stack = []; this.select(sec.id); this.changed(); return }
    const f = this.selectedFurniture()
    if (p && !f && this.selected && editTarget(p, this.selected)) {
      const c = duplicateNear(p, this.selected)
      if (!c) { this.onNotice('Aucun mur n’a la place pour une copie.'); return }
      if (c.elsewhere) this.onNotice('Ce mur est plein : la copie est posée sur un mur proche. Glissez-la où vous voulez.')
      this.select(c.id)
      this.changed()
      return
    }
    if (p && !f && this.selected && isLoose(p, this.selected)) {
      const c = duplicateOne(p, this.selected)
      if (!c) { this.onNotice('Une photo ne se duplique pas.'); return }
      if (c.far) this.onNotice('Peu de place ici : la copie est posée au plus près. Glissez-la où vous voulez.')
      this.select(c.id)
      this.changed()
      return
    }
    if (!p || !f) return
    const c = { ...f, id: crypto.randomUUID(), x: f.x + 0.3, z: f.z + 0.3 }
    p.furniture = [...(p.furniture ?? []), c]
    this.select(c.id)
    this.changed()
  }

  deleteSelected() {
    const p = this.project()
    if (p && this.multi.length) {
      removeGroup(p, this.multi)
      this.select(null)
      this.changed()
      return
    }
    if (!p || !this.selected) return
    const id = this.selected
    if (p.rooms.some((r) => r.walls.some((w) => w.id === id))) { this.onWallDelete(id); return }
    if (p.rooms.some((r) => r.id === id)) {
      if (!confirm('Supprimer cette pièce et ses murs ?')) return
      p.rooms = p.rooms.filter((r) => r.id !== id)
    }
    removeGroup(p, [id])
    p.sections = (p.sections ?? []).filter((s) => s.id !== id)
    removeElement(p, id)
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
      const sel = n.id === this.selected || this.multi.includes(n.id)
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
      const on = e.id === this.selected || this.multi.includes(e.id)
      const g2 = el('g', { 'data-id': e.id, transform: `translate(${e.x} ${e.z})`, opacity: layerOpacity(e.layer), class: 'eq' }, this.svg)
      if (on) el('circle', { r: r * 1.75, fill: selColorOf(e.layer), 'fill-opacity': 0.35, stroke: selColorOf(e.layer), 'stroke-width': r * 0.25 }, g2)
      const glyph = plumbGlyph(p, e, r, { sw: r * (on ? 0.4 : 0.2), fill: '#fff' })
      if (glyph) { const gg = el('g', {}, g2); gg.innerHTML = glyph; continue }
      const shape = e.layer === 'elec'
        ? el('circle', { r, fill: isSrc ? (def?.color ?? '#000') + '26' : '#fff', stroke: def?.color ?? '#000', 'stroke-width': r * 0.2 }, g2)
        : el('rect', { x: -r, y: -r, width: 2 * r, height: 2 * r, rx: r * 0.3, fill: isSrc ? (def?.color ?? '#000') + '26' : '#fff', stroke: def?.color ?? '#000', 'stroke-width': r * 0.2 }, g2)
      if (on) shape.setAttribute('stroke-width', String(r * 0.45))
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
    this.drawSlideHandles(p)
    this.drawFurnHandles()
    this.drawRoomHandles(p)
    this.drawRouteHandles()
    if (this.multi.length || this.press) this.drawGroup(p)
    this.drawNudge()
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
