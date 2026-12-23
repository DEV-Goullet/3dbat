// Pièces masquées dans la 3D : dit ce qui reste visible. Rien n'est modifié dans le projet, seul l'affichage change.
// Une cloison entre deux pièces reste visible tant que l'une des deux l'est.
import type { Project } from './types'
import { nichesOnPiece, pointInPoly, roomPoly, wallPieces, type WallPiece } from './arch'
import { pieceKey, piecesOfWall } from './wallinfo'

/** Un tuyau passe dans l'épaisseur du mur : il se voit depuis les deux pièces que ce mur sépare. */
const IN_WALL = 0.16
/** Une prise ou un meuble n'appartient qu'à la pièce où il est posé (à mi-mur : aux deux). */
const ON_FACE = 0.04

function distToOutline(q: { x: number; z: number }, poly: number[][]) {
  return Math.min(...poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dz = b[2] - a[2]
    const t = Math.max(0, Math.min(1, ((q.x - a[0]) * dx + (q.z - a[2]) * dz) / (dx * dx + dz * dz || 1)))
    return Math.hypot(a[0] + dx * t - q.x, a[2] + dz * t - q.z)
  }))
}

export class RoomVis {
  private outlines: { on: boolean; poly: number[][]; h: number }[]
  private pieces: { keys: Set<string>; ops: Set<string>; niches: Set<string> } | null = null

  constructor(private p: Project, private hidden: ReadonlySet<string>) {
    this.outlines = p.rooms.flatMap((r) => { const poly = roomPoly(r); return poly ? [{ on: !hidden.has(r.id), poly, h: Math.max(0, ...r.walls.map((w) => w.height)) }] : [] })
  }

  room(id: string) { return !this.hidden.has(id) }

  /** Ce point est-il dans une pièce visible, ou plus près d'elle que d'une pièce masquée ? */
  at(x: number, z: number, tol = ON_FACE, y = 0) {
    let on = Infinity, all = Infinity
    // dans une cloison plus haute que la pièce visible, on s'arrête à son plafond
    for (const o of this.outlines) {
      const d = pointInPoly({ x, z }, o.poly) ? 0 : distToOutline({ x, z }, o.poly)
      all = Math.min(all, d)
      if (o.on && y <= o.h + 0.05) on = Math.min(on, d)
    }
    return all === Infinity || on <= all + tol
  }

  /** Parties visibles d'un tuyau ou d'une gaine, en fractions de sa longueur. */
  clip(a: { x: number; y?: number; z: number }, b: { x: number; y?: number; z: number }): [number, number][] {
    const ya = a.y ?? 0, yb = b.y ?? 0
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, yb - ya, b.z - a.z) / 0.05)), out: [number, number][] = []
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n
      if (!this.at(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, IN_WALL, ya + (yb - ya) * t)) continue
      const last = out[out.length - 1]
      if (last && last[1] === i / n) last[1] = (i + 1) / n; else out.push([i / n, (i + 1) / n])
    }
    return out
  }
  inWall(x: number, z: number, y = 0) { return this.at(x, z, IN_WALL, y) }

  piece(pc: WallPiece) { return [pc.roomIdx, pc.other].some((i) => i != null && this.room(this.p.rooms[i].id)) }

  /** Hauteur à dessiner : à côté d'une pièce haute masquée, la cloison s'arrête au plafond de la pièce visible. */
  top(pc: WallPiece) {
    if (!pc.hs || pc.other == null) return pc.h
    const on = [pc.roomIdx, pc.other].map((i) => this.room(this.p.rooms[i].id))
    return on[0] === on[1] ? pc.h : pc.hs[on[0] ? 0 : 1]
  }

  private seen() {
    if (this.pieces) return this.pieces
    const s = { keys: new Set<string>(), ops: new Set<string>(), niches: new Set<string>() }
    for (const pc of wallPieces(this.p)) if (this.piece(pc)) {
      s.keys.add(pieceKey(pc))
      for (const g of pc.segs) { if (g.op) s.ops.add(g.op.id); if (g.dup) s.ops.add(g.dup) }
      for (const c of nichesOnPiece(this.p, pc)) s.niches.add(c.id)
    }
    return (this.pieces = s)
  }
  key(k: string) { return this.seen().keys.has(k) }
  op(id: string) { return this.seen().ops.has(id) }
  /** Pièce visible à laquelle ce mur appartient. */
  own(wallId: string) { const r = this.p.rooms.find((x) => x.walls.some((w) => w.id === wallId)); return !r || this.room(r.id) }
  wall(id: string) { return this.own(id) || piecesOfWall(this.p, id).some((pc) => this.piece(pc)) }

  /** N'importe quel élément du projet, par son identifiant. */
  shows(id: string): boolean {
    const p = this.p
    if (p.rooms.some((r) => r.id === id)) return this.room(id)
    if (p.rooms.some((r) => r.walls.some((w) => w.id === id))) return this.wall(id)
    if (p.rooms.some((r) => [...r.doors, ...r.windows, ...r.openings].some((o) => o.id === id))) return this.op(id)
    if (p.niches?.some((n) => n.id === id)) return this.seen().niches.has(id)
    const q = [...(p.furniture ?? []), ...(p.equipments ?? []), ...(p.photos ?? [])].find((x) => x.id === id)
    if (q) return this.at(q.x, q.z)
    const n = p.networks?.find((x) => x.id === id)
    return !n || n.points.some((a, i) => (i ? this.clip(n.points[i - 1], a).length > 0 : this.inWall(a.x, a.z)))
  }
}
