// Tracé de réseau corrigé dans la vue 3D : tirer un sommet, décaler un tronçon, ajouter ou retirer un point, régler la hauteur.
// Les gestes eux-mêmes sont dans route.ts, communs avec le plan.
import * as THREE from 'three'
import type { Network, Project } from './types'
import type { Viewer3D } from './view3d'
import { parseCm } from './edit3d'
import { isCopy, type Eq3DHooks } from './eq3d'
import { ic } from './icons'
import { numPad } from './numpad'
import { SLOPE } from './plumbing'
import { addPoint, dragPoint, dragSegment, grab, hasRunHeight, legs, removePoint, resetRoute, setRunHeight, settle, type Grab } from './route'

const coarse = () => matchMedia('(pointer: coarse)').matches
const nb = (v: number) => (Math.round(v * 1000) / 10).toLocaleString('fr-FR', { useGrouping: false })
/** v : sommet, m : tronçon, h : hauteur de tout le tracé */
type Kind = 'v' | 'm' | 'h'
interface Drag { k: Kind; i: number; pid: number; x: number; y: number; cx: number; cy: number; free: boolean; moved: boolean; g: Grab; h: number | undefined; o: THREE.Vector3; from: THREE.Vector3 | null; ray0: THREE.Ray; pxm: number; b: HTMLElement }

export class Net3D {
  private p: Project | null = null
  private n: Network | null = null
  /** Sommet choisi, -1 si aucun. */
  private sel = -1
  private root = document.createElement('div')
  private bar = document.createElement('div')
  private bubble = document.createElement('div')
  private pad = document.createElement('div')
  private lift = document.createElement('button')
  private dim = document.createElement('button')
  private pts: HTMLButtonElement[] = []
  private mids: HTMLButtonElement[] = []
  private drag: Drag | null = null
  private pending = 0
  private field: { text: string; input: HTMLInputElement | null } | null = null
  private note = { text: '', until: 0 }

  constructor(private v: Viewer3D, private host: HTMLElement, private on: Eq3DHooks) {
    this.root.className = 'e3d n3d'
    this.root.hidden = true
    this.bar.className = 'e3d-bar'
    this.bubble.className = 'e3d-bubble'
    this.bubble.hidden = true
    this.pad.className = 'e3d-pad'
    this.pad.hidden = true
    this.setup(this.lift, 'h', 0, 'lift', 'Monter ou descendre tout le tracé', 'updown')
    this.dim.className = 'e3d-c b'
    this.dim.title = 'Hauteur de passage : toucher pour taper la mesure'
    this.dim.addEventListener('click', () => this.edit())
    this.root.append(this.lift, this.dim, this.bubble, this.bar, this.pad)
    host.append(this.root)
    window.addEventListener('keydown', (e) => this.key(e), true)
  }

  get active() { return !!this.n }
  get id() { return this.n?.id ?? null }

  private setup(b: HTMLButtonElement, k: Kind, i: number, cls: string, title: string, icon = '') {
    b.className = `e3d-h ${cls}`
    b.title = title
    b.setAttribute('aria-label', title)
    b.innerHTML = icon ? ic(icon, k === 'h' ? 16 : 13) : ''
    b.addEventListener('pointerdown', (e) => this.start(e, k, i, b))
    b.addEventListener('pointermove', (e) => this.moveTo(e))
    b.addEventListener('pointerup', (e) => { if (this.drag?.pid === e.pointerId) this.end() })
    b.addEventListener('pointercancel', () => this.cancel())
    b.addEventListener('click', (e) => { if (!e.detail) this.tap(k, i) }) // au clavier
    return b
  }

  target(p: Project | null, id: string | null, focus = false) {
    if (this.drag) this.cancel()
    const again = !!id && this.n?.id === id
    this.closeField()
    this.p = p
    this.n = p?.networks?.find((x) => x.id === id && x.points.length > 1) ?? null
    this.root.hidden = !this.n
    if (!again) this.note.until = 0
    if (!again || (this.n && this.sel >= this.n.points.length)) this.sel = -1
    if (!this.n) return
    this.renderBar()
    if (focus && !again) this.focus()
    this.place()
  }

  private renderBar() {
    const n = this.n, p = this.p
    if (!n || !p) return
    const h = this.on.history(), msg = Date.now() < this.note.until ? this.note.text : null, s = n.slope ?? SLOPE
    this.bar.innerHTML = `<div class="e3d-row"><span class="e3d-name">${ic(n.layer === 'elec' ? 'zap' : 'drop', 18)}<b></b></span>
      <button data-a="zoom" class="primary" title="Rapprocher la vue pour voir tous les points" aria-label="Zoom">${ic('zoomIn', 18)}<span>Zoom</span></button>
      <button data-a="undo" title="Annuler (Ctrl+Z)" aria-label="Annuler"${h.undo ? '' : ' disabled'}>${ic('undo', 18)}</button><button data-a="redo" title="Refaire (Ctrl+Y)" aria-label="Refaire"${h.redo ? '' : ' disabled'}>${ic('redo', 18)}</button>
      <button data-a="dup" title="Dupliquer (Ctrl+D)" aria-label="Dupliquer">${ic('copy', 18)}</button><button data-a="del" class="danger" title="Supprimer tout le tracé" aria-label="Supprimer tout le tracé">${ic('trash', 18)}</button>
      <button data-a="ok" class="primary" title="Terminer (Échap)">${ic('check', 18)}OK</button></div>
      <div class="e3d-row e3d-door"><button data-a="add" title="Ajouter un point à déplacer">${ic('plus', 15)}Point</button><button data-a="cut" title="Retirer le point choisi (Suppr)"${this.sel < 0 || n.points.length < 3 ? ' disabled' : ''}>${ic('x', 15)}Retirer</button>${n.type === 'drain'
        ? `<button data-a="less" title="Pente plus faible" aria-label="Pente plus faible"${s <= 1 ? ' disabled' : ''}>−</button><span class="q3d-n">${s.toLocaleString('fr-FR')} cm/m</span><button data-a="more" title="Pente plus forte" aria-label="Pente plus forte"${s >= 5 ? ' disabled' : ''}>+</button>`
        : `<button data-a="auto" title="${n.layer === 'elec' ? 'Passer au plafond' : 'Passer au ras du sol'}"${n.h == null ? ' disabled' : ''}>Hauteur auto</button>`}</div><p class="e3d-msg${msg ? ' warn' : ''}"></p>`
    this.bar.querySelector('b')!.textContent = n.name
    this.bar.querySelector('.e3d-msg')!.textContent = msg ?? (this.sel >= 0 ? 'Tirez le point, ou retirez-le.' : 'Rond : déplacer un point. + : tirer pour décaler, toucher pour ajouter un point.')
    const slope = (d: number) => () => { n.slope = Math.max(1, Math.min(5, s + d)); this.on.commit() }
    const act: Record<string, () => void> = {
      add: () => { this.sel = addPoint(n, this.sel >= 0 ? Math.min(this.sel, n.points.length - 2) : -1); this.on.commit() },
      cut: () => this.cut(), zoom: () => this.closer(), auto: () => { setRunHeight(p, n, null); this.on.commit() }, less: slope(-0.5), more: slope(0.5),
      undo: () => this.on.undo(), redo: () => this.on.redo(), dup: () => this.on.duplicate(n.id), del: () => this.on.remove(n.id),
      ok: () => { if (this.field) this.applyField(); this.on.close() },
    }
    this.bar.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((x) => (x.onclick = act[x.dataset.a!]))
  }
  say(msg: string) { this.note = { text: msg, until: Date.now() + 4000 }; this.renderBar(); setTimeout(() => { if (Date.now() >= this.note.until && !this.drag) this.renderBar() }, 4100) }
  private cut() {
    if (!this.n || !this.p || this.sel < 0) return
    if (!removePoint(this.p, this.n, this.sel)) { this.say('Un tracé garde au moins deux points.'); return }
    this.sel = -1
    this.on.commit()
  }

  // ---- repères ----

  private nodes() { const q = this.v.routeNodes(this.n!.id); return q.length === this.n!.points.length ? q : [] }
  private screen(q: THREE.Vector3) {
    const v = q.clone().project(this.v.camera)
    return { x: ((v.x + 1) / 2) * this.host.clientWidth, y: ((1 - v.y) / 2) * this.host.clientHeight, front: v.z < 1 }
  }
  private rayAt(x: number, y: number) {
    const b = this.v.renderer.domElement.getBoundingClientRect(), rc = new THREE.Raycaster()
    rc.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, -((y - b.top) / b.height) * 2 + 1), this.v.camera)
    return rc.ray.clone()
  }
  private hit(ray: THREE.Ray, y: number) {
    const q = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3())
    return q && q.distanceTo(this.v.camera.position) < 60 ? q : null
  }
  /** Sommet près duquel se tiennent la flèche de hauteur et sa mesure : le choisi, sinon le milieu du tracé. */
  private anchor(q = this.nodes()) { return q[this.sel] ?? (q.length > 1 ? q[Math.floor((q.length - 1) / 2)].clone().add(q[Math.floor((q.length - 1) / 2) + 1]).multiplyScalar(0.5) : null) }
  private height() { return this.n!.h ?? Math.round((this.anchor()?.y ?? 0) * 100) / 100 }

  // ---- gestes ----

  private start(e: PointerEvent, k: Kind, i: number, b: HTMLElement) {
    e.preventDefault(); e.stopPropagation()
    const q = this.nodes(), n = this.n, p = this.p
    if (!n || !p || this.drag || !q.length || (e.pointerType === 'mouse' && e.button)) return
    if (this.field) this.applyField()
    const o = k === 'v' ? q[i] : k === 'm' ? q[i].clone().add(q[i + 1]).multiplyScalar(0.5) : this.anchor(q)!
    const ray0 = this.rayAt(e.clientX, e.clientY), pxm = (2 * o.distanceTo(this.v.camera.position) * Math.tan((this.v.camera.fov * Math.PI) / 360)) / Math.max(1, this.host.clientHeight)
    this.drag = { k, i, pid: e.pointerId, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, free: false, moved: false, g: grab(p, n), h: n.h, o: o.clone(), from: this.hit(ray0, o.y), ray0, pxm, b }
    try { b.setPointerCapture(e.pointerId) } catch { /* pointeur déjà relâché */ }
    b.classList.add('on')
    this.root.classList.add('dragging')
  }
  private moveTo(e: PointerEvent) {
    const d = this.drag
    if (!d || e.pointerId !== d.pid) return
    d.cx = e.clientX; d.cy = e.clientY; d.free = e.shiftKey
    if (!d.moved && Math.hypot(d.cx - d.x, d.cy - d.y) < (e.pointerType === 'mouse' ? 3 : 6)) return
    d.moved = true
    this.pending ||= requestAnimationFrame(() => { this.pending = 0; this.step() })
  }
  private step() {
    const d = this.drag, n = this.n, p = this.p
    if (!d || !n || !p) return
    const ray = this.rayAt(d.cx, d.cy)
    let text = '', stop: string | null = null
    if (d.k === 'h') {
      const up = (r: THREE.Ray) => { const w = d.o.clone().sub(r.origin), k = 1 - r.direction.y ** 2; return k < 0.03 ? null : (r.direction.y * w.dot(r.direction) - w.y) / k }
      const a = up(d.ray0), b = up(ray)
      if (a === null || b === null) return
      stop = setRunHeight(p, n, Math.round((d.o.y + b - a) * 100) / 100)
      text = `Passe à ${nb(n.h!)} cm du sol`
    } else {
      const q = this.hit(ray, d.o.y)
      if (!q || !d.from) return
      const by = { x: q.x - d.from.x, z: q.z - d.from.z }, tol = d.free ? 0 : Math.max(0.05, Math.min(0.2, d.pxm * 10))
      if (d.k === 'v') {
        const s = d.g.pts[d.i], l = dragPoint(p, d.g, d.i, { x: s.x + by.x, z: s.z + by.z }, tol)
        text = [l, legs(n, d.i)].filter(Boolean).join(' · ')
      } else text = dragSegment(p, d.g, d.i, by, tol) ?? 'Décaler le tronçon'
    }
    this.bubble.textContent = stop ?? text
    this.bubble.classList.toggle('stop', !!stop)
    this.bubble.hidden = false
    this.v.rebuildNetworks(n.id)
    this.on.live()
    this.place()
  }
  private stopDrag() {
    if (this.pending) { cancelAnimationFrame(this.pending); this.pending = 0 }
    this.drag?.b.classList.remove('on')
    this.drag = null
    this.root.classList.remove('dragging')
    this.bubble.hidden = true
  }
  private end() {
    const d = this.drag, n = this.n, p = this.p
    if (!d || !n || !p) return
    if (this.pending) { cancelAnimationFrame(this.pending); this.pending = 0; this.step() }
    this.stopDrag()
    if (!d.moved) { this.tap(d.k, d.i); return }
    const r = settle(p, n, d.k === 'v' ? d.i : -1)
    if (d.k !== 'h') this.sel = r.sel
    this.on.commit()
    if (r.outs) this.say(`La nourrice a maintenant ${r.outs} départs.`)
  }
  /** Toucher sans tirer : choisit le sommet, ou ajoute un point sur le tronçon. */
  private tap(k: Kind, i: number) {
    if (!this.n) return
    if (k === 'm') { this.sel = addPoint(this.n, i); this.on.commit() }
    else if (k === 'v') { this.sel = this.sel === i ? -1 : i; this.renderBar(); this.place() }
    else this.edit()
  }
  private cancel() {
    const d = this.drag, n = this.n
    if (!d) return
    this.stopDrag()
    if (!d.moved || !n) return
    resetRoute(d.g)
    if (d.h === undefined) delete n.h; else n.h = d.h
    this.v.rebuildNetworks(n.id)
    this.on.live()
  }

  // ---- hauteur à taper ----

  private edit() {
    if (!this.n || !hasRunHeight(this.n)) return
    if (this.field) this.applyField()
    const now = nb(this.height()), f = (this.field = { text: '', input: null as HTMLInputElement | null })
    this.root.classList.add('typing')
    this.dim.classList.add('on')
    if (coarse()) { numPad(this.pad, { title: 'Hauteur de passage', now: `${now} cm`, unit: 'cm', f, ok: () => this.applyField(), close: () => this.closeField() }); return }
    const i = document.createElement('input')
    i.className = 'e3d-in'
    i.inputMode = 'decimal'
    i.autocomplete = 'off'
    i.setAttribute('aria-label', 'Hauteur de passage en centimètres')
    i.value = now
    f.input = i
    this.root.append(i)
    this.place()
    i.focus({ preventScroll: true })
    i.select()
    i.addEventListener('keydown', (k) => { k.stopPropagation(); if (k.key === 'Enter') this.applyField(); if (k.key === 'Escape') this.closeField() })
    i.addEventListener('blur', () => { if (this.field?.input === i) this.applyField() })
  }
  private applyField() {
    const f = this.field, n = this.n, p = this.p
    if (!f || !n || !p) return
    const raw = (f.input ? f.input.value : f.text).trim()
    this.closeField()
    if (!raw || raw === nb(this.height())) return
    const v = parseCm(raw)
    if (v === null) { this.say('Mesure non comprise. Exemple : 30, ou 0,3 m.'); return }
    const limit = setRunHeight(p, n, v)
    this.on.commit()
    if (limit) this.say(`${limit}.`)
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
    if (!this.n || !this.host.offsetParent || /^(INPUT|SELECT|TEXTAREA)$/.test((k.target as HTMLElement).tagName)) return
    const eat = () => { k.preventDefault(); k.stopImmediatePropagation() }
    if (k.key === 'Escape') { eat(); if (this.drag) this.cancel(); else if (this.field) this.closeField(); else if (this.sel >= 0) { this.sel = -1; this.renderBar(); this.place() } else this.on.close() }
    else if (!this.drag && (k.key === 'Delete' || k.key === 'Backspace')) { eat(); if (this.sel >= 0) this.cut(); else this.on.remove(this.n.id) }
    else if (!this.drag && isCopy(k)) { eat(); this.on.duplicate(this.n.id) }
  }

  // ---- affichage ----

  /** Cadre tout le tracé quand il est loin, trop petit ou en partie hors de l'écran. */
  focus() {
    const q = this.nodes()
    if (!q.length) return
    this.v.camera.updateMatrixWorld()
    const W = this.host.clientWidth, H = this.host.clientHeight, s = q.map((k) => this.screen(k)), xs = s.map((k) => k.x), ys = s.map((k) => k.y)
    const wide = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), inside = s.every((k) => k.front && k.x > 24 && k.x < W - 24 && k.y > 60 && k.y < H - 150)
    if (inside && wide > Math.min(W, H) * 0.3) return
    const b = new THREE.Box3().setFromPoints(q), c = b.getCenter(new THREE.Vector3()), r = Math.max(1, b.getSize(new THREE.Vector3()).length() / 2)
    const dir = this.v.camera.position.clone().sub(c)
    dir.y = 0
    if (dir.length() < 1e-3) dir.set(0, 0, 1)
    dir.normalize().add(new THREE.Vector3(0, 1.1, 0)).normalize()
    const k = Math.tan((this.v.camera.fov * Math.PI) / 360) * Math.min(1, W / H), dist = Math.max(3, (r * 1.25) / k)
    c.y -= dist * 0.06
    this.v.flyTo(c, c.clone().addScaledVector(dir, dist))
  }

  /** Se rapproche du point choisi, sinon de la partie du tracé la plus au centre de l'écran. */
  private closer() {
    const q = this.nodes(), W = this.host.clientWidth, H = this.host.clientHeight
    if (!q.length) return
    const far = (k: THREE.Vector3) => { const s = this.screen(k); return Math.hypot(s.x - W / 2, s.y - H * 0.45) }
    const c = (q[this.sel] ?? q.reduce((a, b) => (far(b) < far(a) ? b : a))).clone(), v = this.v.camera.position.clone().sub(c)
    this.v.flyTo(c, c.clone().add(v.multiplyScalar(Math.max(0.45, Math.min(1, 2 / v.length())))))
  }

  place() {
    const n = this.n
    if (!n) return
    const q = this.nodes(), hide = this.v.mode !== 'orbit' || this.v.after || this.v.split != null || !(n.layer === 'elec' ? this.v.showElec : this.v.showPlumb) || !q.length
    this.root.classList.toggle('away', hide)
    if (hide) return
    this.v.camera.updateMatrixWorld()
    const W = this.host.clientWidth, H = this.host.clientHeight, touch = coarse(), gap = touch ? 34 : 24
    const put = (e: HTMLElement, x: number, y: number) => { e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)` }
    while (this.pts.length < q.length) { const b = this.setup(document.createElement('button'), 'v', this.pts.length, 'nv', 'Déplacer ce point'); this.pts.push(b); this.root.insertBefore(b, this.lift) }
    while (this.mids.length < q.length - 1) { const b = this.setup(document.createElement('button'), 'm', this.mids.length, 'nm', 'Décaler ce tronçon, ou toucher pour ajouter un point', 'plus'); this.mids.push(b); this.root.insertBefore(b, this.pts[0]) }
    const s = q.map((k) => this.screen(k)), roomy = (x: number, y: number, r = gap) => taken.every((o) => Math.hypot(o.x - x, o.y - y) > r), taken: { x: number; y: number }[] = []
    const seen = (k: { x: number; y: number; front: boolean }) => k.front && k.x > 0 && k.x < W && k.y > 0 && k.y < H
    const me = this.drag?.k === 'v' ? this.drag.i : this.sel, show = new Set<number>()
    // le sommet choisi et les bouts d'abord : vus de loin, ce sont eux qui restent
    const rank = (i: number) => (i === me ? -1 : i === 0 || i === s.length - 1 ? 0 : 1), order = [...s.keys()].sort((a, b) => rank(a) - rank(b))
    for (const i of order) if (i === me || (seen(s[i]) && roomy(s[i].x, s[i].y))) { show.add(i); taken.push(s[i]) }
    this.pts.forEach((b, i) => {
      b.style.visibility = show.has(i) ? '' : 'hidden'
      b.classList.toggle('sel', i === this.sel)
      b.classList.toggle('tied', !!n.points[i]?.eq)
      if (s[i]) put(b, s[i].x, s[i].y)
    })
    this.mids.forEach((b, i) => {
      const a = s[i], c = s[i + 1], held = this.drag?.k === 'm' && this.drag.b === b
      let ok = held
      if (held) put(b, this.drag!.cx - this.v.renderer.domElement.getBoundingClientRect().left, this.drag!.cy - this.v.renderer.domElement.getBoundingClientRect().top)
      else if (a && c) {
        const x = (a.x + c.x) / 2, y = (a.y + c.y) / 2
        ok = !this.drag && a.front && c.front && seen({ x, y, front: true }) && Math.hypot(a.x - c.x, a.y - c.y) > gap * 2.4 && roomy(x, y)
        put(b, x, y)
        if (ok) taken.push({ x, y })
      }
      b.style.visibility = ok ? '' : 'hidden'
    })
    // des points se touchent : on propose de se rapprocher
    this.root.classList.toggle('tight', !this.drag && !this.v.flying && s.some((k, i) => seen(k) && !show.has(i)))
    // hauteur : à côté du point choisi, sinon au milieu du tracé
    const o = this.screen(this.anchor(q)!), can = hasRunHeight(n) && seen(o), held = this.drag?.k === 'h', far = touch ? 46 : 40
    const spot = [[0, -far], [far, -far * 0.6], [-far, -far * 0.6], [0, far], [far * 1.5, 0], [-far * 1.5, 0], [0, -far * 2]].map(([x, y]) => ({ x: o.x + x, y: o.y + y })).find((k) => k.x > 24 && k.x < W - 24 && k.y > 24 && roomy(k.x, k.y, gap + 6))
    this.lift.style.visibility = held || (can && !!spot && !this.drag) ? '' : 'hidden'
    if (held) put(this.lift, o.x, o.y); else if (spot) { put(this.lift, spot.x, spot.y); taken.push(spot) }
    const text = `passe à ${nb(this.height())} cm`, half = text.length * 3.8 + 9, base = spot ?? o
    const at = [[half + 24, 0], [-half - 24, 0], [0, -34], [0, 36]].map(([x, y]) => ({ x: base.x + x, y: base.y + y })).find((k) => k.x > half && k.x < W - half && k.y > 20 && k.y < H - this.bar.offsetHeight - 30 && taken.every((t) => Math.abs(t.x - k.x) > half + 13 || Math.abs(t.y - k.y) > 27))
    this.dim.style.visibility = can && !this.drag && (at || this.field) ? '' : 'hidden'
    if (this.dim.textContent !== text) this.dim.textContent = text
    const c = at ?? base
    put(this.dim, c.x, c.y)
    if (this.field?.input) put(this.field.input, Math.max(50, Math.min(W - 50, c.x)), Math.max(20, c.y))
    if (!this.bubble.hidden && this.drag) {
      const d = this.drag, t = d.k === 'v' ? s[d.i] : d.k === 'h' ? o : { x: d.cx - this.host.getBoundingClientRect().left, y: d.cy - this.host.getBoundingClientRect().top }, m = this.bubble.offsetWidth / 2 + 8
      put(this.bubble, Math.max(m, Math.min(W - m, t.x)), Math.max(24, t.y - (touch ? 74 : 44)))
    }
  }
}
