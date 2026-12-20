import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import type { Project } from './types'
import { eqDef, netDef } from './types'
import { ceilingHeight } from './geometry'
import { wallPieces, wallFrames, wallColliders, at, roomPoly, roomLabelPoint, archBounds, type WallPiece, type Collider } from './arch'
import { furnitureObject, furnDef } from './furniture'
import { roomMetrics } from './metres'

const fm = (v: number) => v.toFixed(2).replace('.', ',')

function floorColor(name: string) {
  if (/bain|eau|douche|wc|toilette/i.test(name)) return '#dbeafe'
  if (/cuisine/i.test(name)) return '#fde68a'
  if (/entr|couloir|dégagement|degagement/i.test(name)) return '#e7e5e4'
  return '#efcfa6'
}

export function buildScene(p: Project, opts: { tech: boolean } = { tech: true }) {
  const group = new THREE.Group()
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xfffdf7, roughness: 0.92, side: THREE.DoubleSide })
  const capMat = new THREE.MeshStandardMaterial({ color: 0x8b6f5a, roughness: 0.9 })
  const mats = [wallMat, wallMat, capMat, wallMat, wallMat, wallMat]
  const doorMat = new THREE.MeshStandardMaterial({ color: 0xfb923c, roughness: 0.6 })
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 })
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.35, roughness: 0.05 })
  const sillMat = new THREE.MeshStandardMaterial({ color: 0xe7e5e4, roughness: 0.6 })
  const wallMeshes: THREE.Mesh[] = []

  const boxOn = (pc: WallPiece, s0: number, s1: number, y0: number, y1: number, m: THREE.Material | THREE.Material[], off0 = pc.off0, off1 = pc.off1, isWall = false) => {
    if (s1 - s0 < 0.002 || y1 - y0 < 0.002 || off1 - off0 < 0.002) return null
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(s1 - s0, y1 - y0, off1 - off0), m)
    const c = at(pc, (s0 + s1) / 2, (off0 + off1) / 2)
    mesh.position.set(c.x, (y0 + y1) / 2, c.z)
    mesh.rotation.y = Math.atan2(-pc.u.z, pc.u.x)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    if (isWall) wallMeshes.push(mesh)
    return mesh
  }

  for (const pc of wallPieces(p)) {
    const H = pc.h
    for (const sg of pc.segs) {
      if (sg.kind === 'wall') { boxOn(pc, sg.s0, sg.s1, 0, H, mats, pc.off0, pc.off1, true); continue }
      const op = sg.op!
      const y0 = Math.max(0, op.y0), y1 = Math.min(H, op.y1)
      boxOn(pc, sg.s0, sg.s1, y1, H, mats, pc.off0, pc.off1, true)
      const mid = (pc.off0 + pc.off1) / 2
      if (sg.kind === 'window') {
        boxOn(pc, sg.s0, sg.s1, 0, y0, mats, pc.off0, pc.off1, true)
        boxOn(pc, sg.s0, sg.s1, y0 + 0.02, y1 - 0.02, glassMat, mid - 0.01, mid + 0.01)
        const f = 0.05
        boxOn(pc, sg.s0, sg.s0 + f, y0, y1, frameMat, mid - 0.035, mid + 0.035)
        boxOn(pc, sg.s1 - f, sg.s1, y0, y1, frameMat, mid - 0.035, mid + 0.035)
        boxOn(pc, sg.s0, sg.s1, y0, y0 + f, frameMat, mid - 0.035, mid + 0.035)
        boxOn(pc, sg.s0, sg.s1, y1 - f, y1, frameMat, mid - 0.035, mid + 0.035)
        boxOn(pc, (sg.s0 + sg.s1) / 2 - 0.025, (sg.s0 + sg.s1) / 2 + 0.025, y0, y1, frameMat, mid - 0.035, mid + 0.035)
        const inSide = op.inside ? pc.off0 - 0.05 : pc.off1 + 0.05
        boxOn(pc, sg.s0 - 0.03, sg.s1 + 0.03, y0 - 0.03, y0, sillMat, Math.min(inSide, mid), Math.max(inSide, mid))
      } else if (sg.kind === 'door') {
        const props = p.openingProps?.[op.id] ?? {}
        const intoInside = op.inside !== !!props.out
        const offSide = intoInside ? pc.off0 : pc.off1
        const dir = intoInside ? -1 : 1
        const hinge = props.hinge === 'end' ? sg.s1 : sg.s0
        const toward = props.hinge === 'end' ? -1 : 1
        const w = sg.s1 - sg.s0
        const H0 = at(pc, hinge + toward * 0.03, offSide)
        const dv = { x: pc.n.x * dir, z: pc.n.z * dir }
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(w - 0.06, y1 - 0.02, 0.04), doorMat)
        leaf.position.set(H0.x + dv.x * (w - 0.06) / 2 + pc.u.x * toward * 0.02, (y1 - 0.02) / 2 + 0.01, H0.z + dv.z * (w - 0.06) / 2 + pc.u.z * toward * 0.02)
        leaf.rotation.y = Math.atan2(-dv.z, dv.x)
        leaf.castShadow = true
        group.add(leaf)
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), frameMat)
        knob.position.set(H0.x + dv.x * (w - 0.14), 1.0, H0.z + dv.z * (w - 0.14))
        group.add(knob)
        boxOn(pc, sg.s0, sg.s0 + 0.04, 0, y1, frameMat, pc.off0 - 0.01, pc.off1 + 0.01)
        boxOn(pc, sg.s1 - 0.04, sg.s1, 0, y1, frameMat, pc.off0 - 0.01, pc.off1 + 0.01)
        boxOn(pc, sg.s0, sg.s1, y1 - 0.04, y1, frameMat, pc.off0 - 0.01, pc.off1 + 0.01)
      }
    }
  }

  for (const r of p.rooms) {
    const poly = roomPoly(r)
    if (!poly) continue
    const shape = new THREE.Shape(poly.map((c) => new THREE.Vector2(c[0], c[2])))
    const geo = new THREE.ShapeGeometry(shape)
    geo.rotateX(Math.PI / 2)
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: floorColor(r.name), side: THREE.DoubleSide, roughness: 0.85 }))
    mesh.position.y = 0.001
    mesh.receiveShadow = true
    group.add(mesh)
  }

  for (const f of p.furniture ?? []) group.add(furnitureObject(f))

  if (opts.tech) {
    const tech = new THREE.Group()
    tech.name = 'tech'
    const H = ceilingHeight(p)
    for (const e of p.equipments ?? []) {
      const def = eqDef(e.type)
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06), new THREE.MeshStandardMaterial({ color: def?.color ?? '#000' }))
      m.position.set(e.x, e.h, e.z)
      tech.add(m)
    }
    for (const n of p.networks ?? []) {
      const def = netDef(n.type)
      const y = n.layer === 'elec' ? H - 0.05 : 0.05
      const pts = n.points.map((q) => new THREE.Vector3(q.x, y, q.z))
      tech.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: def?.color ?? '#000' })))
    }
    group.add(tech)
  }
  group.userData.wallMeshes = wallMeshes
  return group
}

// ---------------- Avatar de la visite ----------------

function buildAvatar() {
  const g = new THREE.Group()
  const m = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 })
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g) => {
    const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o
  }
  const legs: THREE.Group[] = [], arms: THREE.Group[] = []
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(sx * 0.09, 0.5, 0); g.add(leg)
    add(new THREE.CylinderGeometry(0.065, 0.06, 0.46, 12), m('#1e3a8a'), 0, -0.23, 0, leg)
    add(new THREE.BoxGeometry(0.12, 0.07, 0.2), m('#78350f'), 0, -0.47, 0.03, leg)
    legs.push(leg)
    const arm = new THREE.Group(); arm.position.set(sx * 0.25, 1.08, 0); g.add(arm)
    add(new THREE.CylinderGeometry(0.05, 0.045, 0.42, 10), m('#f59e0b'), 0, -0.2, 0, arm)
    add(new THREE.SphereGeometry(0.055, 10, 8), m('#fcd9b6'), 0, -0.43, 0, arm)
    arms.push(arm)
  }
  add(new THREE.CapsuleGeometry(0.2, 0.36, 6, 16), m('#f59e0b'), 0, 0.86, 0) // gilet
  add(new THREE.BoxGeometry(0.3, 0.05, 0.02), m('#ffffff'), 0, 0.92, 0.2) // bande réfléchissante
  add(new THREE.SphereGeometry(0.17, 20, 16), m('#fcd9b6'), 0, 1.36, 0)
  const helmet = add(new THREE.SphereGeometry(0.185, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), m('#fbbf24'), 0, 1.4, 0)
  helmet.scale.y = 0.9
  add(new THREE.CylinderGeometry(0.21, 0.21, 0.02, 20), m('#f59e0b'), 0, 1.4, 0.03)
  for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.022, 8, 6), m('#1c1917'), sx * 0.06, 1.37, 0.155)
  const smile = add(new THREE.TorusGeometry(0.045, 0.01, 6, 12, Math.PI), m('#9f1239'), 0, 1.31, 0.158)
  smile.rotation.z = Math.PI
  return { g, legs, arms }
}

// ---------------- Visionneuse ----------------

export class Viewer3D {
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  labels = new CSS2DRenderer()
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(55, 1, 0.05, 300)
  controls: OrbitControls
  mode: 'orbit' | 'walk' = 'orbit'
  showDims = false
  showTech = true
  private project: Project | null = null
  private content: THREE.Group | null = null
  private dims: THREE.Group | null = null
  private sun = new THREE.DirectionalLight(0xffffff, 1.6)
  private clock = new THREE.Clock()
  private clip = { h: null as number | null, axis: null as 'x' | 'z' | null, pos: 0, flip: false }
  // visite
  private avatar = buildAvatar()
  private pos = new THREE.Vector3()
  private heading = 0
  private yaw = 0.6
  private pitch = 0.35
  private dist = 2.6
  private phase = 0
  private keys = new Set<string>()
  private joy = { x: 0, y: 0 }
  private colliders: Collider[] = []
  private look: { x: number; y: number } | null = null
  private ray = new THREE.Raycaster()

  constructor(private host: HTMLElement) {
    host.appendChild(this.renderer.domElement)
    this.labels.domElement.className = 'labels3d'
    host.appendChild(this.labels.domElement)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.scene.background = new THREE.Color(0xe0f2fe)
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd6c3a5, 1.9))
    this.sun.position.set(6, 12, 8)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0005
    this.scene.add(this.sun, this.sun.target)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0xbbf7d0, roughness: 1 }))
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.02
    ground.receiveShadow = true
    this.scene.add(ground)
    this.avatar.g.visible = false
    this.scene.add(this.avatar.g)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.maxPolarAngle = Math.PI * 0.495
    new ResizeObserver(() => this.resize()).observe(host)
    this.setupWalkInput()
    this.renderer.setAnimationLoop(() => {
      const dt = Math.min(0.05, this.clock.getDelta())
      if (!this.host.offsetParent) return
      if (this.mode === 'walk') this.stepWalk(dt)
      else this.controls.update()
      this.renderer.render(this.scene, this.camera)
      this.labels.render(this.scene, this.camera)
    })
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight
    if (!w || !h) return
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    this.renderer.setSize(w, h)
    this.labels.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  show(p: Project | null, refit = true) {
    this.project = p
    if (this.content) this.scene.remove(this.content)
    this.content = null
    this.clearDims()
    if (!p) return
    this.content = buildScene(p)
    const tech = this.content.getObjectByName('tech')
    if (tech) tech.visible = this.showTech
    this.scene.add(this.content)
    this.colliders = [...wallColliders(p), ...(p.furniture ?? []).filter((f) => furnDef(f.type).solid !== false && (f.y ?? 0) < 1).map((f) => {
      const th = (f.rot * Math.PI) / 180
      return { c: { x: f.x, z: f.z }, u: { x: Math.cos(th), z: Math.sin(th) }, hw: f.w / 2, hd: f.d / 2 }
    })]
    const b = archBounds(p)
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2
    const size = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 3)
    const sc = this.sun.shadow.camera
    sc.left = -size; sc.right = size; sc.top = size; sc.bottom = -size; sc.near = 0.5; sc.far = 60
    sc.updateProjectionMatrix()
    this.sun.position.set(cx + 6, 14, cz + 9)
    this.sun.target.position.set(cx, 0, cz)
    if (this.showDims) this.buildDims()
    if (refit && this.mode === 'orbit') {
      this.controls.target.set(cx, 0.8, cz)
      this.camera.position.set(cx + size * 0.45, size * 0.8, cz + size * 0.75)
    }
    if (this.mode === 'walk' && refit) this.spawn()
    this.resize()
  }

  bounds() { return this.project ? archBounds(this.project) : { minX: -5, minZ: -5, maxX: 5, maxZ: 5 } }

  topView() {
    if (!this.project) return
    this.setMode('orbit')
    const b = archBounds(this.project)
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2
    const size = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 3)
    this.controls.target.set(cx, 0, cz)
    this.camera.position.set(cx, size * 1.6, cz + 0.01)
  }

  setTech(on: boolean) {
    this.showTech = on
    const t = this.content?.getObjectByName('tech')
    if (t) t.visible = on
  }

  setDims(on: boolean) {
    this.showDims = on
    this.clearDims()
    if (on) this.buildDims()
  }

  setClip(c: Partial<{ h: number | null; axis: 'x' | 'z' | null; pos: number; flip: boolean }>) {
    Object.assign(this.clip, c)
    const planes: THREE.Plane[] = []
    if (this.clip.h != null) planes.push(new THREE.Plane(new THREE.Vector3(0, -1, 0), this.clip.h))
    if (this.clip.axis) {
      const s = this.clip.flip ? -1 : 1
      const n = this.clip.axis === 'x' ? new THREE.Vector3(-s, 0, 0) : new THREE.Vector3(0, 0, -s)
      planes.push(new THREE.Plane(n, s * this.clip.pos))
    }
    this.renderer.clippingPlanes = planes
  }

  screenshot() {
    this.renderer.render(this.scene, this.camera)
    return this.renderer.domElement.toDataURL('image/png')
  }

  // ---- cotes 3D ----

  private clearDims() {
    if (!this.dims) return
    this.dims.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove() })
    this.scene.remove(this.dims)
    this.dims = null
  }

  private label(text: string, x: number, y: number, z: number, cls = '') {
    const div = document.createElement('div')
    div.className = 'lbl3d ' + cls
    div.textContent = text
    const o = new CSS2DObject(div)
    o.position.set(x, y, z)
    this.dims!.add(o)
  }

  private buildDims() {
    const p = this.project
    if (!p) return
    this.dims = new THREE.Group()
    const pts: number[] = []
    const seg = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => pts.push(x1, y1, z1, x2, y2, z2)
    const firstOfRoom = new Set<number>()
    for (const f of wallFrames(p)) {
      const nIn = { x: -f.n.x, z: -f.n.z }
      const o = 0.3, y = 0.03
      const a = { x: f.a.x + nIn.x * o, z: f.a.z + nIn.z * o }, b = { x: f.b.x + nIn.x * o, z: f.b.z + nIn.z * o }
      seg(a.x, y, a.z, b.x, y, b.z)
      seg(a.x, y, a.z, a.x, y + 0.12, a.z); seg(b.x, y, b.z, b.x, y + 0.12, b.z)
      this.label(fm(f.L), (a.x + b.x) / 2, 0.08, (a.z + b.z) / 2)
      if (!firstOfRoom.has(f.i)) {
        firstOfRoom.add(f.i)
        const c = { x: f.a.x + nIn.x * 0.25 + f.u.x * 0.25, z: f.a.z + nIn.z * 0.25 + f.u.z * 0.25 }
        seg(c.x, 0, c.z, c.x, f.h, c.z)
        seg(c.x - 0.08, f.h, c.z, c.x + 0.08, f.h, c.z)
        this.label(`HSP ${fm(f.h)}`, c.x, f.h / 2, c.z, 'h')
      }
    }
    for (const pc of wallPieces(p)) for (const sg of pc.segs) {
      if (sg.kind !== 'window' && sg.kind !== 'door') continue
      const op = sg.op!
      const c = at(pc, (sg.s0 + sg.s1) / 2, op.inside ? pc.off0 - 0.05 : pc.off1 + 0.05)
      this.label(`${fm(sg.s1 - sg.s0)} × ${fm(op.y1 - op.y0)}`, c.x, Math.min(pc.h - 0.1, op.y1 + 0.15), c.z, 'op')
    }
    for (const r of p.rooms) {
      const c = roomLabelPoint(r)
      const m = roomMetrics(r)
      this.label(`${r.name}${m.floorArea != null ? ' · ' + fm(m.floorArea) + ' m²' : ''}`, c.x, 0.15, c.z, 'room')
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    this.dims.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xe11d48 })))
    this.scene.add(this.dims)
  }

  // ---- visite à la 3e personne ----

  setMode(m: 'orbit' | 'walk') {
    if (m === this.mode) return
    this.mode = m
    this.controls.enabled = m === 'orbit'
    this.avatar.g.visible = m === 'walk'
    this.host.classList.toggle('walking', m === 'walk')
    if (m === 'walk') this.spawn()
    else if (this.project) this.show(this.project, true)
  }

  private spawn() {
    const p = this.project
    if (!p) return
    let best = p.rooms[0], ba = -1
    for (const r of p.rooms) { const a = roomMetrics(r).floorArea ?? 0; if (a > ba) { ba = a; best = r } }
    const c = best ? roomLabelPoint(best) : { x: 0, z: 0 }
    this.pos.set(c.x, 0, c.z)
    for (let k = 0; k < 6; k++) this.collide()
    this.heading = 0
    this.yaw = Math.PI + 0.5
    this.pitch = 0.32
    this.avatar.g.position.copy(this.pos)
  }

  private setupWalkInput() {
    const map: Record<string, string> = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'run', ShiftRight: 'run' }
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'walk' || !this.host.offsetParent) return
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'SELECT') return
      const k = map[e.code]
      if (k) { this.keys.add(k); e.preventDefault() }
    })
    window.addEventListener('keyup', (e) => { const k = map[e.code]; if (k) this.keys.delete(k) })
    window.addEventListener('blur', () => this.keys.clear())
    const cv = this.renderer.domElement
    cv.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'walk') return
      this.look = { x: e.clientX, y: e.clientY }
      cv.setPointerCapture(e.pointerId)
    })
    cv.addEventListener('pointermove', (e) => {
      if (!this.look) return
      this.yaw -= (e.clientX - this.look.x) * 0.006
      this.pitch = Math.max(-0.15, Math.min(1.25, this.pitch + (e.clientY - this.look.y) * 0.004))
      this.look = { x: e.clientX, y: e.clientY }
    })
    cv.addEventListener('pointerup', () => { this.look = null })
    cv.addEventListener('wheel', (e) => {
      if (this.mode !== 'walk') return
      e.preventDefault()
      this.dist = Math.max(0.8, Math.min(6, this.dist * Math.exp(e.deltaY * 0.001)))
    }, { passive: false })
    // joystick tactile
    const joy = document.createElement('div')
    joy.className = 'joy'
    joy.innerHTML = '<div class="knob"></div>'
    this.host.appendChild(joy)
    const knob = joy.firstElementChild as HTMLElement
    let jid: number | null = null
    const upd = (e: PointerEvent) => {
      const r = joy.getBoundingClientRect()
      let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2)
      const max = r.width / 2 - 10, l = Math.hypot(dx, dy)
      if (l > max) { dx *= max / l; dy *= max / l }
      knob.style.transform = `translate(${dx}px, ${dy}px)`
      this.joy = { x: dx / max, y: -dy / max }
    }
    joy.addEventListener('pointerdown', (e) => { jid = e.pointerId; joy.setPointerCapture(e.pointerId); upd(e); e.stopPropagation() })
    joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) upd(e) })
    const end = () => { jid = null; this.joy = { x: 0, y: 0 }; knob.style.transform = '' }
    joy.addEventListener('pointerup', end)
    joy.addEventListener('pointercancel', end)
  }

  private collide() {
    const R = 0.2
    for (const c of this.colliders) {
      const px = this.pos.x - c.c.x, pz = this.pos.z - c.c.z
      const lx = px * c.u.x + pz * c.u.z, lz = -px * c.u.z + pz * c.u.x
      const cx = Math.max(-c.hw, Math.min(c.hw, lx)), cz = Math.max(-c.hd, Math.min(c.hd, lz))
      let dx = lx - cx, dz = lz - cz
      let d = Math.hypot(dx, dz)
      if (d >= R) continue
      if (d < 1e-6) {
        // centre dans le rectangle : sortie par le côté le plus proche
        const ox = c.hw - Math.abs(lx), oz = c.hd - Math.abs(lz)
        if (ox < oz) { dx = Math.sign(lx) || 1; dz = 0 } else { dx = 0; dz = Math.sign(lz) || 1 }
        d = 1
        const nlx = dx ? Math.sign(dx) * (c.hw + R) : lx, nlz = dz ? Math.sign(dz) * (c.hd + R) : lz
        this.pos.x = c.c.x + nlx * c.u.x - nlz * c.u.z
        this.pos.z = c.c.z + nlx * c.u.z + nlz * c.u.x
        continue
      }
      const nlx = cx + (dx / d) * R, nlz = cz + (dz / d) * R
      this.pos.x = c.c.x + nlx * c.u.x - nlz * c.u.z
      this.pos.z = c.c.z + nlx * c.u.z + nlz * c.u.x
    }
  }

  private stepWalk(dt: number) {
    let ix = this.joy.x, iy = this.joy.y
    if (this.keys.has('f')) iy += 1
    if (this.keys.has('b')) iy -= 1
    if (this.keys.has('l')) ix -= 1
    if (this.keys.has('r')) ix += 1
    const l = Math.hypot(ix, iy)
    if (l > 1) { ix /= l; iy /= l }
    const speed = (this.keys.has('run') ? 3.2 : 1.5) * Math.min(1, l)
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw)
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw)
    const mx = fx * iy + rx * ix, mz = fz * iy + rz * ix
    if (l > 0.05) {
      const ml = Math.hypot(mx, mz) || 1
      const steps = 3
      for (let k = 0; k < steps; k++) {
        this.pos.x += (mx / ml) * speed * dt / steps
        this.pos.z += (mz / ml) * speed * dt / steps
        this.collide()
      }
      const target = Math.atan2(mx, mz)
      let d = target - this.heading
      while (d > Math.PI) d -= Math.PI * 2
      while (d < -Math.PI) d += Math.PI * 2
      this.heading += d * Math.min(1, dt * 10)
      this.phase += dt * speed * 5.5
    } else this.phase *= 0.85
    const sw = Math.sin(this.phase) * Math.min(0.7, speed * 0.35 + 0.1) * (l > 0.05 ? 1 : 0)
    this.avatar.legs[0].rotation.x = sw; this.avatar.legs[1].rotation.x = -sw
    this.avatar.arms[0].rotation.x = -sw * 0.8; this.avatar.arms[1].rotation.x = sw * 0.8
    this.avatar.g.position.set(this.pos.x, Math.abs(Math.sin(this.phase)) * 0.03, this.pos.z)
    this.avatar.g.rotation.y = this.heading
    // caméra derrière l'avatar, rapprochée si un mur la cache
    const target = new THREE.Vector3(this.pos.x, 1.35, this.pos.z)
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch))
    let D = this.dist
    const walls = (this.content?.userData.wallMeshes ?? []) as THREE.Mesh[]
    this.ray.set(target, dir)
    this.ray.far = D
    const hit = this.ray.intersectObjects(walls, false)[0]
    if (hit) D = Math.max(0.35, hit.distance - 0.15)
    this.camera.position.copy(target).addScaledVector(dir, D)
    this.camera.lookAt(target)
  }
}
