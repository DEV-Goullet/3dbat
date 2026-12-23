// Pièces ajoutées ou refaites sur l'iPhone, reçues dans un projet déjà retouché dans la WebApp :
// elles rejoignent le plan sans toucher au reste.
import type { Project, Room, Surface } from './types'
import { center, endpoints, type P2 } from './geometry'
import { pointInPoly, roomPoly } from './arch'
import { moveRoom } from './rooms'

/** Mouvement qui amène des murs sur les mêmes murs dans une autre version du plan. */
interface Shift { deg: number; about: P2; by: P2; hits: number; of: number }

const NEAR = 0.06
const angle = (w: Surface) => { const [a, b] = endpoints(w); return Math.atan2(b.z - a.z, b.x - a.x) }

function shiftBetween(from: Surface[], to: Surface[]): Shift | null {
  const target = new Map(to.map((w) => [w.id, w])), pairs = from.flatMap((w) => { const t = target.get(w.id); return t ? [[w, t] as const] : [] })
  let best: Shift | null = null
  const attempt = (deg: number, about: P2, by: P2) => {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
    const hits = pairs.filter(([w, t]) => {
      const p = center(w), q = center(t), x = p.x - about.x, z = p.z - about.z
      return Math.hypot(about.x + x * c - z * s + by.x - q.x, about.z + x * s + z * c + by.z - q.z) < NEAR
    }).length
    if (!best || hits > best.hits) best = { deg, about, by, hits, of: pairs.length }
  }
  if (pairs.length) attempt(0, { x: 0, z: 0 }, { x: 0, z: 0 })
  for (const [w, t] of pairs) {
    const p = center(w), q = center(t)
    attempt(((angle(t) - angle(w)) * 180) / Math.PI, { x: p.x, z: p.z }, { x: q.x - p.x, z: q.z - p.z })
  }
  return best
}

const stamps = (p: Project) => Object.fromEntries(p.rooms.map((r) => [r.id, r.scannedAt ?? '']))

/** Note les pièces reçues : une pièce supprimée ensuite dans la WebApp ne reviendra pas au prochain envoi. */
export function markReceived(p: Project, from: Project = p) {
  p.receivedRooms = { ...p.receivedRooms, ...stamps(from) }
}

/** Pièces plus récentes que ce qui a déjà été reçu. Un envoi en retard ne ramène pas une ancienne position. */
const unseen = (seen: Record<string, string>, inc: Project) => inc.rooms.filter((r) => r.scannedAt && !(Date.parse(seen[r.id] ?? '') >= Date.parse(r.scannedAt)))

/** Deux copies du même projet (cet appareil, le compte) : `keep` reprend les pièces reçues seulement par `other`. */
export function recoverRooms(keep: Project, other: Project): boolean {
  if (!unseen(keep.receivedRooms ?? stamps(keep), other).length) return false
  mergeRooms(keep, structuredClone(other))
  return true
}

/** Reporte dans `old` les pièces nouvelles, refaites ou déplacées de `inc`. Renvoie leurs noms. */
export function mergeRooms(old: Project, inc: Project): { added: string[]; redone: string[] } {
  const seen = old.receivedRooms ?? stamps(old), added: string[] = [], redone: string[] = []
  // Seules les pièces datées par l'app (scan repris) peuvent être nouvelles : les autres ont pu être découpées ou supprimées ici.
  const fresh = unseen(seen, inc)
  const same = (p: Project) => p.rooms.filter((r) => !fresh.some((f) => f.id === r.id)).flatMap((r) => r.walls)
  // Le plan a pu être déplacé ou tourné ici : les pièces reçues suivent.
  const m = shiftBetween(same(inc), same(old))
  if (m && (m.deg || m.by.x || m.by.z)) for (const r of fresh) moveRoom(inc, r.id, m.by, m.deg, m.about)
  for (const r of fresh) {
    const i = old.rooms.findIndex((x) => x.id === r.id)
    if (i < 0) {
      old.rooms.push(r)
      added.push(r.name)
      const ids = new Set(r.objects.map((o) => o.id)), have = new Set((old.furniture ?? []).map((f) => f.id))
      old.furniture = [...(old.furniture ?? []), ...(inc.furniture ?? []).filter((f) => ids.has(f.id) && !have.has(f.id))]
      const poly = roomPoly(r)
      if (poly) old.zones = [...(old.zones ?? []), ...(inc.zones ?? []).filter((z) => pointInPoly({ x: z.center[0], z: z.center[2] }, poly))]
      continue
    }
    redone.push(old.rooms[i].name)
    const mine = old.rooms[i], s = shiftBetween(mine.walls, r.walls)
    const level = r.walls.length && mine.walls.length ? Math.abs(floorOf(r) - floorOf(mine)) < 0.02 : true
    if (s && level && s.hits === s.of && s.of === r.walls.length && mine.walls.length === r.walls.length) {
      // Même pièce, seulement déplacée sur l'iPhone : son contenu la suit
      moveRoom(old, r.id, s.by, s.deg, s.about)
      mine.scannedAt = r.scannedAt
    } else {
      old.rooms[i] = { ...r, name: mine.name, ...(mine.cornice ? { cornice: mine.cornice } : {}) }
      const walls = new Set(old.rooms.flatMap((x) => x.walls.map((w) => w.id))), gone = new Set(mine.walls.map((w) => w.id).filter((id) => !walls.has(id)))
      old.niches = (old.niches ?? []).filter((n) => !gone.has(n.wallId))
    }
  }
  markReceived(old, inc)
  return { added, redone }
}

const floorOf = (r: Room) => Math.min(...r.walls.map((w) => center(w).y - w.height / 2))
