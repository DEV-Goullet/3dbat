// Meuble corrigé dans la vue 3D : tirer ses faces, le déplacer, taper ses mesures, changer son type.
// Mêmes poignées et même barre que les ouvertures et les murs (edit3d.ts, wall3d.ts).
import * as THREE from 'three'
import type { Furniture, Project } from './types'
import type { Viewer3D } from './view3d'
import { isCopy } from './eq3d'
import { parseCm } from './edit3d'
import { applyBox, boxOf, canBeColumn, columnNote, depthSide, dimsOfFurn, dragFace, furnAxes, handlesOfFurn, isHung, keepRound, liftFurn, moveFurn, norm, sameBox, setFurnDim, setFurnType, slideFurn, spinFurn, turnFurn, type FurnBox, type FurnDim, type FurnEdit, type FurnHandle } from './furnedit'
import { furnDef, furnOptions, isRound } from './furniture'
import { ic } from './icons'
import { numPad } from './numpad'

export interface Furn3DHooks {
  commit(): void
  live(): void
  close(): void
  remove(id: string): void
  duplicate(id: string): void
  more(): void
  undo(): void
  redo(): void
  history(): { undo: boolean; redo: boolean }
}

const TITLE: Record<FurnHandle, string> = { s0: 'Tirer ce côté', s1: 'Tirer ce côté', y0: 'Tirer le bas', y1: 'Tirer le haut', d: 'Régler la profondeur', move: 'Déplacer', lift: 'Monter ou descendre', turn: 'Tourner librement' }
const DIM_TITLE: Record<FurnDim, string> = { w: 'Largeur', h: 'Hauteur', d: 'Profondeur', b: 'Hauteur depuis le sol', a: 'Angle' }
const DIM_OF: Record<Exclude<FurnHandle, 'move' | 'lift' | 'turn'>, FurnDim> = { s0: 'w', s1: 'w', y0: 'h', y1: 'h', d: 'd' }
const nb = (v: number) => (Math.round(v * 1000) / 10).toLocaleString('fr-FR', { useGrouping: false })
const coarse = () => matchMedia('(pointer: coarse)').matches

interface Drag { h: FurnHandle; pid: number; x: number; y: number; cx: number; cy: number; from: FurnBox; ray0: THREE.Ray; origin: THREE.Vector3; pxm: number; hung: boolean; low: boolean; free: boolean; moved: boolean; flat: boolean; label: boolean }

export class Furn3D {
  private p: Project | null = null
  private f: Furniture | null = null
  private root = document.createElement('div')
  private bar = document.createElement('div')
  private bubble = document.createElement('div')
  private pad = document.createElement('div')
  private knobs = new Map<FurnHandle, HTMLButtonElement>()
  private dims = new Map<FurnDim, HTMLButtonElement>()
  private drag: Drag | null = null
  private pending = 0
  private last: FurnHandle | null = null
  /** La vue s'est déjà approchée de ce meuble. */
  private seen = false
  /** Place de la poignée de hauteur autour de la croix, en pixels. */
  private liftAt: [number, number] = [0, 0]
  private turnAt: [number, number] = [0, 0]
  private field: { k: FurnDim; text: string; input: HTMLInputElement | null } | null = null
  private note = { text: '', until: 0 }

  constructor(private v: Viewer3D, private host: HTMLElement, private on: Furn3DHooks) {
    this.root.className = 'e3d f3d'
    this.root.hidden = true
    this.bar.className = 'e3d-bar'
    this.bubble.className = 'e3d-bubble'
    this.bubble.hidden = true
    this.pad.className = 'e3d-pad'
    this.pad.hidden = true
    for (const h of ['s0', 's1', 'y0', 'y1', 'd', 'move', 'lift', 'turn'] as FurnHandle[]) {
      const b = document.createElement('button')
      b.className = `e3d-h ${h}`
      b.dataset.h = h
      b.title = TITLE[h]
      b.setAttribute('aria-label', TITLE[h])
      b.innerHTML = h === 'move' ? ic('move', 16) : h === 'lift' ? ic('updown', 17) : h === 'turn' ? ic('rotate', 15) : ''
      b.addEventListener('pointerdown', (e) => this.start(e, h))
      b.addEventListener('pointermove', (e) => this.moveTo(e))
      b.addEventListener('pointerup', (e) => { if (this.drag?.pid === e.pointerId) this.end() })
      b.addEventListener('pointercancel', () => this.cancel())
      b.addEventListener('keydown', (e) => this.nudge(e, h))
      this.knobs.set(h, b)
      this.root.append(b)
    }
    for (const k of ['w', 'h', 'd', 'b', 'a'] as FurnDim[]) {
      const b = document.createElement('button')
      b.className = `e3d-c ${k}`
      b.dataset.k = k
      b.title = `${DIM_TITLE[k]} : toucher pour taper la mesure`
      // la hauteur depuis le sol se tire comme la poignée « monter », ou se tape
      if (k === 'b') {
        b.title = 'Hauteur depuis le sol : tirer pour monter ou descendre, toucher pour taper'
        b.addEventListener('pointerdown', (e) => this.start(e, 'lift', true))
        b.addEventListener('click', (e) => { if (!e.detail) this.edit(k) })
      } else b.addEventListener('click', () => this.edit(k))
      this.dims.set(k, b)
      this.root.append(b)
    }
    this.root.append(this.bubble, this.bar, this.pad)
    host.append(this.root)
    window.addEventListener('keydown', (e) => this.key(e), true)
  }

  get active() { return !!this.f }
  get id() { return this.f?.id ?? null }

  target(p: Project | null, id: string | null, focus = false) {
    if (this.drag) this.cancel()
    const again = !!id && this.f?.id === id
    this.closeField()
    this.p = p
    this.f = p?.furniture?.find((x) => x.id === id) ?? null
    this.root.hidden = !this.f
    if (!again) { this.last = null; this.seen = false; this.liftAt = [0, 0]; this.turnAt = [0, 0] }
    if (!this.f) return
    const hs = handlesOfFurn(this.f)
    for (const [h, b] of this.knobs) b.classList.toggle('off', !hs.includes(h))
    this.renderBar()
    if (focus && !this.seen) { this.seen = true; this.focus() }
    this.place()
  }

  private renderBar() {
    const f = this.f, p = this.p
    if (!f || !p) return
    const h = this.on.history(), msg = Date.now() < this.note.until ? this.note.text : null
    const scan = f.type.startsWith('scan:')
    const acts = [
      canBeColumn(f) ? `<button data-a="column" title="Un seul élément, du sol jusqu'en haut">${ic('oven', 17)}Colonne de fours</button>` : '',
      (f.y ?? 0) > 0.005 && f.type !== 'mezzanine' ? `<button data-a="floor" title="Poser au sol">${ic('floor', 17)}Au sol</button>` : '',
      `<button data-a="turn" title="Tourner d'un quart de tour" aria-label="Tourner d'un quart de tour">${ic('rotate', 17)}<span>Tourner</span></button>`,
      `<button data-a="angle" title="Taper l'angle" aria-label="Angle : ${nb(norm(f.rot) / 100)} degrés">${nb(norm(f.rot) / 100)}°</button>`,
      `<button data-a="dup" title="Dupliquer" aria-label="Dupliquer">${ic('copy', 17)}</button>`,
      `<button data-a="more" title="Choisir d'autres éléments, pour les déplacer ensemble" aria-label="Choisir d'autres éléments">${ic('multi', 17)}</button>`,
    ].join('')
    this.bar.innerHTML = `<div class="e3d-row"><span class="e3d-name">${ic('sofa', 18)}${scan ? '<b></b>' : `<select class="e3d-kind" aria-label="Type de meuble">${furnOptions(f.type)}</select>`}</span>
      <button data-a="zoom" class="primary" title="Rapprocher la vue pour voir les poignées" aria-label="Zoom">${ic('zoomIn', 18)}<span>Zoom</span></button>
      <button data-a="undo" title="Annuler (Ctrl+Z)" aria-label="Annuler"${h.undo ? '' : ' disabled'}>${ic('undo', 18)}</button><button data-a="redo" title="Refaire (Ctrl+Y)" aria-label="Refaire"${h.redo ? '' : ' disabled'}>${ic('redo', 18)}</button>
      <button data-a="del" class="danger" title="Supprimer (Suppr)" aria-label="Supprimer">${ic('trash', 18)}</button>
      <button data-a="ok" class="primary" title="Terminer (Échap)">${ic('check', 18)}OK</button></div><div class="e3d-row e3d-door">${acts}</div><p class="e3d-msg${msg ? ' info' : ''}"></p>`
    const b = this.bar.querySelector('b')
    if (b) b.textContent = f.label || furnDef(f.type).label
    this.bar.querySelector('.e3d-msg')!.textContent = msg ?? (f.type === 'rug' ? 'Tirez un rond, ou touchez une mesure pour la taper.' : 'Rond plein : déplacer. Rond blanc : redimensionner.')
    const sel = this.bar.querySelector<HTMLSelectElement>('.e3d-kind')
    if (sel) sel.onchange = () => this.retype(sel.value)
    const act: Record<string, () => void> = {
      column: () => this.retype('oven_column'),
      floor: () => { f.y = undefined; this.on.commit() },
      turn: () => { applyBox(f, turnFurn(p, boxOf(f))); this.on.commit() },
      angle: () => this.edit('a'),
      zoom: () => this.focus(true), undo: () => this.on.undo(), redo: () => this.on.redo(), dup: () => this.on.duplicate(f.id), more: () => this.on.more(), del: () => this.on.remove(f.id),
      ok: () => { if (this.field) this.applyField(); this.on.close() },
    }
    this.bar.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => (x.onclick = act[x.dataset.a!]))
  }
  private retype(type: string) {
    const f = this.f, p = this.p
    if (!f || !p) return
    this.last = null
    const n = columnNote(setFurnType(p, f, type))
    this.on.commit()
    if (n) this.say(n)
    this.focus()
  }
  say(msg: string) { this.note = { text: msg, until: Date.now() + 5000 }; this.renderBar(); setTimeout(() => { if (Date.now() >= this.note.until && !this.drag) this.renderBar() }, 5100) }

  // ---- repères ----

  /** Point du meuble : s et t depuis son centre, y depuis le sol. */
  private pt(s: number, y: number, t: number) {
    const f = this.f!, { u, v } = furnAxes(f.rot)
    return new THREE.Vector3(f.x + u.x * s + v.x * t, y, f.z + u.z * s + v.z * t)
  }
  /** Meuble bas et large vu d'en haut : la croix se pose sur le dessus. */
  private flat() {
    if (this.drag) return this.drag.flat // les poignées ne sautent pas d'une face à l'autre pendant un geste
    const f = this.f!, c = this.v.camera.position, over = c.y - (f.y ?? 0) - f.h
    return f.h < 0.75 && f.h < Math.max(f.d, 0.5) && over * f.d > f.h * Math.hypot(c.x - f.x, c.z - f.z) * 0.8
  }
  private front() { return depthSide(this.p!, this.f!) }
  private handlePos(h: FurnHandle) {
    const f = this.f!, y0 = f.y ?? 0, y1 = y0 + f.h, my = (y0 + y1) / 2, flat = this.flat(), t = (this.front() * f.d) / 2
    if (h === 's0' || h === 's1') return this.pt(((h === 's1' ? 1 : -1) * f.w) / 2, flat ? y1 : my, flat ? 0 : t)
    if (h === 'y0') return this.pt(0, y0, t)
    if (h === 'y1') return this.pt(0, y1, t)
    if (h === 'd') return handlesOfFurn(f).includes('y0') ? this.pt(this.near() * f.w / 2, y0, t) : this.pt(0, y1, t)
    return flat ? this.pt(0, y1, 0) : this.pt(0, my, t)
  }
  /** Côté du meuble le plus proche de l'œil : la profondeur s'y lit le mieux. */
  private near() {
    const f = this.f!, c = this.v.camera.position, { u } = furnAxes(f.rot)
    return (c.x - f.x) * u.x + (c.z - f.z) * u.z < 0 ? -1 : 1
  }
  private axis(h: 's' | 'y' | 't') {
    const { u, v } = furnAxes(this.f!.rot)
    return h === 's' ? new THREE.Vector3(u.x, 0, u.z) : h === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(v.x, 0, v.z)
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

  private start(e: PointerEvent, h: FurnHandle, label = false) {
    e.preventDefault(); e.stopPropagation()
    if (!this.f || !this.p || this.drag || (e.pointerType === 'mouse' && e.button)) return
    if (this.field) this.applyField()
    const origin = this.handlePos(h), dist = origin.distanceTo(this.v.camera.position)
    // mètres par pixel au niveau de la poignée
    const pxm = (2 * dist * Math.tan((this.v.camera.fov * Math.PI) / 360)) / Math.max(1, this.host.clientHeight)
    this.drag = { h, pid: e.pointerId, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, from: boxOf(this.f), ray0: this.rayAt(e.clientX, e.clientY), origin, pxm, hung: isHung(this.p, this.f), low: false, free: false, moved: false, flat: this.flat(), label }
    // vue rasante : le sol fuit à l'horizon sous le pointeur, on suit alors l'écran
    this.drag.low = Math.abs(this.drag.ray0.direction.y) < 0.3
    if (h !== 'lift' && h !== 'turn') this.last = h
    const b = this.knobs.get(h)!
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
  /** Déplacement le long d'un axe, au plus près du pointeur ; à l'écran si l'axe fuit vers l'œil. */
  private along(axis: THREE.Vector3, ray: THREE.Ray) {
    const d = this.drag!
    const param = (r: THREE.Ray) => {
      const w = d.origin.clone().sub(r.origin), b = axis.dot(r.direction), k = 1 - b * b
      return k < 0.03 ? null : (b * w.dot(r.direction) - w.dot(axis)) / k
    }
    const a = param(d.ray0), z = param(ray)
    if (a !== null && z !== null) return z - a
    const o = this.screen(d.origin), q = this.screen(d.origin.clone().add(axis.clone().multiplyScalar(0.1)))
    return ((d.cy - d.y) * (q.y >= o.y ? 1 : -1)) * d.pxm
  }
  /** Déplacement au sol sous le pointeur, en mètres. */
  private ground(ray: THREE.Ray) {
    const d = this.drag!, up = Math.sign(d.ray0.direction.y) || -1
    if (d.low) {
      const c = this.v.camera, fwd = c.getWorldDirection(new THREE.Vector3()), tilt = Math.max(0.35, Math.abs(fwd.y))
      fwd.y = 0; fwd.normalize()
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x)
      return right.multiplyScalar((d.cx - d.x) * d.pxm).addScaledVector(fwd, ((d.y - d.cy) * d.pxm) / tilt)
    }
    const hit = (r: THREE.Ray) => r.origin.clone().addScaledVector(r.direction, (d.origin.y - r.origin.y) / (Math.max(0.15, r.direction.y * up) * up))
    return hit(ray).sub(hit(d.ray0))
  }
  private step() {
    const d = this.drag, f = this.f, p = this.p
    if (!d || !f || !p) return
    // les axes et les repères se lisent sur le meuble tel qu'il était au début du geste
    const now = boxOf(f)
    applyBox(f, d.from)
    const ray = this.rayAt(d.cx, d.cy), tol = d.free ? 0 : Math.min(0.06, d.pxm * 9)
    let r: FurnEdit | null = null
    if (d.h === 'lift') {
      const by = this.along(this.axis('y'), ray)
      if (Number.isFinite(by)) r = liftFurn(p, f, d.from, by, tol)
    } else if (d.h === 'turn') {
      // le devant du meuble suit le pointeur : un demi-degré par pixel
      r = spinFurn(p, d.from, d.from.rot - (d.cx - d.x) * 0.5, d.free ? 0 : 3)
    } else if (d.h !== 'move') {
      const by = this.along(this.axis(d.h === 'd' ? 't' : d.h[0] as 's' | 'y'), ray)
      if (Number.isFinite(by)) r = dragFace(p, f, d.from, d.h, by, tol)
    } else {
      if (d.hung) {
        const n = this.axis('t'), plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, d.origin)
        const a = d.ray0.intersectPlane(plane, new THREE.Vector3()), b = ray.intersectPlane(plane, new THREE.Vector3())
        const ok = a && b && Math.min(Math.abs(d.ray0.direction.dot(n)), Math.abs(ray.direction.dot(n))) > 0.25, m = ok ? b.clone().sub(a) : null
        r = slideFurn(p, f, d.from, m ? m.dot(this.axis('s')) : this.along(this.axis('s'), ray), m ? m.y : this.along(this.axis('y'), ray), tol, d.free)
      } else {
        const m = this.ground(ray)
        // d'un point de vue bas, quelques pixels suffisent à viser derrière un mur : il ne se franchit que vu de haut
        r = moveFurn(p, f, d.from, m.x, m.z, tol, d.free, Math.abs(d.ray0.direction.y) > 0.6 ? 'pass' : 'solid')
      }
    }
    applyBox(f, r ? r.box : now)
    if (!r) return
    const text = d.h === 'turn' ? `Angle ${nb(f.rot / 100)}°` : d.h === 'move' || d.h === 'lift' ? (d.hung || d.h === 'lift' ? `À ${nb(f.y ?? 0)} cm du sol` : 'Déplacer') : `${{ w: this.name('w'), h: 'Hauteur du meuble', d: 'Profondeur' }[DIM_OF[d.h] as 'w']} ${nb(f[DIM_OF[d.h] as 'w'])} cm`
    this.bubble.textContent = [text, r.limit ?? r.note].filter(Boolean).join(' · ')
    this.bubble.classList.toggle('stop', !!r.limit)
    this.bubble.hidden = false
    if (!sameBox(now, r.box)) this.redraw()
    this.place()
  }
  private redraw() { this.v.rebuildFurniture(this.f!.id); this.on.live() }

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
    if (d.label && !d.moved) { this.edit('b'); return }
    if (!sameBox(d.from, boxOf(this.f!))) this.on.commit()
  }
  private cancel() {
    const d = this.drag, f = this.f
    if (!d) return
    this.stopDrag()
    if (!f || sameBox(d.from, boxOf(f))) return
    applyBox(f, d.from)
    this.redraw()
  }

  /** Flèches du clavier sur une poignée : 1 cm par appui, 10 cm avec Maj. */
  private nudge(e: KeyboardEvent, h: FurnHandle) {
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], f = this.f, p = this.p
    if (!dir || !f || !p || this.drag) return
    e.preventDefault(); e.stopPropagation()
    const q = e.shiftKey ? 0.1 : 0.01, b = boxOf(f), o = this.handlePos(h)
    // vers la droite de l'écran, quel que soit le côté d'où on regarde
    const flip = (k: 's' | 't') => (this.screen(o.clone().add(this.axis(k).multiplyScalar(0.1))).x < this.screen(o).x ? -1 : 1)
    let r: FurnEdit
    if (h === 'lift') r = liftFurn(p, f, b, dir[1] * q, 0)
    else if (h === 'turn') r = spinFurn(p, b, b.rot + (dir[0] + dir[1]) * (e.shiftKey ? 15 : 1), 0)
    else if (h === 'move') {
      const { u, v } = furnAxes(f.rot), s = dir[0] * flip('s') * q
      r = isHung(p, f) ? slideFurn(p, f, b, s, dir[1] * q, 0, true) : moveFurn(p, f, b, u.x * s - v.x * dir[1] * q, u.z * s - v.z * dir[1] * q, 0, true)
    } else r = dragFace(p, f, b, h, h[0] === 'y' ? dir[1] * q : h === 'd' ? (dir[0] + dir[1]) * this.front() * q : dir[0] * flip('s') * q, 0)
    if (sameBox(r.box, b)) return
    this.last = h
    applyBox(f, r.box)
    this.on.commit()
  }

  // ---- mesures à taper ----

  private name(k: FurnDim) { return k === 'w' && this.f && isRound(this.f.type) ? 'Diamètre' : DIM_TITLE[k] }
  private value(k: FurnDim) { return k === 'a' ? norm(this.f!.rot) / 100 : k === 'b' ? this.f!.y ?? 0 : this.f![k] }
  private edit(k: FurnDim) {
    if (!this.f) return
    if (this.field) this.applyField()
    const f = (this.field = { k, text: '', input: null as HTMLInputElement | null })
    this.root.classList.add('typing')
    this.dims.get(k)!.classList.add('on')
    if (coarse()) { numPad(this.pad, { title: this.name(k), now: `${nb(this.value(k))}${k === 'a' ? '°' : ' cm'}`, unit: k === 'a' ? '°' : 'cm', f, ok: () => this.applyField(), close: () => this.closeField() }); return }
    const i = document.createElement('input')
    i.className = 'e3d-in'
    i.inputMode = 'decimal'
    i.autocomplete = 'off'
    i.setAttribute('aria-label', `${this.name(k)} en ${k === 'a' ? 'degrés' : 'centimètres'}`)
    i.value = nb(this.value(k))
    f.input = i
    this.root.append(i)
    this.place()
    i.focus({ preventScroll: true })
    i.select()
    i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') this.applyField(); if (e.key === 'Escape') this.closeField() })
    i.addEventListener('blur', () => { if (this.field?.input === i) this.applyField() })
  }
  private applyField() {
    const q = this.field, f = this.f, p = this.p
    if (!q || !f || !p) return
    const raw = (q.input ? q.input.value : q.text).trim()
    this.closeField()
    if (!raw || raw === nb(this.value(q.k))) return
    const deg = Number(raw.replace('°', '').replace(',', '.'))
    const v = q.k === 'a' ? (Number.isFinite(deg) ? deg : null) : parseCm(raw)
    if (v === null && q.k === 'a') { this.say('Angle non compris. Exemple : 45.'); return }
    if (v === null) { this.say('Mesure non comprise. Exemple : 60, ou 0,6 m.'); return }
    // le côté opposé à la dernière poignée tirée reste en place
    const r = setFurnDim(p, boxOf(f), q.k, v, this.last === 's0' ? 1 : this.last === 's1' ? -1 : 0, this.last === 'y0' && (f.y ?? 0) > 0.005)
    r.box = keepRound(f, boxOf(f), r.box)
    const moved = !sameBox(r.box, boxOf(f))
    applyBox(f, r.box)
    if (moved) this.on.commit()
    if (r.limit) this.say(r.limit)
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
    if (!this.f || !this.host.offsetParent || /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return
    const eat = () => { e.preventDefault(); e.stopImmediatePropagation() }
    if (e.key === 'Escape') { eat(); if (this.drag) this.cancel(); else if (this.field) this.closeField(); else this.on.close() }
    else if (!this.drag && (e.key === 'Delete' || e.key === 'Backspace')) { eat(); this.on.remove(this.f.id) }
    else if (!this.drag && isCopy(e)) { eat(); this.on.duplicate(this.f.id) }
  }

  // ---- affichage ----

  /** Rapproche la vue, côté façade, quand les poignées se toucheraient ou sortiraient de l'écran. */
  focus(force = false) {
    const f = this.f
    if (!f) return
    this.v.camera.updateMatrixWorld()
    const W = this.host.clientWidth, H = this.host.clientHeight, high = this.ceiling() + 56, low = H - this.bar.offsetHeight - 30, q = handlesOfFurn(f).filter((h) => h !== 'lift' && h !== 'turn').map((h) => this.screen(this.handlePos(h)))
    const apart = q.every((a, i) => q.every((b, j) => i === j || Math.hypot(a.x - b.x, a.y - b.y) > (coarse() ? 40 : 34)))
    if (!force && apart && q.every((k) => k.front && k.x > 24 && k.x < W - 24 && k.y > high && k.y < low)) return
    const y0 = f.y ?? 0, c = this.pt(0, y0 + f.h / 2, 0), k = Math.tan((this.v.camera.fov * Math.PI) / 360)
    const from = this.v.camera.position.clone().sub(c), n = this.axis('t').multiplyScalar(this.front()), u = this.axis('s')
    const flat = f.h < 0.75 && f.h < Math.max(f.d, 0.5) && y0 + f.h < 1.3, dir = n.clone().addScaledVector(u, from.dot(u) >= 0 ? 0.55 : -0.55).add(new THREE.Vector3(0, flat ? 1.1 : 0.4, 0)).normalize()
    // la barre du bas prend sa part de l'écran
    const free = Math.max(0.4, (low - high + 20) / H), wide = f.w + f.d * 0.6, tall = flat ? f.h + f.d * 0.7 : f.h + f.d * 0.6
    const dist = Math.max(1.4, tall / (0.8 * free * 2 * k), wide / (0.6 * 2 * k * (W / H))) + f.d / 2
    const to = c.clone().addScaledVector(dir, dist), drop = new THREE.Vector3(0, ((H - low - high + 10) / H) * k * dist, 0)
    c.sub(drop); to.sub(drop)
    to.y = Math.max(0.3, to.y)
    this.v.flyTo(c, to)
  }

  /** Bas de la barre d'outils de la 3D, quand elle est en haut : rien ne doit passer dessous. */
  private ceiling() {
    const b = this.host.parentElement?.querySelector('.v3d-bar')?.getBoundingClientRect(), h = this.host.getBoundingClientRect()
    return b?.height && b.top - h.top < h.height / 2 ? b.bottom - h.top : 0
  }

  place() {
    const f = this.f
    if (!f || !this.p) return
    const hide = this.v.mode !== 'orbit' || this.v.after || this.v.split != null || !this.v.showFurn
    this.root.classList.toggle('away', hide)
    if (hide) return
    this.v.camera.updateMatrixWorld()
    const W = this.host.clientWidth, H = this.host.clientHeight
    const put = (e: HTMLElement, x: number, y: number) => { e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)` }
    const taken: { x: number; y: number; w: number; h: number }[] = []
    let tight = false
    const C = this.screen(this.pt(0, (f.y ?? 0) + f.h / 2, 0)), gap = coarse() ? 34 : 26
    const order = (['move', 'y1', 's1', 's0', 'd', 'y0'] as FurnHandle[]).filter((h) => handlesOfFurn(f).includes(h))
    for (const h of order) {
      const b = this.knobs.get(h)!, q = this.screen(this.handlePos(h)), on = this.drag?.h === h
      // vue de loin : seules les poignées qui ne se recouvrent pas restent
      const clear = taken.every((o) => Math.hypot(o.x - q.x, o.y - q.y) > gap), inside = q.front && q.x > -10 && q.x < W + 10 && q.y > -10 && q.y < H + 10
      if (!clear && inside) tight = true
      const show = on || (inside && clear)
      b.style.visibility = show ? '' : 'hidden'
      if (!show) continue
      put(b, q.x, q.y)
      taken.push({ x: q.x, y: q.y, w: 26, h: 26 })
      if (h !== 'move' && h !== 'd') b.style.cursor = Math.abs(q.x - C.x) > Math.abs(q.y - C.y) ? 'ew-resize' : 'ns-resize'
    }
    // monter ou descendre : à côté de la croix, à la première place libre
    const lift = this.knobs.get('lift')!, m = this.screen(this.handlePos('move')), seen0 = handlesOfFurn(f).includes('lift'), seen = m.front && m.x > 0 && m.x < W && m.y > 0 && m.y < H
    lift.style.visibility = (seen && seen0) || this.drag?.h === 'lift' ? '' : 'hidden'
    if ((seen && seen0) || this.drag?.h === 'lift') {
      const room = (o: [number, number]) => Math.min(...taken.map((k) => Math.hypot(k.x - m.x - o[0], k.y - m.y - o[1])), m.x + o[0] - 4, W - 4 - m.x - o[0])
      const need = coarse() ? 40 : 34, g = need + 8
      const spots: [number, number][] = [[g, 0], [-g, 0], [0, -g], [0, g], [g, -g], [-g, -g], [g * 2, 0], [-g * 2, 0], [g * 2.6, -g], [-g * 2.6, -g]]
      // elle garde sa place tant que rien ne la gêne
      if (this.drag?.h !== 'lift' && room(this.liftAt) < need) this.liftAt = spots.find((o) => room(o) >= need) ?? spots.reduce((x, y) => (room(y) > room(x) ? y : x))
      const x = m.x + this.liftAt[0], y = m.y + this.liftAt[1]
      put(lift, x, y)
      taken.push({ x, y, w: 30, h: 30 })
    }
    // tourner : même principe, mais elle s'efface s'il n'y a pas la place
    const spin = this.knobs.get('turn')!, need = coarse() ? 40 : 34, g = need + 8
    const free = (o: [number, number]) => Math.min(...taken.map((k) => Math.hypot(k.x - m.x - o[0], k.y - m.y - o[1])), m.x + o[0] - 4, W - 4 - m.x - o[0])
    if (this.drag?.h !== 'turn' && free(this.turnAt) < need) this.turnAt = ([[-g, 0], [g, 0], [0, g], [0, -g], [-g, g], [g, g], [-g, -g], [g, -g], [-g * 2, 0], [g * 2, 0]] as [number, number][]).find((o) => free(o) >= need) ?? [0, 0]
    const turning = this.drag?.h === 'turn', roomy = turning || (seen && free(this.turnAt) >= need)
    spin.style.visibility = roomy ? '' : 'hidden'
    if (roomy) { const x = m.x + this.turnAt[0], y = m.y + this.turnAt[1]; put(spin, x, y); taken.push({ x, y, w: 28, h: 28 }) }
    this.root.classList.toggle('tight', tight && !this.v.flying && !this.drag)
    // mesures : largeur au-dessus, hauteur sur le côté, profondeur le long du bas, puis hauteur depuis le sol
    const y0 = f.y ?? 0, y1 = y0 + f.h, t = (this.front() * f.d) / 2, S = (s: number, y: number, k: number) => this.screen(this.pt(s, y, k))
    const flat = this.flat(), top = S(0, y1, flat ? -t : t), my = (y0 + y1) / 2, nr = this.near(), a = S(-f.w / 2, my, t), b = S(f.w / 2, my, t), side = (a.x > b.x) === (nr < 0) ? (a.x > b.x ? b : a) : a.x > b.x ? a : b
    const out = side.x > C.x ? 1 : -1, dm = S((nr * f.w) / 2, flat ? y1 : y0, 0), bot = S(0, y0, t), floor = S(0, 0, t)
    const spots: Record<FurnDim, { x: number; y: number; ok: boolean }> = {
      w: { x: top.x, y: top.y - 32, ok: top.front },
      h: { x: side.x + out * 52, y: side.y, ok: side.front },
      d: { x: dm.x + (dm.x > C.x ? 46 : -46), y: dm.y + (flat ? -16 : 14), ok: dm.front },
      b: { x: bot.x, y: Math.max(Math.min((bot.y + floor.y) / 2, H - this.bar.offsetHeight - 36), bot.y + 32), ok: bot.front },
      a: { x: C.x, y: C.y - 60, ok: false },
    }
    if (this.drag && !this.bubble.hidden) {
      // le message se place hors du meuble : au-dessus de la largeur, sinon dessous
      const q = [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [y0, y1].map((y) => S((i * f.w) / 2, y, (j * f.d) / 2)))), up = Math.min(...q.map((c) => c.y), top.y - 46) - 26
      const bw = this.bubble.offsetWidth, x = Math.max(bw / 2 + 8, Math.min(W - bw / 2 - 8, C.x)), y = up > this.ceiling() + 22 ? up : Math.min(H - this.bar.offsetHeight - 44, Math.max(...q.map((c) => c.y)) + 34)
      put(this.bubble, x, y)
      taken.push({ x, y, w: bw, h: 34 })
    }
    const br = this.bar.getBoundingClientRect(), hr = this.host.getBoundingClientRect()
    taken.push({ x: br.left - hr.left + br.width / 2, y: br.top - hr.top + br.height / 2, w: br.width, h: br.height })
    const roof = this.ceiling(), ks = dimsOfFurn(f)
    for (const [k, e] of this.dims) {
      const q = spots[k], on = this.field?.k === k, text = k === 'a' ? `${nb(this.value(k))}°` : k === 'b' ? (y0 < 0.005 ? 'au sol' : `à ${nb(this.value(k))} cm du sol`) : `${nb(this.value(k))} cm`, w = text.length * 7.6 + 18, h = 28
      const fits = (x: number, y: number) => x > w / 2 && x < W - w / 2 && y > roof + h / 2 && y < H - h / 2 && !taken.some((o) => Math.abs(o.x - x) < (o.w + w) / 2 && Math.abs(o.y - y) < (o.h + h) / 2)
      // place prévue, sinon juste à côté
      const at = [[0, 0], [0, 30], [0, -30], [out * 40, 0], [-out * 40, 0], [out * 40, 34], [-out * 40, 34]].map(([dx, dy]) => ({ x: q.x + dx, y: q.y + dy })).find((c) => fits(c.x, c.y))
      const show = on || (ks.includes(k) && q.ok && !!at), c = at ?? q
      e.style.visibility = show ? '' : 'hidden'
      if (e.textContent !== text) e.textContent = text
      put(e, c.x, c.y)
      if (show) taken.push({ x: c.x, y: c.y, w, h })
      if (on && this.field!.input) put(this.field!.input, Math.max(50, Math.min(W - 50, c.x)), Math.max(20, Math.min(H - 20, c.y)))
    }
  }
}
