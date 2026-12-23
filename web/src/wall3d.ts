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
import { partDepth, snapPart } from './build'
import { canTidy } from './tidy'
import { canStraighten, carried, carriedText, connect, dragWall, nextReach, resetWall, setWallDim, straighten, wallDims, wallMode, wallTarget, type WallDim, type WallEdit, type WallHandle, type WallTarget } from './walls'

/** Partie de mur choisie : limites le long du mur (m). */
export interface WallPart { s0: number; s1: number }
export type PartAct = 'cut' | 'pass' | 'posts' | 'detach'

/** Choix commun au plan et à la 3D : ce que le geste emporte. */
export const modeRow = () => `<div class="wmode" role="group" aria-label="Ce que le geste change"><button data-mode="1" class="${wallMode.alone ? 'active' : ''}" aria-pressed="${wallMode.alone}" title="Les murs voisins gardent leur place">Ce mur seul</button><button data-mode="0" class="${wallMode.alone ? '' : 'active'}" aria-pressed="${!wallMode.alone}" title="Les murs qui le touchent suivent, la pièce reste fermée">Avec ses voisins</button></div>`

export interface Wall3DHooks {
  /** choix « ce mur seul » ou « avec ses voisins » */
  mode(alone: boolean): void
  commit(): void
  live(): void
  close(): void
  /** composition, porteur, ajouter une ouverture */
  sheet(id: string): void
  remove(id: string): void
  /** copie parallèle dans la même pièce */
  duplicate(id: string): void
  /** remplace les petits murs de ce coin par un coin franc */
  tidy(id: string): void
  /** ouvre le choix d'une partie du mur (null : revient au mur entier) */
  part(v: WallPart | 'start' | null, live?: boolean): void
  partAct(a: PartAct): void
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
  /** choix d'une partie : ses deux limites et sa zone */
  private part: WallPart | null = null
  private ends: HTMLButtonElement[] = []
  private pull: { e: 0 | 1; pid: number; ray0: THREE.Ray; origin: THREE.Vector3; from: number; tol: number } | null = null
  private zone: THREE.Mesh | null = null
  private dims = new Map<WallDim, HTMLButtonElement>()
  private drag: Drag | null = null
  private pending = 0
  private last: 0 | 1 | null = null
  private field: { k: WallDim; text: string; input: HTMLInputElement | null } | null = null
  private note = { text: '', until: 0 }
  private lines: LineSegments2 | null = null
  private mat = new LineMaterial({ color: 0x1d8494, linewidth: 1.5, depthTest: false, transparent: true, dashed: true, dashSize: 0.08, gapSize: 0.06 })

  private also: LineSegments2 | null = null
  private matAlso = new LineMaterial({ color: 0xe0862c, linewidth: 5, depthTest: false, transparent: true })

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
    for (const e of [0, 1] as const) {
      const b = document.createElement('button')
      b.className = 'e3d-h cutend'
      b.dataset.p = String(e)
      b.title = 'Limite de la partie'
      b.setAttribute('aria-label', b.title)
      b.innerHTML = ic('flip', 15)
      b.addEventListener('pointerdown', (ev) => this.pullStart(ev, e))
      b.addEventListener('pointermove', (ev) => this.pullTo(ev))
      b.addEventListener('pointerup', (ev) => this.pullEnd(ev))
      b.addEventListener('pointercancel', (ev) => this.pullEnd(ev))
      b.addEventListener('keydown', (ev) => {
        const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[ev.key]
        if (!k || !this.part) return
        ev.preventDefault(); ev.stopPropagation()
        this.setEnd(e, (e ? this.part.s1 : this.part.s0) + (k * (ev.shiftKey ? 10 : 1)) / 100, 0)
      })
      this.ends.push(b)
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
    this.t = this.now = p && id ? wallTarget(p, id, wallMode.alone) : null
    if (!again || !this.t) { this.last = null; this.part = null }
    this.root.hidden = !this.t
    this.drawLines()
    this.drawZone()
    if (!this.t) return
    this.renderBar()
    if (focus && !again) this.focus()
    this.place()
  }

  private renderBar() {
    const t = this.now
    if (!t) return
    const msg = Date.now() < this.note.until ? this.note.text : null, h = this.on.history(), off = !!this.p && canStraighten(this.p, t), small = !!this.p && canTidy(this.p, t.id)
    if (this.part) { this.partBar(msg); return }
    const far = this.reach()
    this.bar.innerHTML = `<div class="e3d-row"><span class="e3d-name">${ic('wall', 18)}<b></b></span>
      <button data-a="undo" title="Annuler (Ctrl+Z)" aria-label="Annuler"${h.undo ? '' : ' disabled'}>${ic('undo', 18)}</button><button data-a="redo" title="Refaire (Ctrl+Y)" aria-label="Refaire"${h.redo ? '' : ' disabled'}>${ic('redo', 18)}</button>
      <button data-a="dup" title="Dupliquer ce mur (Ctrl+D)" aria-label="Dupliquer ce mur">${ic('copy', 18)}</button><button data-a="sheet" title="Fiche du mur : ouvertures, composition" aria-label="Fiche du mur">${ic('layers', 18)}</button>
      <button data-a="ok" class="primary" title="Terminer (Échap)">${ic('check', 18)}OK</button></div>${modeRow()}<div class="e3d-row e3d-door"><button data-a="del" class="danger" title="Supprimer ce mur (Suppr)">${ic('trash', 16)}Supprimer</button><button data-a="part" title="Supprimer, ouvrir ou détacher une partie du mur">${ic('scissors', 16)}Une partie…</button>${far ? `<button data-a="join" title="Étirer le mur jusqu'au suivant">${ic('link', 16)}Raccorder</button>` : ''}</div>${small ? `<div class="e3d-row e3d-door"><button data-a="tidy" class="go" title="Remplacer les petits murs de ce coin par un coin franc">${ic('sparkles', 17)}Simplifier ce coin</button></div>` : off ? `<div class="e3d-row e3d-door"><button data-a="straight" class="go" title="Remettre le mur d'équerre avec le logement">${ic('compass', 17)}Redresser (${txt('a', wallDims(t).a!)} de travers)</button></div>` : ''}<p class="e3d-msg${msg ? ' warn' : ''}"></p>`
    this.bar.querySelector('b')!.textContent = `Mur · ${t.roomName}`
    this.bar.querySelector('.e3d-msg')!.textContent = msg ?? (wallMode.alone ? 'Les autres murs gardent leur place.' : 'Les murs voisins suivent, la pièce reste fermée.')
    this.bar.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((x) => (x.onclick = () => this.on.mode(x.dataset.mode === '1')))
    const act: Record<string, () => void> = {
      del: () => this.on.remove(t.id), part: () => this.on.part('start'), join: () => { const r = this.reach(); if (r) this.run((p, x) => connect(p, x, r.e)) },
      tidy: () => this.on.tidy(t.id), dup: () => this.on.duplicate(t.id),
      straight: () => this.run((p, x) => straighten(p, x)), undo: () => this.on.undo(), redo: () => this.on.redo(),
      sheet: () => this.on.sheet(t.id), ok: () => { if (this.field) this.applyField(); this.on.close() },
    }
    this.bar.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => (x.onclick = act[x.dataset.a!]))
  }
  /** Bout libre le plus proche d'un autre mur. */
  private reach() {
    const p = this.p, t = this.now
    if (!p || !t) return null
    return ([0, 1] as const).flatMap((e) => { const r = nextReach(p, t, e); return r ? [{ e, d: r.d }] : [] }).sort((a, b) => a.d - b.d)[0] ?? null
  }

  // ---- une partie du mur ----

  setPart(v: WallPart | null) {
    if (!v && !this.part) return
    if (!this.t) v = null
    this.part = v
    this.closeField()
    this.root.classList.toggle('parting', !!v)
    this.drawLines(); this.drawZone(); this.renderBar(); this.place()
  }
  private partBar(msg: string | null) {
    this.bar.innerHTML = `<div class="e3d-row"><span class="e3d-name">${ic('scissors', 18)}<b>Partie du mur</b></span><button data-a="back" class="primary" title="Revenir au mur entier (Échap)">Retour</button></div>
      <div class="e3d-row e3d-door parts"><button data-a="cut" class="danger">${ic('trash', 16)}Supprimer</button><button data-a="pass">${ic('bay', 16)}Passage</button><button data-a="posts">${ic('claustra', 16)}Claustra</button><button data-a="detach" title="Couper aux deux limites pour déplacer cette partie seule">${ic('split', 16)}Détacher</button></div><p class="e3d-msg${msg ? ' warn' : ''}"></p>`
    this.bar.querySelector('.e3d-msg')!.textContent = msg ?? 'Tirez les deux limites, puis choisissez.'
    this.bar.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => (x.onclick = () => { if (this.field) this.applyField(); if (x.dataset.a === 'back') this.on.part(null); else this.on.partAct(x.dataset.a as PartAct) }))
  }
  private setEnd(e: 0 | 1, s: number, tol: number, live = false) {
    const v = this.part, t = this.now
    if (!v || !t || !this.p) return
    s = snapPart(this.p, t.id, s, tol)
    this.part = e ? { s0: v.s0, s1: Math.max(v.s0 + 0.05, s) } : { s0: Math.min(v.s1 - 0.05, s), s1: v.s1 }
    this.last = e
    this.on.part(this.part, live)
    this.drawZone(); this.place()
  }
  private pullStart(ev: PointerEvent, e: 0 | 1) {
    ev.preventDefault(); ev.stopPropagation()
    if (!this.part || this.pull || (ev.pointerType === 'mouse' && ev.button)) return
    if (this.field) this.applyField()
    const from = e ? this.part.s1 : this.part.s0, origin = this.pt(from, this.now!.f.h * 0.5)
    const pxm = (2 * origin.distanceTo(this.v.camera.position) * Math.tan((this.v.camera.fov * Math.PI) / 360)) / Math.max(1, this.host.clientHeight)
    this.pull = { e, pid: ev.pointerId, ray0: this.rayAt(ev.clientX, ev.clientY), origin, from, tol: Math.min(0.12, pxm * 10) }
    try { this.ends[e].setPointerCapture(ev.pointerId) } catch { /* pointeur déjà relâché */ }
    this.ends[e].classList.add('on')
  }
  private pullTo(ev: PointerEvent) {
    const d = this.pull
    if (!d || ev.pointerId !== d.pid) return
    const { u } = this.now!.f, axis = new THREE.Vector3(u.x, 0, u.z)
    const at = (r: THREE.Ray) => { const w = d.origin.clone().sub(r.origin), b = axis.dot(r.direction), k = 1 - b * b; return k < 0.01 ? null : (b * w.dot(r.direction) - w.dot(axis)) / k }
    const a = at(d.ray0), z = at(this.rayAt(ev.clientX, ev.clientY))
    if (a !== null && z !== null) this.setEnd(d.e, d.from + z - a, d.tol, true)
  }
  private pullEnd(ev: PointerEvent) {
    if (!this.pull || ev.pointerId !== this.pull.pid) return
    this.ends[this.pull.e].classList.remove('on')
    this.pull = null
    this.on.part(this.part)
  }
  private drawZone() {
    if (this.zone) { this.v.scene.remove(this.zone); this.zone.geometry.dispose(); (this.zone.material as THREE.Material).dispose(); this.zone = null }
    const v = this.part, t = this.now
    if (!v || !t || !this.p) return
    const [o0, o1] = partDepth(this.p, t.id, v.s0, v.s1), f = t.f
    const m = new THREE.Mesh(new THREE.BoxGeometry(v.s1 - v.s0, f.h + 0.02, o1 - o0 + 0.03), new THREE.MeshBasicMaterial({ color: 0xb3372b, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false }))
    m.position.copy(this.pt((v.s0 + v.s1) / 2, f.h / 2, (o0 + o1) / 2))
    m.rotation.y = -Math.atan2(f.u.z, f.u.x)
    m.renderOrder = 26
    this.zone = m
    this.v.scene.add(m)
  }

  say(msg: string) { this.note = { text: msg, until: Date.now() + 4000 }; this.renderBar(); setTimeout(() => { if (Date.now() >= this.note.until && !this.drag) this.renderBar() }, 4100) }

  /** Modification en une fois : enregistrée si elle change quelque chose. */
  private run(f: (p: Project, t: WallTarget) => WallEdit) {
    if (!this.t || !this.p) return
    this.note = { text: '', until: 0 }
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
    this.note = { text: '', until: 0 }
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
    this.bubble.textContent = [main, r.limit ?? r.label ?? carriedText(p, t)].filter(Boolean).join(' · ')
    this.bubble.classList.toggle('stop', !!r.limit)
    this.bubble.hidden = !this.bubble.textContent
    this.place()
  }
  private redraw() {
    this.now = wallTarget(this.p!, this.t!.id, wallMode.alone)
    this.v.rebuildWalls(null, this.t!.id)
    this.on.live()
    this.drawLines()
    this.drawCarried()
  }
  /** Pendant le geste, un trait orange signale les autres murs qui bougent. */
  private drawCarried() {
    if (this.also) { this.v.scene.remove(this.also); this.also.geometry.dispose(); this.also = null }
    if (!this.drag || !this.p || !this.t) return
    const y = this.now!.f.h + 0.03, q = carried(this.p, this.t).flatMap((k) => [k.a.x, y, k.a.z, k.b.x, y, k.b.z])
    if (!q.length) return
    this.matAlso.resolution.set(this.host.clientWidth || 1, this.host.clientHeight || 1)
    this.also = new LineSegments2(new LineSegmentsGeometry().setPositions(q), this.matAlso)
    this.also.renderOrder = 24
    this.v.scene.add(this.also)
  }
  private stopDrag() {
    if (this.pending) { cancelAnimationFrame(this.pending); this.pending = 0 }
    if (this.drag) this.knobs.get(this.drag.h)!.classList.remove('on')
    this.drag = null
    this.drawCarried()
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
    const v = this.t && (this.part ? this.part.s1 - this.part.s0 : wallDims(this.t)[k])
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
    const old = this.part ? this.part.s1 - this.part.s0 : wallDims(this.t)[f.k]!
    this.closeField()
    if (!raw || raw === nb(f.k === 'a' ? old : old * 100)) return
    const v = f.k === 'a' ? parseFloat(raw.replace(',', '.')) : parseCm(raw)
    if (v === null || !Number.isFinite(v)) { this.say('Mesure non comprise. Exemple : 120, ou 1,2 m.'); return }
    if (this.part) { const e = this.last ?? 1, q = this.part; this.setEnd(e, e ? q.s0 + v : q.s1 - v, 0); return }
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
    if (!this.t || !this.host.offsetParent || /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName)) return
    if ((e.key === 'Delete' || e.key === 'Backspace') && !this.drag) { e.preventDefault(); e.stopImmediatePropagation(); if (this.part) this.on.partAct('cut'); else this.on.remove(this.t.id); return }
    if ((e.key === 'd' || e.key === 'D') && (e.ctrlKey || e.metaKey) && !this.drag && !this.part) { e.preventDefault(); e.stopImmediatePropagation(); this.on.duplicate(this.t.id); return }
    if (e.key !== 'Escape') return
    e.preventDefault(); e.stopImmediatePropagation()
    if (this.drag) this.cancel(); else if (this.field) this.closeField(); else if (this.part) this.on.part(null); else this.on.close()
  }

  // ---- affichage ----

  /** Traits au sol vers les murs d'en face, là où se lisent les distances. */
  private drawLines() {
    if (this.lines) { this.v.scene.remove(this.lines); this.lines.geometry.dispose(); this.lines = null }
    const t = this.now
    if (!t || this.part) return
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
    // la croix d'abord, puis les bouts, puis pivoter : vues de loin, celles qui se toucheraient s'effacent
    const part = this.part
    this.ends.forEach((b, e) => {
      vis(b, !!part)
      if (!part) return
      const q = this.screen(this.pt(e ? part.s1 : part.s0, t.f.h * 0.5))
      vis(b, q.front)
      put(b, q.x, q.y)
      taken.push({ x: q.x, y: q.y, w: 34, h: 34 })
    })
    if (part) for (const b of this.knobs.values()) vis(b, false)
    if (!part) for (const h of ['m', 'e0', 'e1', 'r0', 'r1', 'h'] as WallHandle[]) {
      const b = this.knobs.get(h)!, q = this.screen(this.pos(h)), on = this.drag?.h === h
      const show = q.front && q.x > 8 && q.x < W - 8 && q.y > 8 && q.y < H - 8 && (on || free(q.x, q.y, 30, 30))
      vis(b, show || on)
      if (!show && !on) continue
      put(b, q.x, q.y)
      taken.push({ x: q.x, y: q.y, w: 30, h: 30 })
      if (on) { const m = this.bubble.offsetWidth / 2 + 8; put(this.bubble, Math.max(m, Math.min(W - m, q.x)), Math.max(24, q.y - (coarse() ? 74 : 44))) }
    }
    const D = part ? { w: part.s1 - part.s0, h: null, a: null, i: null, o: null } : wallDims(t), { L, h: hh } = t.f, off = this.outer()
    const at = (q: THREE.Vector3, dx = 0, dy = 0) => { const s = this.screen(q); return { x: s.x + dx, y: s.y + dy, ok: s.front } }
    const spots: Record<WallDim, { x: number; y: number; ok: boolean }[]> = {
      w: part ? [0.5, 0.3, 0.7].map((k) => at(this.pt(part.s0 + (part.s1 - part.s0) * k, 0), 0, 22)).concat(at(this.pt((part.s0 + part.s1) / 2, hh), 0, -22)) : [at(this.pt(L / 2, 0), 0, 22), at(this.pt(L * 0.3, 0), 0, 22), at(this.pt(L * 0.7, 0), 0, 22)],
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
