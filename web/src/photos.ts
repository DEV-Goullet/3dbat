// Photos épinglées sur le plan : image réduite (JPEG), rangée dans le navigateur (IndexedDB)
// et dans le compte (document _photo_{id}) quand on est connecté.
import * as cloud from './cloud'
import type { Project } from './types'

const DB = 'bat3d-photos'
function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore('photo')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await db()
  return new Promise((res, rej) => {
    const t = d.transaction('photo', mode)
    const r = fn(t.objectStore('photo'))
    t.oncomplete = () => res(r ? r.result : undefined)
    t.onerror = () => rej(t.error)
  })
}

/** Réduit l'image (1600 px au plus) en JPEG ~ 200 à 400 Ko, sous la limite d'un document Firestore. */
export async function compressImage(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions).catch(() => createImageBitmap(file))
  for (const [max, q] of [[1600, 0.72], [1280, 0.66], [1024, 0.6]] as const) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k)
    c.height = Math.round(bmp.height * k)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    const url = c.toDataURL('image/jpeg', q)
    if (url.length < 700_000) return url
  }
  throw new Error('Photo trop lourde')
}

const cache = new Map<string, string>()

export async function savePhoto(id: string, data: string) {
  cache.set(id, data)
  await tx('readwrite', (s) => { s.put(data, id) })
  if (cloud.user) await cloud.pushPhoto(id, data).catch(() => {})
}

/** Seules les images en base64 sont acceptées d'un fichier : elles finissent dans la page. */
const IMAGE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/

/** Range les photos jointes à une sauvegarde et ne garde que leurs fiches dans le projet. Rend les photos non enregistrées. */
export async function stashPhotos(p: Project): Promise<string[]> {
  const failed: string[] = []
  for (const ph of p.photos ?? []) {
    const data = ph.data
    delete ph.data // retirée dans tous les cas : trop lourde pour le stockage du projet
    if (data === undefined) continue
    if (typeof data !== 'string' || !IMAGE.test(data)) { failed.push(ph.id); continue }
    cache.set(ph.id, data)
    await tx('readwrite', (s) => { s.put(data, ph.id) }).catch(() => { failed.push(ph.id) })
    if (cloud.user) cloud.pushPhoto(ph.id, data).catch(() => {})
  }
  return failed
}

export async function getPhoto(id: string): Promise<string | null> {
  if (cache.has(id)) return cache.get(id)!
  const local = (await tx<string>('readonly', (s) => s.get(id)).catch(() => undefined)) ?? cloud.cloudPhotos.get(id) ?? null
  if (local) cache.set(id, local)
  return local
}

export async function deletePhoto(id: string) {
  cache.delete(id)
  await tx('readwrite', (s) => { s.delete(id) }).catch(() => {})
  if (cloud.user) await cloud.removePhoto(id).catch(() => {})
}

/** Après connexion : envoie au compte les photos qui ne sont que sur l'appareil. */
export async function uploadMissingPhotos(ids: string[]) {
  if (!cloud.user) return
  for (const id of ids) {
    if (cloud.cloudPhotos.has(id)) continue
    const d = await tx<string>('readonly', (s) => s.get(id)).catch(() => undefined)
    if (d) await cloud.pushPhoto(id, d).catch(() => {})
  }
}
