// Pièce entière choisie dans la vue 3D : la croix la déplace avec tout ce qu'elle contient, la flèche ronde la fait tourner.
import * as THREE from 'three'
import type { Project } from './types'
import type { Viewer3D } from './view3d'
import type { Eq3DHooks } from './eq3d'
import { polyCentroid, roomPoly, wallFrames } from './arch'
import { roomContent, RoomMove } from './rooms'
import { ic } from './icons'

export interface Room3DHooks extends Eq3DHooks {
  duplicate(id: string): void
  turn(id: string, deg: number): void
  /** l'utilisateur a masqué cette pièce : ses poignées s'effacent aussi */
  hidden?(id: string): boolean
}

interface Drag { g: RoomMove; turn: boolean; pid: number; x: number; y: number; cx: number; cy: number; ray0: THREE.Ray; origin: THREE.Vector3; pxm: number; free: boolean; moved: boolean }
const nb = (v: number, d = 2) => v.toLocaleString('fr-FR', { minimumFractionDigits: d === 2 ? 2 : 0, maximumFractionDigits: d })

export class Room3D {
  private p: Project | null = null
  private id: string | null = null
  private root = document.createElement('div')
  private bar = document.createElement('div')
  private bubble = document.createElement('div')
  private knob = document.createElement('button')
  private spin = document.createElement('button')
  private drag: Drag | null = null
  private pending = 0
  private furn: string[] = []

  constructor(private v: Viewer3D, private host: HTMLElement, private on: Room3DHooks) {
    this.root.className = 'e3d r3d'
    this.root.hidden = true
    this.bar.className = 'e3d-bar'
    this.bubble.className = 'e3d-bubble'
    this.bubble.hidden = true
    for (const [b, turn] of [[this.knob, false], [this.spin, true]] as const) {
      b.className = `e3d-h ${turn ? 'turn' : 'move'}`
      b.dataset.r = turn ? 'turn' : 'move'
      b.title = turn ? 'Tourner la pièce' : 'Déplacer la pièce'
      b.setAttribute('aria-label', b.title)
      b.innerHTML = ic(turn ? 'rotate' : 'move', turn ? 15 : 16)
      b.addEventListener('pointerdown', (e) => this.start(e, turn))
      b.addEventListener('pointermove', (e) => this.moveTo(e))
      b.addEventListener('pointerup', (e) => { if (this.drag?.pid === e.pointerId) this.end() })
      b.addEventListener('pointercancel', () => this.cancel())
      b.addEventListener('keydown', (e) => this.nudge(e, turn))
    }
    this.root.append(this.spin, this.knob, this.bubble, this.bar)
    host.append(this.root)
    window.addEventListener('keydown', (e) => this.key(e), true)
  }

  get active() { return !this.root.hidden }

  target(p: Project | null, id: string | null, focus = false) {
    if (this.drag) this.cancel()
    const again = !!id && this.id === id
    this.p = p
    this.id = p?.rooms.some((r) => r.id === id) ? id : null
    this.root.hidden = !this.id
    if (!this.id || !p) return
    this.furn = [...roomContent(p, this.id).furniture]
    this.renderBar()
    if (focus && !again) this.focus()
    this.place()
  }
  private room() { return this.p?.rooms.find((r) => r.id === this.id) }

  private renderBar() {
    const p = this.p!, r = this.room()!, h = this.on.history(), c = roomContent(p, r.id)
    this.bar.innerHTML = `<div class="e3d-row"><span class="e3d-name">${ic('square', 18)}<b></b></span>
      <button data-a="undo" title="Annuler (Ctrl+Z)" aria-label="Annuler"${h.undo ? '' : ' disabled'}>${ic('undo', 18)}</button><button data-a="redo" title="Refaire (Ctrl+Y)" aria-label="Refaire"${h.redo ? '' : ' disabled'}>${ic('redo', 18)}</button>
      <button data-a="ok" class="primary" title="Terminer (Échap)">${ic('check', 18)}OK</button></div>
      <div class="e3d-row e3d-door"><button data-a="dup" title="Dupliquer la pièce (Ctrl+D)">${ic('copy', 17)}Dupliquer</button><button data-a="turn" title="Tourner d'un quart de tour (R)">${ic('rotate', 17)}Tourner 90°</button></div><p class="e3d-msg"></p>`
    const name = this.bar.querySelector('b')!
    name.textContent = name.title = r.name
    const n = c.furniture.size, k = c.equipments.size
    const with_ = [n ? `${n} meuble${n > 1 ? 's' : ''}` : '', k ? `${k} équipement${k > 1 ? 's' : ''}` : ''].filter(Boolean).join(' et ')
    this.bar.querySelector('.e3d-msg')!.textContent = with_ ? `Suivent avec elle : ${with_}.` : 'La croix déplace toute la pièce.'
    const act: Record<string, () => void> = { undo: () => this.on.undo(), redo: () => this.on.redo(), dup: () => this.on.duplicate(r.id), turn: () => this.on.turn(r.id, 90), ok: () => this.on.close() }
    this.bar.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => (x.onclick = act[x.dataset.a!]))
  }

  // ---- repères ----

  /** Poignées au ras du sol, pour ne pas les confondre avec celles des murs ou des meubles. */
  private pos(turn: boolean): THREE.Vector3 | null {
    const r = this.room(), poly = r && roomPoly(r)
    if (!poly) return null
    const c = polyCentroid(poly)
    if (!turn) return new THREE.Vector3(c.x, 0.05, c.z)
    // vers le coin de la pièce le plus à droite de l'écran
    const f = wallFrames(this.p!).filter((k) => this.p!.rooms[k.i] === r).flatMap((k) => [k.a, k.b]), m = this.v.camera.matrixWorld.elements
    const far = (this.drag?.turn ? null : f.sort((a, b) => (b.x - c.x) * m[0] + (b.z - c.z) * m[2] - (a.x - c.x) * m[0] - (a.z - c.z) * m[2])[0]) ?? null
    if (far) return new THREE.Vector3(c.x + (far.x - c.x) * 0.72, 0.05, c.z + (far.z - c.z) * 0.72)
    const d = this.drag!, a = (d.g.step.deg * Math.PI) / 180, o = { x: d.origin.x - d.g.pivot.x, z: d.origin.z - d.g.pivot.z }
    return new THREE.Vector3(d.g.pivot.x + o.x * Math.cos(a) - o.z * Math.sin(a), 0.05, d.g.pivot.z + o.x * Math.sin(a) + o.z * Math.cos(a))
  }
  /** Vue plongeante sur la pièce, centrée au-dessus de la barre. */
  focus() {
    const c = this.pos(false), r = this.room(), poly = r && roomPoly(r)
    if (!c || !poly) return
    const R = Math.max(...poly.map((v) => Math.hypot(v[0] - c.x, v[2] - c.z))) + 0.8, k = Math.tan((this.v.camera.fov * Math.PI) / 360), W = this.host.clientWidth, H = this.host.clientHeight
    const dir = this.v.camera.position.clone().sub(c); dir.y = 0
    if (dir.length() < 0.1) dir.set(0, 0, 1)
    dir.normalize().multiplyScalar(0.55).add(new THREE.Vector3(0, 1, 0)).normalize()
    this.v.flyTo(c, c.clone().addScaledVector(dir, Math.max(5, R / (0.6 * k * Math.min(1, W / H)))))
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

  private start(e: PointerEvent, turn: boolean) {
    e.preventDefault(); e.stopPropagation()
    const origin = this.pos(turn)
    if (!this.p || !this.id || !origin || this.drag || (e.pointerType === 'mouse' && e.button)) return
    const pxm = (2 * origin.distanceTo(this.v.camera.position) * Math.tan((this.v.camera.fov * Math.PI) / 360)) / Math.max(1, this.host.clientHeight)
    this.drag = { g: new RoomMove(this.p, this.id), turn, pid: e.pointerId, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, ray0: this.rayAt(e.clientX, e.clientY), origin, pxm, free: false, moved: false }
    const b = turn ? this.spin : this.knob
    try { b.setPointerCapture(e.pointerId) } catch { /* pointeur déjà relâché */ }
    b.focus({ preventScroll: true })
    b.classList.add('on')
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
    if (d.turn) {
      const m = this.ground(d), c = d.g.pivot, o = { x: d.origin.x - c.x, z: d.origin.z - c.z }, q = { x: o.x + m.x, z: o.z + m.z }
      const r = d.g.turn((Math.atan2(o.x * q.z - o.z * q.x, o.x * q.x + o.z * q.z) * 180) / Math.PI, d.free)
      this.bubble.textContent = [`Tournée de ${nb(r.deg, 1)}°`, r.note].filter(Boolean).join(' · ')
    } else {
      const m = this.ground(d), r = d.g.move(m.x, m.z, d.free ? 0 : Math.min(0.12, d.pxm * 10))
      this.bubble.textContent = [`Déplacée de ${nb(Math.hypot(r.by.x, r.by.z))} m`, r.note].filter(Boolean).join(' · ')
    }
    this.bubble.hidden = false
    this.redraw()
    this.place()
  }
  private redraw() {
    this.v.rebuildWalls(null, null)
    this.v.followGroup(this.furn)
    this.v.rebuildNetworks(null)
    this.on.live()
  }
  private stopDrag() {
    if (this.pending) { cancelAnimationFrame(this.pending); this.pending = 0 }
    this.drag = null
    this.knob.classList.remove('on'); this.spin.classList.remove('on')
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

  /** Flèches du clavier : 1 cm ou 1° par appui, 10 avec Maj, vers la droite ou le fond de l'écran. */
  private nudge(e: KeyboardEvent, turn: boolean) {
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
    if (!dir || !this.p || !this.id || this.drag) return
    e.preventDefault(); e.stopPropagation()
    const g = new RoomMove(this.p, this.id)
    if (turn) g.turn((dir[0] + dir[1]) * (e.shiftKey ? 10 : 1), true)
    else {
      const m = e.shiftKey ? 0.1 : 0.01, c = this.v.camera.matrixWorld.elements, r = new THREE.Vector3(c[0], 0, c[2]).normalize()
      const a = Math.abs(r.x) >= Math.abs(r.z) ? { x: Math.sign(r.x), z: 0 } : { x: 0, z: Math.sign(r.z) }
      g.move((a.x * dir[0] + a.z * dir[1]) * m, (a.z * dir[0] - a.x * dir[1]) * m, 0)
    }
    this.on.commit()
  }
  private key(e: KeyboardEvent) {
    if (!this.active || !this.host.offsetParent || /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName) || document.querySelector('.ne-back')) return
    const eat = () => { e.preventDefault(); e.stopImmediatePropagation() }
    if (e.key === 'Escape') { eat(); if (this.drag) this.cancel(); else this.on.close() }
    else if (this.drag) return
    else if (e.key === 'Delete' || e.key === 'Backspace') { eat(); this.on.remove(this.id!) }
    else if ((e.key === 'd' || e.key === 'D') && (e.ctrlKey || e.metaKey)) { eat(); this.on.duplicate(this.id!) }
    else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey) { eat(); this.on.turn(this.id!, e.shiftKey ? 15 : 90) }
  }

  place() {
    if (!this.active) return
    const hide = this.v.mode !== 'orbit' || this.v.after || this.v.split != null
    this.root.classList.toggle('away', hide)
    if (hide) return
    this.v.camera.updateMatrixWorld()
    const W = this.host.clientWidth, H = this.host.clientHeight, gone = !!this.id && !!this.on.hidden?.(this.id)
    const put = (e: HTMLElement, x: number, y: number) => { e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)` }
    const a = this.pos(false), b = this.pos(true), q = a && this.screen(a), s = b && this.screen(b)
    const seen = (k: typeof q) => !gone && !!k && k.front && k.x > 0 && k.x < W && k.y > 0 && k.y < H
    this.knob.style.visibility = !this.drag?.turn && (seen(q) || (q && this.drag)) ? '' : 'hidden'
    this.spin.style.visibility = (seen(s) || (s && this.drag?.turn)) && !(this.drag && !this.drag.turn) ? '' : 'hidden'
    if (q) put(this.knob, q.x, q.y)
    // vue de loin : la flèche garde ses distances avec la croix
    if (q && s && !this.drag) { const d = Math.hypot(s.x - q.x, s.y - q.y); if (d < 58) { s.x = q.x + (d > 1 ? (s.x - q.x) / d : 1) * 58; s.y = q.y + (d > 1 ? (s.y - q.y) / d : 0) * 58 } }
    if (s) put(this.spin, s.x, s.y)
    const at = this.drag?.turn ? s : q
    if (this.bubble.hidden || !at) return
    const m = this.bubble.offsetWidth / 2 + 8
    put(this.bubble, Math.max(m, Math.min(W - m, at.x)), Math.max(24, at.y - (matchMedia('(pointer: coarse)').matches ? 74 : 44)))
  }
}
