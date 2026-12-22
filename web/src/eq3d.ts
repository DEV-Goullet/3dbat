// Sortie d'évacuation ou nourrice corrigée dans la vue 3D : la tirer le long des murs ou sur le sol, taper sa hauteur.
import * as THREE from 'three'
import type { Equipment, Project } from './types'
import { eqDef } from './types'
import type { Viewer3D } from './view3d'
import { wallFrames } from './arch'
import { parseCm } from './edit3d'
import { ic } from './icons'
import { numPad } from './numpad'
import { halfWidth, isManifold, isWallOut, MAX_OUTS, MIN_OUTS, moveEquipment, movable, outside, outsOf, placeEquipment, setMount, slideOff, usedOuts, wallSpot } from './plumbing'

export interface Eq3DHooks {
  commit(): void
  live(): void
  close(): void
  remove(id: string): void
  undo(): void
  redo(): void
  history(): { undo: boolean; redo: boolean }
}

const coarse = () => matchMedia('(pointer: coarse)').matches
const nb = (v: number) => (Math.round(v * 1000) / 10).toLocaleString('fr-FR', { useGrouping: false })

export class Eq3D {
  private p: Project | null = null
  private e: Equipment | null = null
  private root = document.createElement('div')
  private bar = document.createElement('div')
  private bubble = document.createElement('div')
  private pad = document.createElement('div')
  private knob = document.createElement('button')
  private dim = document.createElement('button')
  private drag: { pid: number; x: number; y: number; dx: number; dy: number; cx: number; cy: number; moved: boolean; from: { x: number; z: number; h: number } } | null = null
  private pending = 0
  private field: { text: string; input: HTMLInputElement | null } | null = null
  private note = { text: '', until: 0 }

  constructor(private v: Viewer3D, private host: HTMLElement, private on: Eq3DHooks) {
    this.root.className = 'e3d q3d'
    this.root.hidden = true
    this.bar.className = 'e3d-bar'
    this.bubble.className = 'e3d-bubble'
    this.bubble.hidden = true
    this.pad.className = 'e3d-pad'
    this.pad.hidden = true
    const b = this.knob
    b.className = 'e3d-h move'
    b.title = 'Déplacer'
    b.setAttribute('aria-label', 'Déplacer')
    b.innerHTML = ic('move', 16)
    b.addEventListener('pointerdown', (e) => this.start(e))
    b.addEventListener('pointermove', (e) => this.moveTo(e))
    b.addEventListener('pointerup', (e) => { if (this.drag?.pid === e.pointerId) this.end() })
    b.addEventListener('pointercancel', () => this.cancel())
    this.dim.className = 'e3d-c b'
    this.dim.title = 'Hauteur depuis le sol : toucher pour taper la mesure'
    this.dim.addEventListener('click', () => this.edit())
    this.root.append(b, this.dim, this.bubble, this.bar, this.pad)
    host.append(this.root)
    window.addEventListener('keydown', (e) => this.key(e), true)
  }

  get active() { return !!this.e }
  get id() { return this.e?.id ?? null }

  target(p: Project | null, id: string | null, focus = false) {
    if (this.drag) this.cancel()
    const again = !!id && this.e?.id === id, e = p?.equipments?.find((x) => x.id === id)
    this.closeField()
    this.p = p
    this.e = movable(e) ? e : null
    this.root.hidden = !this.e
    this.v.setTagOff(this.e?.id ?? null)
    if (!this.e) return
    this.renderBar()
    if (focus && !again) this.focus()
    this.place()
  }

  private wall() { return !!this.e && (isWallOut(this.e) || (isManifold(this.e) && !!wallSpot(this.p!, this.e))) }

  private renderBar() {
    const e = this.e, p = this.p
    if (!e || !p) return
    const h = this.on.history(), msg = Date.now() < this.note.until ? this.note.text : null, wall = isWallOut(e)
    const row = isManifold(e)
      ? `<button data-a="less" title="Un départ de moins" aria-label="Un départ de moins"${outsOf(e) <= Math.max(MIN_OUTS, usedOuts(p, e)) ? ' disabled' : ''}>−</button><span class="q3d-n">${outsOf(e)} départs, ${usedOuts(p, e)} pris</span><button data-a="more" title="Un départ de plus" aria-label="Un départ de plus"${outsOf(e) >= MAX_OUTS ? ' disabled' : ''}>+</button>`
      : `<button data-a="floor" class="${wall ? '' : 'go'}">Au sol</button><button data-a="wall" class="${wall ? 'go' : ''}">Sur un mur</button>${outside(p, e) ? `<button data-a="column" class="${e.column === false ? '' : 'go'}" title="Colonne de descente à l'extérieur" aria-pressed="${e.column !== false}">${e.column === false ? '' : ic('check', 15)}Colonne</button>` : ''}`
    this.bar.innerHTML = `<div class="e3d-row"><span class="e3d-name">${ic('drop', 18)}<b></b></span>
      <button data-a="undo" title="Annuler (Ctrl+Z)" aria-label="Annuler"${h.undo ? '' : ' disabled'}>${ic('undo', 18)}</button><button data-a="redo" title="Refaire (Ctrl+Y)" aria-label="Refaire"${h.redo ? '' : ' disabled'}>${ic('redo', 18)}</button>
      <button data-a="del" class="danger" title="Supprimer (Suppr)" aria-label="Supprimer">${ic('trash', 18)}</button>
      <button data-a="ok" class="primary" title="Terminer (Échap)">${ic('check', 18)}OK</button></div><div class="e3d-row e3d-door">${row}</div><p class="e3d-msg${msg ? ' warn' : ''}"></p>`
    this.bar.querySelector('b')!.textContent = isManifold(e) ? eqDef(e.type)!.label : "Sortie d'évacuation"
    this.bar.querySelector('.e3d-msg')!.textContent = msg ?? (this.wall() ? 'Tirez la croix : elle glisse le long des murs.' : 'Tirez la croix pour la poser où vous voulez au sol.')
    const mount = (m: 'floor' | 'wall') => () => { if (setMount(p, e, m)) this.on.commit(); else this.say("Aucun mur dans ce projet.") }
    const outs = (d: number) => () => { e.outs = outsOf(e) + d; placeEquipment(p, e, e); this.on.commit() }
    const act: Record<string, () => void> = {
      floor: mount('floor'), wall: mount('wall'), column: () => { e.column = e.column === false ? undefined : false; this.on.commit() },
      less: outs(-1), more: outs(1), undo: () => this.on.undo(), redo: () => this.on.redo(), del: () => this.on.remove(e.id),
      ok: () => { if (this.field) this.applyField(); this.on.close() },
    }
    this.bar.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => (x.onclick = act[x.dataset.a!]))
  }
  say(msg: string) { this.note = { text: msg, until: Date.now() + 4000 }; this.renderBar(); setTimeout(() => { if (Date.now() >= this.note.until && !this.drag) this.renderBar() }, 4100) }

  // ---- repères ----

  private pos() { const e = this.e!; return new THREE.Vector3(e.x, this.wall() || isManifold(e) ? e.h : 0.02, e.z) }
  private screen(q: THREE.Vector3) {
    const v = q.clone().project(this.v.camera)
    return { x: ((v.x + 1) / 2) * this.host.clientWidth, y: ((1 - v.y) / 2) * this.host.clientHeight, front: v.z < 1 }
  }
  private rayAt(x: number, y: number) {
    const b = this.v.renderer.domElement.getBoundingClientRect(), rc = new THREE.Raycaster()
    rc.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, -((y - b.top) / b.height) * 2 + 1), this.v.camera)
    return rc.ray
  }

  // ---- gestes ----

  private start(e: PointerEvent) {
    e.preventDefault(); e.stopPropagation()
    if (!this.e || this.drag || (e.pointerType === 'mouse' && e.button)) return
    if (this.field) this.applyField()
    const b = this.v.renderer.domElement.getBoundingClientRect(), q = this.screen(this.pos())
    this.drag = { pid: e.pointerId, x: e.clientX, y: e.clientY, dx: b.left + q.x - e.clientX, dy: b.top + q.y - e.clientY, cx: e.clientX, cy: e.clientY, moved: false, from: { x: this.e.x, z: this.e.z, h: this.e.h } }
    try { this.knob.setPointerCapture(e.pointerId) } catch { /* pointeur déjà relâché */ }
    this.knob.classList.add('on')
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
  private step() {
    const d = this.drag, e = this.e, p = this.p
    if (!d || !e || !p) return
    const ray = this.rayAt(d.cx + d.dx, d.cy + d.dy)
    if (this.wall()) {
      // le mur sous le pointeur ; à travers des murs transparents, le plus proche de la position actuelle
      const now = this.pos()
      let best: { x: number; z: number; h: number; L: number; s: number } | null = null, bd = Infinity
      for (const f of wallFrames(p)) {
        const q = ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(f.n.x, 0, f.n.z), new THREE.Vector3(f.a.x, 0, f.a.z)), new THREE.Vector3())
        if (!q) continue
        const s = (q.x - f.a.x) * f.u.x + (q.z - f.a.z) * f.u.z
        if (s < -0.15 || s > f.L + 0.15 || q.y < -0.4 || q.y > f.h + 0.4) continue
        const dist = q.distanceTo(now)
        if (dist >= bd) continue
        bd = dist
        const S = Math.round(Math.max(0, Math.min(f.L, s)) * 100) / 100
        best = { x: f.a.x + f.u.x * S, z: f.a.z + f.u.z * S, h: Math.round(Math.max(0.05, Math.min(f.h - 0.1, q.y)) * 100) / 100, L: f.L, s: S }
      }
      if (!best) return
      e.h = best.h
      moveEquipment(p, e, slideOff(p, best, e.h, halfWidth(e)))
      this.bubble.textContent = `Hauteur ${nb(e.h)} cm`
    } else {
      const y = this.pos().y, q = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3())
      if (!q || q.distanceTo(this.v.camera.position) > 60) return
      moveEquipment(p, e, { x: Math.round(q.x * 100) / 100, z: Math.round(q.z * 100) / 100 })
      this.bubble.textContent = 'Au sol'
    }
    this.bubble.hidden = false
    this.v.rebuildNetworks(e.id)
    this.on.live()
    this.place()
  }
  private stopDrag() {
    if (this.pending) { cancelAnimationFrame(this.pending); this.pending = 0 }
    this.drag = null
    this.knob.classList.remove('on')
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
    const d = this.drag, e = this.e
    if (!d) return
    this.stopDrag()
    if (!d.moved || !e || !this.p) return
    e.h = d.from.h
    moveEquipment(this.p, e, d.from)
    this.v.rebuildNetworks(e.id)
    this.on.live()
  }

  // ---- hauteur à taper ----

  private edit() {
    const e = this.e
    if (!e) return
    const f = (this.field = { text: '', input: null as HTMLInputElement | null })
    this.root.classList.add('typing')
    this.dim.classList.add('on')
    if (coarse()) { numPad(this.pad, { title: 'Hauteur depuis le sol', now: `${nb(e.h)} cm`, unit: 'cm', f, ok: () => this.applyField(), close: () => this.closeField() }); return }
    const i = document.createElement('input')
    i.className = 'e3d-in'
    i.inputMode = 'decimal'
    i.autocomplete = 'off'
    i.setAttribute('aria-label', 'Hauteur depuis le sol')
    i.value = nb(e.h)
    f.input = i
    this.root.append(i)
    this.place()
    i.focus({ preventScroll: true })
    i.select()
    i.addEventListener('keydown', (k) => { k.stopPropagation(); if (k.key === 'Enter') this.applyField(); if (k.key === 'Escape') this.closeField() })
    i.addEventListener('blur', () => { if (this.field?.input === i) this.applyField() })
  }
  private applyField() {
    const f = this.field, e = this.e, p = this.p
    if (!f || !e || !p) return
    const raw = (f.input ? f.input.value : f.text).trim()
    this.closeField()
    if (!raw || raw === nb(e.h)) return
    const v = parseCm(raw)
    if (v === null) { this.say('Mesure non comprise. Exemple : 12, ou 0,12 m.'); return }
    e.h = Math.max(0.05, Math.min((wallSpot(p, e)?.pc.h ?? 2.5) - 0.1, v))
    placeEquipment(p, e, e)
    this.on.commit()
  }
  private closeField() {
    const f = this.field
    this.field = null
    f?.input?.remove()
    this.pad.hidden = true
    this.root.classList.remove('typing')
    this.dim.classList.remove('on')
  }
  private key(k: KeyboardEvent) {
    if (!this.e || !this.host.offsetParent || (k.target as HTMLElement).tagName === 'INPUT') return
    const eat = () => { k.preventDefault(); k.stopImmediatePropagation() }
    if (k.key === 'Escape') { eat(); if (this.drag) this.cancel(); else if (this.field) this.closeField(); else this.on.close() }
    else if (!this.drag && (k.key === 'Delete' || k.key === 'Backspace')) { eat(); this.on.remove(this.e.id) }
  }

  // ---- affichage ----

  /** Rapproche la vue quand l'élément est loin ou hors de l'écran. */
  focus() {
    const c = this.pos(), q = this.screen(c), from = this.v.camera.position.clone().sub(c), W = this.host.clientWidth, H = this.host.clientHeight
    if (q.front && from.length() < 6 && q.x > 60 && q.x < W - 60 && q.y > 60 && q.y < H * 0.7) return
    const w = this.p && wallSpot(this.p, this.e!), dir = from.clone()
    if (w && this.wall()) {
      // côté pièce, de trois quarts
      const n = new THREE.Vector3(w.pc.n.x * w.side, 0, w.pc.n.z * w.side), u = new THREE.Vector3(w.pc.u.x, 0, w.pc.u.z)
      dir.copy(n).addScaledVector(u, from.dot(u) >= 0 ? 0.7 : -0.7)
    }
    dir.y = 0
    if (dir.length() < 1e-3) dir.set(0, 0, 1)
    dir.normalize().add(new THREE.Vector3(0, 0.6, 0)).normalize()
    this.v.flyTo(c, c.clone().addScaledVector(dir, W < H ? 4.2 : 3.4))
  }

  place() {
    if (!this.e) return
    const hide = this.v.mode !== 'orbit' || this.v.after || this.v.split != null || !this.v.showPlumb
    this.root.classList.toggle('away', hide)
    if (hide) return
    this.v.camera.updateMatrixWorld()
    const W = this.host.clientWidth, H = this.host.clientHeight, q = this.screen(this.pos()), wall = this.wall() || isManifold(this.e)
    const put = (e: HTMLElement, x: number, y: number) => { e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)` }
    const seen = q.front && q.x > 0 && q.x < W && q.y > 0 && q.y < H
    this.knob.style.visibility = seen || this.drag ? '' : 'hidden'
    put(this.knob, q.x, q.y)
    if (!this.bubble.hidden) { const m = this.bubble.offsetWidth / 2 + 8; put(this.bubble, Math.max(m, Math.min(W - m, q.x)), Math.max(24, q.y - (coarse() ? 74 : 44))) }
    const text = `à ${nb(this.e.h)} cm du sol`, half = text.length * 3.8 + 9
    const right = q.x + 34 + half * 2 < W, x = right ? q.x + 34 + half : q.x - 34 - half
    this.dim.style.visibility = wall && seen && !this.drag ? '' : 'hidden'
    if (this.dim.textContent !== text) this.dim.textContent = text
    put(this.dim, x, q.y)
    if (this.field?.input) put(this.field.input, Math.max(50, Math.min(W - 50, x)), q.y)
  }
}
