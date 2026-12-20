import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Project, Surface } from './types'
import { eqDef, netDef } from './types'
import { bounds, ceilingHeight } from './geometry'

const WALL_T = 0.1

export function surfaceMesh(s: Surface, mat: THREE.Material, thickness = WALL_T) {
  const geo = new THREE.BoxGeometry(s.width, s.height, Math.max(s.depth, thickness))
  const m = new THREE.Mesh(geo, mat)
  const mat4 = new THREE.Matrix4().fromArray(s.transform)
  m.applyMatrix4(mat4)
  return m
}

export function buildScene(p: Project, opts: { tech: boolean } = { tech: true }) {
  const group = new THREE.Group()
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.9 })
  const doorMat = new THREE.MeshStandardMaterial({ color: 0xfb8c00 })
  const winMat = new THREE.MeshStandardMaterial({ color: 0x4dd0e1, transparent: true, opacity: 0.5 })
  const openMat = new THREE.MeshStandardMaterial({ color: 0x66bb6a, transparent: true, opacity: 0.4 })
  const floorMat = new THREE.MeshStandardMaterial({ color: 0xd7ccc8, side: THREE.DoubleSide })
  const objMat = new THREE.MeshStandardMaterial({ color: 0x90a4ae, transparent: true, opacity: 0.6 })
  for (const r of p.rooms) {
    r.walls.forEach((w) => group.add(surfaceMesh(w, wallMat)))
    r.doors.forEach((d) => group.add(surfaceMesh(d, doorMat, WALL_T + 0.02)))
    r.windows.forEach((d) => group.add(surfaceMesh(d, winMat, WALL_T + 0.02)))
    r.openings.forEach((d) => group.add(surfaceMesh(d, openMat, WALL_T + 0.02)))
    for (const f of r.floors) {
      if (!f.polygon || f.polygon.length < 3) continue
      const shape = new THREE.Shape(f.polygon.map((c) => new THREE.Vector2(c[0], c[2])))
      const geo = new THREE.ShapeGeometry(shape)
      geo.rotateX(Math.PI / 2)
      const mesh = new THREE.Mesh(geo, floorMat)
      mesh.position.y = Math.min(...f.polygon.map((c) => c[1]))
      group.add(mesh)
    }
    for (const o of r.objects) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(o.width, o.height, o.depth), objMat)
      m.applyMatrix4(new THREE.Matrix4().fromArray(o.transform))
      group.add(m)
    }
  }
  // Base du sol : RoomPlan place l'origine à hauteur variable, on aligne sur le bas des murs
  const floorY = Math.min(0, ...p.rooms.flatMap((r) => r.walls.map((w) => w.transform[13] - w.height / 2)))
  if (opts.tech) {
    const H = ceilingHeight(p)
    for (const e of p.equipments ?? []) {
      const def = eqDef(e.type)
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06), new THREE.MeshStandardMaterial({ color: def?.color ?? '#000' }))
      m.position.set(e.x, floorY + e.h, e.z)
      group.add(m)
    }
    for (const n of p.networks ?? []) {
      const def = netDef(n.type)
      const y = floorY + (n.layer === 'elec' ? H - 0.05 : 0.05)
      const pts = n.points.map((q) => new THREE.Vector3(q.x, y, q.z))
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: def?.color ?? '#000' }))
      group.add(line)
    }
  }
  return group
}

export class Viewer3D {
  renderer = new THREE.WebGLRenderer({ antialias: true })
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200)
  controls: OrbitControls
  private content: THREE.Group | null = null

  constructor(private host: HTMLElement) {
    host.appendChild(this.renderer.domElement)
    this.scene.background = new THREE.Color(0xf5f5f5)
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2))
    const d = new THREE.DirectionalLight(0xffffff, 1.5)
    d.position.set(5, 10, 7)
    this.scene.add(d)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    new ResizeObserver(() => this.resize()).observe(host)
    this.renderer.setAnimationLoop(() => {
      if (!this.host.offsetParent) return
      this.controls.update()
      this.renderer.render(this.scene, this.camera)
    })
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight
    if (!w || !h) return
    this.renderer.setSize(w, h)
    this.renderer.setPixelRatio(window.devicePixelRatio)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  show(p: Project | null) {
    if (this.content) this.scene.remove(this.content)
    this.content = null
    if (!p) return
    this.content = buildScene(p)
    this.scene.add(this.content)
    const b = bounds(p)
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2
    const size = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 3)
    this.controls.target.set(cx, 1, cz)
    this.camera.position.set(cx + size * 0.6, size * 1.1, cz + size * 0.9)
    this.resize()
  }
}
