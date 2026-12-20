import type { Project } from './types'

const KEY = 'bat3d.projects.v1'

export function loadProjects(): Project[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}

export function saveProjects(list: Project[]) {
  localStorage.setItem(KEY, JSON.stringify(list))
}

export function validateProject(data: unknown): Project {
  const p = data as Project
  if (!p || p.format !== 'bat3d' || !Array.isArray(p.rooms)) throw new Error("Ce fichier n'est pas un projet 3DBat (.bat3d.json)")
  p.equipments ??= []
  p.networks ??= []
  return p
}
