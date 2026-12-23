// Objets scannés en 3D (Object Capture sur l'iPhone, ou fichier GLB importé) : stockage, bibliothèque, modèles 3D.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import * as cloud from './cloud'
import type { Project, ScanObject } from './types'

const DB = 'bat3d-objects'
function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore('glb')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}
async function idbPut(id: string, bytes: Uint8Array) {
  const d = await db()
  await new Promise<void>((res, rej) => { const t = d.transaction('glb', 'readwrite'); t.objectStore('glb').put(bytes, id); t.oncomplete = () => res(); t.onerror = () => rej(t.error) })
}
async function idbGet(id: string): Promise<Uint8Array | null> {
  const d = await db()
  return new Promise((res) => { const r = d.transaction('glb').objectStore('glb').get(id); r.onsuccess = () => res((r.result as Uint8Array) ?? null); r.onerror = () => res(null) })
}

/** Toutes les fiches d'objets connues (tous projets confondus), par identifiant. */
export const objectMeta = new Map<string, ScanObject>()
export function registerObjects(ps: Project[]) {
  for (const p of ps) for (const o of p.objects ?? []) objectMeta.set(o.id, o)
}
/** Bibliothèque : un objet par identifiant, du plus récent au plus ancien. */
export function library(): ScanObject[] {
  return [...objectMeta.values()].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
}

/** Modèle GLB d'un objet : appareil, puis compte. */
const bytesCache = new Map<string, Promise<Uint8Array | null>>()
export function getGLB(id: string): Promise<Uint8Array | null> {
  let pr = bytesCache.get(id)
  if (!pr) {
    pr = (async () => {
      if (id.startsWith('demo-')) {
        const r = await fetch(`${import.meta.env.BASE_URL}demo/${id === 'demo-fauteuil' ? 'fauteuil-scanne' : id}.glb`).catch(() => null)
        return r?.ok ? new Uint8Array(await r.arrayBuffer()) : null
      }
      const local = await idbGet(id).catch(() => null)
      if (local) return local
      const remote = await cloud.fetchObject(id).catch(() => null)
      if (remote) await idbPut(id, remote).catch(() => {})
      return remote
    })()
    bytesCache.set(id, pr)
    pr.then((v) => { if (!v) bytesCache.delete(id) })
  }
  return pr
}

const loader = new GLTFLoader()
async function parse(bytes: Uint8Array): Promise<THREE.Group> {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const gltf = await loader.parseAsync(buf, '')
  return gltf.scene
}

/** Mesure le modèle : dimensions, recentrage (milieu en x et z, dessous à 0) et contour vu de dessus. */
function measure(root: THREE.Object3D) {
  root.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(root)
  const size = box.getSize(new THREE.Vector3())
  const pts: [number, number][] = []
  const v = new THREE.Vector3()
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const pos = m.geometry.getAttribute('position')
    const step = Math.max(1, Math.floor(pos.count / 4000))
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)
      pts.push([(v.x - (box.min.x + box.max.x) / 2) / Math.max(size.x, 1e-6), (v.z - (box.min.z + box.max.z) / 2) / Math.max(size.z, 1e-6)])
    }
  })
  return { box, size, outline: simplify(hull(pts)) }
}

function hull(p: [number, number][]): [number, number][] {
  const a = [...p].sort((x, y) => x[0] - y[0] || x[1] - y[1])
  if (a.length < 3) return a
  const cr = (o: number[], b: number[], c: number[]) => (b[0] - o[0]) * (c[1] - o[1]) - (b[1] - o[1]) * (c[0] - o[0])
  const lo: [number, number][] = [], up: [number, number][] = []
  for (const q of a) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q) }
  for (const q of a.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q) }
  return [...lo.slice(0, -1), ...up.slice(0, -1)]
}
function simplify(h: [number, number][]): [number, number][] {
  // garde au plus 40 sommets en retirant ceux qui changent le moins la forme
  const out = [...h]
  const area = (a: number[], b: number[], c: number[]) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
  while (out.length > 40) {
    let k = 0, best = Infinity
    for (let i = 0; i < out.length; i++) { const s = area(out[(i + out.length - 1) % out.length], out[i], out[(i + 1) % out.length]); if (s < best) { best = s; k = i } }
    out.splice(k, 1)
  }
  return out.map(([x, z]) => [+x.toFixed(3), +z.toFixed(3)])
}

/** Range les modèles joints au fichier (base64 dans le JSON) et ne garde que les fiches dans le projet. Rend les objets non enregistrés. */
export async function stashObjects(p: Project): Promise<string[]> {
  const failed: string[] = []
  for (const o of p.objects ?? []) {
    if (!o.glb) continue
    const glb = o.glb
    delete o.glb // retiré dans tous les cas : trop lourd pour le stockage du projet
    let bytes: Uint8Array
    try { bytes = cloud.fromB64(glb) } catch { failed.push(o.id); continue }
    await idbPut(o.id, bytes).catch(() => { failed.push(o.id) })
    bytesCache.set(o.id, Promise.resolve(bytes))
    sceneCache.delete(o.id)
    try { const m = measure(await parse(bytes)); o.outline = m.outline } catch { /* modèle illisible : fiche gardée */ }
    if (cloud.user) cloud.pushObject(o.id, bytes).catch(() => {})
    objectMeta.set(o.id, o)
  }
  return failed
}

/** Envoie dans le compte les modèles présents seulement sur cet appareil. */
export async function uploadMissingObjects(ps: Project[]) {
  if (!cloud.user) return
  for (const p of ps) for (const o of p.objects ?? []) {
    if (cloud.cloudObjects.has(o.id)) continue
    const b = await idbGet(o.id).catch(() => null)
    if (b) await cloud.pushObject(o.id, b).catch(() => {})
  }
}

/** Importe un fichier GLB depuis l'ordinateur dans le projet. */
export async function importGLB(p: Project, file: File): Promise<ScanObject> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const scene = await parse(bytes)
  const m = measure(scene)
  if (!(m.size.x > 0.01 && m.size.y > 0.01 && m.size.z > 0.01)) throw new Error('Modèle vide')
  const o: ScanObject = {
    id: crypto.randomUUID(),
    name: file.name.replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' ').trim() || 'Objet',
    w: +m.size.x.toFixed(3), h: +m.size.y.toFixed(3), d: +m.size.z.toFixed(3),
    createdAt: new Date().toISOString(), outline: m.outline,
  }
  await idbPut(o.id, bytes)
  bytesCache.set(o.id, Promise.resolve(bytes))
  p.objects = [...(p.objects ?? []), o]
  objectMeta.set(o.id, o)
  if (cloud.user) cloud.pushObject(o.id, bytes).catch(() => {})
  return o
}

/** Appelé quand le contour d'un objet vient d'être calculé (pour redessiner le plan). */
export let onOutline: ((id: string) => void) | null = null
export function setOnOutline(fn: (id: string) => void) { onOutline = fn }

/** Modèle 3D prêt à poser : recentré (dessous à 0) et mis à l'échelle w × h × d. */
const sceneCache = new Map<string, Promise<THREE.Group | null>>()
export async function objectModel(id: string, w: number, h: number, d: number): Promise<THREE.Object3D | null> {
  let pr = sceneCache.get(id)
  if (!pr) {
    pr = (async () => {
      const b = await getGLB(id)
      if (!b) return null
      const root = await parse(b)
      const { box } = measure(root)
      const wrap = new THREE.Group()
      root.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)
      root.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        m.castShadow = true; m.receiveShadow = true
        if (!m.geometry.getAttribute('normal')) m.geometry.computeVertexNormals()
      })
      wrap.add(root)
      wrap.userData.size = box.getSize(new THREE.Vector3())
      // contour vu de dessus calculé au premier chargement s'il manque
      const meta = objectMeta.get(id)
      if (meta && !meta.outline) { meta.outline = measure(root).outline; onOutline?.(id) }
      return wrap
    })().catch(() => null)
    sceneCache.set(id, pr)
    pr.then((v) => { if (!v) sceneCache.delete(id) }) // modèle absent : on réessaiera, il peut arriver plus tard
  }
  const base = await pr
  if (!base) return null
  const s = base.userData.size as THREE.Vector3
  const c = base.clone(true)
  c.scale.set(w / Math.max(s.x, 1e-6), h / Math.max(s.y, 1e-6), d / Math.max(s.z, 1e-6))
  return c
}

export const isScanType = (type: string) => type.startsWith('scan:')
export const scanId = (type: string) => type.slice(5)

/** Copie la fiche d'un objet de la bibliothèque dans le projet où on le pose (pour la garder avec lui). */
export function adoptObject(p: Project, type: string) {
  if (!isScanType(type)) return
  const id = scanId(type)
  if ((p.objects ?? []).some((o) => o.id === id)) return
  const m = objectMeta.get(id)
  if (m) p.objects = [...(p.objects ?? []), { ...m }]
}
