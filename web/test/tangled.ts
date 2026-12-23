// Logement fictif qui reproduit les défauts d'un vrai scan : une pièce scannée deux fois, des murs
// enregistrés en double et un coin rempli de petits murs.
import type { Project, Room, Surface } from '../src/types'
import { makeSurface } from '../src/geometry'

type XZ = [number, number]
/** Séjour (S) de 5 × 4 m, entrée (E) derrière la cloison du bas, cuisine (K) dont le sol recouvre la moitié de l'entrée. */
export function tangled(deg = -20): Project {
  const t = (deg * Math.PI) / 180, R = ([x, z]: XZ): XZ => [x * Math.cos(t) - z * Math.sin(t), x * Math.sin(t) + z * Math.cos(t)]
  const seg = (kind: string, id: string, a: XZ, b: XZ, h = 2.6): Surface => { const [p, q] = [R(a), R(b)]; return { ...makeSurface(kind as 'wall', { x: p[0], z: p[1] }, { x: q[0], z: q[1] }, h), id } }
  const room = (id: string, name: string, walls: [string, XZ, XZ][], poly: XZ[]): Room => ({
    id, name, walls: walls.map(([k, a, b]) => seg('wall', k, a, b)), doors: [], windows: [], openings: [], objects: [],
    floors: [{ id: id + 'f', category: 'floor', width: 0, height: 0, depth: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], polygon: poly.map((q) => { const [x, z] = R(q); return [x, 0, z] }) }],
  })
  const S = room('S', 'Séjour', [['S-haut', [0, 0], [5, 0]], ['S-droite', [5, 0], [5, 4]], ['S-bas', [5, 4], [0, 4]], ['S-gauche', [0, 4], [0, 0]]], [[0, 0], [5, 0], [5, 4], [0, 4]])
  const E = room('E', 'Entrée', [
    ['E-haut', [0, 4.1], [5, 4.1]], ['E-droite', [5, 4.1], [5, 6]], ['E-bas', [5, 6], [2.61, 6]],
    ['E-p1', [2.61, 6], [2.61, 5.86]], ['E-p2', [2.61, 5.86], [2.5, 5.89]], ['E-p3', [2.5, 5.89], [2.5, 6]],
    ['E-passage', [2.5, 6], [0, 6]], ['E-gauche', [0, 6], [0, 4.1]],
  ], [[0, 4.1], [5, 4.1], [5, 6], [2.61, 6], [2.61, 5.86], [2.5, 5.89], [2.5, 6], [0, 6]])
  // la cuisine a été scannée passage compris : son sol et trois de ses murs sont ceux de l'entrée
  const K = room('K', 'Cuisine', [
    ['K-droite', [2.5, 6], [2.5, 9]], ['K-bas', [2.5, 9], [0, 9]], ['K-gauche', [0, 9], [0, 6]],
    ['K-double-gauche', [0, 6], [0, 4.1]], ['K-double-haut', [0, 4.1], [2.5, 4.1]], ['K-double-passage', [2.48, 6.01], [0, 6.01]],
  ], [[0, 4.1], [2.5, 4.1], [2.5, 9], [0, 9]])
  E.doors.push(seg('door', 'porte', [0, 4.55], [0, 5.38], 2.04))
  E.openings.push(seg('opening', 'passage', [2.45, 6], [0.1, 6], 2.3))
  S.windows.push(seg('window', 'fenetre', [1, 0], [2, 0], 1.2))
  return {
    format: 'bat3d', version: 1, id: 'fictif', name: 'Logement fictif', createdAt: '2026-01-01T00:00:00Z', niches: [], rooms: [S, E, K],
    furniture: [{ id: 'buffet', type: 'tv_unit', x: R([0.23, 2])[0], z: R([0.23, 2])[1], w: 1.6, d: 0.45, h: 0.5, rot: deg - 90 }],
  } as unknown as Project
}
