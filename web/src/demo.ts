import type { Project, Room } from './types'
import { makeSurface, type P2 } from './geometry'

function room(name: string, corners: P2[], h: number, doors: [number, number, number][], windows: [number, number, number][]): Room {
  const walls = corners.map((a, i) => makeSurface('wall', a, corners[(i + 1) % corners.length], h))
  // [indice du mur, position le long du mur (m), largeur]
  const onWall = (cat: 'door' | 'window', [wi, pos, w]: [number, number, number], hh: number, bottom: number) => {
    const a = corners[wi], b = corners[(wi + 1) % corners.length]
    const L = Math.hypot(b.x - a.x, b.z - a.z)
    const u = { x: (b.x - a.x) / L, z: (b.z - a.z) / L }
    const p1 = { x: a.x + u.x * pos, z: a.z + u.z * pos }
    const p2 = { x: p1.x + u.x * w, z: p1.z + u.z * w }
    const s = makeSurface(cat, p1, p2, hh, bottom)
    s.parentId = walls[wi].id
    return s
  }
  return {
    id: crypto.randomUUID(),
    name,
    walls,
    doors: doors.map((d) => onWall('door', d, 2.04, 0)),
    windows: windows.map((w) => onWall('window', w, 1.25, 0.95)),
    openings: [],
    floors: [{
      id: crypto.randomUUID(), category: 'floor', width: 0, height: 0, depth: 0,
      transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      polygon: corners.map((c) => [c.x, 0, c.z]),
    }],
    objects: [],
  }
}

export function demoProject(): Project {
  return {
    format: 'bat3d',
    version: 1,
    id: crypto.randomUUID(),
    name: 'Démo : appartement 2 pièces',
    createdAt: new Date().toISOString(),
    rooms: [
      room('Séjour', [{ x: 0, z: 0 }, { x: 5.2, z: 0 }, { x: 5.2, z: 4.1 }, { x: 0, z: 4.1 }], 2.5, [[1, 1.2, 0.83]], [[0, 1.5, 1.4], [3, 1.0, 1.2]]),
      room('Chambre', [{ x: 5.2, z: 0 }, { x: 8.6, z: 0 }, { x: 8.6, z: 3.4 }, { x: 5.2, z: 3.4 }], 2.5, [], [[0, 1.0, 1.2]]),
      room('Salle d\'eau', [{ x: 5.2, z: 3.4 }, { x: 8.6, z: 3.4 }, { x: 8.6, z: 5.6 }, { x: 5.2, z: 5.6 }], 2.5, [[3, 0.6, 0.73]], []),
    ],
    equipments: [],
    networks: [],
  }
}
