import type { Project, LayerKind, Equipment, Network } from './types'
import { eqDef, netDef } from './types'
import { endpoints, bounds, roomCenter, snapToWall, dist, type P2 } from './geometry'
import { roomMetrics } from './metres'

export type Tool =
  | { kind: 'select' }
  | { kind: 'equipment'; type: string; layer: LayerKind }
  | { kind: 'network'; type: string; layer: LayerKind }

const NS = 'http://www.w3.org/2000/svg'
const el = (tag: string, attrs: Record<string, string | number> = {}, parent?: Element) => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  parent?.appendChild(e)
  return e
}
const fmtM = (v: number) => v.toFixed(2).replace('.', ',')

export class PlanEditor {
  svg: SVGSVGElement
  tool: Tool = { kind: 'select' }
  activeLayer: LayerKind | 'archi' = 'archi'
  selected: string | null = null
  private vb = { x: 0, y: 0, w: 10, h: 10 }
  private draft: Network | null = null
  private cursor: P2 | null = null
  private drag: { id: string; dx: number; dz: number } | null = null
  private pan: { sx: number; sy: number; vx: number; vy: number } | null = null
  onSelect: (id: string | null) => void = () => {}

  constructor(private host: HTMLElement, private project: () => Project | null, private changed: () => void) {
    this.svg = el('svg', { class: 'plan' }) as SVGSVGElement
    host.appendChild(this.svg)
    this.svg.addEventListener('pointerdown', (e) => this.down(e))
    this.svg.addEventListener('pointermove', (e) => this.move(e))
    this.svg.addEventListener('pointerup', () => this.up())
    this.svg.addEventListener('dblclick', () => this.finishDraft())
    this.svg.addEventListener('wheel', (e) => this.wheel(e), { passive: false })
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return
      if (e.key === 'Escape') { this.draft = null; this.render() }
      if (e.key === 'Enter') this.finishDraft()
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected) this.deleteSelected()
    })
    new ResizeObserver(() => this.render()).observe(host)
  }

  fit() {
    const p = this.project()
    if (!p) return
    const b = bounds(p)
    const m = 1
    const w = b.maxX - b.minX + 2 * m, h = b.maxZ - b.minZ + 2 * m
    const r = this.host.clientWidth / Math.max(1, this.host.clientHeight)
    const W = Math.max(w, h * r), H = W / r
    this.vb = { x: b.minX - m - (W - w) / 2, y: b.minZ - m - (H - h) / 2, w: W, h: H }
    this.render()
  }

  setTool(t: Tool) {
    this.tool = t
    this.draft = null
    if (t.kind !== 'select') this.activeLayer = t.layer
    this.render()
  }

  get drafting() { return !!this.draft }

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

  private down(e: PointerEvent) {
    const p = this.project()
    if (!p) return
    const w = this.world(e)
    const t = this.tool
    if (t.kind === 'equipment') {
      const def = eqDef(t.type)!
      const snap = t.type === 'light_ceiling' ? null : snapToWall(p, w)
      const q = snap ?? w
      const eq: Equipment = { id: crypto.randomUUID(), layer: t.layer, type: t.type, x: q.x, z: q.z, h: def.h }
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
    // sélection / déplacement
    const target = (e.target as Element).closest('[data-id]')
    if (target) {
      const id = target.getAttribute('data-id')!
      this.select(id)
      const eq = p.equipments?.find((x) => x.id === id)
      if (eq) {
        this.drag = { id, dx: eq.x - w.x, dz: eq.z - w.z }
        this.svg.setPointerCapture(e.pointerId)
      }
      return
    }
    this.select(null)
    this.pan = { sx: e.clientX, sy: e.clientY, vx: this.vb.x, vy: this.vb.y }
    this.svg.setPointerCapture(e.pointerId)
  }

  private move(e: PointerEvent) {
    const p = this.project()
    if (!p) return
    if (this.pan) {
      const k = this.vb.w / this.svg.clientWidth
      this.vb.x = this.pan.vx - (e.clientX - this.pan.sx) * k
      this.vb.y = this.pan.vy - (e.clientY - this.pan.sy) * k
      this.applyViewBox()
      return
    }
    const w = this.world(e)
    if (this.drag) {
      const eq = p.equipments!.find((x) => x.id === this.drag!.id)!
      const raw = { x: w.x + this.drag.dx, z: w.z + this.drag.dz }
      const q = eq.type === 'light_ceiling' ? raw : (snapToWall(p, raw) ?? raw)
      eq.x = q.x; eq.z = q.z
      for (const n of p.networks ?? []) for (const pt of n.points) if (pt.eq === eq.id) { pt.x = q.x; pt.z = q.z }
      this.render()
      return
    }
    if (this.draft) { this.cursor = w; this.render() }
  }

  private up() {
    if (this.drag) this.changed()
    this.drag = null
    this.pan = null
  }

  private wheel(e: WheelEvent) {
    e.preventDefault()
    const w = this.world(e)
    const k = Math.exp(e.deltaY * 0.0015)
    this.vb.x = w.x - (w.x - this.vb.x) * k
    this.vb.y = w.z - (w.z - this.vb.y) * k
    this.vb.w *= k; this.vb.h *= k
    this.applyViewBox()
  }

  zoom(k: number) {
    const cx = this.vb.x + this.vb.w / 2, cy = this.vb.y + this.vb.h / 2
    this.vb.w *= k; this.vb.h *= k
    this.vb.x = cx - this.vb.w / 2; this.vb.y = cy - this.vb.h / 2
    this.applyViewBox()
  }

  finishDraft() {
    const p = this.project()
    if (!p || !this.draft) return
    if (this.draft.points.length >= 2) {
      p.networks = [...(p.networks ?? []), this.draft]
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
    this.selected = id
    this.onSelect(id)
    this.render()
  }

  deleteSelected() {
    const p = this.project()
    if (!p || !this.selected) return
    const id = this.selected
    p.equipments = (p.equipments ?? []).filter((e) => e.id !== id)
    p.networks = (p.networks ?? []).filter((n) => n.id !== id)
    for (const n of p.networks) for (const pt of n.points) if (pt.eq === id) delete pt.eq
    this.select(null)
    this.changed()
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
    const fs = this.vb.w / 70 // taille de texte relative au zoom
    const layerOpacity = (l: LayerKind) => (this.activeLayer === 'archi' || this.activeLayer === l ? 1 : 0.25)

    // Sols
    const gFloor = el('g', {}, this.svg)
    for (const r of p.rooms) for (const f of r.floors) {
      if (!f.polygon || f.polygon.length < 3) continue
      el('polygon', { points: f.polygon.map((c) => `${c[0]},${c[2]}`).join(' '), fill: '#e0f2fe', stroke: 'none' }, gFloor)
    }
    // Murs
    const gWalls = el('g', { stroke: '#5b3a1a', 'stroke-linecap': 'round' }, this.svg)
    for (const r of p.rooms) for (const w of r.walls) {
      const [a, b] = endpoints(w)
      el('line', { x1: a.x, y1: a.z, x2: b.x, y2: b.z, 'stroke-width': 0.12 }, gWalls)
    }
    // Ouvertures
    const colors: Record<string, string> = { door: '#fb8c00', window: '#00acc1', opening: '#43a047' }
    for (const r of p.rooms) for (const s of [...r.doors, ...r.windows, ...r.openings]) {
      const [a, b] = endpoints(s)
      el('line', { x1: a.x, y1: a.z, x2: b.x, y2: b.z, stroke: colors[s.category] ?? '#999', 'stroke-width': 0.14 }, this.svg)
    }
    // Meubles
    for (const r of p.rooms) for (const o of r.objects) {
      const t = o.transform
      const cx = t[12], cz = t[14], ang = Math.atan2(t[2], t[0]) * 180 / Math.PI
      el('rect', { x: -o.width / 2, y: -o.depth / 2, width: o.width, height: o.depth, fill: 'none', stroke: '#9e9e9e', 'stroke-width': 0.02, 'stroke-dasharray': '0.05 0.05', transform: `translate(${cx} ${cz}) rotate(${ang})` }, this.svg)
    }
    // Cotes
    const gDim = el('g', { fill: '#e11d48', 'font-weight': 700, 'font-size': fs, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, this.svg)
    for (const r of p.rooms) {
      const c = roomCenter(r)
      for (const w of r.walls) {
        const [a, b] = endpoints(w)
        const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2
        let nx = -(b.z - a.z), nz = b.x - a.x
        const l = Math.hypot(nx, nz) || 1
        nx /= l; nz /= l
        if ((c.x - mx) * nx + (c.z - mz) * nz < 0) { nx = -nx; nz = -nz } // cote à l'intérieur
        let ang = Math.atan2(b.z - a.z, b.x - a.x) * 180 / Math.PI
        if (ang > 90 || ang < -90) ang += 180
        const t = el('text', { x: mx + nx * fs * 1.3, y: mz + nz * fs * 1.3, transform: `rotate(${ang} ${mx + nx * fs * 1.3} ${mz + nz * fs * 1.3})` }, gDim)
        t.textContent = fmtM(w.width)
      }
      const m = roomMetrics(r)
      const t = el('text', { x: c.x, y: c.z, 'font-size': fs * 1.2, fill: '#0c4a6e', 'text-anchor': 'middle', 'font-weight': 800 }, this.svg)
      t.textContent = r.name
      if (m.floorArea) {
        const t2 = el('text', { x: c.x, y: c.z + fs * 1.4, 'font-size': fs, fill: '#0369a1', 'text-anchor': 'middle' }, this.svg)
        t2.textContent = `${fmtM(m.floorArea)} m²`
      }
    }
    // Réseaux
    const drawNet = (n: Network, draft = false) => {
      const def = netDef(n.type)
      const pts = [...n.points]
      if (draft && this.cursor) pts.push(this.cursor)
      const sel = n.id === this.selected
      const g = el('g', { 'data-id': n.id, opacity: layerOpacity(n.layer), class: 'net' }, this.svg)
      el('polyline', { points: pts.map((q) => `${q.x},${q.z}`).join(' '), fill: 'none', stroke: 'transparent', 'stroke-width': fs * 1.2 }, g)
      el('polyline', {
        points: pts.map((q) => `${q.x},${q.z}`).join(' '), fill: 'none', stroke: def?.color ?? '#000',
        'stroke-width': sel ? fs * 0.45 : fs * 0.25, 'stroke-dasharray': def?.dash ? def.dash.split(' ').map((d) => +d * fs * 0.2).join(' ') : '',
        'stroke-linejoin': 'round',
      }, g)
    }
    for (const n of p.networks ?? []) drawNet(n)
    if (this.draft) drawNet(this.draft, true)
    // Équipements
    for (const e of p.equipments ?? []) {
      const def = eqDef(e.type)
      const r = fs * 0.9
      const g = el('g', { 'data-id': e.id, transform: `translate(${e.x} ${e.z})`, opacity: layerOpacity(e.layer), class: 'eq' }, this.svg)
      const shape = e.layer === 'elec'
        ? el('circle', { r, fill: '#fff', stroke: def?.color ?? '#000', 'stroke-width': fs * 0.18 }, g)
        : el('rect', { x: -r, y: -r, width: 2 * r, height: 2 * r, rx: r * 0.3, fill: '#fff', stroke: def?.color ?? '#000', 'stroke-width': fs * 0.18 }, g)
      if (e.id === this.selected) shape.setAttribute('stroke-width', String(fs * 0.4))
      const t = el('text', { 'font-size': fs * 0.75, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: def?.color ?? '#000', 'font-weight': 700 }, g)
      t.textContent = def?.symbol ?? '?'
    }
    // Échelle
    const sx = this.vb.x + this.vb.w * 0.04, sy = this.vb.y + this.vb.h * 0.95
    el('line', { x1: sx, y1: sy, x2: sx + 1, y2: sy, stroke: '#000', 'stroke-width': fs * 0.2 }, this.svg)
    const st = el('text', { x: sx + 0.5, y: sy - fs * 0.6, 'font-size': fs * 0.8, 'text-anchor': 'middle' }, this.svg)
    st.textContent = '1 m'
  }
}
