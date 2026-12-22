// Correction d'un mur dans la vue 3D : le déplacer, le faire pivoter, l'allonger, taper ses mesures.
import * as THREE from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import type { Project } from './types'
import type { Viewer3D } from './view3d'
import { parseCm } from './edit3d'
import { ic } from './icons'
import { numPad } from './numpad'
import { dragWall, resetWall, setWallDim, straighten, wallDims, wallTarget, type WallDim, type WallEdit, type WallHandle, type WallTarget } from './walls'

export interface Wall3DHooks {
  commit(): void
  live(): void
  close(): void
  /** composition, porteur, ajouter une ouverture */
  sheet(id: string): void
  undo(): void
  redo(): void
  history(): { undo: boolean; redo: boolean }
}

const HANDLES: WallHandle[] = ['e0', 'e1', 'h', 'r0', 'r1', 'm']
const DIMS: WallDim[] = ['a', 'w', 'i', 'o', 'h']
const TITLE: Record<WallHandle, string> = { m: 'Déplacer le mur', r0: 'Faire pivoter', r1: 'Faire pivoter', e0: 'Allonger ou raccourcir', e1: 'Allonger ou raccourcir', h: 'Régler la hauteur' }
const DIM_TITLE: Record<WallDim, string> = { w: 'Longueur', h: 'Hauteur', a: 'Travers', i: 'Distance au mur d’en face', o: 'Distance au mur d’en face' }
const nb = (v: number) => (Math.round(v * 10) / 10).toLocaleString('fr-FR', { useGrouping: false })
const txt = (k: WallDim, v: number) => (k === 'a' ? `${nb(v)}°` : `${nb(v * 100)} cm`)
const coarse = () => matchMedia('(pointer: coarse)').matches

interface Drag { h: WallHandle; pid: number; x: number; y: number; cx: number; cy: number; ray0: THREE.Ray; origin: THREE.Vector3; pxm: number; tol: number; moved: boolean }

export class Wall3D {
  private p: Project | null = null
  private t: WallTarget | null = null
  /** mur tel qu'il est maintenant (t : au début du geste) */
  private now: WallTarget | null = null
  private root = document.createElement('div')
  private bar = document.createElement('div')
  private bubble = document.createElement('div')
  private pad = document.createElement('div')
  private knobs = new Map<WallHandle, HTMLButtonElement>()
  private dims = new Map<WallDim, HTMLButtonElement>()
  private drag: Drag | null = null
  private pending = 0
  private last: 0 | 1 | null = null
  private field: { k: WallDim; text: string; input: HTMLInputElement | null } | null = null
  private note = { text: '', until: 0 }
  private lines: LineSegments2 | null = null
  private mat = new LineMaterial({ color: 0x1d8494, linewidth: 1.5, depthTest: false, transparent: true, dashed: true, dashSize: 0.08, gapSize: 0.06 })

  constructor(private v: Viewer3D, private host: HTMLElement, private on: Wall3DHooks) {
    this.root.className = 'e3d w3d'
    this.root.hidden = true
    this.bar.className = 'e3d-bar'
    this.bubble.className = 'e3d-bubble'
    this.bubble.hidden = true
    this.pad.className = 'e3d-pad'
    this.pad.hidden = true
    for (const h of HANDLES) {
      const b = document.createElement('button')
      b.className = `e3d-h ${h === 'm' ? 'move' : h[0] === 'r' ? 'turn' : ''}`
      b.dataset.w = h
      b.title = TITLE[h]
      b.setAttribute('aria-label', TITLE[h])
      b.innerHTML = h === 'm' ? ic('move', 16) : h[0] === 'r' ? ic('rotate', 15) : ''
      b.addEventListener('pointerdown', (e) => this.start(e, h))
      b.addEventListener('pointermove', (e) => this.moveTo(e))
      b.addEventListener('pointerup', (e) => { if (this.drag?.pid === e.pointerId) this.end() })
      b.addEventListener('pointercancel', () => this.cancel())
      b.addEventListener('keydown', (e) => this.nudge(e, h))
      this.knobs.set(h, b)
      this.root.append(b)
    }
    for (const k of DIMS) {
      const b = document.createElement('button')
      b.className = `e3d-c w${k}`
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

  target(p: Project | null, id: string | null, focus = false) {
    if (this.drag) this.cancel()
    const again = !!id && this.t?.id === id
    this.closeField()
    this.p = p
    this.t = this.now = p && id ? wallTarget(p, id) : null
    if (!again) this.last = null
    this.root.hidden = !this.t
    this.drawLines()
    if (!this.t) return
    this.renderBar()
    if (focus && !again) this.focus()
    this.place()
  }

  private renderBar() {
    const t = this.now
    if (!t) return
    const msg = Date.now() < this.note.until ? this.note.text : null, h = this.on.history(), off = wallDims(t).a !== null
    this.bar.innerHTML = `<div class="e3d-row"><span class="e3d-name">${ic('wall', 18)}<b></b></span>
      <button data-a="undo" title="Annuler (Ctrl+Z)" aria-label="Annuler"${h.undo ? '' : ' disabled'}>${ic('undo', 18)}</button><button data-a="redo" title="Refaire (Ctrl+Y)" aria-label="Refaire"${h.redo ? '' : ' disabled'}>${ic('redo', 18)}</button>
      <button data-a="sheet" title="Fiche du mur : ouvertures, composition" aria-label="Fiche du mur">${ic('layers', 18)}</button>
      <button data-a="ok" class="primary" title="Terminer (Échap)">${ic('check', 18)}OK</button></div>${off ? `<div class="e3d-row e3d-door"><button data-a="straight" class="go" title="Remettre le mur d'équerre avec le logement">${ic('compass', 17)}Redresser (${txt('a', wallDims(t).a!)} de travers)</button></div>` : ''}<p class="e3d-msg${msg ? ' warn' : ''}"></p>`
    this.bar.querySelector('b')!.textContent = `Mur · ${t.roomName}`
    this.bar.querySelector('.e3d-msg')!.textContent = msg ?? 'Croix : déplacer. Flèche ronde : pivoter.'
    const act: Record<string, () => void> = {
      straight: () => this.run((p, x) => straighten(p, x)), undo: () => this.on.undo(), redo: () => this.on.redo(),
      sheet: () => this.on.sheet(t.id), ok: () => { if (this.field) this.applyField(); this.on.close() },
    }
    this.bar.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => (x.onclick = act[x.dataset.a!]))
  }
  say(msg: string) { this.note = { text: msg, until: Date.now() + 4000 }; this.renderBar(); setTimeout(() => { if (Date.now() >= this.note.until && !this.drag) this.renderBar() }, 4100) }

  /** Modification en une fois : enregistrée si elle change quelque chose. */
  private run(f: (p: Project, t: WallTarget) => WallEdit) {
    if (!this.t || !this.p) return
    const before = JSON.stringify(this.p.rooms), r = f(this.p, this.t)
    if (JSON.stringify(this.p.rooms) !== before) this.on.commit()
    if (r.limit) this.say(r.limit)
  }

  // ---- repères ----

  private pt(s: number, y: number, off = 0) { const f = this.now!.f; return new THREE.Vector3(f.a.x + f.u.x * s + f.n.x * off, y, f.a.z + f.u.z * s + f.n.z * off) }
  private pos(h: WallHandle) {
    const { L, h: H } = this.now!.f
    if (h === 'm') return this.pt(L / 2, H * 0.5)
    if (h === 'h') return this.pt(L / 2, H)
    return this.pt(h[1] === '0' ? 0 : L, H * (h[0] === 'e' ? 0.35 : 0.8))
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

  private start(e: PointerEvent, h: WallHandle) {
    e.preventDefault(); e.stopPropagation()
    if (!this.t || !this.p || this.drag || (e.pointerType === 'mouse' && e.button)) return
    if (this.field) this.applyField()
    const origin = this.pos(h), dist = origin.distanceTo(this.v.camera.position)
    const pxm = (2 * dist * Math.tan((this.v.camera.fov * Math.PI) / 360)) / Math.max(1, this.host.clientHeight)
    this.drag = { h, pid: e.pointerId, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, ray0: this.rayAt(e.clientX, e.clientY), origin, pxm, tol: Math.min(0.08, pxm * 9), moved: false }
    if (h !== 'm' && h !== 'h') this.last = h[1] === '0' ? 0 : 1
    const b = this.knobs.get(h)!
    try { b.setPointerCapture(e.pointerId) } catch { /* pointeur déjà relâché */ }
    b.focus({ preventScroll: true })
    b.classList.add('on')
    this.root.classList.add('dragging')
  }
  private moveTo(e: PointerEvent) {
    const d = this.drag
    if (!d || e.pointerId !== d.pid) return
    d.cx = e.clientX; d.cy = e.clientY
    if (!d.moved && Math.hypot(d.cx - d.x, d.cy - d.y) < 3) return
    d.moved = true
    this.pending ||= requestAnimationFrame(() => { this.pending = 0; this.step() })
  }
  private along(axis: THREE.Vector3, ray: THREE.Ray) {
    const d = this.drag!
    const param = (r: THREE.Ray) => {
      const w = d.origin.clone().sub(r.origin), b = axis.dot(r.direction), k = 1 - b * b
      return k < 0.03 ? null : (b * w.dot(r.direction) - w.dot(axis)) / k
    }
    const a = param(d.ray0), z = param(ray)
    return a !== null && z !== null ? z - a : (d.cx - d.x - (d.cy - d.y)) * d.pxm
  }
  private step() {
    const d = this.drag, t = this.t, p = this.p
    if (!d || !t || !p) return
    const ray = this.rayAt(d.cx, d.cy), { u, n, a, b, L } = t.f
    const U = new THREE.Vector3(u.x, 0, u.z), N = new THREE.Vector3(n.x, 0, n.z)
    let v = 0
    if (d.h === 'm') v = this.along(N, ray)
    else if (d.h === 'h') v = this.along(new THREE.Vector3(0, 1, 0), ray)
    else if (d.h[0] === 'e') v = this.along(U, ray) * (d.h === 'e1' ? 1 : -1)
    else {
      // le bout tiré tourne autour de l'autre, à plat
      const c = d.h === 'r0' ? b : a, plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -d.origin.y)
      const p0 = d.ray0.intersectPlane(plane, new THREE.Vector3()), p1 = ray.intersectPlane(plane, new THREE.Vector3())
      if (p0 && p1 && Math.abs(ray.direction.y) > 0.12) {
        const q = { x: d.origin.x + p1.x - p0.x - c.x, z: d.origin.z + p1.z - p0.z - c.z }, o = { x: d.origin.x - c.x, z: d.origin.z - c.z }
        v = Math.atan2(o.x * q.z - o.z * q.x, o.x * q.x + o.z * q.z)
      } else v = Math.atan2(this.along(N, ray), L) * (d.h === 'r1' ? 1 : -1) * Math.sign(u.x * n.z - u.z * n.x)
      v = Math.max(-1.2, Math.min(1.2, v))
    }
    if (!Number.isFinite(v)) return
    const r = dragWall(p, t, d.h, v, d.tol)
    this.redraw()
    const D = wallDims(this.now!)
    const main = d.h === 'm' ? `Déplacé de ${nb(Math.abs(r.pose.d) * 100)} cm` : d.h[0] === 'r' ? (D.a === null ? '' : `De travers de ${txt('a', D.a)}`) : d.h === 'h' ? `Hauteur ${txt('h', D.h!)}` : `Longueur ${txt('w', D.w!)}`
    this.bubble.textContent = [main, r.limit ?? r.label].filter(Boolean).join(' · ')
    this.bubble.classList.toggle('stop', !!r.limit)
    this.bubble.hidden = !this.bubble.textContent
    this.place()
  }
  private redraw() {
    this.now = wallTarget(this.p!, this.t!.id)
    this.v.rebuildWalls(null, this.t!.id)
    this.on.live()
    this.drawLines()
  }
  private stopDrag() {
    if (this.pending) { cancelAnimationFrame(this.pending); this.pending = 0 }
    if (this.drag) this.knobs.get(this.drag.h)!.classList.remove('on')
    this.drag = null
    this.root.classList.remove('dragging')
    this.bubble.hidden = true
  }
  private end() {
    const d = this.drag
    if (!d) return
    if (this.pending) { cancelAnimationFrame(this.pending); this.pending = 0; this.step() }
    this.stopDrag()
    if (d.moved) this.on.commit()
  }
  private cancel() {
    const d = this.drag
    if (!d) return
    this.stopDrag()
    if (d.moved && this.p && this.t) { resetWall(this.p, this.t); this.redraw() }
  }
  /** Flèches du clavier : 1 cm ou 1 degré par appui, dix fois plus avec Maj. */
  private nudge(e: KeyboardEvent, h: WallHandle) {
    const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
    if (!k || !this.t || this.drag) return
    e.preventDefault(); e.stopPropagation()
    const q = k * (e.shiftKey ? 10 : 1)
    this.run((p, t) => dragWall(p, t, h, h[0] === 'r' ? (q * Math.PI) / 180 : q / 100, 0))
  }

  // ---- mesures à taper ----

  private edit(k: WallDim) {
    const v = this.t && wallDims(this.t)[k]
    if (v === null || v === undefined) return
    if (this.field) this.applyField()
    const f = (this.field = { k, text: '', input: null as HTMLInputElement | null })
    this.root.classList.add('typing')
    this.dims.get(k)!.classList.add('on')
    if (coarse()) { numPad(this.pad, { title: k === 'i' || k === 'o' ? 'Mur d’en face' : DIM_TITLE[k], now: txt(k, v), unit: k === 'a' ? '°' : 'cm', f, ok: () => this.applyField(), close: () => this.closeField() }); return }
    const i = document.createElement('input')
    i.className = 'e3d-in'
    i.inputMode = 'decimal'
    i.autocomplete = 'off'
    i.setAttribute('aria-label', DIM_TITLE[k])
    i.value = nb(k === 'a' ? v : v * 100)
    f.input = i
    this.root.append(i)
    this.place()
    i.focus({ preventScroll: true })
    i.select()
    i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') this.applyField(); if (e.key === 'Escape') this.closeField() })
    i.addEventListener('blur', () => { if (this.field?.input === i) this.applyField() })
  }
  private applyField() {
    const f = this.field
    if (!f || !this.t) return
    const raw = (f.input ? f.input.value : f.text).trim()
    const old = wallDims(this.t)[f.k]!
    this.closeField()
    if (!raw || raw === nb(f.k === 'a' ? old : old * 100)) return
    const v = f.k === 'a' ? parseFloat(raw.replace(',', '.')) : parseCm(raw)
    if (v === null || !Number.isFinite(v)) { this.say('Mesure non comprise. Exemple : 120, ou 1,2 m.'); return }
    this.run((p, t) => setWallDim(p, t, f.k, v, this.last))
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
    if (!this.t || !this.host.offsetParent || e.key !== 'Escape' || (e.target as HTMLElement).tagName === 'INPUT') return
    e.preventDefault(); e.stopImmediatePropagation()
    if (this.drag) this.cancel(); else if (this.field) this.closeField(); else this.on.close()
  }

  // ---- affichage ----

  /** Traits au sol vers les murs d'en face, là où se lisent les distances. */
  private drawLines() {
    if (this.lines) { this.v.scene.remove(this.lines); this.lines.geometry.dispose(); this.lines = null }
    const t = this.now
    if (!t) return
    const m = t.f.L / 2, q: number[] = [], off = this.outer()
    if (t.gap.i) q.push(...this.pt(m, 0.04).toArray(), ...this.pt(m, 0.04, -t.gap.i).toArray())
    if (t.gap.o) q.push(...this.pt(m, 0.04, off).toArray(), ...this.pt(m, 0.04, off + t.gap.o).toArray())
    if (!q.length) return
    this.mat.resolution.set(this.host.clientWidth || 1, this.host.clientHeight || 1)
    this.lines = new LineSegments2(new LineSegmentsGeometry().setPositions(q), this.mat)
    this.lines.computeLineDistances()
    this.lines.renderOrder = 23
    this.v.scene.add(this.lines)
  }
  /** Écart entre les deux faces de la cloison. */
  private outer() {
    const { f, faces } = this.now!, o = faces.find((x) => x.f.n.x * f.n.x + x.f.n.z * f.n.z < -0.9)
    return o ? (o.f.a.x - f.a.x) * f.n.x + (o.f.a.z - f.a.z) * f.n.z : 0
  }

  /** Recule ou rapproche la vue pour voir le mur entier et ses poignées, de trois quarts et d'en haut. */
  focus() {
    if (!this.now) return
    const { L, h: H, u, n } = this.now.f, W = this.host.clientWidth, h = this.host.clientHeight
    const c = this.pt(L / 2, H * 0.4), k = Math.tan((this.v.camera.fov * Math.PI) / 360)
    const dist = Math.max(3.2, (L + 1) / (0.62 * 2 * k * (W / h)), (H + 1.2) / (0.5 * 2 * k))
    const from = this.v.camera.position.clone().sub(c), N = new THREE.Vector3(n.x, 0, n.z), U = new THREE.Vector3(u.x, 0, u.z)
    const dir = N.multiplyScalar(from.dot(N) >= 0 ? 1 : -1).addScaledVector(U, from.dot(U) >= 0 ? 0.35 : -0.35).add(new THREE.Vector3(0, 0.8, 0)).normalize()
    this.v.flyTo(c, c.clone().addScaledVector(dir, dist))
  }

  place() {
    const t = this.now
    if (!t || !this.t) return
    const hide = this.v.mode !== 'orbit' || this.v.after || this.v.split != null
    this.root.classList.toggle('away', hide)
    if (hide) return
    this.v.camera.updateMatrixWorld()
    const W = this.host.clientWidth, H = this.host.clientHeight
    const vis = (e: HTMLElement, on: boolean) => { e.style.visibility = on ? '' : 'hidden' }
    const put = (e: HTMLElement, x: number, y: number) => { e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)` }
    const br = this.bar.getBoundingClientRect(), hr = this.host.getBoundingClientRect()
    const taken: { x: number; y: number; w: number; h: number }[] = [{ x: br.left - hr.left + br.width / 2, y: br.top - hr.top + br.height / 2, w: br.width, h: br.height }]
    const free = (x: number, y: number, w: number, h: number) => !taken.some((o) => Math.abs(o.x - x) < (o.w + w) / 2 && Math.abs(o.y - y) < (o.h + h) / 2)
    // la croix d'abord, puis pivoter, puis les bouts : vues de loin, celles qui se toucheraient s'effacent
    for (const h of ['m', 'r0', 'r1', 'e0', 'e1', 'h'] as WallHandle[]) {
      const b = this.knobs.get(h)!, q = this.screen(this.pos(h)), on = this.drag?.h === h
      const show = q.front && q.x > 8 && q.x < W - 8 && q.y > 8 && q.y < H - 8 && (on || free(q.x, q.y, 30, 30))
      vis(b, show || on)
      if (!show && !on) continue
      put(b, q.x, q.y)
      taken.push({ x: q.x, y: q.y, w: 30, h: 30 })
      if (on) { const m = this.bubble.offsetWidth / 2 + 8; put(this.bubble, Math.max(m, Math.min(W - m, q.x)), Math.max(24, q.y - (coarse() ? 74 : 44))) }
    }
    const D = wallDims(t), { L, h: hh } = t.f, off = this.outer()
    const at = (q: THREE.Vector3, dx = 0, dy = 0) => { const s = this.screen(q); return { x: s.x + dx, y: s.y + dy, ok: s.front } }
    const spots: Record<WallDim, { x: number; y: number; ok: boolean }[]> = {
      w: [at(this.pt(L / 2, 0), 0, 22), at(this.pt(L * 0.3, 0), 0, 22), at(this.pt(L * 0.7, 0), 0, 22)],
      h: [at(this.pt(L / 2, hh), 58, 0), at(this.pt(L / 2, hh), -58, 0)],
      a: [at(this.pt(L / 2, hh * 0.5), 0, -44), at(this.pt(L / 2, hh * 0.5), 0, 44)],
      i: [0.5, 0.7, 0.35].map((k) => at(this.pt(L / 2, 0.04, -(t.gap.i ?? 0) * k))),
      o: [0.5, 0.7, 0.35].map((k) => at(this.pt(L / 2, 0.04, off + (t.gap.o ?? 0) * k))),
    }
    for (const [k, e] of this.dims) {
      const v = D[k], on = this.field?.k === k
      if (v === null) { vis(e, false); continue }
      const text = k === 'a' ? `De travers : ${txt(k, v)}` : txt(k, v), w = text.length * 7.6 + 18, h = 28
      const inside = (q: { x: number; y: number }) => q.x > w / 2 && q.x < W - w / 2 && q.y > h / 2 && q.y < H - h / 2
      const q = spots[k].find((s) => s.ok && inside(s) && free(s.x, s.y, w, h)) ?? (on ? spots[k][0] : null)
      vis(e, !!q)
      if (e.textContent !== text) e.textContent = text
      if (!q) continue
      put(e, q.x, q.y)
      taken.push({ x: q.x, y: q.y, w, h })
      if (on && this.field!.input) put(this.field!.input, Math.max(50, Math.min(W - 50, q.x)), Math.max(20, Math.min(H - 20, q.y)))
    }
  }
}
