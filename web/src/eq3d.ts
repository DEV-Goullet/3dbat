// Équipement corrigé dans la vue 3D : prise, luminaire, évier, nourrice, évacuation… On le tire le long des murs,
// dans la pièce ou au plafond, on règle sa hauteur et sa distance aux angles.
import * as THREE from 'three'
import type { Equipment, Project } from './types'
import { eqDef } from './types'
import type { Viewer3D } from './view3d'
import { wallFrames } from './arch'
import { snapToWall } from './geometry'
import { parseCm } from './edit3d'
import { ic } from './icons'
import { numPad } from './numpad'
import { ceilingOver, frameAt, halfWidth, hasHeight, isManifold, MAX_OUTS, MIN_OUTS, moveEquipment, outside, outsOf, placeEquipment, placeOf, setHeight, setMount, slideOff, toWall, usedOuts, wallSpot, type Place } from './plumbing'

export interface Eq3DHooks {
  commit(): void
  live(): void
  close(): void
  remove(id: string): void
  duplicate(id: string): void
  undo(): void
  redo(): void
  history(): { undo: boolean; redo: boolean }
}

/** Ctrl+D ou Cmd+D : dupliquer. */
export const isCopy = (k: KeyboardEvent) => (k.ctrlKey || k.metaKey) && k.key.toLowerCase() === 'd'
const coarse = () => matchMedia('(pointer: coarse)').matches
const nb = (v: number) => (Math.round(v * 1000) / 10).toLocaleString('fr-FR', { useGrouping: false })

type Dim = 'b' | 'l' | 'r'
const DIM: Record<Dim, string> = { b: 'Hauteur depuis le sol', l: "Distance jusqu'à l'angle", r: "Distance jusqu'à l'angle" }
/** Écart au mur d'un élément qu'on en détache (m). */
const APART = 0.4

export class Eq3D {
  private p: Project | null = null
  private e: Equipment | null = null
  private root = document.createElement('div')
  private bar = document.createElement('div')
  private bubble = document.createElement('div')
  private pad = document.createElement('div')
  private knob = document.createElement('button')
  private lift = document.createElement('button')
  /** traits entre l'élément et les deux bouts du mur */
  private rule = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  private dims = new Map<Dim, HTMLButtonElement>()
  private drag: { lift: boolean; at: Place; y: number; pid: number; x: number; y0: number; dx: number; dy: number; cx: number; cy: number; free: boolean; moved: boolean; from: { x: number; z: number; h: number } } | null = null
  private pending = 0
  private field: { k: Dim; text: string; input: HTMLInputElement | null } | null = null
  private note = { text: '', until: 0 }

  constructor(private v: Viewer3D, private host: HTMLElement, private on: Eq3DHooks) {
    this.root.className = 'e3d q3d'
    this.root.hidden = true
    this.rule.innerHTML = '<path/>'
    this.root.append(this.rule)
    this.bar.className = 'e3d-bar'
    this.bubble.className = 'e3d-bubble'
    this.bubble.hidden = true
    this.pad.className = 'e3d-pad'
    this.pad.hidden = true
    for (const [b, cls, title, icon] of [[this.knob, 'move', 'Déplacer', 'move'], [this.lift, 'lift', 'Monter ou descendre', 'updown']] as const) {
      b.className = `e3d-h ${cls}`
      b.title = title
      b.setAttribute('aria-label', title)
      b.innerHTML = ic(icon, 16)
      b.addEventListener('pointerdown', (e) => this.start(e, b === this.lift))
      b.addEventListener('pointermove', (e) => this.moveTo(e))
      b.addEventListener('pointerup', (e) => { if (this.drag?.pid === e.pointerId) this.end() })
      b.addEventListener('pointercancel', () => this.cancel())
      b.addEventListener('keydown', (e) => this.nudge(e, b === this.lift))
      this.root.append(b)
    }
    for (const k of ['b', 'l', 'r'] as Dim[]) {
      const b = document.createElement('button')
      b.className = `e3d-c ${k}`
      b.title = `${DIM[k]} : toucher pour taper la mesure`
      b.addEventListener('click', () => this.edit(k))
      this.dims.set(k, b)
      this.root.append(b)
    }
    this.root.append(this.bubble, this.bar, this.pad)
    host.append(this.root)
    window.addEventListener('keydown', (e) => this.key(e), true)
  }

  get active() { return !!this.e }
  get id() { return this.e?.id ?? null }

  target(p: Project | null, id: string | null, focus = false) {
    if (this.drag) this.cancel()
    const again = !!id && this.e?.id === id, e = p?.equipments?.find((x) => x.id === id)
    this.closeField()
    if (!again) this.note.until = 0
    this.p = p
    this.e = e ?? null
    this.root.hidden = !this.e
    this.v.setTagOff(this.e?.id ?? null)
    if (!this.e) return
    this.renderBar()
    if (focus && !again) this.focus()
    this.place()
  }

  /** Pendant un geste, l'élément garde la façon de bouger qu'il avait au départ. */
  private at(): Place { return this.drag?.at ?? placeOf(this.p!, this.e!) }

  private renderBar() {
    const e = this.e, p = this.p
    if (!e || !p) return
    const h = this.on.history(), msg = Date.now() < this.note.until ? this.note.text : null, at = this.at(), wall = at === 'wall'
    const two = (a: string, b: string) => `<button data-a="floor" class="${wall ? '' : 'go'}">${a}</button><button data-a="wall" class="${wall ? 'go' : ''}">${b}</button>`
    const row = isManifold(e)
      ? `<button data-a="less" title="Un départ de moins" aria-label="Un départ de moins"${outsOf(e) <= Math.max(MIN_OUTS, usedOuts(p, e)) ? ' disabled' : ''}>−</button><span class="q3d-n">${outsOf(e)} départs, ${usedOuts(p, e)} pris</span><button data-a="more" title="Un départ de plus" aria-label="Un départ de plus"${outsOf(e) >= MAX_OUTS ? ' disabled' : ''}>+</button>`
      : e.type === 'drain_out' ? `${two('Au sol', 'Sur un mur')}${outside(p, e) ? `<button data-a="column" class="${e.column === false ? '' : 'go'}" title="Colonne de descente à l'extérieur" aria-pressed="${e.column !== false}">${e.column === false ? '' : ic('check', 15)}Colonne</button>` : ''}`
      : at === 'column' ? '' : at === 'ceiling' ? (e.h < ceilingOver(p, e) - 0.02 ? '<button data-a="ceil">Remettre au plafond</button>' : '')
      : two('Dans la pièce', 'Sur un mur')
    const hint = { wall: 'Tirez la croix le long des murs, vers le haut ou le bas.', floor: 'Tirez la croix pour choisir la place au sol.', free: 'Croix : déplacer. Flèche : monter ou descendre.', ceiling: 'Croix : déplacer. Flèche : suspendre plus bas.', column: 'Tirez la croix : la chute va du sol au plafond.' }[at]
    this.bar.innerHTML = `<div class="e3d-row"><span class="e3d-name">${ic(e.layer === 'elec' ? 'zap' : 'drop', 18)}<b></b></span>
      <button data-a="undo" title="Annuler (Ctrl+Z)" aria-label="Annuler"${h.undo ? '' : ' disabled'}>${ic('undo', 18)}</button><button data-a="redo" title="Refaire (Ctrl+Y)" aria-label="Refaire"${h.redo ? '' : ' disabled'}>${ic('redo', 18)}</button>
      <button data-a="dup" title="Dupliquer (Ctrl+D)" aria-label="Dupliquer">${ic('copy', 18)}</button><button data-a="del" class="danger" title="Supprimer (Suppr)" aria-label="Supprimer">${ic('trash', 18)}</button>
      <button data-a="ok" class="primary" title="Terminer (Échap)">${ic('check', 18)}OK</button></div>${row ? `<div class="e3d-row e3d-door">${row}</div>` : ''}<p class="e3d-msg${msg ? ' warn' : ''}"></p>`
    this.bar.querySelector('b')!.textContent = (eqDef(e.type)?.label ?? 'Équipement').replace(/ \(.*\)/, '')
    this.bar.querySelector('.e3d-msg')!.textContent = msg ?? hint
    const mount = (m: 'floor' | 'wall') => () => { if (e.type === 'drain_out' ? setMount(p, e, m) : this.hang(m === 'wall')) this.on.commit(); else this.say('Aucun mur dans ce projet.') }
    const outs = (d: number) => () => { e.outs = outsOf(e) + d; placeEquipment(p, e, e); this.on.commit() }
    const act: Record<string, () => void> = {
      floor: mount('floor'), wall: mount('wall'), column: () => { e.column = e.column === false ? undefined : false; this.on.commit() },
      ceil: () => { setHeight(p, e, ceilingOver(p, e)); this.on.commit() },
      less: outs(-1), more: outs(1), undo: () => this.on.undo(), redo: () => this.on.redo(), dup: () => this.on.duplicate(e.id), del: () => this.on.remove(e.id),
      ok: () => { if (this.field) this.applyField(); this.on.close() },
    }
    this.bar.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => (x.onclick = act[x.dataset.a!]))
  }
  say(msg: string) { this.note = { text: msg, until: Date.now() + 4000 }; this.renderBar(); setTimeout(() => { if (Date.now() >= this.note.until && !this.drag) this.renderBar() }, 4100) }

  /** Pose l'élément sur le mur le plus proche, ou l'en détache vers la pièce. */
  private hang(wall: boolean) {
    const p = this.p!, e = this.e!, on = frameAt(p, e)
    if (wall === !!on) return true
    const q = wall ? toWall(p, e) : { x: e.x - on!.f.n.x * APART, z: e.z - on!.f.n.z * APART }
    if (q) placeEquipment(p, e, q)
    return !!q
  }

  // ---- repères ----

  private pos() { const e = this.e!, at = this.at(); return new THREE.Vector3(e.x, at === 'floor' ? 0.02 : at === 'column' ? 1.1 : e.h, e.z) }
  /** Distances aux deux bouts du mur, de gauche à droite de l'écran. */
  private gaps() {
    const w = this.at() === 'wall' ? frameAt(this.p!, this.e!) : null
    if (!w) return null
    const y = this.e!.h, P = (s: number) => this.screen(new THREE.Vector3(w.f.a.x + w.f.u.x * s, y, w.f.a.z + w.f.u.z * s))
    const one = { d: w.s, sign: 1, at: P(w.s / 2), end: P(0) }, two = { d: w.f.L - w.s, sign: -1, at: P((w.s + w.f.L) / 2), end: P(w.f.L) }
    return { f: w.f, ...(one.end.x <= two.end.x ? { l: one, r: two } : { l: two, r: one }) }
  }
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

  private start(e: PointerEvent, lift: boolean) {
    e.preventDefault(); e.stopPropagation()
    if (!this.e || this.drag || (e.pointerType === 'mouse' && e.button)) return
    if (this.field) this.applyField()
    const b = this.v.renderer.domElement.getBoundingClientRect(), q = this.screen(this.pos()), k = lift ? this.lift : this.knob
    this.drag = { lift, at: this.at(), y: this.pos().y, pid: e.pointerId, x: e.clientX, y0: e.clientY, dx: b.left + q.x - e.clientX, dy: b.top + q.y - e.clientY, cx: e.clientX, cy: e.clientY, free: false, moved: false, from: { x: this.e.x, z: this.e.z, h: this.e.h } }
    try { k.setPointerCapture(e.pointerId) } catch { /* pointeur déjà relâché */ }
    k.focus({ preventScroll: true })
    k.classList.add('on')
    this.root.classList.add('dragging')
  }
  private moveTo(e: PointerEvent) {
    const d = this.drag
    if (!d || e.pointerId !== d.pid) return
    d.cx = e.clientX; d.cy = e.clientY; d.free = e.shiftKey
    if (!d.moved && Math.hypot(d.cx - d.x, d.cy - d.y0) < 3) return
    d.moved = true
    this.pending ||= requestAnimationFrame(() => { this.pending = 0; this.step() })
  }
  private step() {
    const d = this.drag, e = this.e, p = this.p
    if (!d || !e || !p) return
    const ray = this.rayAt(d.cx + d.dx, d.cy + d.dy)
    let stop: string | null = null
    if (d.lift) {
      // hauteur seule, le long de la verticale de l'élément
      const to = ray.direction, c = new THREE.Vector3(e.x, d.y, e.z), w = c.clone().sub(ray.origin), k = 1 - to.y * to.y
      if (k < 0.03) return
      const y = d.y + (to.y * w.dot(to) - w.y) / k, top = ceilingOver(p, e), snap = d.free ? 0 : 0.05
      stop = setHeight(p, e, d.at === 'ceiling' && Math.abs(y - top) < snap ? top : Math.round(y * 100) / 100)
      this.bubble.textContent = [`Hauteur ${nb(e.h)} cm`, stop].filter(Boolean).join(' · ')
    } else if (d.at === 'wall') {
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
        best = { x: f.a.x + f.u.x * S, z: f.a.z + f.u.z * S, h: q.y, L: f.L, s: S }
      }
      if (!best) return
      moveEquipment(p, e, best)
      stop = setHeight(p, e, Math.round(best.h * 100) / 100)
      moveEquipment(p, e, slideOff(p, best, e.h, halfWidth(e)))
      this.bubble.textContent = [`Hauteur ${nb(e.h)} cm`, stop].filter(Boolean).join(' · ')
    } else {
      const y = d.y, q = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3())
      if (!q || q.distanceTo(this.v.camera.position) > 60) return
      const r = { x: Math.round(q.x * 100) / 100, z: Math.round(q.z * 100) / 100 }, w = d.at === 'free' && !d.free ? snapToWall(p, r, 0.15) : null
      placeEquipment(p, e, w ?? r)
      this.bubble.textContent = w ? 'Contre le mur' : { floor: 'Au sol', column: 'Du sol au plafond', ceiling: `À ${nb(e.h)} cm du sol`, free: 'Dans la pièce', wall: '' }[d.at]
    }
    this.bubble.classList.toggle('stop', !!stop)
    this.bubble.hidden = false
    this.v.rebuildNetworks(e.id)
    this.on.live()
    this.place()
  }
  private stopDrag() {
    if (this.pending) { cancelAnimationFrame(this.pending); this.pending = 0 }
    this.drag = null
    this.knob.classList.remove('on')
    this.lift.classList.remove('on')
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

  /** Flèches du clavier : 1 cm par appui, 10 cm avec Maj. */
  private nudge(k: KeyboardEvent, lift: boolean) {
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[k.key], e = this.e, p = this.p
    if (!dir || !e || !p || this.drag) return
    k.preventDefault(); k.stopPropagation()
    const m = k.shiftKey ? 0.1 : 0.01, at = this.at(), up = lift || at === 'wall', o = this.pos(), w = at === 'wall' ? frameAt(p, e) : null
    if (up && dir[1]) setHeight(p, e, e.h + dir[1] * m)
    else if (!lift) {
      // vers la droite de l'écran, ou vers le fond
      const c = this.v.camera.matrixWorld.elements, r = new THREE.Vector3(c[0], 0, c[2]).normalize(), u = w ? new THREE.Vector3(w.f.u.x, 0, w.f.u.z) : r
      const s = w && u.dot(r) < 0 ? -1 : 1, v = u.clone().multiplyScalar(dir[0] * m * s)
      if (!w) v.add(new THREE.Vector3(r.z, 0, -r.x).multiplyScalar(dir[1] * m))
      placeEquipment(p, e, { x: o.x + v.x, z: o.z + v.z })
    }
    this.on.commit()
  }

  // ---- mesures à taper ----

  private value(k: Dim) { return k === 'b' ? this.e!.h : this.gaps()?.[k].d ?? 0 }

  private edit(k: Dim) {
    if (!this.e) return
    if (this.field) this.applyField()
    const now = nb(this.value(k)), f = (this.field = { k, text: '', input: null as HTMLInputElement | null })
    this.root.classList.add('typing')
    this.dims.get(k)!.classList.add('on')
    if (coarse()) { numPad(this.pad, { title: DIM[k], now: `${now} cm`, unit: 'cm', f, ok: () => this.applyField(), close: () => this.closeField() }); return }
    const i = document.createElement('input')
    i.className = 'e3d-in'
    i.inputMode = 'decimal'
    i.autocomplete = 'off'
    i.setAttribute('aria-label', `${DIM[k]} en centimètres`)
    i.value = now
    f.input = i
    this.root.append(i)
    this.place()
    i.focus({ preventScroll: true })
    i.select()
    i.addEventListener('keydown', (q) => { q.stopPropagation(); if (q.key === 'Enter') this.applyField(); if (q.key === 'Escape') this.closeField() })
    i.addEventListener('blur', () => { if (this.field?.input === i) this.applyField() })
  }
  private applyField() {
    const f = this.field, e = this.e, p = this.p
    if (!f || !e || !p) return
    const raw = (f.input ? f.input.value : f.text).trim()
    this.closeField()
    if (!raw || raw === nb(this.value(f.k))) return
    const v = parseCm(raw)
    if (v === null) { this.say('Mesure non comprise. Exemple : 12, ou 0,12 m.'); return }
    let limit: string | null = null
    if (f.k === 'b') { limit = setHeight(p, e, v); placeEquipment(p, e, e) }
    else {
      const g = this.gaps()
      if (!g) return
      const w = Math.max(0, Math.min(g.f.L, v)), s = g[f.k].sign > 0 ? w : g.f.L - w
      placeEquipment(p, e, { x: g.f.a.x + g.f.u.x * s, z: g.f.a.z + g.f.u.z * s })
      const now = this.value(f.k)
      if (v > g.f.L + 1e-6) limit = `Ce mur mesure ${nb(g.f.L)} cm`
      else if (Math.abs(now - v) > 0.006) limit = `Placé à ${nb(now)} cm : une ouverture ou l'angle gêne`
    }
    this.on.commit()
    if (limit) this.say(`${limit}.`)
  }
  private closeField() {
    const f = this.field
    this.field = null
    f?.input?.remove()
    this.pad.hidden = true
    this.root.classList.remove('typing')
    for (const b of this.dims.values()) b.classList.remove('on')
  }
  private key(k: KeyboardEvent) {
    if (!this.e || !this.host.offsetParent || (k.target as HTMLElement).tagName === 'INPUT') return
    const eat = () => { k.preventDefault(); k.stopImmediatePropagation() }
    if (k.key === 'Escape') { eat(); if (this.drag) this.cancel(); else if (this.field) this.closeField(); else this.on.close() }
    else if (!this.drag && (k.key === 'Delete' || k.key === 'Backspace')) { eat(); this.on.remove(this.e.id) }
    else if (!this.drag && isCopy(k)) { eat(); this.on.duplicate(this.e.id) }
  }

  // ---- affichage ----

  /** Rapproche la vue quand l'élément est loin ou hors de l'écran. */
  focus() {
    const c = this.pos(), q = this.screen(c), from = this.v.camera.position.clone().sub(c), W = this.host.clientWidth, H = this.host.clientHeight
    if (q.front && from.length() < 6 && q.x > 60 && q.x < W - 60 && q.y > 60 && q.y < H * 0.7) return
    const w = this.p && this.at() === 'wall' ? wallSpot(this.p, this.e!) : null, dir = from.clone()
    if (w) {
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
    const hide = this.v.mode !== 'orbit' || this.v.after || this.v.split != null || !(this.e.layer === 'elec' ? this.v.showElec : this.v.showPlumb)
    this.root.classList.toggle('away', hide)
    if (hide) return
    this.v.camera.updateMatrixWorld()
    const W = this.host.clientWidth, H = this.host.clientHeight, q = this.screen(this.pos()), at = this.at()
    const put = (e: HTMLElement, x: number, y: number) => { e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)` }
    const seen = q.front && q.x > 0 && q.x < W && q.y > 0 && q.y < H, touch = coarse()
    this.knob.style.visibility = (seen && !this.drag?.lift) || (this.drag && !this.drag.lift) ? '' : 'hidden'
    put(this.knob, q.x, q.y)
    // au mur, la croix règle déjà la hauteur ; ailleurs, une flèche à côté
    const lift = hasHeight(this.e) && at !== 'wall', up = q.y > 90 ? -1 : 1, ly = q.y + up * (touch ? 48 : 42)
    this.lift.style.visibility = lift && (seen || this.drag?.lift) && !(this.drag && !this.drag.lift) ? '' : 'hidden'
    if (this.drag?.lift) put(this.lift, q.x, q.y); else put(this.lift, q.x, ly)
    if (!this.bubble.hidden) { const m = this.bubble.offsetWidth / 2 + 8; put(this.bubble, Math.max(m, Math.min(W - m, q.x)), Math.max(24, q.y - (touch ? 74 : 44))) }
    const g = this.gaps(), half = (t: string) => t.length * 3.8 + 9, low = H - this.bar.offsetHeight - 30
    const hText = `à ${nb(this.e.h)} cm du sol`, hw = half(hText), hx = Math.max(hw + 6, Math.min(W - hw - 6, q.x)), hy = q.y + 40 < low || up > 0 ? q.y + (up > 0 && lift ? 84 : 38) : q.y - (lift ? 84 : 40)
    const spots: Record<Dim, { text: string; x: number; y: number; ok: boolean }> = { b: { text: hText, x: hx, y: hy, ok: hasHeight(this.e) && seen }, l: { text: '', x: 0, y: 0, ok: false }, r: { text: '', x: 0, y: 0, ok: false } }
    this.rule.firstElementChild!.setAttribute('d', g && seen ? (['l', 'r'] as const).filter((k) => g[k].end.front && g[k].d > 0.03).map((k) => `M${q.x.toFixed(1)} ${q.y.toFixed(1)}L${g[k].end.x.toFixed(1)} ${g[k].end.y.toFixed(1)}`).join('') : '')
    for (const k of ['l', 'r'] as const) if (g) {
      const c = g[k], text = `${nb(c.d)} cm`, w = half(text), s = k === 'l' ? -1 : 1
      // au milieu de la distance, sans toucher la croix ni sortir de l'écran
      const far = Math.max(28 + w, Math.min(Math.abs(c.at.x - q.x), s < 0 ? q.x - w - 6 : W - q.x - w - 6)), t = Math.min(1, far / Math.max(1, Math.abs(c.end.x - q.x)))
      spots[k] = { text, x: q.x + s * far, y: q.y + (c.end.y - q.y) * (c.end.front ? t : 0), ok: seen && c.end.front && c.d > 0.03 && Math.abs(c.end.x - q.x) > 40 && q.x + s * (far + w) > 0 && q.x + s * (far + w) < W }
    }
    for (const [k, b] of this.dims) {
      const o = spots[k], on = this.field?.k === k
      b.style.visibility = (o.ok || on) && (!this.drag || k !== 'b') ? '' : 'hidden'
      if (o.text && b.textContent !== o.text) b.textContent = o.text
      put(b, o.x, o.y)
      if (on && this.field!.input) put(this.field!.input, Math.max(50, Math.min(W - 50, o.x)), Math.max(20, Math.min(H - 20, o.y)))
    }
  }
}
