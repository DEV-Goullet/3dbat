// Correction des ouvertures et des niches dans la vue 3D : poignées à tirer, cotes à toucher.
// Les poignées sont des éléments de la page placés par-dessus la 3D : larges au doigt, et la vue ne tourne pas quand on les tire.
import * as THREE from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import type { Project } from './types'
import type { Viewer3D } from './view3d'
import { at, frenchOf } from './arch'
import { applyRect, dimsOf, dragRect, editTarget, handlesOf, setDim, type DimKey, type EditTarget, type Guide, type Handle, type OpKind, type Rect, OP_NAME } from './edit'
import { ic } from './icons'
import { numPad } from './numpad'

export interface Edit3DHooks {
  /** modification terminée : enregistrer (une seule étape d'annulation) et redessiner */
  commit(): void
  /** pendant un geste : le plan de la vue double suit */
  live(): void
  close(): void
  remove(id: string): void
  duplicate(id: string): void
  setKind(id: string, k: OpKind): void
  hinge(id: string): void
  side(id: string): void
  undo(): void
  redo(): void
  history(): { undo: boolean; redo: boolean }
}

const TITLE: Record<Handle, string> = { s0: 'Tirer ce bord', s1: 'Tirer ce bord', y0: 'Tirer le bas', y1: 'Tirer le haut', move: 'Déplacer', d: 'Régler la profondeur' }
const DIM_TITLE: Record<DimKey, string> = { w: 'Largeur', h: 'Hauteur', b: 'Hauteur depuis le sol', d: 'Profondeur', l: 'Distance au bout du mur', r: 'Distance au bout du mur' }
const DIM_OF: Record<Handle, DimKey> = { s0: 'w', s1: 'w', y0: 'h', y1: 'h', move: 'l', d: 'd' }
const cmTxt = (v: number) => `${(Math.round(v * 1000) / 10).toLocaleString('fr-FR')} cm`
/** « 120 » ou « 120 cm » en centimètres, « 1,2 m » en mètres. */
export function parseCm(s: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(cm|m)?\s*$/i.exec(s)
  if (!m) return null
  const v = parseFloat(m[1].replace(',', '.'))
  return m[2]?.toLowerCase() === 'm' ? v : v / 100
}
const coarse = () => matchMedia('(pointer: coarse)').matches
const same = (a: Rect, b: Rect) => (['s0', 's1', 'y0', 'y1', 'd'] as const).every((k) => Math.abs(a[k] - b[k]) < 1e-6)

interface Drag { h: Handle; pid: number; x: number; y: number; from: Rect; ray0: THREE.Ray; origin: THREE.Vector3; pxm: number; tol: number; shift: boolean; cx: number; cy: number }

export class Edit3D {
  private t: EditTarget | null = null
  private r: Rect | null = null
  private p: Project | null = null
  private root = document.createElement('div')
  private bar = document.createElement('div')
  private bubble = document.createElement('div')
  private pad = document.createElement('div')
  private knobs = new Map<Handle, HTMLButtonElement>()
  private dims = new Map<DimKey, HTMLButtonElement>()
  private drag: Drag | null = null
  private pending = 0
  private lastHandle: Handle | null = null
  private field: { k: DimKey; before: Rect; text: string; input: HTMLInputElement | null } | null = null
  private guide: LineSegments2 | null = null
  private mat = new LineMaterial({ color: 0x0a84ff, linewidth: 2, depthTest: false, transparent: true })

  constructor(private v: Viewer3D, private host: HTMLElement, private on: Edit3DHooks) {
    this.root.className = 'e3d'
    this.root.hidden = true
    this.bar.className = 'e3d-bar'
    this.bubble.className = 'e3d-bubble'
    this.bubble.hidden = true
    this.pad.className = 'e3d-pad'
    this.pad.hidden = true
    for (const h of ['s0', 's1', 'y0', 'y1', 'd', 'move'] as Handle[]) {
      const b = document.createElement('button')
      b.className = `e3d-h ${h}`
      b.dataset.h = h
      b.title = TITLE[h]
      b.setAttribute('aria-label', TITLE[h])
      b.innerHTML = h === 'move' ? ic('move', 16) : ''
      b.addEventListener('pointerdown', (e) => this.start(e, h))
      b.addEventListener('pointermove', (e) => this.moveTo(e))
      b.addEventListener('pointerup', (e) => { if (this.drag?.pid === e.pointerId) this.end() })
      b.addEventListener('pointercancel', () => this.cancel())
      b.addEventListener('keydown', (e) => this.nudge(e, h))
      this.knobs.set(h, b)
      this.root.append(b)
    }
    for (const k of ['w', 'h', 'b', 'd', 'l', 'r'] as DimKey[]) {
      const b = document.createElement('button')
      b.className = `e3d-c ${k}`
      b.dataset.k = k
      b.title = `${DIM_TITLE[k]} : toucher pour taper la mesure`
      b.addEventListener('click', () => this.edit(k))
      this.dims.set(k, b)
      this.root.append(b)
    }
    this.root.append(this.bubble, this.bar, this.pad)
    host.append(this.root)
    window.addEventListener('keydown', (e) => this.key(e), true)
  }

  get active() { return !!this.t }
  get id() { return this.t?.id ?? null }

  /** Choisit l'élément à modifier (null pour finir). focus : rapproche la vue si l'élément est trop petit pour ses poignées. */
  target(p: Project | null, id: string | null, focus = false) {
    if (this.drag) this.cancel()
    const again = !!id && this.t?.id === id
    this.closeField()
    this.p = p
    this.t = p && id ? editTarget(p, id) : null
    this.r = this.t ? { ...this.t.rect } : null
    if (!again) this.lastHandle = null
    this.root.hidden = !this.t
    this.setGuides([])
    if (!this.t) return
    const hs = handlesOf(this.t)
    for (const [h, b] of this.knobs) b.classList.toggle('off', !hs.includes(h))
    this.renderBar()
    if (focus && !again) this.focus()
    this.place()
  }

  private note = { text: '', until: 0 }
  private renderBar() {
    const t = this.t
    if (!t) return
    const msg = Date.now() < this.note.until ? this.note.text : undefined
    const h = this.on.history()
    const kind = t.kind === 'door' && this.p && frenchOf(this.p, t.id) ? 'french' : t.kind
    const kinds = t.kind === 'niche' ? '' : `<select class="e3d-kind" aria-label="Type d'ouverture">${(['door', 'french', 'window', 'opening'] as const).map((k) => `<option value="${k}"${k === kind ? ' selected' : ''}>${k === kind ? t.name : OP_NAME[k]}</option>`).join('')}</select>`
    this.bar.classList.toggle('long', kind === 'french')
    this.bar.innerHTML = `<div class="e3d-row"><span class="e3d-name">${ic({ door: 'door', french: 'french', window: 'window', opening: 'bay', niche: 'niche' }[kind], 18)}${kinds || '<b></b>'}</span>
      <button data-a="zoom" class="primary" title="Rapprocher la vue pour voir les poignées">${ic('zoomIn', 18)}<span>Zoom</span></button>
      <button data-a="undo" title="Annuler (Ctrl+Z)" aria-label="Annuler"${h.undo ? '' : ' disabled'}>${ic('undo', 18)}</button><button data-a="redo" title="Refaire (Ctrl+Y)" aria-label="Refaire"${h.redo ? '' : ' disabled'}>${ic('redo', 18)}</button>
      <button data-a="dup" title="Dupliquer sur le même mur" aria-label="Dupliquer">${ic('copy', 18)}</button><button data-a="del" class="danger" title="Supprimer" aria-label="Supprimer">${ic('trash', 18)}</button>
      <button data-a="ok" class="primary" title="Terminer (Échap)">${ic('check', 18)}OK</button></div>${t.kind === 'door' ? `<div class="e3d-row e3d-door"><button data-a="hinge" title="${kind === 'french' ? "Mettre la poignée sur l'autre vantail" : "Mettre les gonds de l'autre côté"}">${ic('flip', 17)}${kind === 'french' ? 'Côté de la poignée' : 'Côté des gonds'}</button><button data-a="side" title="Faire ouvrir la porte de l'autre côté du mur">${ic('refresh', 17)}Sens d'ouverture</button></div>` : ''}<p class="e3d-msg${msg ? ' warn' : ''}"></p>`
    const b = this.bar.querySelector('b')
    if (b) b.textContent = t.name
    this.bar.querySelector('.e3d-msg')!.textContent = msg ?? 'Tirez un rond, ou touchez une mesure pour la taper.'
    this.bar.querySelector<HTMLSelectElement>('.e3d-kind')?.addEventListener('change', (e) => this.on.setKind(t.id, (e.target as HTMLSelectElement).value as OpKind))
    const act: Record<string, () => void> = { zoom: () => this.focus(), undo: () => this.on.undo(), redo: () => this.on.redo(), dup: () => this.on.duplicate(t.id), hinge: () => this.on.hinge(t.id), side: () => this.on.side(t.id), del: () => this.on.remove(t.id), ok: () => { if (this.field) this.applyField(); this.on.close() } }
    this.bar.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => (x.onclick = act[x.dataset.a!]))
  }
  /** Message dans la barre, gardé quelques secondes même si la vue se redessine. */
  say(msg: string) { this.note = { text: msg, until: Date.now() + 4000 }; this.renderBar(); setTimeout(() => { if (Date.now() >= this.note.until && !this.drag) this.renderBar() }, 4100) }

  // ---- repères ----

  /** Point du mur : s le long du mur, y depuis le sol, off dans l'épaisseur. */
  private pt(s: number, y: number, off: number) { const q = at(this.t!.pc, s, off); return new THREE.Vector3(q.x, y, q.z) }
  /** Face où sont posées les poignées : côté creusé pour une niche, sinon côté de l'observateur. */
  private face() {
    const { pc, kind, side } = this.t!
    if (kind === 'niche') return side === 0 ? pc.off0 : pc.off1
    const c = this.v.camera.position, d = (c.x - pc.a.x) * pc.n.x + (c.z - pc.a.z) * pc.n.z
    return d > (pc.off0 + pc.off1) / 2 ? pc.off1 : pc.off0
  }
  private inward() { return this.t!.side === 0 ? 1 : -1 }
  private handlePos(h: Handle, r: Rect) {
    const f = this.face(), ms = (r.s0 + r.s1) / 2, my = (r.y0 + r.y1) / 2
    if (h === 's0' || h === 's1') return this.pt(r[h], my, f)
    if (h === 'y0' || h === 'y1') return this.pt(ms, r[h], f)
    if (h === 'd') return this.pt(r.s1, r.y0, f + this.inward() * r.d)
    return this.pt(ms, my, f)
  }
  private axis(h: 's' | 'y' | 'd') {
    const { u, n } = this.t!.pc
    return h === 's' ? new THREE.Vector3(u.x, 0, u.z) : h === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(n.x, 0, n.z).multiplyScalar(this.inward())
  }
  private screen(q: THREE.Vector3) {
    const v = q.clone().project(this.v.camera)
    return { x: ((v.x + 1) / 2) * this.host.clientWidth, y: ((1 - v.y) / 2) * this.host.clientHeight, front: v.z < 1 }
  }
  private rayAt(x: number, y: number) {
    const b = this.v.renderer.domElement.getBoundingClientRect(), rc = new THREE.Raycaster()
    rc.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, -((y - b.top) / b.height) * 2 + 1), this.v.camera)
    return rc.ray.clone()
  }

  // ---- gestes ----

  private start(e: PointerEvent, h: Handle) {
    e.preventDefault(); e.stopPropagation()
    if (!this.t || !this.p || this.drag || (e.pointerType === 'mouse' && e.button)) return
    if (this.field) this.applyField()
    const from = { ...this.r! }
    this.t.rect = from
    const origin = this.handlePos(h, from)
    // échelle au niveau de la poignée : mètres par pixel (mesurée face à l'écran)
    const dist = origin.distanceTo(this.v.camera.position), pxm = (2 * dist * Math.tan((this.v.camera.fov * Math.PI) / 360)) / Math.max(1, this.host.clientHeight)
    this.drag = { h, pid: e.pointerId, x: e.clientX, y: e.clientY, from, ray0: this.rayAt(e.clientX, e.clientY), origin, pxm, tol: Math.min(0.06, pxm * 9), shift: false, cx: e.clientX, cy: e.clientY }
    this.lastHandle = h
    const b = this.knobs.get(h)!
    try { b.setPointerCapture(e.pointerId) } catch { /* pointeur déjà relâché */ }
    b.focus({ preventScroll: true })
    this.root.classList.add('dragging')
    b.classList.add('on')
  }

  private moveTo(e: PointerEvent) {
    const d = this.drag
    if (!d || e.pointerId !== d.pid) return
    d.cx = e.clientX; d.cy = e.clientY; d.shift = e.shiftKey
    this.pending ||= requestAnimationFrame(() => { this.pending = 0; this.step() })
  }

  /** Déplacement le long d'un axe du mur, suivi au plus près du pointeur ; à l'écran si l'axe fuit vers l'œil. */
  private along(axis: THREE.Vector3, ray: THREE.Ray) {
    const d = this.drag!
    const param = (r: THREE.Ray) => {
      const w = d.origin.clone().sub(r.origin), b = axis.dot(r.direction), k = 1 - b * b
      return k < 0.03 ? null : (b * w.dot(r.direction) - w.dot(axis)) / k
    }
    const a = param(d.ray0), z = param(ray)
    if (a !== null && z !== null) return z - a
    return (d.cx - d.x - (d.cy - d.y)) * d.pxm
  }

  private step() {
    const d = this.drag, t = this.t, p = this.p
    if (!d || !t || !p) return
    const ray = this.rayAt(d.cx, d.cy)
    let ds = 0, dy = 0, dd = 0
    if (d.h === 'd') dd = this.along(this.axis('d'), ray)
    else if (d.h === 'y0' || d.h === 'y1') dy = this.along(this.axis('y'), ray)
    else if (d.h !== 'move') ds = this.along(this.axis('s'), ray)
    else {
      const n = this.axis('d'), plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, d.origin)
      const a = d.ray0.intersectPlane(plane, new THREE.Vector3()), b = ray.intersectPlane(plane, new THREE.Vector3())
      if (a && b && Math.abs(ray.direction.dot(n)) > 0.12) { b.sub(a); ds = b.dot(this.axis('s')); dy = b.y }
      else { ds = this.along(this.axis('s'), ray); dy = this.along(this.axis('y'), ray) }
      if (d.shift) { if (Math.abs(ds) > Math.abs(dy)) dy = 0; else ds = 0 } // Maj : une seule direction
    }
    if (![ds, dy, dd].every(Number.isFinite)) return
    const res = dragRect(t, d.h, ds, dy, dd, d.tol, this.r!)
    this.setGuides(res.guides)
    const k = DIM_OF[d.h], D = dimsOf(t, res.rect)
    this.bubble.textContent = [d.h === 'move' ? `${cmTxt(D.l)} | ${cmTxt(D.r)}` : `${DIM_TITLE[k]} ${cmTxt(D[k])}`, res.limit ?? res.guides[0]?.label].filter(Boolean).join(' · ')
    this.bubble.classList.toggle('stop', !!res.limit)
    this.bubble.hidden = false
    if (!same(res.rect, this.r!)) this.write(res.rect)
    this.place()
  }

  private write(r: Rect) {
    const t = this.t!
    this.r = { ...r }
    applyRect(this.p!, t, r)
    this.v.rebuildWalls(new Set(t.walls), t.id)
    this.on.live()
  }

  private stopDrag() {
    if (this.pending) { cancelAnimationFrame(this.pending); this.pending = 0 }
    const h = this.drag?.h
    this.drag = null
    if (h) this.knobs.get(h)!.classList.remove('on')
    this.root.classList.remove('dragging')
    this.bubble.hidden = true
    this.setGuides([])
  }

  private end() {
    const d = this.drag
    if (!d) return
    if (this.pending) { cancelAnimationFrame(this.pending); this.pending = 0; this.step() }
    this.stopDrag()
    if (!same(d.from, this.r!)) this.on.commit()
  }

  private cancel() {
    const d = this.drag
    if (!d) return
    this.stopDrag()
    if (!same(d.from, this.r!)) this.write(d.from)
  }

  /** Flèches du clavier sur une poignée : 1 cm par appui, 10 cm avec Maj. */
  private nudge(e: KeyboardEvent, h: Handle) {
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
    if (!dir || !this.t || this.drag) return
    e.preventDefault(); e.stopPropagation()
    const q = e.shiftKey ? 0.1 : 0.01, t = this.t
    t.rect = { ...this.r! }
    // à droite de l'écran, quel que soit le côté d'où on regarde le mur
    const o = this.handlePos(h, t.rect), flip = this.screen(o.clone().add(this.axis('s').multiplyScalar(0.1))).x < this.screen(o).x ? -1 : 1
    const horiz = h === 's0' || h === 's1' || h === 'move'
    const res = dragRect(t, h, horiz ? dir[0] * flip * q : 0, h === 's0' || h === 's1' ? 0 : dir[1] * q, h === 'd' ? (dir[0] + dir[1]) * q : 0, 1e-4)
    if (same(res.rect, t.rect)) return
    this.lastHandle = h
    this.write(res.rect)
    this.on.commit()
  }

  // ---- cotes à taper ----

  private edit(k: DimKey, text?: string) {
    const t = this.t, r = this.r
    if (!t || !r) return
    if (this.field) this.applyField()
    const b = this.dims.get(k)!
    this.field = { k, before: { ...r }, text: text ?? '', input: null }
    this.root.classList.add('typing')
    b.classList.add('on')
    if (coarse() && text === undefined) { numPad(this.pad, { title: DIM_TITLE[k], now: cmTxt(dimsOf(t, r)[k]), unit: 'cm', f: this.field, ok: () => this.applyField(), close: () => this.closeField() }); return }
    const i = document.createElement('input')
    i.className = 'e3d-in'
    i.inputMode = 'decimal'
    i.autocomplete = 'off'
    i.setAttribute('aria-label', `${DIM_TITLE[k]} en centimètres`)
    i.value = text ?? String(Math.round(dimsOf(t, r)[k] * 1000) / 10).replace('.', ',')
    this.field.input = i
    this.root.append(i)
    this.place()
    i.focus({ preventScroll: true })
    if (text === undefined) i.select()
    i.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter') this.applyField()
      if (e.key === 'Escape') this.closeField()
    })
    i.addEventListener('blur', () => { if (this.field?.input === i) this.applyField() })
  }

  private applyField() {
    const f = this.field, t = this.t
    if (!f || !t) return
    const raw = f.input ? f.input.value : f.text
    this.closeField()
    if (!raw.trim()) { if (!same(f.before, this.r!)) this.write(f.before); return }
    const v = parseCm(raw)
    if (v === null) { this.say('Mesure non comprise. Exemple : 120, ou 1,2 m.'); return }
    t.rect = { ...this.r! }
    // le bord opposé à la dernière poignée tirée reste en place ; sinon l'élément grandit autour de son centre
    const lh = this.lastHandle, anchor = f.k === 'h' ? (lh === 'y0' ? 'y1' : 'mid') : lh === 's0' ? 's1' : lh === 's1' ? 's0' : 'mid'
    const res = setDim(t, f.k, v, anchor)
    const moved = !same(res.rect, this.r!)
    if (moved) this.write(res.rect)
    if (moved || !same(f.before, this.r!)) this.on.commit()
    if (res.limit) this.say(res.limit)
  }

  private closeField() {
    const f = this.field
    this.field = null
    f?.input?.remove()
    this.pad.hidden = true
    this.root.classList.remove('typing')
    for (const b of this.dims.values()) b.classList.remove('on')
  }

  private key(e: KeyboardEvent) {
    if (!this.t || !this.host.offsetParent) return
    const tag = (e.target as HTMLElement).tagName
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
    const eat = () => { e.preventDefault(); e.stopImmediatePropagation() }
    if (this.drag) {
      if (e.key === 'Escape') { eat(); this.cancel(); return }
      // un nombre tapé pendant le geste remplace la mesure en cours
      if (/^\d$/.test(e.key)) {
        eat()
        const d = this.drag
        this.stopDrag()
        this.edit(DIM_OF[d.h], e.key)
        if (this.field) this.field.before = d.from
      }
      return
    }
    if (e.key === 'Escape') { eat(); if (this.field) this.closeField(); else this.on.close() }
    else if (e.key === 'Delete' || e.key === 'Backspace') { eat(); this.on.remove(this.t.id) }
  }

  // ---- affichage ----

  private setGuides(gs: Guide[]) {
    if (this.guide) { this.v.scene.remove(this.guide); this.guide.geometry.dispose(); this.guide = null }
    if (!gs.length || !this.t) return
    const f = this.face(), pos: number[] = []
    for (const g of gs) for (const q of g.axis === 'y' ? [this.pt(g.from - 0.15, g.at, f), this.pt(g.to + 0.15, g.at, f)] : [this.pt(g.at, g.from, f), this.pt(g.at, g.to, f)]) pos.push(...q.toArray())
    this.mat.resolution.set(this.host.clientWidth || 1, this.host.clientHeight || 1)
    this.guide = new LineSegments2(new LineSegmentsGeometry().setPositions(pos), this.mat)
    this.guide.renderOrder = 28
    this.v.scene.add(this.guide)
  }

  /** Taille de l'élément à l'écran (pixels). */
  private size() {
    const r = this.r!, f = this.face(), q = [[r.s0, r.y0], [r.s1, r.y0], [r.s1, r.y1], [r.s0, r.y1]].map(([s, y]) => this.screen(this.pt(s, y, f)))
    const L = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
    return { w: Math.min(L(q[0], q[1]), L(q[3], q[2])), h: Math.min(L(q[0], q[3]), L(q[1], q[2])), ok: q.every((k) => k.front && k.x > 20 && k.x < this.host.clientWidth - 20 && k.y > 60 && k.y < this.host.clientHeight - 60) }
  }

  /** Rapproche la vue quand les poignées se toucheraient ou sortiraient de l'écran. */
  focus() {
    const t = this.t, r = this.r
    if (!t || !r) return
    const s = this.size(), need = coarse() ? 118 : 96
    if (s.ok && s.w >= need && s.h >= need) return
    const c = this.pt((r.s0 + r.s1) / 2, (r.y0 + r.y1) / 2, this.face())
    const W = this.host.clientWidth, H = this.host.clientHeight, k = Math.tan((this.v.camera.fov * Math.PI) / 360)
    const w = r.s1 - r.s0, h = r.y1 - r.y0
    // assez loin pour voir l'élément entier, assez près pour séparer les poignées
    const fit = Math.max(h / (0.42 * 2 * k), w / (0.5 * 2 * k * (W / H))), close = (Math.min(w, h) * H) / (2 * k * need * 1.35)
    const dist = Math.max(0.9, Math.min(Math.max(fit, 1.2), Math.max(close, fit)))
    const dir = this.v.camera.position.clone().sub(c)
    if (this.v.xray) {
      // murs transparents : on se place presque en face, un peu de côté et au-dessus
      const n = this.axis('d'), u = this.axis('s'), sg = dir.dot(n) >= 0 ? 1 : -1, su = dir.dot(u) >= 0 ? 1 : -1
      dir.copy(n).multiplyScalar(sg).addScaledVector(u, su * 0.42).add(new THREE.Vector3(0, 0.28, 0))
    }
    const to = c.clone().addScaledVector(dir.normalize(), dist)
    to.y = Math.max(0.25, to.y)
    this.v.flyTo(c, to)
  }

  place() {
    const t = this.t, r = this.r
    if (!t || !r) return
    const hide = this.v.mode !== 'orbit' || this.v.after || this.v.split != null
    this.root.classList.toggle('away', hide)
    if (hide) return
    this.v.camera.updateMatrixWorld()
    const W = this.host.clientWidth, H = this.host.clientHeight
    const { w: pw, h: ph } = this.size()
    // far : l'élément entier est minuscule ; une étagère mince garde ses cotes
    const tight = Math.min(pw, ph) < 64, far = Math.max(pw, ph) < 64
    this.root.classList.toggle('tight', tight && !this.v.flying)
    const taken: { x: number; y: number; w: number; h: number }[] = []
    const vis = (e: HTMLElement, on: boolean) => { e.style.visibility = on ? '' : 'hidden' }
    const put = (e: HTMLElement, x: number, y: number) => { e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)` }
    const hs = handlesOf(t)
    const C = this.screen(this.handlePos('move', r))
    for (const h of hs) {
      const b = this.knobs.get(h)!, q = this.screen(this.handlePos(h, r)), on = this.drag?.h === h
      // vue de loin : seules les poignées qui ne se recouvrent pas restent
      const show = q.front && (on || !tight || h === 'move') && q.x > -10 && q.x < W + 10 && q.y > -10 && q.y < H + 10
      vis(b, show)
      if (!show) continue
      put(b, q.x, q.y)
      taken.push({ x: q.x, y: q.y, w: 26, h: 26 })
      if (h !== 'move' && h !== 'd') b.style.cursor = Math.abs(q.x - C.x) > Math.abs(q.y - C.y) ? 'ew-resize' : 'ns-resize'
      if (on) { const m = this.bubble.offsetWidth / 2 + 8; put(this.bubble, Math.max(m, Math.min(W - m, q.x)), Math.max(24, q.y - (coarse() ? 74 : 44))) }
    }
    // cotes : au-dessus, sur le côté, sous l'élément, puis les distances aux bouts du mur
    const f = this.face(), D = dimsOf(t, r), ms = (r.s0 + r.s1) / 2, my = (r.y0 + r.y1) / 2
    const S = (s: number, y: number, off = f) => this.screen(this.pt(s, y, off))
    const top = S(ms, r.y1), bot = S(ms, r.y0), floor = S(ms, 0)
    const a = S(r.s0, my), b = S(r.s1, my), side = a.x > b.x ? a : b
    const mid = (p: { x: number; y: number; front: boolean }, q: { x: number; y: number; front: boolean }) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, L: Math.hypot(p.x - q.x, p.y - q.y), front: p.front && q.front })
    type Spot = { x: number; y: number; ok: boolean }
    // plusieurs places par cote, de la meilleure à la dernière : une cote gênée par une poignée se pose ailleurs
    const other = side === a ? b : a, wide = (k: DimKey) => cmTxt(D[k]).length * 7.6 + 18, dir = side.x >= other.x ? 1 : -1
    const beside = (q: { x: number; y: number; front: boolean }, sg: number, dy = 0): Spot => ({ x: q.x + sg * (wide('h') / 2 + 18), y: q.y + dy, ok: q.front })
    const spots: Partial<Record<DimKey, Spot[]>> = {
      w: [{ x: top.x, y: top.y - 32, ok: top.front }, { x: bot.x, y: bot.y + 32, ok: bot.front && r.y0 < 0.02 }],
      h: [beside(side, dir), beside(other, -dir), beside(side, dir, -34), beside(side, dir, 34), beside(other, -dir, -34), beside(other, -dir, 34),
        ...[-0.25, 0.25].map((k) => { const q = S(ms, my + (r.y1 - r.y0) * k); return { x: q.x, y: q.y, ok: q.front && Math.min(pw, ph) > 110 } })],
    }
    if (t.kind !== 'door') { const m = mid(bot, floor); spots.b = [{ x: m.x, y: Math.max(m.y, bot.y + 32), ok: m.front && (r.y0 > 0.02) && m.L > 30 }] }
    if (t.kind === 'niche') { const q = S(r.s1, r.y0, f + this.inward() * r.d); spots.d = [{ x: q.x, y: q.y + 32, ok: q.front }] }
    const yl = t.kind === 'door' ? 0.05 : r.y0
    const L = mid(S(t.lim.s0, yl), S(r.s0, yl)), R = mid(S(r.s1, yl), S(t.lim.s1, yl))
    spots.l = [{ ...L, ok: L.front && D.l > 0.02 && L.L > 56 }]
    spots.r = [{ ...R, ok: R.front && D.r > 0.02 && R.L > 56 }]
    const br = this.bar.getBoundingClientRect(), hr = this.host.getBoundingClientRect()
    taken.push({ x: br.left - hr.left + br.width / 2, y: br.top - hr.top + br.height / 2, w: br.width, h: br.height })
    for (const [k, e] of this.dims) {
      const on = this.field?.k === k, text = cmTxt(D[k]), w = wide(k), h = 28
      const inside = (q: Spot) => q.ok && q.x > w / 2 && q.x < W - w / 2 && q.y > h / 2 && q.y < H - h / 2
      const free = (q: Spot) => !taken.some((o) => Math.abs(o.x - q.x) < (o.w + w) / 2 && Math.abs(o.y - q.y) < (o.h + h) / 2)
      const list = spots[k] ?? [], q = (!far || on ? list.find((c) => inside(c) && free(c)) ?? (on ? list.find(inside) : undefined) : undefined) ?? list[0]
      const show = !!q && (!far || on) && inside(q) && (on || free(q))
      vis(e, show)
      if (e.textContent !== text) e.textContent = text
      if (q) put(e, q.x, q.y)
      if (show) taken.push({ x: q!.x, y: q!.y, w, h })
      if (on && this.field!.input && q) put(this.field!.input, Math.max(50, Math.min(W - 50, q.x)), Math.max(20, Math.min(H - 20, q.y)))
    }
  }
}
