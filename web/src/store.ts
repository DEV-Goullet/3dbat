import type { Project } from './types'
import { fitFloors } from './floors'
import { markReceived } from './rescan'

const KEY = 'bat3d.projects.v1'

export function loadProjects(): Project[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as Project[]).map(mend) } catch { return [] }
}

/** Défauts du scan réparés à l'ouverture d'un plan, d'où qu'il vienne. */
export function mend(p: Project): Project {
  dropSpecks(p)
  // un plan illisible reste comme il est : l'ouverture ne doit jamais échouer pour cela
  try { fitFloors(p) } catch (e) { console.warn('Sols non prolongés', e) }
  // une pièce supprimée ici ensuite ne reviendra pas par la synchronisation
  if (p.rooms.some((r) => r.scannedAt)) markReceived(p)
  return p
}

/** Retire les fausses niches d'une mesure ratée : plus petites que le minimum saisissable (5 cm de côté, 2 cm de profondeur). */
function dropSpecks(p: Project): Project {
  if (p.niches) p.niches = p.niches.filter((n) => n.w > 0.045 && n.h > 0.045 && n.d > 0.015)
  return p
}

export function saveProjects(list: Project[]) {
  localStorage.setItem(KEY, JSON.stringify(list))
}

export function validateProject(data: unknown): Project {
  const p = data as Project
  if (!p || p.format !== 'bat3d' || !Array.isArray(p.rooms)) throw new Error("Ce fichier n'est pas un projet 3DBat (.bat3d.json)")
  p.equipments ??= []
  p.networks ??= []
  // Anciennes versions de l'app iPhone : zones de RoomPlan rangées dans "sections" (conflit avec les lignes de coupe)
  const raw = (p as unknown as { sections?: unknown[] }).sections
  if (Array.isArray(raw) && raw.some((x) => x && typeof x === 'object' && 'center' in x && !('a' in x))) {
    p.zones = [...(p.zones ?? []), ...(raw.filter((x) => x && typeof x === 'object' && 'center' in x) as NonNullable<Project['zones']>)]
    p.sections = raw.filter((x) => !(x && typeof x === 'object' && 'center' in x)) as Project['sections']
  }
  return mend(p)
}
