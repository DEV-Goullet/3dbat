import * as cloud from './cloud'
// Maillage LiDAR brut de l'app : stockage local (IndexedDB), affichage 3D et détection des niches et corniches.
import * as THREE from 'three'
import type { Project, MeshData, Niche } from './types'
import { wallFrames, floorLevel } from './arch'

export interface Mesh { positions: Float32Array; indices: Uint32Array }

function b64(s: string) {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out.buffer
}

export function encodeMesh(m: Mesh): MeshData {
  const b = (a: Float32Array | Uint32Array) => cloud.toB64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
  return { vertexCount: m.positions.length / 3, triangleCount: m.indices.length / 3, positions: b(m.positions), indices: b(m.indices) }
}

export function decodeMesh(m: MeshData): Mesh {
  return { positions: new Float32Array(b64(m.positions)), indices: new Uint32Array(b64(m.indices)) }
}

const DB = 'bat3d-mesh'
function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore('mesh')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}
export async function saveMesh(id: string, m: Mesh) {
  const d = await db()
  await new Promise<void>((res, rej) => { const t = d.transaction('mesh', 'readwrite'); t.objectStore('mesh').put(m, id); t.oncomplete = () => res(); t.onerror = () => rej(t.error) })
}
const cache = new Map<string, Mesh | null>()
export async function loadMesh(id: string): Promise<Mesh | null> {
  if (cache.has(id)) return cache.get(id)!
  try {
    const d = await db()
    let m = await new Promise<Mesh | null>((res) => { const r = d.transaction('mesh').objectStore('mesh').get(id); r.onsuccess = () => res((r.result as Mesh) ?? null); r.onerror = () => res(null) })
    if (!m && cloud.user) {
      // scan reçu sur un autre appareil : le maillage est dans le compte
      m = await cloud.fetchMesh(id).catch(() => null)
      if (m) await saveMesh(id, m).catch(() => {})
    }
    if (m || !cloud.user) cache.set(id, m)
    return m
  } catch { return null }
}

/** Range le maillage d'un projet importé dans IndexedDB et l'enlève du JSON (trop lourd pour le stockage et le cloud). */
export async function stashMesh(p: Project) {
  if (!p.mesh) return
  const m = decodeMesh(p.mesh)
  await saveMesh(p.id, m)
  cache.set(p.id, m)
  if (cloud.user) cloud.pushMesh(p.id, m).catch(() => {})
  p.meshInfo = { triangles: m.indices.length / 3, vertices: m.positions.length / 3 }
  delete p.mesh
}

/** Envoie dans le compte les maillages présents seulement sur cet appareil. */
export async function uploadMissingMeshes(ps: Project[]) {
  for (const p of ps) {
    if (!p.meshInfo || cloud.cloudMeshes.has(p.id)) continue
    const m = await loadMesh(p.id)
    if (m) await cloud.pushMesh(p.id, m).catch(() => {})
  }
}

/** Garde les triangles dont le centre est à un endroit affiché. */
export function meshWhere(m: Mesh, keep: (x: number, z: number) => boolean): Mesh {
  const out: number[] = [], P = m.positions, I = m.indices
  for (let i = 0; i < I.length; i += 3) {
    const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3]
    if (keep((P[a] + P[b] + P[c]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3)) out.push(I[i], I[i + 1], I[i + 2])
  }
  return { positions: P, indices: new Uint32Array(out) }
}

export function meshObject(p: Project, m: Mesh): THREE.Object3D {
  const fy = floorLevel(p)
  const pos = new Float32Array(m.positions)
  for (let i = 1; i < pos.length; i += 3) pos[i] -= fy
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(new THREE.BufferAttribute(m.indices, 1))
  g.computeVertexNormals()
  const mat = new THREE.MeshStandardMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.45, roughness: 0.8, side: THREE.DoubleSide, depthWrite: false })
  const mesh = new THREE.Mesh(g, mat)
  const wire = new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: 0x6d28d9, transparent: true, opacity: 0.18 }))
  const grp = new THREE.Group()
  grp.add(mesh, wire)
  grp.name = 'lidar'
  return grp
}

const pct = (a: number[], q: number) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))] }

export interface Detection { niches: Niche[]; cornices: { roomId: string; h: number; d: number }[] }

/** Cherche dans le maillage les creux derrière les murs (niches) et les moulures au plafond (corniches). */
export function detectFromMesh(p: Project, m: Mesh): Detection {
  const fy = floorLevel(p)
  const V = m.positions
  const n = V.length / 3
  const frames = wallFrames(p)
  const niches: Niche[] = []
  const cornByRoom = new Map<number, { dW: number[]; dC: number[]; len: number; hit: number }>()
  for (const f of frames) {
    // ouvertures de ce mur à exclure
    const r = p.rooms[f.i]
    const ops = [...r.doors, ...r.windows, ...r.openings].map((o) => {
      const c = { x: o.transform[12], z: o.transform[14] }
      const sc = (c.x - f.a.x) * f.u.x + (c.z - f.a.z) * f.u.z
      const dd = (c.x - f.a.x) * f.n.x + (c.z - f.a.z) * f.n.z
      return Math.abs(dd) < 0.6 ? [sc - o.width / 2 - 0.1, sc + o.width / 2 + 0.1] : null
    }).filter(Boolean) as number[][]
    const cell = 0.1
    const nx = Math.max(1, Math.ceil(f.L / cell)), ny = Math.max(1, Math.ceil(f.h / cell))
    const grid = new Map<number, number[]>()
    const cw: number[] = [], cc: number[] = []
    const segHits = new Set<number>()
    for (let i = 0; i < n; i++) {
      const x = V[i * 3], y = V[i * 3 + 1] - fy, z = V[i * 3 + 2]
      const s = (x - f.a.x) * f.u.x + (z - f.a.z) * f.u.z
      if (s < 0.08 || s > f.L - 0.08) continue
      const d = (x - f.a.x) * f.n.x + (z - f.a.z) * f.n.z // > 0 : derrière la face du mur
      // niches : points en retrait derrière la face
      if (d > 0.04 && d < 0.6 && y > 0.05 && y < f.h - 0.05 && !ops.some(([a, b]) => s > a && s < b)) {
        const k = Math.floor(s / cell) + Math.floor(y / cell) * nx
        const arr = grid.get(k)
        if (arr) arr.push(d); else grid.set(k, [d])
      }
      // corniche : points en saillie dans l'angle mur-plafond
      const dc = f.h - y
      if (d < -0.025 && d > -0.3 && dc > 0.02 && dc < 0.35) { cw.push(-d); cc.push(dc); segHits.add(Math.floor(s / 0.25)) }
    }
    // niches : composantes connexes des cases en retrait
    const seen = new Set<number>()
    for (const [k, arr] of grid) {
      if (seen.has(k) || arr.length < 3) continue
      const stack = [k], comp: number[] = []
      seen.add(k)
      while (stack.length) {
        const c = stack.pop()!
        comp.push(c)
        const cx = c % nx, cy = Math.floor(c / nx)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ax = cx + dx, ay = cy + dy
          if (ax < 0 || ay < 0 || ax >= nx || ay >= ny) continue
          const kk = ax + ay * nx
          if (seen.has(kk) || (grid.get(kk)?.length ?? 0) < 3) continue
          seen.add(kk); stack.push(kk)
        }
      }
      if (comp.length < 6) continue
      const xs = comp.map((c) => c % nx), ys = comp.map((c) => Math.floor(c / nx))
      const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys), y1 = Math.max(...ys) + 1
      const fill = comp.length / ((x1 - x0) * (y1 - y0))
      if (fill < 0.45) continue
      const w = (x1 - x0) * cell, h = (y1 - y0) * cell
      if (w < 0.2 || h < 0.2 || w > f.L * 0.9) continue
      const ds = comp.flatMap((c) => grid.get(c)!)
      niches.push({ id: crypto.randomUUID(), wallId: f.w.id, s: (x0 + x1) / 2 * cell, w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100, b: Math.round(y0 * cell * 100) / 100, d: Math.round(pct(ds, 0.5) * 100) / 100, label: 'Détectée (LiDAR)' })
    }
    const acc = cornByRoom.get(f.i) ?? { dW: [], dC: [], len: 0, hit: 0 }
    acc.dW.push(...cw); acc.dC.push(...cc); acc.len += f.L; acc.hit += segHits.size * 0.25
    cornByRoom.set(f.i, acc)
  }
  const cornices: Detection['cornices'] = []
  for (const [i, a] of cornByRoom) {
    if (a.hit < a.len * 0.45 || a.dW.length < 40) continue
    cornices.push({ roomId: p.rooms[i].id, h: Math.round(Math.max(0.04, pct(a.dC, 0.9)) * 100) / 100, d: Math.round(Math.max(0.03, pct(a.dW, 0.9)) * 100) / 100 })
  }
  // garder seulement les niches à l'intérieur du logement scanné et pas déjà présentes
  const exist = p.niches ?? []
  return {
    niches: niches.filter((nn) => !exist.some((e) => e.wallId === nn.wallId && Math.abs(e.s - nn.s) < Math.max(e.w, nn.w) / 2)),
    cornices,
  }
}

