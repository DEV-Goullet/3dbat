// Sauvegarde complète d'un projet : le fichier .bat3d.json emporte aussi ce qui est rangé à part
// dans le navigateur (images des photos, modèles des objets scannés, maillage LiDAR).
import * as cloud from './cloud'
import type { Project } from './types'
import { getPhoto, stashPhotos } from './photos'
import { adoptObject, getGLB, stashObjects } from './objects'
import { encodeMesh, loadMesh, stashMesh } from './mesh'

export interface Assets { photos: string[]; objects: string[]; mesh: boolean }

const photoName = (p: Project, id: string) => p.photos?.find((x) => x.id === id)?.caption?.trim() ?? ''
const objectName = (p: Project, id: string) => p.objects?.find((x) => x.id === id)?.name || 'Objet'
/** Les objets de la démo sont livrés avec l'application. */
const builtIn = (id: string) => id.startsWith('demo-')

const plural = (n: number, one: string, many: string) => `${n}\u00a0${n > 1 ? many : one}`
const list = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} et ${a[a.length - 1]}` : a[0] ?? '')
const named = (names: string[]) => { const s = names.slice(0, 3).map((n) => `«\u00a0${n}\u00a0»`); return names.length > 3 ? `${s.join(', ')}…` : list(s) }

/** « 2 photos, 1 modèle d'objet et le maillage LiDAR », ou une chaîne vide. */
export function assetsText(a: Assets, p?: Project): string {
  const names = (ids: string[], of: (p: Project, id: string) => string) => { const l = p ? ids.map((id) => of(p, id)).filter(Boolean) : []; return l.length ? ` (${named(l)})` : '' }
  return list([
    a.photos.length ? plural(a.photos.length, 'photo', 'photos') + names(a.photos, photoName) : '',
    a.objects.length ? plural(a.objects.length, 'modèle d’objet', 'modèles d’objets') + names(a.objects, objectName) : '',
    a.mesh ? 'le maillage LiDAR' : '',
  ].filter(Boolean))
}
export const isEmpty = (a: Assets) => !a.photos.length && !a.objects.length && !a.mesh

/** Contenu du fichier de sauvegarde, avec la liste de ce qui a été joint et de ce qui manque sur cet appareil. */
export async function makeBackup(p: Project): Promise<{ json: string; joined: Assets; missing: Assets }> {
  const joined: Assets = { photos: [], objects: [], mesh: false }, missing: Assets = { photos: [], objects: [], mesh: false }
  // copie : le projet ouvert ne doit jamais contenir ces données, trop lourdes pour son stockage
  const out = JSON.parse(JSON.stringify(p)) as Project
  for (const f of out.furniture ?? []) adoptObject(out, f.type)
  out.backup = true
  for (const ph of out.photos ?? []) {
    const data = await getPhoto(ph.id).catch(() => null)
    if (data) { ph.data = data; joined.photos.push(ph.id) } else missing.photos.push(ph.id)
  }
  for (const o of out.objects ?? []) {
    if (builtIn(o.id)) continue
    const bytes = await getGLB(o.id).catch(() => null)
    if (bytes) { o.glb = cloud.toB64(bytes); joined.objects.push(o.id) } else missing.objects.push(o.id)
  }
  if (out.meshInfo) {
    const m = await loadMesh(p.id)
    if (m) { out.mesh = encodeMesh(m); joined.mesh = true } else missing.mesh = true
  }
  return { json: JSON.stringify(out), joined, missing }
}

export interface Restored {
  /** le fichier vient de « Sauvegarde du projet » (sinon : scan de l'iPhone ou ancienne sauvegarde) */
  backup: boolean
  /** le fichier contenait un maillage lisible */
  gotMesh: boolean
  joined: Assets
  /** ni dans le fichier, ni sur cet appareil, ni dans le compte */
  missing: Assets
  /** lus dans le fichier mais pas enregistrés sur cet appareil : perdus à la fermeture */
  unsaved: Assets
}

/** Range à part ce que le fichier contient ; le projet n'en garde que les fiches. */
export async function restoreAssets(p: Project): Promise<Restored> {
  const backup = !!p.backup
  delete p.backup
  const joined: Assets = {
    photos: (p.photos ?? []).filter((x) => x.data).map((x) => x.id),
    objects: (p.objects ?? []).filter((x) => x.glb).map((x) => x.id),
    mesh: !!p.mesh,
  }
  const unsaved: Assets = { photos: [], objects: [], mesh: false }
  await stashMesh(p).catch(() => { unsaved.mesh = !!p.mesh; delete p.mesh })
  unsaved.objects = await stashObjects(p)
  unsaved.photos = await stashPhotos(p)
  const missing: Assets = { photos: [], objects: [], mesh: false }
  for (const ph of p.photos ?? []) if (!unsaved.photos.includes(ph.id) && !(await getPhoto(ph.id).catch(() => null))) missing.photos.push(ph.id)
  for (const o of p.objects ?? []) if (!unsaved.objects.includes(o.id) && !(await getGLB(o.id).catch(() => null))) missing.objects.push(o.id)
  if (p.meshInfo && !unsaved.mesh) missing.mesh = !(await loadMesh(p.id))
  return { backup, gotMesh: joined.mesh && !unsaved.mesh, joined, missing, unsaved }
}
