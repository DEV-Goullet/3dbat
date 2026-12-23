// Plusieurs éléments choisis ensemble dans la vue 3D : une croix les déplace d'un bloc, au sol.
import * as THREE from 'three'
import type { Project } from './types'
import type { Viewer3D } from './view3d'
import { isCopy, type Eq3DHooks } from './eq3d'
import { canTurn, groupKind, groupBox, GroupMove, groupNames } from './group'
import { archKind } from './groupwalls'
import { ic } from './icons'

export interface Group3DHooks extends Omit<Eq3DHooks, 'remove' | 'duplicate'> {
  remove(): void
  duplicate(): void
  turn(): void
  /** geste en cours sur le plan, dans la vue double : le clavier lui revient */
  busy(): boolean
}

interface Drag { g: GroupMove; pid: number; x: number; y: number; cx: number; cy: number; ray0: THREE.Ray; origin: THREE.Vector3; pxm: number; free: boolean; moved: boolean }

export class Group3D {
  private p: Project | null = null
  private ids: string[] = []
  private mode = false
  private root = document.createElement('div')
  private bar = document.createElement('div')
  private bubble = document.createElement('div')
  private knob = document.createElement('button')
  private drag: Drag | null = null
  private pending = 0

  constructor(private v: Viewer3D, private host: HTMLElement, private on: Group3DHooks) {
    this.root.className = 'e3d g3d'
    this.root.hidden = true
    this.bar.className = 'e3d-bar'
    this.bubble.className = 'e3d-bubble'
    this.bubble.hidden = true
    const b = this.knob
    b.className = 'e3d-h move'
    b.title = 'Déplacer tout le groupe'
    b.setAttribute('aria-label', b.title)
    b.innerHTML = ic('move', 16)
    b.addEventListener('pointerdown', (e) => this.start(e))
    b.addEventListener('pointermove', (e) => this.moveTo(e))
    b.addEventListener('pointerup', (e) => { if (this.drag?.pid === e.pointerId) this.end() })
    b.addEventListener('pointercancel', () => this.cancel())
    b.addEventListener('keydown', (e) => this.nudge(e))
    this.root.append(b, this.bubble, this.bar)
    host.append(this.root)
    window.addEventListener('keydown', (e) => this.key(e), true)
  }

  get active() { return !this.root.hidden }

  /** mode : chaque toucher ajoute ou retire un élément, même quand rien n'est encore choisi. */
  target(p: Project | null, ids: string[], mode: boolean) {
    if (this.drag) this.cancel()
    this.p = p
    this.ids = p ? ids.filter((id) => groupKind(p, id)) : []
    this.mode = mode
    this.root.hidden = !p || (!this.ids.length && !mode)
    if (this.root.hidden) return
    this.renderBar()
    this.place()
  }

  private renderBar() {
    const p = this.p!, n = this.ids.length, h = this.on.history(), touch = matchMedia('(pointer: coarse)').matches
    this.bar.innerHTML = `<div class="e3d-row"><span class="e3d-name">${ic('multi', 18)}<b></b></span>
      <button data-a="undo" title="Annuler (Ctrl+Z)" aria-label="Annuler"${h.undo ? '' : ' disabled'}>${ic('undo', 18)}</button><button data-a="redo" title="Refaire (Ctrl+Y)" aria-label="Refaire"${h.redo ? '' : ' disabled'}>${ic('redo', 18)}</button>
      ${n ? `<button data-a="del" class="danger" title="Supprimer (Suppr)" aria-label="Supprimer">${ic('trash', 18)}</button>` : ''}
      <button data-a="ok" class="primary" title="Terminer (Échap)">${ic('check', 18)}OK</button></div>
      ${n ? `<div class="e3d-row e3d-door"><button data-a="dup">${ic('copy', 17)}Dupliquer</button>${canTurn(p, this.ids) ? `<button data-a="turn" title="Tourner le groupe d'un quart de tour">${ic('rotate', 17)}Tourner</button>` : ''}</div>` : ''}<p class="e3d-msg"></p>`
    const name = this.bar.querySelector('b')!
    name.textContent = n ? `${n} élément${n > 1 ? 's' : ''}` : 'Plusieurs'
    name.title = groupNames(p, this.ids)
    const verb = touch ? 'Touchez' : 'Cliquez'
    this.bar.querySelector('.e3d-msg')!.textContent = !n ? `${verb} les éléments à déplacer ensemble.` : this.mode ? `${verb} pour ajouter ou retirer. La croix déplace tout.` : 'La croix déplace tout. Maj + clic : ajouter ou retirer.'
    const act: Record<string, () => void> = { undo: () => this.on.undo(), redo: () => this.on.redo(), del: () => this.on.remove(), dup: () => this.on.duplicate(), turn: () => this.on.turn(), ok: () => this.on.close() }
    this.bar.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => (x.onclick = act[x.dataset.a!]))
  }

  // ---- repères ----

  /** Milieu du groupe, à mi-hauteur de ses éléments. */
  private pos(): THREE.Vector3 | null {
    const p = this.p, b = p && groupBox(p, this.ids)
    if (!p || !b) return null
    const on = new Set(this.ids)
    const ys = [...(p.furniture ?? []).filter((f) => on.has(f.id)).map((f) => (f.y ?? 0) + f.h / 2), ...(p.equipments ?? []).filter((e) => on.has(e.id)).map((e) => Math.max(0, e.h)), ...p.rooms.flatMap((r) => r.walls.filter((w) => on.has(w.id)).map((w) => w.height / 2))]
    return new THREE.Vector3((b.x0 + b.x1) / 2, ys.length ? ys.reduce((a, y) => a + y, 0) / ys.length : 0.5, (b.z0 + b.z1) / 2)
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

  private start(e: PointerEvent) {
    e.preventDefault(); e.stopPropagation()
    const origin = this.pos()
    if (!this.p || !origin || this.drag || (e.pointerType === 'mouse' && e.button)) return
    const pxm = (2 * origin.distanceTo(this.v.camera.position) * Math.tan((this.v.camera.fov * Math.PI) / 360)) / Math.max(1, this.host.clientHeight)
    this.drag = { g: new GroupMove(this.p, this.ids), pid: e.pointerId, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, ray0: this.rayAt(e.clientX, e.clientY), origin, pxm, free: false, moved: false }
    try { this.knob.setPointerCapture(e.pointerId) } catch { /* pointeur déjà relâché */ }
    this.knob.focus({ preventScroll: true })
    this.knob.classList.add('on')
    this.root.classList.add('dragging')
  }
  private moveTo(e: PointerEvent) {
    const d = this.drag
    if (!d || e.pointerId !== d.pid) return
    d.cx = e.clientX; d.cy = e.clientY; d.free = e.shiftKey
    if (!d.moved && Math.hypot(d.cx - d.x, d.cy - d.y) < 3) return
    d.moved = true
    this.pending ||= requestAnimationFrame(() => { this.pending = 0; this.step() })
  }
  /** Déplacement au sol sous le pointeur, en mètres. */
  private ground(d: Drag) {
    const dir = d.ray0.direction
    if (Math.abs(dir.y) < 0.3) {
      // vue rasante : le sol fuit à l'horizon, on suit alors l'écran
      const f = this.v.camera.getWorldDirection(new THREE.Vector3()), tilt = Math.max(0.35, Math.abs(f.y))
      f.y = 0; f.normalize()
      return new THREE.Vector3(-f.z, 0, f.x).multiplyScalar((d.cx - d.x) * d.pxm).addScaledVector(f, ((d.y - d.cy) * d.pxm) / tilt)
    }
    const up = Math.sign(dir.y), hit = (r: THREE.Ray) => r.origin.clone().addScaledVector(r.direction, (d.origin.y - r.origin.y) / (Math.max(0.15, r.direction.y * up) * up))
    return hit(this.rayAt(d.cx, d.cy)).sub(hit(d.ray0))
  }
  private step() {
    const d = this.drag
    if (!d) return
    const m = this.ground(d)
    // comme pour un meuble seul : un mur ne se franchit que vu de haut
    const r = d.g.move(m.x, m.z, d.free ? 0 : Math.min(0.06, d.pxm * 9), Math.abs(d.ray0.direction.y) > 0.6 ? 'pass' : 'solid')
    this.bubble.classList.toggle('stop', !!r.stop)
    this.bubble.textContent = r.stop && this.ids.some((id) => archKind(this.p!, id)) ? r.note! : [`Déplacé de ${Math.hypot(r.by.x, r.by.z).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`, r.note].filter(Boolean).join(' · ')
    this.bubble.hidden = false
    this.redraw()
    this.place()
  }
  private redraw() { this.v.followGroup(this.ids); this.on.live() }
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
    const d = this.drag
    if (!d) return
    this.stopDrag()
    if (!d.moved) return
    d.g.reset()
    this.redraw()
  }

  /** Flèches du clavier : 1 cm par appui, 10 cm avec Maj, vers la droite ou le fond de l'écran. */
  private nudge(e: KeyboardEvent) {
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
    if (!dir || !this.p || this.drag) return
    e.preventDefault(); e.stopPropagation()
    const m = e.shiftKey ? 0.1 : 0.01, c = this.v.camera.matrixWorld.elements, r = new THREE.Vector3(c[0], 0, c[2]).normalize()
    // l'axe du plan le plus proche de la droite de l'écran
    const a = Math.abs(r.x) >= Math.abs(r.z) ? { x: Math.sign(r.x), z: 0 } : { x: 0, z: Math.sign(r.z) }
    new GroupMove(this.p, this.ids).move((a.x * dir[0] + a.z * dir[1]) * m, (a.z * dir[0] - a.x * dir[1]) * m, 0)
    this.on.commit()
  }
  private key(e: KeyboardEvent) {
    if (!this.active || this.on.busy() || !this.host.offsetParent || /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName) || document.querySelector('.ne-back')) return
    const eat = () => { e.preventDefault(); e.stopImmediatePropagation() }
    if (e.key === 'Escape') { eat(); if (this.drag) this.cancel(); else this.on.close() }
    else if (!this.drag && this.ids.length && (e.key === 'Delete' || e.key === 'Backspace')) { eat(); this.on.remove() }
    else if (!this.drag && this.ids.length && isCopy(e)) { eat(); this.on.duplicate() }
  }

  place() {
    if (!this.active) return
    const hide = this.v.mode !== 'orbit' || this.v.after || this.v.split != null
    this.root.classList.toggle('away', hide)
    if (hide) return
    this.v.camera.updateMatrixWorld()
    const c = this.pos(), W = this.host.clientWidth, H = this.host.clientHeight, q = c && this.screen(c)
    const seen = !!q && q.front && q.x > 0 && q.x < W && q.y > 0 && q.y < H
    this.knob.style.visibility = seen || (q && this.drag) ? '' : 'hidden'
    if (!q) return
    const put = (e: HTMLElement, x: number, y: number) => { e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)` }
    put(this.knob, q.x, q.y)
    if (this.bubble.hidden) return
    const m = this.bubble.offsetWidth / 2 + 8
    put(this.bubble, Math.max(m, Math.min(W - m, q.x)), Math.max(24, q.y - (matchMedia('(pointer: coarse)').matches ? 74 : 44)))
  }
}
