// Mobilier : catalogue, symboles de plan (SVG) et volumes 3D.
// Repère local : largeur sur x, profondeur sur z, dos du meuble en z = -d/2.
import * as THREE from 'three'
import type { Project, Furniture } from './types'
import { SEL_COLOR, wallFrames, floorLevel } from './arch'
import type { P2 } from './geometry'
import { objectMeta, objectModel, isScanType, scanId } from './objects'

export interface FurnDef { type: string; label: string; icon: string; group: string; w: number; d: number; h: number; y?: number; solid?: boolean }

export const FURNITURE: FurnDef[] = [
  { type: 'sofa', label: 'Canapé 3 places', icon: '🛋️', group: 'Séjour', w: 2.1, d: 0.92, h: 0.85 },
  { type: 'armchair', label: 'Fauteuil', icon: '💺', group: 'Séjour', w: 0.85, d: 0.85, h: 0.85 },
  { type: 'coffee_table', label: 'Table basse', icon: '🟫', group: 'Séjour', w: 1.1, d: 0.6, h: 0.4 },
  { type: 'tv_unit', label: 'Meuble TV', icon: '📺', group: 'Séjour', w: 1.6, d: 0.45, h: 0.5 },
  { type: 'dining_table', label: 'Table à manger', icon: '🍽️', group: 'Séjour', w: 1.6, d: 0.9, h: 0.75 },
  { type: 'round_table', label: 'Table ronde', icon: '', group: 'Séjour', w: 1.2, d: 1.2, h: 0.75 },
  { type: 'oval_table', label: 'Table ovale', icon: '', group: 'Séjour', w: 1.8, d: 1.05, h: 0.75 },
  { type: 'round_coffee', label: 'Table basse ronde', icon: '', group: 'Séjour', w: 0.8, d: 0.8, h: 0.4 },
  { type: 'chair', label: 'Chaise', icon: '🪑', group: 'Séjour', w: 0.45, d: 0.5, h: 0.9 },
  { type: 'bookshelf', label: 'Bibliothèque', icon: '📚', group: 'Séjour', w: 0.9, d: 0.35, h: 1.9 },
  { type: 'rug', label: 'Tapis', icon: '🧶', group: 'Séjour', w: 2.0, d: 1.4, h: 0.01, solid: false },
  { type: 'plant', label: 'Plante', icon: '🪴', group: 'Séjour', w: 0.45, d: 0.45, h: 1.1 },
  { type: 'bed_double', label: 'Lit double 160', icon: '🛏️', group: 'Chambre', w: 1.6, d: 2.1, h: 0.55 },
  { type: 'bed_single', label: 'Lit simple 90', icon: '🛏️', group: 'Chambre', w: 0.95, d: 2.05, h: 0.55 },
  { type: 'nightstand', label: 'Chevet', icon: '🟧', group: 'Chambre', w: 0.45, d: 0.4, h: 0.5 },
  { type: 'wardrobe', label: 'Armoire', icon: '🚪', group: 'Chambre', w: 1.2, d: 0.6, h: 2.0 },
  { type: 'desk', label: 'Bureau', icon: '🖥️', group: 'Chambre', w: 1.2, d: 0.6, h: 0.75 },
  { type: 'counter', label: 'Meubles bas + plan', icon: '🧱', group: 'Cuisine', w: 2.4, d: 0.62, h: 0.9 },
  { type: 'cooktop_unit', label: 'Plaque sur meuble', icon: '🍳', group: 'Cuisine', w: 0.6, d: 0.62, h: 0.9 },
  { type: 'kitchen_sink', label: 'Évier sur meuble', icon: '🚰', group: 'Cuisine', w: 1.2, d: 0.62, h: 0.9 },
  { type: 'wall_cabinet', label: 'Meuble haut', icon: '🗄️', group: 'Cuisine', w: 1.2, d: 0.35, h: 0.7, y: 1.45, solid: false },
  { type: 'oven_column', label: 'Colonne de fours', icon: '', group: 'Cuisine', w: 0.6, d: 0.6, h: 2.1 },
  { type: 'fridge', label: 'Réfrigérateur', icon: '🧊', group: 'Cuisine', w: 0.6, d: 0.65, h: 1.85 },
  { type: 'island', label: 'Îlot', icon: '🏝️', group: 'Cuisine', w: 1.8, d: 0.9, h: 0.92 },
  { type: 'bathtub', label: 'Baignoire', icon: '🛁', group: 'Salle de bain', w: 1.7, d: 0.75, h: 0.55 },
  { type: 'shower', label: 'Douche', icon: '🚿', group: 'Salle de bain', w: 0.9, d: 0.9, h: 2.0 },
  { type: 'wc', label: 'WC', icon: '🚽', group: 'Salle de bain', w: 0.38, d: 0.65, h: 0.8 },
  { type: 'washbasin', label: 'Meuble vasque', icon: '🪥', group: 'Salle de bain', w: 0.8, d: 0.47, h: 0.85 },
  { type: 'washer', label: 'Lave-linge', icon: '🫧', group: 'Salle de bain', w: 0.6, d: 0.6, h: 0.85 },
  { type: 'stairs', label: 'Escalier droit', icon: '🪜', group: 'Divers', w: 0.9, d: 3.2, h: 2.6 },
  { type: 'mezzanine', label: 'Mezzanine', icon: '🪵', group: 'Divers', w: 3.5, d: 2.5, h: 1.2, y: 2.6, solid: false },
  { type: 'box', label: 'Bloc libre', icon: '📦', group: 'Divers', w: 1.0, d: 0.6, h: 0.9 },
]

export const furnDef = (type: string): FurnDef => {
  if (isScanType(type)) {
    const o = objectMeta.get(scanId(type))
    return { type, label: o?.name ?? 'Objet scanné', icon: '', group: 'Objets scannés', w: o?.w ?? 0.8, d: o?.d ?? 0.8, h: o?.h ?? 0.8 }
  }
  return FURNITURE.find((f) => f.type === type) ?? FURNITURE[FURNITURE.length - 1]
}

/** Meuble rond : largeur et profondeur sont son diamètre. */
export const isRound = (type: string) => type === 'round_table' || type === 'round_coffee'
/** Plateau rond ou ovale. */
export const isOval = (type: string) => isRound(type) || type === 'oval_table'

/** Places autour d'un plateau rond ou ovale, à écart régulier. a : angle vers l'extérieur, en radians. */
export function seatsAround(W: number, D: number): { x: number; z: number; a: number }[] {
  const N = 360, at = (i: number) => { const t = (2 * Math.PI * i) / N + Math.PI / 2; return { x: (Math.cos(t) * W) / 2, z: (Math.sin(t) * D) / 2, a: Math.atan2(Math.sin(t) / D, Math.cos(t) / W) } }
  const pts = Array.from({ length: N + 1 }, (_, i) => at(i)), run = [0]
  for (let i = 1; i <= N; i++) run.push(run[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z))
  const n = Math.max(2, Math.min(16, Math.floor(run[N] / 0.72)))
  return Array.from({ length: n }, (_, k) => pts[run.findIndex((l) => l >= (run[N] * k) / n - 1e-9)])
}

/** Choix du type, groupés par pièce. */
export function furnOptions(sel: string) {
  const groups = [...new Set(FURNITURE.map((f) => f.group))]
  return groups.map((g) => `<optgroup label="${g}">${FURNITURE.filter((f) => f.group === g).map((f) => `<option value="${f.type}"${f.type === sel ? ' selected' : ''}>${f.label}</option>`).join('')}</optgroup>`).join('')
}

export function newFurniture(type: string, x: number, z: number): Furniture {
  const d = furnDef(type)
  return { id: crypto.randomUUID(), type, x, z, w: d.w, d: d.d, h: d.h, rot: 0, y: d.y, ...(isScanType(type) ? { label: d.label } : {}) }
}

/** Dessous à hauteur de meuble haut (plus haut, on est sur une mezzanine). */
const hangs = (y?: number) => !!y && y > 1 && y < 2.2

/** Convertit les objets reconnus par le scan en mobilier modifiable (une seule fois). */
export function ensureFurniture(p: Project) {
  if (p.furniture) {
    // anciens scans : un rangement suspendu était pris pour un meuble bas, avec plan de travail et socle
    const seen = new Set(p.rooms.flatMap((r) => r.objects.filter((o) => o.category === 'storage').map((o) => o.id)))
    for (const f of p.furniture) if (f.type === 'counter' && seen.has(f.id) && hangs(f.y)) f.type = 'wall_cabinet'
    return
  }
  const map: Record<string, string> = {
    refrigerator: 'fridge', stove: 'cooktop_unit', oven: 'cooktop_unit', bed: 'bed_double',
    sink: 'kitchen_sink', washerDryer: 'washer', toilet: 'wc', bathtub: 'bathtub', dishwasher: 'counter',
    table: 'dining_table', sofa: 'sofa', chair: 'chair', fireplace: 'box', television: 'tv_unit', stairs: 'stairs',
  }
  const fy = floorLevel(p)
  p.furniture = p.rooms.flatMap((r) => r.objects.map((o) => {
    const t = o.transform
    // rangements bas (meubles de cuisine) ou hauts (armoires)
    const rot = (Math.atan2(t[2], t[0]) * 180) / Math.PI
    const bottom = t[13] - o.height / 2 - fy
    if (o.category === 'storage') map.storage = o.height >= 1.3 ? 'wardrobe' : hangs(bottom) ? 'wall_cabinet' : 'counter'
    return { id: o.id, type: map[o.category] ?? 'box', x: t[12], z: t[14], w: o.width, d: o.depth, h: o.height, rot, y: bottom > 0.3 ? bottom : undefined, label: undefined }
  }))
}

export function furnCorners(f: Furniture): P2[] {
  const r = (f.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
    const lx = (i * f.w) / 2, lz = (j * f.d) / 2
    return { x: f.x + lx * c - lz * s, z: f.z + lx * s + lz * c }
  })
}

/** Plaque le dos du meuble contre le mur le plus proche. À distance voisine, le mur auquel il tourne déjà le dos l'emporte. */
export function snapFurniture(p: Project, f: Furniture, maxGap = 0.35) {
  let best: { d: number; nx: number; nz: number; qx: number; qz: number } | null = null
  const r = (f.rot * Math.PI) / 180, face = { x: -Math.sin(r), z: Math.cos(r) }
  for (const fr of wallFrames(p)) {
    const s = (f.x - fr.a.x) * fr.u.x + (f.z - fr.a.z) * fr.u.z
    if (s < 0 || s > fr.L) continue
    const dn = -((f.x - fr.a.x) * fr.n.x + (f.z - fr.a.z) * fr.n.z) // distance côté intérieur
    const kept = -(face.x * fr.n.x + face.z * fr.n.z) > 0.99
    // à cheval sur une cloison, le centre peut être un peu au-delà de sa propre face
    if (dn < (kept ? -0.12 : 0)) continue
    const gap = Math.abs(dn - Math.min(f.d, f.w) / 2), cost = gap + (kept ? 0 : 0.08)
    if (gap < maxGap && (!best || cost < best.d)) {
      best = { d: cost, nx: -fr.n.x, nz: -fr.n.z, qx: fr.a.x + fr.u.x * s, qz: fr.a.z + fr.u.z * s }
    }
  }
  if (!best) return false
  // dos (local -z) tourné vers le mur : sin θ = -nx, cos θ = nz (n vers l'intérieur)
  // angle exact du mur, au centième de degré : un scan n'est jamais d'équerre
  f.rot = Math.round((Math.atan2(-best.nx, best.nz) * 18000) / Math.PI) / 100
  const th = (f.rot * Math.PI) / 180
  const back = { x: Math.sin(th), z: -Math.cos(th) }
  f.x = best.qx - back.x * (f.d / 2 + 0.005)
  f.z = best.qz - back.z * (f.d / 2 + 0.005)
  return true
}

// ---------------- Symboles de plan ----------------

const n2 = (v: number) => +v.toFixed(3)

export function furniturePlanSvg(f: Furniture, o: { sel?: boolean; ids?: boolean; print?: boolean }) {
  const W = f.w, D = f.d, x0 = -W / 2, z0 = -D / 2
  const st = o.print ? '#333' : '#475569'
  const sw = Math.max(0.012, Math.min(W, D) * 0.02)
  const fill = o.print ? '#fff' : '#f8fafc'
  const R = (x: number, y: number, w: number, h: number, extra = '', rx = 0) =>
    `<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${n2(rx)}" ${extra}/>`
  const L = (x1: number, y1: number, x2: number, y2: number, extra = '') => `<line x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}" ${extra}/>`
  const C = (cx: number, cy: number, r: number, extra = '') => `<circle cx="${n2(cx)}" cy="${n2(cy)}" r="${n2(r)}" ${extra}/>`
  const E = (cx: number, cy: number, rx: number, ry: number, extra = '') => `<ellipse cx="${n2(cx)}" cy="${n2(cy)}" rx="${n2(rx)}" ry="${n2(ry)}" ${extra}/>`
  let s = ''
  const tint = (c: string) => (o.print ? '#fff' : c)
  if (isScanType(f.type)) {
    const meta = objectMeta.get(scanId(f.type))
    const ol = meta?.outline
    if (meta && !ol) void objectModel(meta.id, 1, 1, 1)
    const pts = ol && ol.length >= 3 ? ol.map(([x, z]) => `${n2(x * W)},${n2(z * D)}`).join(' ') : null
    s += pts ? `<polygon points="${pts}" fill="${tint('#fde7c8')}" stroke="${o.print ? '#333' : '#b45309'}"/>` : R(x0, z0, W, D, `fill="${tint('#fde7c8')}" stroke="${o.print ? '#333' : '#b45309'}"`, Math.min(W, D) * 0.15)
    // petit cube : objet scanné en 3D
    const k = Math.min(W, D, 0.5) * 0.28
    if (!o.print) s += `<g stroke="#b45309" stroke-width="${n2(k * 0.09)}" fill="none" stroke-linejoin="round"><path d="M0 ${n2(-k)} L${n2(k * 0.87)} ${n2(-k / 2)} L${n2(k * 0.87)} ${n2(k / 2)} L0 ${n2(k)} L${n2(-k * 0.87)} ${n2(k / 2)} L${n2(-k * 0.87)} ${n2(-k / 2)} Z M0 0 L0 ${n2(k)} M0 0 L${n2(k * 0.87)} ${n2(-k / 2)} M0 0 L${n2(-k * 0.87)} ${n2(-k / 2)}"/></g>`
  } else switch (f.type) {
    case 'sofa': case 'armchair': {
      const arm = Math.min(0.2, W * 0.12), back = Math.min(0.22, D * 0.25)
      s += R(x0, z0, W, D, `fill="${tint('#dbeafe')}"`, 0.06)
      s += R(x0, z0, W, back, `fill="${tint('#bfdbfe')}"`, 0.04)
      s += R(x0, z0, arm, D, `fill="${tint('#bfdbfe')}"`, 0.04) + R(-x0 - arm, z0, arm, D, `fill="${tint('#bfdbfe')}"`, 0.04)
      const n = f.type === 'sofa' ? Math.max(2, Math.round((W - 2 * arm) / 0.65)) : 1
      for (let i = 1; i < n; i++) { const x = x0 + arm + ((W - 2 * arm) * i) / n; s += L(x, z0 + back, x, -z0) }
      break
    }
    case 'bed_double': case 'bed_single': {
      s += R(x0, z0, W, D, `fill="${tint('#fff')}"`, 0.04)
      s += R(x0, z0 - 0.0, W, 0.06, `fill="${tint('#d6a77a')}"`)
      const np = f.type === 'bed_double' ? 2 : 1, pw = (W - 0.1 * (np + 1)) / np
      for (let i = 0; i < np; i++) s += R(x0 + 0.1 + i * (pw + 0.1), z0 + 0.12, pw, 0.35, `fill="${tint('#f1f5f9')}"`, 0.08)
      s += R(x0, z0 + D * 0.32, W, D * 0.68, `fill="${tint('#a7f3d0')}"`, 0.03)
      s += L(x0, z0 + D * 0.42, -x0, z0 + D * 0.42)
      break
    }
    case 'dining_table': {
      const nc = Math.max(1, Math.floor(W / 0.6))
      for (let i = 0; i < nc; i++) {
        const cx = x0 + (W * (i + 0.5)) / nc
        s += R(cx - 0.21, z0 - 0.32, 0.42, 0.4, `fill="${tint('#fef3c7')}"`, 0.05) + R(cx - 0.21, -z0 - 0.08, 0.42, 0.4, `fill="${tint('#fef3c7')}"`, 0.05)
      }
      s += R(x0, z0, W, D, `fill="${tint('#fde68a')}"`, 0.03)
      break
    }
    case 'round_table': case 'oval_table':
      for (const c of seatsAround(W, D)) s += `<g transform="translate(${n2(c.x)} ${n2(c.z)}) rotate(${n2((c.a * 180) / Math.PI)})">${R(-0.08, -0.21, 0.4, 0.42, `fill="${tint('#fef3c7')}"`, 0.05)}</g>`
      s += E(0, 0, W / 2, D / 2, `fill="${tint('#fde68a')}"`)
      break
    case 'round_coffee': s += E(0, 0, W / 2, D / 2, `fill="${tint('#fde68a')}"`); break
    case 'coffee_table': s += R(x0, z0, W, D, `fill="${tint('#fde68a')}"`, Math.min(W, D) * 0.2); break
    case 'chair': s += R(x0, z0, W, D, `fill="${tint('#fef3c7')}"`, 0.05) + R(x0, z0, W, 0.08, `fill="${tint('#fcd34d')}"`); break
    case 'tv_unit': s += R(x0, z0, W, D, `fill="${tint('#e7e5e4')}"`) + R(x0 + W * 0.15, z0 + 0.04, W * 0.7, 0.06, `fill="${o.print ? '#999' : '#334155'}"`); break
    case 'bookshelf': {
      s += R(x0, z0, W, D, `fill="${tint('#fde68a')}"`)
      for (let i = 1; i < 4; i++) s += L(x0 + (W * i) / 4, z0, x0 + (W * i) / 4, -z0)
      break
    }
    case 'wardrobe': s += R(x0, z0, W, D, `fill="${tint('#fef3c7')}"`) + L(x0, z0, -x0, -z0) + L(-x0, z0, x0, -z0) + L(x0, -z0 - 0.04, -x0, -z0 - 0.04); break
    case 'nightstand': s += R(x0, z0, W, D, `fill="${tint('#fed7aa')}"`) + C(0, 0, Math.min(W, D) * 0.25, `fill="${tint('#fff7ed')}"`); break
    case 'desk': s += R(-0.22, -z0 - 0.05, 0.44, 0.42, `fill="${tint('#fef3c7')}"`, 0.08) + R(x0, z0, W, D, `fill="${tint('#fde68a')}"`); break
    case 'counter': case 'island': s += R(x0, z0, W, D, `fill="${tint('#f5f5f4')}"`) + L(x0, -z0 - 0.05, -x0, -z0 - 0.05, 'stroke-dasharray="0.05 0.04"'); break
    case 'cooktop_unit': {
      s += R(x0, z0, W, D, `fill="${tint('#f5f5f4')}"`)
      const r = Math.min(W, D) * 0.14
      for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s += C(i * W * 0.22, j * D * 0.2, r, 'fill="none"')
      break
    }
    case 'kitchen_sink': s += R(x0, z0, W, D, `fill="${tint('#f5f5f4')}"`) + R(x0 + W * 0.1, z0 + 0.1, W * 0.45, D - 0.2, `fill="${tint('#e0f2fe')}"`, 0.04) + C(x0 + W * 0.32, z0 + 0.06, 0.025); break
    case 'wall_cabinet': s += R(x0, z0, W, D, 'fill="none" stroke-dasharray="0.08 0.05"') + L(x0, z0, -x0, -z0, 'stroke-dasharray="0.08 0.05"'); break
    case 'oven_column': {
      const m = Math.min(W, D) * 0.14
      s += R(x0, z0, W, D, `fill="${tint('#f5f5f4')}"`) + L(x0, -z0 - 0.05, -x0, -z0 - 0.05) + R(x0 + m, z0 + m, W - 2 * m, D - 2 * m - 0.05, `fill="${tint('#e2e8f0')}"`, 0.02)
      s += `<text x="0" y="-0.025" font-size="${n2(Math.min(W, D) * 0.35)}" text-anchor="middle" dominant-baseline="central" fill="${st}" stroke="none" transform="rotate(${n2(-f.rot)} 0 -0.025)">F</text>`
      break
    }
    case 'fridge': s += R(x0, z0, W, D, `fill="${tint('#f1f5f9')}"`) + L(x0, -z0 - 0.06, -x0, -z0 - 0.06) + `<text x="0" y="0" font-size="${n2(Math.min(W, D) * 0.35)}" text-anchor="middle" dominant-baseline="central" fill="${st}" stroke="none" transform="rotate(${n2(-f.rot)})">R</text>`; break
    case 'bathtub': s += R(x0, z0, W, D, `fill="${tint('#fff')}"`, 0.06) + R(x0 + 0.07, z0 + 0.07, W - 0.14, D - 0.14, `fill="${tint('#e0f2fe')}"`, Math.min(W, D) * 0.3) + C(x0 + 0.22, 0, 0.03); break
    case 'shower': s += R(x0, z0, W, D, `fill="${tint('#e0f2fe')}"`) + L(x0, z0, -x0, -z0) + L(-x0, z0, x0, -z0) + C(0, 0, 0.04, `fill="${tint('#fff')}"`); break
    case 'wc': s += R(x0, z0, W, 0.2, `fill="${tint('#fff')}"`, 0.03) + E(0, z0 + 0.2 + (D - 0.2) / 2, W / 2, (D - 0.2) / 2, `fill="${tint('#fff')}"`) + E(0, z0 + 0.2 + (D - 0.2) / 2, W * 0.3, (D - 0.2) * 0.33, 'fill="none"'); break
    case 'washbasin': s += R(x0, z0, W, D, `fill="${tint('#fff')}"`, 0.03) + E(0, 0.02, W * 0.3, D * 0.3, `fill="${tint('#e0f2fe')}"`) + C(0, z0 + 0.06, 0.02); break
    case 'washer': s += R(x0, z0, W, D, `fill="${tint('#fff')}"`, 0.03) + C(0, 0.03, Math.min(W, D) * 0.33, 'fill="none"'); break
    case 'rug': s += R(x0, z0, W, D, `fill="${tint('#ffe4e6')}"`, 0.05) + R(x0 + 0.08, z0 + 0.08, W - 0.16, D - 0.16, 'fill="none" stroke-dasharray="0.06 0.04"', 0.04); break
    case 'plant': {
      s += C(0, 0, Math.min(W, D) / 2, `fill="${tint('#d1fae5')}"`)
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2, r = Math.min(W, D) * 0.28
        s += E(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6, r * 0.55, r * 0.25, `fill="${tint('#6ee7b7')}" transform="rotate(${n2((a * 180) / Math.PI)} ${n2(Math.cos(a) * r * 0.6)} ${n2(Math.sin(a) * r * 0.6)})"`)
      }
      break
    }
    case 'stairs': {
      s += R(x0, z0, W, D, `fill="${tint('#fff')}"`)
      const n = Math.max(3, Math.round(D / 0.26))
      for (let i = 1; i < n; i++) s += L(x0, z0 + (D * i) / n, -x0, z0 + (D * i) / n)
      s += L(0, -z0 - 0.1, 0, z0 + 0.15) + `<path d="M ${n2(-0.08)} ${n2(z0 + 0.3)} L 0 ${n2(z0 + 0.15)} L ${n2(0.08)} ${n2(z0 + 0.3)}" fill="none"/>`
      break
    }
    case 'mezzanine': {
      const da = 'stroke-dasharray="0.15 0.08"'
      s += R(x0, z0, W, D, `fill="${o.print ? 'none' : '#fde68a'}" fill-opacity="0.25" ${da}`) + L(x0, z0, -x0, -z0, da) + L(-x0, z0, x0, -z0, da)
      s += L(x0, -z0 - 0.05, -x0, -z0 - 0.05, `stroke-width="${n2(sw * 2.5)}"`)
      const fz = Math.min(0.3, W * 0.08)
      s += `<text x="0" y="${n2(z0 + D * 0.3)}" font-size="${n2(fz)}" text-anchor="middle" dominant-baseline="central" fill="${st}" stroke="none" font-weight="700" transform="rotate(${n2(Math.abs(((f.rot % 360) + 360) % 360 - 180) < 90 ? 180 : 0)} 0 ${n2(z0 + D * 0.3)})">Mezzanine +${(f.y ?? 2.6).toFixed(2).replace('.', ',')}</text>`
      break
    }
    default: s += R(x0, z0, W, D, `fill="${tint('#f1f5f9')}"`) + L(x0, z0, -x0, -z0) + L(-x0, z0, x0, -z0)
  }
  const selStyle = o.sel && isOval(f.type) ? E(0, 0, W / 2 + 0.04, D / 2 + 0.04, `fill="none" stroke="${SEL_COLOR}" stroke-width="${n2(sw * 4)}"`) + E(0, 0, W / 2, D / 2, `fill="${SEL_COLOR}" fill-opacity="0.28" stroke="none"`) : o.sel ? `<rect x="${n2(x0 - 0.04)}" y="${n2(z0 - 0.04)}" width="${n2(W + 0.08)}" height="${n2(D + 0.08)}" fill="none" stroke="${SEL_COLOR}" stroke-width="${n2(sw * 4)}" rx="0.04"/><rect x="${n2(x0)}" y="${n2(z0)}" width="${n2(W)}" height="${n2(D)}" fill="${SEL_COLOR}" fill-opacity="0.28" stroke="none"/>` : ''
  return `<g ${o.ids ? `data-id="${f.id}" class="furn"` : ''} transform="translate(${n2(f.x)} ${n2(f.z)}) rotate(${n2(f.rot)})" stroke="${st}" stroke-width="${n2(sw)}" fill="${fill}">${s}${selStyle}</g>`
}

// ---------------- Volumes 3D ----------------

const matCache = new Map<string, THREE.MeshStandardMaterial>()
function mat(color: string, opts: { opacity?: number; rough?: number } = {}) {
  const k = `${color}|${opts.opacity ?? 1}|${opts.rough ?? 0.8}`
  let m = matCache.get(k)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.8, transparent: (opts.opacity ?? 1) < 1, opacity: opts.opacity ?? 1 })
    matCache.set(k, m)
  }
  return m
}

export function furnitureObject(f: Furniture): THREE.Group {
  const g = new THREE.Group()
  const W = f.w, D = f.d, H = f.h
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, o: { opacity?: number; rough?: number; r?: number } = {}) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.005, w), Math.max(0.005, h), Math.max(0.005, d)), mat(color, o))
    m.position.set(x, y + h / 2, z)
    m.castShadow = true; m.receiveShadow = true
    g.add(m)
    return m
  }
  const cyl = (r: number, h: number, x: number, y: number, z: number, color: string, seg = 20) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat(color))
    m.position.set(x, y + h / 2, z); m.castShadow = true
    g.add(m)
    return m
  }
  const z0 = -D / 2
  const legs = (w: number, d: number, h: number, color: string, t = 0.04) => {
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(t, h, t, i * (w / 2 - t), 0, j * (d / 2 - t), color)
  }
  if (isScanType(f.type)) {
    // volume d'attente, remplacé par le modèle scanné dès qu'il est chargé
    const ph = box(W, H, D, 0, 0, 0, '#f59e0b', { opacity: 0.25 })
    objectModel(scanId(f.type), W, H, D).then((m) => { if (m) { g.remove(ph); g.add(m) } })
  } else switch (f.type) {
    case 'sofa': case 'armchair': {
      const arm = Math.min(0.2, W * 0.12), back = Math.min(0.22, D * 0.25), seatH = H * 0.5
      box(W, 0.12, D, 0, 0, 0, '#1e3a8a')
      box(W - 2 * arm, seatH - 0.12, D - back, 0, 0.12, back / 2, '#60a5fa')
      box(W, H - 0.12, back, 0, 0.12, z0 + back / 2, '#3b82f6')
      box(arm, H * 0.75 - 0.12, D, -W / 2 + arm / 2, 0.12, 0, '#3b82f6')
      box(arm, H * 0.75 - 0.12, D, W / 2 - arm / 2, 0.12, 0, '#3b82f6')
      if (f.type === 'sofa') { box(0.4, 0.35, 0.12, -W / 2 + arm + 0.3, seatH, z0 + back + 0.08, '#fbbf24'); box(0.4, 0.35, 0.12, W / 2 - arm - 0.3, seatH, z0 + back + 0.08, '#fb7185') }
      break
    }
    case 'bed_double': case 'bed_single': {
      box(W, 0.25, D, 0, 0.05, 0, '#d6a77a')
      box(W - 0.04, 0.22, D - 0.08, 0, 0.3, 0.02, '#ffffff')
      box(W + 0.02, 0.05, D * 0.62, 0, 0.5, D * 0.19, '#34d399')
      box(W, 1.0, 0.06, 0, 0, z0 + 0.03, '#b7835a')
      const np = f.type === 'bed_double' ? 2 : 1, pw = (W - 0.1 * (np + 1)) / np
      for (let i = 0; i < np; i++) box(pw, 0.12, 0.35, -W / 2 + 0.1 + pw / 2 + i * (pw + 0.1), 0.52, z0 + 0.3, '#f1f5f9')
      break
    }
    case 'dining_table': case 'coffee_table': case 'desk': {
      const top = f.type === 'coffee_table' ? '#fbbf24' : '#e0b083'
      box(W, 0.04, D, 0, H - 0.04, 0, top)
      legs(W, D, H - 0.04, '#92400e')
      if (f.type === 'dining_table') {
        const nc = Math.max(1, Math.floor(W / 0.6))
        for (let i = 0; i < nc; i++) {
          const cx = -W / 2 + (W * (i + 0.5)) / nc
          for (const side of [-1, 1]) {
            const cz = side * (D / 2 + 0.12)
            box(0.42, 0.04, 0.4, cx, 0.45, cz, '#fcd34d'); legs(0.42, 0.4, 0.45, '#92400e', 0.03)
            g.children.slice(-4).forEach((m) => { m.position.x += cx; m.position.z += cz })
            box(0.42, 0.42, 0.04, cx, 0.49, cz + side * 0.18, '#fcd34d')
          }
        }
      }
      if (f.type === 'desk') { box(0.5, 0.3, 0.03, 0, H, z0 + 0.12, '#334155'); box(0.15, 0.1, 0.1, 0, H, z0 + 0.15, '#64748b') }
      break
    }
    case 'round_table': case 'oval_table': case 'round_coffee': {
      const low = f.type === 'round_coffee'
      cyl(0.5, 0.04, 0, H - 0.04, 0, low ? '#fbbf24' : '#e0b083', 64).scale.set(W, 1, D)
      // pied central ; deux pour un grand plateau ovale
      const r = Math.min(W, D), feet = W > 1.6 * D || W > 1.7 && !isRound(f.type) ? [-W * 0.22, W * 0.22] : [0]
      for (const x of feet) { cyl(Math.max(0.03, r * 0.05), H - 0.07, x, 0.03, 0, '#92400e'); cyl(r * 0.24, 0.03, x, 0, 0, '#92400e', 40) }
      if (!low) for (const c of seatsAround(W, D)) {
        const seat = new THREE.Group(), from = g.children.length
        box(0.42, 0.04, 0.4, 0, 0.45, 0, '#fcd34d'); legs(0.42, 0.4, 0.45, '#92400e', 0.03); box(0.42, 0.42, 0.04, 0, 0.49, 0.18, '#fcd34d')
        seat.add(...g.children.slice(from))
        seat.position.set(c.x + Math.cos(c.a) * 0.12, 0, c.z + Math.sin(c.a) * 0.12)
        seat.rotation.y = Math.PI / 2 - c.a
        g.add(seat)
      }
      break
    }
    case 'chair': {
      box(W, 0.04, D, 0, 0.45, 0, '#fcd34d'); legs(W, D, 0.45, '#92400e', 0.03)
      box(W, 0.41, 0.04, 0, 0.49, z0 + 0.02, '#fcd34d')
      break
    }
    case 'tv_unit': box(W, H, D, 0, 0, 0, '#e7e5e4'); box(W * 0.7, W * 0.4, 0.04, 0, H, z0 + 0.1, '#1e293b'); break
    case 'bookshelf': {
      box(W, H, 0.02, 0, 0, z0 + 0.01, '#d6a77a')
      box(0.03, H, D, -W / 2 + 0.015, 0, 0, '#d6a77a'); box(0.03, H, D, W / 2 - 0.015, 0, 0, '#d6a77a')
      const n = 5, colors = ['#fb7185', '#60a5fa', '#fbbf24', '#34d399', '#a78bfa']
      for (let i = 0; i <= n; i++) {
        box(W, 0.03, D, 0, (H - 0.03) * (i / n), 0, '#d6a77a')
        if (i < n) for (let k = 0; k < 5; k++) box(0.08, (H / n) * 0.7, D * 0.7, -W / 2 + 0.12 + k * 0.12, (H - 0.03) * (i / n) + 0.03, 0, colors[(i + k) % 5])
      }
      break
    }
    case 'wardrobe': box(W, H, D, 0, 0, 0, '#fef3c7'); box(0.02, H * 0.9, 0.01, 0, H * 0.05, D / 2 + 0.005, '#d6a77a'); cyl(0.015, 0.2, -0.06, H * 0.45, D / 2 + 0.02, '#78350f'); cyl(0.015, 0.2, 0.06, H * 0.45, D / 2 + 0.02, '#78350f'); break
    case 'nightstand': box(W, H, D, 0, 0, 0, '#fed7aa'); cyl(0.08, 0.04, 0, H, 0, '#78350f'); cyl(0.015, 0.25, 0, H + 0.04, 0, '#78350f'); cyl(0.12, 0.15, 0, H + 0.27, 0, '#fff7ed'); break
    case 'counter': case 'island': case 'cooktop_unit': case 'kitchen_sink': {
      box(W, H - 0.1 - 0.04, D - 0.05, 0, 0.1, -0.025, '#ffffff')
      box(W, 0.1, D - 0.1, 0, 0, -0.05, '#cbd5e1')
      box(W, 0.04, D, 0, H - 0.04, 0, '#c08a5b')
      if (f.type === 'cooktop_unit') {
        box(W * 0.9, 0.01, D * 0.8, 0, H, 0, '#111827')
        for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) cyl(0.08, 0.005, i * W * 0.22, H + 0.01, j * D * 0.2, '#ef4444')
      }
      if (f.type === 'kitchen_sink') {
        box(W * 0.45, 0.01, D * 0.65, -W * 0.18, H, 0.02, '#cbd5e1')
        cyl(0.02, 0.3, -W * 0.18, H, z0 + 0.06, '#94a3b8')
      }
      break
    }
    case 'wall_cabinet': box(W, H, D, 0, 0, 0, '#ffffff'); break
    case 'oven_column': {
      // socle, tiroir, four, four compact ou micro-ondes, placard : un seul élément
      const f0 = D / 2 - 0.02, foot = Math.min(0.1, H * 0.1), gap = 0.006, wd = W - 0.012
      box(W, foot, D - 0.07, 0, 0, -0.035, '#cbd5e1')
      box(W, H - foot, D - 0.02, 0, foot, -0.01, '#e7e5e4')
      const front = (y0: number, y1: number, color: string, rough = 0.8) => { if (y1 - y0 > 0.03) box(wd, y1 - y0 - gap, 0.02, 0, y0 + gap / 2, f0 + 0.01, color, { rough }) }
      const oven = (y0: number, y1: number) => {
        const k = y1 - y0
        front(y0, y1, '#1f2937', 0.3)
        box(wd * 0.8, k * 0.55, 0.004, 0, y0 + k * 0.12, f0 + 0.022, '#475569', { rough: 0.15 })
        box(wd * 0.8, 0.014, 0.03, 0, y0 + k * 0.74, f0 + 0.035, '#cbd5e1', { rough: 0.3 })
        box(wd * 0.22, k * 0.07, 0.004, 0, y0 + k * 0.87, f0 + 0.022, '#7dd3fc', { rough: 0.2 })
      }
      const k = Math.min(1, (H - foot) / 1.75), a = foot + 0.6 * k, b = a + 0.6 * k, c = b + 0.45 * k
      const grip = (y: number) => box(Math.min(0.3, W * 0.5), 0.012, 0.025, 0, y, f0 + 0.03, '#94a3b8', { rough: 0.3 })
      front(foot, foot + (a - foot) / 2, '#ffffff'); front(foot + (a - foot) / 2, a, '#ffffff')
      grip(foot + (a - foot) / 2 - 0.05); grip(a - 0.05)
      oven(a, b); oven(b, c)
      front(c, H, '#ffffff')
      if (H - c > 0.15) grip(c + 0.04)
      break
    }
    case 'fridge': box(W, H, D, 0, 0, 0, '#f1f5f9', { rough: 0.3 }); box(0.02, 0.4, 0.03, W / 2 - 0.06, H * 0.55, D / 2, '#94a3b8'); box(W, 0.01, 0.01, 0, H * 0.4, D / 2, '#cbd5e1'); break
    case 'bathtub': box(W, H, D, 0, 0, 0, '#ffffff', { rough: 0.2 }); box(W - 0.14, 0.02, D - 0.14, 0, H - 0.05, 0, '#7dd3fc', { opacity: 0.8 }); break
    case 'shower': {
      box(W, 0.05, D, 0, 0, 0, '#ffffff')
      box(W, 1.95, 0.01, 0, 0.05, D / 2, '#bae6fd', { opacity: 0.35, rough: 0.1 })
      box(0.01, 1.95, D, W / 2, 0.05, 0, '#bae6fd', { opacity: 0.35, rough: 0.1 })
      cyl(0.012, 1.4, -W / 2 + 0.1, 0.6, z0 + 0.06, '#94a3b8'); cyl(0.08, 0.02, -W / 2 + 0.25, 1.95, z0 + 0.2, '#94a3b8')
      break
    }
    case 'wc': {
      box(W, 0.4, 0.18, 0, 0.4, z0 + 0.09, '#ffffff', { rough: 0.2 })
      const bowl = cyl(W / 2, 0.4, 0, 0, z0 + 0.2 + (D - 0.2) / 2, '#ffffff', 24); bowl.scale.z = (D - 0.2) / W
      break
    }
    case 'washbasin': box(W, H - 0.15, D, 0, 0, 0, '#a7f3d0'); box(W, 0.15, D, 0, H - 0.15, 0, '#ffffff', { rough: 0.2 }); box(W * 0.6, 0.5, 0.02, 0, H + 0.25, z0 + 0.01, '#bae6fd', { rough: 0.05 }); break
    case 'washer': box(W, H, D, 0, 0, 0, '#ffffff', { rough: 0.3 }); { const d = cyl(W * 0.3, 0.02, 0, H * 0.45, D / 2, '#94a3b8'); d.rotation.x = Math.PI / 2 }; break
    case 'rug': box(W, Math.max(0.01, H), D, 0, 0, 0, '#fda4af'); break
    case 'plant': {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.32, W * 0.25, H * 0.35, 20), mat('#c2410c'))
      pot.position.y = H * 0.175; pot.castShadow = true; g.add(pot)
      for (let i = 0; i < 4; i++) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(W * 0.32, 14, 10), mat(i % 2 ? '#10b981' : '#34d399'))
        leaf.position.set(Math.cos(i * 1.6) * W * 0.12, H * 0.55 + i * H * 0.1, Math.sin(i * 1.6) * W * 0.12)
        leaf.castShadow = true; g.add(leaf)
      }
      break
    }
    case 'stairs': {
      const n = Math.max(3, Math.round(D / 0.26)), rise = H / n
      for (let i = 0; i < n; i++) box(W, rise * (i + 1), D / n, 0, 0, -D / 2 + (D / n) * (i + 0.5), '#e0b083')
      break
    }
    case 'mezzanine': {
      const y0 = f.y ?? 2.6
      box(W, 0.2, D, 0, 0, 0, '#c08a5b')
      box(W - 0.02, 0.01, D - 0.02, 0, 0.2, 0, '#e0b083')
      for (const sx of [-1, 1]) box(0.12, y0, 0.12, sx * (W / 2 - 0.08), -y0, D / 2 - 0.08, '#78350f')
      box(W, 0.06, 0.2, 0, -0.06, D / 2 - 0.1, '#78350f')
      const n = Math.max(2, Math.round(W / 0.9))
      for (let i = 0; i <= n; i++) box(0.04, 1.0, 0.04, -W / 2 + 0.02 + ((W - 0.04) * i) / n, 0.2, D / 2 - 0.03, '#334155')
      box(W, 0.04, 0.06, 0, 1.18, D / 2 - 0.03, '#334155')
      box(W, 0.85, 0.01, 0, 0.3, D / 2 - 0.03, '#bae6fd', { opacity: 0.3, rough: 0.1 })
      break
    }
    default: box(W, H, D, 0, 0, 0, '#cbd5e1')
  }
  // modèles dessinés à une hauteur donnée : ils suivent la hauteur choisie
  const natural = { bed_double: 0.55, bed_single: 0.55, wc: 0.8, shower: 2, chair: 0.9 }[f.type]
  if (natural) g.scale.y = H / natural
  g.position.set(f.x, f.y ?? 0, f.z)
  g.rotation.y = (-f.rot * Math.PI) / 180
  g.userData.furnId = f.id
  return g
}
