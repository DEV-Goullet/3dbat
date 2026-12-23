// Murs, ouvertures et niches choisis ensemble : ils suivent le déplacement d'un groupe. Calculs purs, sans affichage.
// Un mur avance de face, comme quand on le tire seul, et ses voisins s'allongent. Une ouverture suit son mur ;
// si celui-ci reste en place, elle glisse le long de lui.
import type { Project, Surface } from './types'
import type { P2 } from './geometry'
import { segQuad, wallFrames, wallPieces, type WallFrame } from './arch'
import { editTarget, openingTwins, surfaceOf, type EditTarget } from './edit'
import { add, applyWall, backed, cross, dot, opsOn, putBase, STILL, sub, takeBase, touches, wallMode, wallTarget } from './walls'
import { copiesOf } from './build'
import { wallTwins } from './wallinfo'

export type ArchKind = 'wall' | 'op' | 'niche'
export function archKind(p: Project, id: string): ArchKind | null {
  return p.niches?.some((n) => n.id === id) ? 'niche' : p.rooms.some((r) => r.walls.some((w) => w.id === id)) ? 'wall' : surfaceOf(p, id) ? 'op' : null
}
/** L'autre face d'une cloison, ou la même ouverture vue de la pièce voisine : un seul élément à l'écran. */
export function sameElement(p: Project, id: string): string[] {
  const k = archKind(p, id)
  return k === 'wall' ? [id, ...wallTwins(p, id), ...copiesOf(p, id)] : k === 'op' ? [id, ...openingTwins(p, id)] : [id]
}
/** Contours, vus de dessus, des murs, ouvertures et niches de cette liste. */
export function archShapes(p: Project, ids: string[]): P2[][] {
  const on = new Set(ids.filter((id) => archKind(p, id) === 'wall').flatMap((id) => sameElement(p, id)))
  const out = on.size ? wallPieces(p).filter((pc) => on.has(pc.wallId)).map((pc) => segQuad(pc, pc.s0, pc.s1)) : []
  for (const id of ids) { const k = archKind(p, id), t = k && k !== 'wall' ? editTarget(p, id) : null; if (t) out.push(segQuad(t.pc, t.rect.s0, t.rect.s1)) }
  return out
}
/** Murs et ouvertures entièrement dans le cadre, une seule fois chacun. Une ouverture n'est prise qu'avec son mur. */
export function archInBand(p: Project, ok: (q: P2) => boolean): string[] {
  const out: string[] = [], seen = new Set<string>()
  const take = (id: string) => { if (seen.has(id)) return; for (const x of sameElement(p, id)) seen.add(x); out.push(id) }
  for (const pc of wallPieces(p)) {
    const f = wallFrames(p).find((x) => x.w.id === pc.wallId)
    if (!f || !ok(f.a) || !ok(f.b)) continue
    take(f.w.id)
    for (const g of pc.segs) if (g.op && !g.dup) take(g.op.id)
  }
  for (const n of p.niches ?? []) if (seen.has(n.wallId)) out.push(n.id)
  return out
}

/** Débordement d'une ouverture : hors de son mur, ou sur une voisine (m). */
const spill = (t: EditTarget) => Math.max(0, t.lim.s0 - t.rect.s0, t.rect.s1 - t.lim.s1,
  ...t.blockers.filter((b) => t.kind !== 'niche' || (b.y0 < t.rect.y1 && b.y1 > t.rect.y0)).map((b) => Math.min(b.s1, t.rect.s1) - Math.max(b.s0, t.rect.s0)))
/** Dépassement au bout de ses murs d'accueil : une ouverture ne passe pas sur le mur aligné de la pièce voisine (m). */
const beyond = (frames: WallFrame[], hosts: Set<string>, c: P2, w: number) => Math.min(...frames.filter((f) => hosts.has(f.w.id)).map((f) => { const s = dot(sub(c, f.a), f.u); return Math.max(0, w / 2 - s, s + w / 2 - f.L) }))
/** Largeur visible de chaque ouverture ; une porte vue de deux pièces compte une fois. */
function shownWidths(p: Project) {
  const out = new Map<string, { w: number; name: string }>()
  for (const pc of wallPieces(p)) for (const g of pc.segs) if (g.op && !g.dup) out.set(g.op.id, { w: (out.get(g.op.id)?.w ?? 0) + g.s1 - g.s0, name: { door: 'une porte', window: 'une fenêtre', opening: 'une baie' }[g.op.kind] })
  return out
}
/** Distance gardée entre un mur du groupe et le mur d'en face (m). */
const ROOM_MIN = 0.3
const NAME = { door: 'la porte', window: 'la fenêtre', opening: 'la baie', niche: 'la niche' }

/** full : l'élément suit tout le déplacement ; sinon il glisse dans la direction u de son mur. */
interface Slider { id: string; ids: string[]; niche: boolean; full: boolean; u: P2; at: P2; w: number; over: number; out: number; hosts: Set<string> }

export class ArchMove {
  private base: ReturnType<typeof takeBase>
  /** murs choisis, avec l'autre face des cloisons */
  private on = new Set<string>()
  /** murs qui avancent ensemble : même direction, un seul geste ; along : mur isolé, qui glisse aussi dans sa longueur */
  private packs: { ids: string[]; along: boolean }[] = []
  private slides: Slider[] = []
  /** ce qui est posé sur un mur emmené en entier le suit : équipements, meubles adossés, points de tracé */
  readonly carried: string[] = []
  readonly points: { net: string; i: number }[] = []
  /** positions remarquables : vecteur qui aligne un mur choisi sur un autre */
  readonly aligns: { n: P2; d: number; label: string }[] = []

  private widths: ReturnType<typeof shownWidths>
  /** tous les murs sont choisis : le logement avance d'un bloc, avec tout ce qu'il contient */
  readonly all: boolean = false
  private zones: { z: { center: number[] }; c: number[] }[] = []
  /** ce qu'un mur choisi ne franchit pas, dans sa pièce : mur parallèle ou ouverture restés en place. d : course permise, signée, de face */
  private facing: { n: P2; d: number; why: string }[] = []

  constructor(private p: Project, ids: string[]) {
    this.base = takeBase(p)
    this.widths = shownWidths(p)
    const frames = wallFrames(p), frame = (id: string) => frames.find((f) => f.w.id === id)
    const walls = ids.filter((id) => archKind(p, id) === 'wall' && frame(id))
    for (const id of walls) for (const x of sameElement(p, id)) this.on.add(x)
    if (walls.length && frames.every((f) => this.on.has(f.w.id))) {
      this.all = true
      this.zones = (p.zones ?? []).map((z) => ({ z, c: [...z.center] }))
      for (const x of [...(p.furniture ?? []), ...(p.equipments ?? [])]) this.carried.push(x.id)
      for (const n of p.networks ?? []) n.points.forEach((q, i) => { if (!q.eq) this.points.push({ net: n.id, i }) })
      return
    }
    // murs emmenés en entier : leurs deux bouts bougent avec eux
    const whole = new Set<string>()
    for (const id of walls) {
      const f = frame(id)!, t = wallTarget(p, id)
      if (!t) continue
      const loose = !!f.w.free && !frames.some((k) => !this.on.has(k.w.id) && [f.a, f.b].some((q) => touches(k, q))) && !t.faces[0].ends.flat().length
      const held = t.faces[0].ends.every((l) => l.some((j) => this.on.has(j.wall) && Math.abs(cross(j.u, f.u)) > 0.34))
      if (loose || held) whole.add(id)
      const pack = loose ? undefined : this.packs.find((k) => !k.along && Math.abs(cross(frame(k.ids[0])!.u, f.u)) < 0.34)
      if (pack) pack.ids.push(id); else this.packs.push({ ids: [id], along: loose })
    }
    for (const k of this.packs) { const t = this.target(k.ids); if (t) for (const a of t.aligns) this.aligns.push({ n: { ...t.f.n }, ...a }) }
    for (const f of frames) if (this.on.has(f.w.id)) for (const g of frames) {
      if (g.i !== f.i || this.on.has(g.w.id) || Math.abs(cross(g.u, f.u)) > 0.34) continue
      const s = [g.a, g.b].map((q) => dot(sub(q, f.a), f.u)), d = [g.a, g.b].map((q) => dot(sub(q, f.a), f.n)).sort((a, b) => Math.abs(a) - Math.abs(b))[0]
      if (Math.min(f.L, Math.max(...s)) - Math.max(0, Math.min(...s)) > 0.1 && Math.abs(d) > ROOM_MIN) this.facing.push({ n: f.n, d: d - Math.sign(d) * ROOM_MIN, why: 'Bloqué par le mur d’en face' })
    }
    // ce que portent les murs emmenés en entier
    const more = new Set<string>()
    for (const id of whole) {
      const f = frame(id)!, t = wallTarget(p, id)!, near = (q: P2) => { const s = dot(sub(q, f.a), f.u); return s > -0.02 && s < f.L + 0.02 && Math.abs(dot(sub(q, f.a), f.n)) < 0.12 }
      for (const { o } of opsOn(p.rooms[f.i], f)) more.add(o.id)
      for (const n of p.niches ?? []) if (n.wallId === id) more.add(n.id)
      for (const e of p.equipments ?? []) if (e.type !== 'light_ceiling' && near(e)) this.carried.push(e.id)
      for (const m of p.furniture ?? []) if (backed({ ...t, faces: [t.faces[0]] }, m)) this.carried.push(m.id)
      for (const n of p.networks ?? []) n.points.forEach((q, i) => { if (!q.eq && near(q)) this.points.push({ net: n.id, i }) })
    }
    const done = new Set<string>()
    for (const id of [...ids.filter((x) => { const k = archKind(p, x); return k === 'op' || k === 'niche' }), ...more]) {
      const t = done.has(id) ? null : editTarget(p, id)
      if (!t) continue
      const n = p.niches?.find((x) => x.id === id), f = n && frame(n.wallId), o = n ? null : surfaceOf(p, id)!
      const all = [id, ...t.twins]
      for (const x of all) done.add(x)
      const at = f ? add(f.a, f.u, n.s) : { x: o!.transform[12], z: o!.transform[14] }
      const hosts = new Set((n ? [n.wallId] : t.walls).flatMap((x) => sameElement(p, x))), w = t.rect.s1 - t.rect.s0
      this.slides.push({ id, ids: all, niche: !!n, full: n ? this.on.has(n.wallId) : t.walls.some((w) => this.on.has(w)), u: t.pc.u, at, w, over: spill(t), out: beyond(frames, hosts, at, w), hosts })
    }
    for (const f of frames) if (this.on.has(f.w.id)) for (const g of frames) {
      if (g.i !== f.i || this.on.has(g.w.id) || Math.abs(cross(g.u, f.u)) < 0.34 || ![f.a, f.b].some((q) => Math.abs(dot(sub(q, g.a), g.n)) < 0.25)) continue
      for (const { o } of opsOn(p.rooms[g.i], g)) if (!done.has(o.id)) {
        const c = dot(sub({ x: o.transform[12], z: o.transform[14] }, f.a), f.n), d = c - Math.sign(c) * (o.width / 2) * Math.abs(dot(g.u, f.n))
        if (c * d > 0) this.facing.push({ n: f.n, d, why: `Bloqué par ${this.widths.get(o.id)?.name ?? 'une ouverture'} (${Math.round(o.width * 100)} cm)` })
      }
    }
  }

  private target(ids: string[]) {
    const one = this.packs.length === 1 && ids.length === 1
    return wallTarget(this.p, ids[0], wallMode.alone, one ? undefined : { faces: ids.slice(1), near: this.on })
  }
  /** Le groupe contient des murs, pas seulement des ouvertures. */
  get walls() { return this.on.size > 0 }
  /** Remet les murs, les ouvertures et tout ce qu'ils portent comme au départ. */
  restore() { putBase(this.p, this.base); for (const { z, c } of this.zones) z.center = [...c] }

  /** Écrit le déplacement depuis l'état de départ ; rend ce qui l'empêche (le projet est alors à remettre en place). */
  apply(by: P2): string | null {
    const p = this.p
    this.restore()
    if (!by.x && !by.z) return null
    if (this.all) {
      for (const { z, c } of this.zones) z.center = [c[0] + by.x, c[1], c[2] + by.z]
      for (const r of p.rooms) {
        for (const o of [...r.walls, ...r.doors, ...r.windows, ...r.openings, ...r.objects]) { o.transform[12] += by.x; o.transform[14] += by.z }
        // le sol est écrit en coordonnées du plan : seuls ses sommets bougent
        for (const l of r.floors) if (l.polygon) l.polygon = l.polygon.map((v) => [v[0] + by.x, v[1], v[2] + by.z])
      }
      return null
    }
    for (const g of this.facing) if (dot(by, g.n) * Math.sign(g.d) > Math.abs(g.d) + 0.002) return g.why
    // les ouvertures du groupe sont mises de côté : elles ne gênent pas les murs qui bougent avec elles
    const mine = new Map<string, Surface>(), hold = new Set(this.slides.flatMap((s) => s.ids)), LISTS = ['doors', 'windows', 'openings'] as const
    const order = p.rooms.map((r) => LISTS.map((k) => r[k].map((o) => { if (hold.has(o.id)) mine.set(o.id, o); return o.id })))
    const niches = p.niches
    if (hold.size) {
      for (const r of p.rooms) for (const k of LISTS) r[k] = r[k].filter((o) => !hold.has(o.id))
      if (niches) p.niches = niches.filter((n) => !hold.has(n.id))
    }
    for (const k of this.packs) {
      const t = this.target(k.ids)
      if (!t) return 'Bloqué'
      const s = k.along ? dot(by, t.f.u) : 0, why = applyWall(p, t, { ...STILL, d: dot(by, t.f.n), e0: -s, e1: s })
      if (why) return why
    }
    if (!hold.size) return this.pinched()
    p.rooms.forEach((r, i) => LISTS.forEach((k, j) => {
      const now = new Map(r[k].map((o) => [o.id, o]))
      r[k] = order[i][j].flatMap((id) => mine.get(id) ?? now.get(id) ?? [])
    }))
    if (niches) { const now = new Map(p.niches!.map((n) => [n.id, n])); p.niches = niches.map((n) => now.get(n.id) ?? { ...n }) }
    const frames = wallFrames(p)
    for (const s of this.slides) {
      const m = s.full ? by : { x: s.u.x * dot(by, s.u), z: s.u.z * dot(by, s.u) }
      if (!s.niche) { for (const id of s.ids) { const o = surfaceOf(p, id); if (o) { o.transform[12] += m.x; o.transform[14] += m.z } } continue }
      const n = p.niches!.find((x) => x.id === s.id)!, f = frames.find((x) => x.w.id === n.wallId)
      if (f) n.s = dot(sub({ x: s.at.x + m.x, z: s.at.z + m.z }, f.a), f.u)
    }
    for (const s of this.slides) {
      const t = editTarget(p, s.id), m = s.full ? by : { x: s.u.x * dot(by, s.u), z: s.u.z * dot(by, s.u) }
      if (!t || beyond(frames, s.hosts, { x: s.at.x + m.x, z: s.at.z + m.z }, s.w) > s.out + 0.002 || Math.abs(t.rect.s1 - t.rect.s0 - s.w) > 0.002 || spill(t) > s.over + 0.002) return `Bloqué : ${t ? NAME[t.kind] : 'une ouverture'} n’a plus de place sur son mur`
    }
    return this.pinched()
  }

  /** Une ouverture restée en place que le mouvement rétrécit ou fait disparaître. */
  private pinched(): string | null {
    if (!this.on.size) return null
    const now = shownWidths(this.p)
    for (const [id, was] of this.widths) if ((now.get(id)?.w ?? 0) < was.w - 0.01) return `Bloqué par ${was.name} (${Math.round(was.w * 100)} cm)`
    return null
  }
}

/** Points extrêmes des murs, ouvertures et niches choisis, pour cadrer le groupe. */
export const archPoints = (p: Project, ids: string[]) => archShapes(p, ids).flat()
