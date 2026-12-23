// Fiche d'un mur : composition (couches et épaisseurs), porteur, état, problèmes et notes.
import type { Project, WallInfo, WallLayer } from './types'
import { wallFrames, wallPieces, type WallFrame, type WallPiece } from './arch'

export interface WallMaterial { id: string; label: string; t: number; color: string; hatch?: 'insul' | 'masonry' | 'concrete' | 'wood' | 'stone' }

export const WALL_MATERIALS: WallMaterial[] = [
  { id: 'ba13', label: 'Plaque de plâtre BA13', t: 0.0125, color: '#f3efe6' },
  { id: 'enduit_platre', label: 'Enduit plâtre', t: 0.015, color: '#efe9dc' },
  { id: 'enduit_ciment', label: 'Enduit ciment', t: 0.015, color: '#c9c6bd' },
  { id: 'enduit_chaux', label: 'Enduit chaux', t: 0.02, color: '#e8dcc4' },
  { id: 'faience', label: 'Faïence', t: 0.008, color: '#d7ecf2' },
  { id: 'lambris', label: 'Lambris bois', t: 0.012, color: '#d9b07a', hatch: 'wood' },
  { id: 'laine_min', label: 'Laine minérale', t: 0.1, color: '#f6d77b', hatch: 'insul' },
  { id: 'laine_bois', label: 'Fibre de bois', t: 0.1, color: '#c8a268', hatch: 'insul' },
  { id: 'pse', label: 'Polystyrène PSE', t: 0.1, color: '#fafafa', hatch: 'insul' },
  { id: 'pu', label: 'Polyuréthane PU', t: 0.08, color: '#f2e3a0', hatch: 'insul' },
  { id: 'lame_air', label: 'Lame d\u2019air', t: 0.02, color: '#ffffff' },
  { id: 'ossature_metal', label: 'Ossature métallique', t: 0.048, color: '#cfd8dc' },
  { id: 'ossature_bois', label: 'Ossature bois', t: 0.145, color: '#deb887', hatch: 'wood' },
  { id: 'carreau_platre', label: 'Carreau de plâtre', t: 0.07, color: '#ece6d8' },
  { id: 'brique_platriere', label: 'Brique plâtrière', t: 0.05, color: '#d98c6a', hatch: 'masonry' },
  { id: 'brique_creuse', label: 'Brique creuse', t: 0.2, color: '#c8714f', hatch: 'masonry' },
  { id: 'brique_pleine', label: 'Brique pleine', t: 0.22, color: '#a9533a', hatch: 'masonry' },
  { id: 'monomur', label: 'Brique monomur', t: 0.3, color: '#c97b52', hatch: 'masonry' },
  { id: 'parpaing', label: 'Parpaing', t: 0.2, color: '#9ea4a6', hatch: 'masonry' },
  { id: 'beton', label: 'Béton banché', t: 0.18, color: '#a7abab', hatch: 'concrete' },
  { id: 'beton_cell', label: 'Béton cellulaire', t: 0.25, color: '#e4e4df', hatch: 'masonry' },
  { id: 'pierre', label: 'Pierre', t: 0.5, color: '#b9a88c', hatch: 'stone' },
  { id: 'pan_bois', label: 'Pan de bois / torchis', t: 0.15, color: '#b58b5a', hatch: 'wood' },
  { id: 'bardage', label: 'Bardage bois', t: 0.022, color: '#a5784a', hatch: 'wood' },
  { id: 'ite', label: 'Isolant extérieur ITE', t: 0.14, color: '#f5f5f5', hatch: 'insul' },
  { id: 'autre', label: 'Autre', t: 0.05, color: '#cccccc' },
]

export const matOf = (id: string) => WALL_MATERIALS.find((m) => m.id === id) ?? WALL_MATERIALS[WALL_MATERIALS.length - 1]

const L = (...ids: (string | [string, number])[]): WallLayer[] => ids.map((x) => (Array.isArray(x) ? { mat: x[0], t: x[1] } : { mat: x, t: matOf(x).t }))

/** Compositions courantes en France, de la face de la pièce vers l'autre face. */
export const WALL_PRESETS: { id: string; label: string; ext: boolean; bearing: WallInfo['bearing']; layers: WallLayer[] }[] = [
  { id: 'placo72', label: 'Cloison plaque de plâtre 72/48', ext: false, bearing: 'no', layers: L('ba13', ['laine_min', 0.045], 'ba13') },
  { id: 'placo98', label: 'Cloison plaque de plâtre 98/48 (double peau)', ext: false, bearing: 'no', layers: L('ba13', 'ba13', ['laine_min', 0.045], 'ba13', 'ba13') },
  { id: 'carreau', label: 'Cloison carreau de plâtre 7 cm', ext: false, bearing: 'no', layers: L('carreau_platre') },
  { id: 'briquette', label: 'Cloison brique plâtrière enduite', ext: false, bearing: 'no', layers: L(['enduit_platre', 0.01], 'brique_platriere', ['enduit_platre', 0.01]) },
  { id: 'refend_parpaing', label: 'Mur de refend parpaing enduit', ext: false, bearing: 'yes', layers: L(['enduit_platre', 0.01], ['parpaing', 0.2], ['enduit_platre', 0.01]) },
  { id: 'parpaing_doublage', label: 'Parpaing 20 + doublage isolant 10+1', ext: true, bearing: 'yes', layers: L('ba13', 'pse', ['parpaing', 0.2], 'enduit_ciment') },
  { id: 'parpaing_ossature', label: 'Parpaing 20 + laine 100 sur ossature', ext: true, bearing: 'yes', layers: L('ba13', 'laine_min', ['lame_air', 0.01], ['parpaing', 0.2], 'enduit_ciment') },
  { id: 'brique_doublage', label: 'Brique creuse 20 + doublage isolant', ext: true, bearing: 'yes', layers: L('ba13', 'pse', 'brique_creuse', 'enduit_ciment') },
  { id: 'monomur', label: 'Brique monomur 30 enduite', ext: true, bearing: 'yes', layers: L('enduit_platre', 'monomur', 'enduit_chaux') },
  { id: 'beton_doublage', label: 'Béton banché 18 + doublage isolant', ext: true, bearing: 'yes', layers: L('ba13', 'pse', 'beton', 'enduit_ciment') },
  { id: 'cellulaire', label: 'Béton cellulaire 25', ext: true, bearing: 'yes', layers: L('enduit_platre', 'beton_cell', 'enduit_ciment') },
  { id: 'pierre', label: 'Mur en pierre ancien', ext: true, bearing: 'yes', layers: L('enduit_chaux', 'pierre', 'enduit_chaux') },
  { id: 'ossature_bois', label: 'Ossature bois isolée', ext: true, bearing: 'yes', layers: L('ba13', ['lame_air', 0.03], ['ossature_bois', 0.145], ['laine_bois', 0.06], ['lame_air', 0.02], 'bardage') },
  { id: 'ite', label: 'Parpaing 20 + isolation extérieure', ext: true, bearing: 'yes', layers: L('enduit_platre', ['parpaing', 0.2], 'ite', 'enduit_ciment') },
]

export const WALL_ISSUES = ['Fissure', 'Humidité', 'Salpêtre', 'Moisissure', 'Enduit qui se décolle', 'Trous / chocs', 'Papier peint ancien', 'Plomb possible (avant 1949)', 'Amiante possible (avant 1997)']

export const BEARING_LABEL = { yes: 'Porteur', no: 'Non porteur', unknown: 'À vérifier' } as const
export const STATE_LABEL = { good: 'Bon état', fair: 'À reprendre', bad: 'Dégradé' } as const

export const cmTxt = (t: number) => (Math.round(t * 10000) / 100).toLocaleString('fr-FR')

export const layersThickness = (ls: WallLayer[]) => ls.reduce((s, l) => s + l.t, 0)

/** Le même mur vu de la pièce voisine (cloison commune). */
export function wallTwins(p: Project, wallId: string): string[] {
  const frames = wallFrames(p)
  const f = frames.find((x) => x.w.id === wallId)
  if (!f || f.w.free) return []
  const dot = (a: { x: number; z: number }, b: { x: number; z: number }) => a.x * b.x + a.z * b.z
  const sub = (a: { x: number; z: number }, b: { x: number; z: number }) => ({ x: a.x - b.x, z: a.z - b.z })
  return frames.filter((g: WallFrame) => {
    if (g.i === f.i || g.w.free || Math.abs(dot(g.u, f.u)) < 0.995 || dot(g.n, f.n) > -0.9) return false
    const da = dot(sub(g.a, f.a), f.n), db = dot(sub(g.b, f.a), f.n)
    if (Math.abs(da - db) > 0.06 || (da + db) / 2 < -0.06 || (da + db) / 2 > 0.6) return false
    const sa = dot(sub(g.a, f.a), f.u), sb = dot(sub(g.b, f.a), f.u)
    return Math.min(f.L, Math.max(sa, sb)) - Math.max(0, Math.min(sa, sb)) > 0.3
  }).map((g) => g.w.id)
}

/** Repère stable d'un tronçon de mur, pour le retrouver dans la scène 3D. */
export const pieceKey = (pc: WallPiece) => `${pc.wallId}|${pc.s0.toFixed(3)}`

/** Tronçons dessinés pour un mur : les siens, plus la cloison commune portée par le mur de la pièce voisine. */
export function piecesOfWall(p: Project, wallId: string): WallPiece[] {
  const f = wallFrames(p).find((x) => x.w.id === wallId)
  if (!f) return []
  const twins = new Set(wallTwins(p, wallId))
  return wallPieces(p).filter((pc) => {
    if (pc.wallId === wallId) return true
    if (pc.ext || !twins.has(pc.wallId)) return false
    const m = (pc.s0 + pc.s1) / 2
    const s = (pc.a.x + pc.u.x * m - f.a.x) * f.u.x + (pc.a.z + pc.u.z * m - f.a.z) * f.u.z
    return s > 0 && s < f.L
  })
}

/** Extérieur sur l'essentiel de sa longueur : le bout d'une cloison qui arrive derrière ne compte pas. */
export const isExterior = (p: Project, wallId: string) => {
  const f = wallFrames(p).find((x) => x.w.id === wallId)
  return !!f && wallPieces(p).reduce((s, pc) => s + (pc.wallId === wallId && pc.ext ? Math.min(f.L, pc.s1) - Math.max(0, pc.s0) : 0), 0) > f.L / 2
}

/** Fiche du mur ; pour une cloison commune, celle de l'autre côté (couches inversées) si celle-ci est vide. */
export function wallInfoOf(p: Project, wallId: string): WallInfo | null {
  const own = p.wallInfo?.[wallId]
  if (own) return own
  for (const t of wallTwins(p, wallId)) {
    const o = p.wallInfo?.[t]
    if (o) return { ...o, layers: [...o.layers].reverse() }
  }
  return null
}

/** Enregistre la fiche sur le mur et sur la même cloison vue de la pièce voisine. */
export function saveWallInfo(p: Project, wallId: string, info: WallInfo | null) {
  p.wallInfo ??= {}
  const twins = wallTwins(p, wallId)
  if (!info) {
    delete p.wallInfo[wallId]
    for (const t of twins) delete p.wallInfo[t]
    return
  }
  const at = new Date().toISOString()
  p.wallInfo[wallId] = { ...info, updatedAt: at }
  for (const t of twins) p.wallInfo[t] = { ...info, layers: [...info.layers].reverse(), updatedAt: at }
}

export function applyThickness(p: Project, wallId: string, t: number) {
  p.wallThickness = { ...(p.wallThickness ?? {}), [wallId]: t }
  for (const id of wallTwins(p, wallId)) p.wallThickness[id] = t
}

/** Coupe du mur en SVG : une bande par couche, épaisseurs à l'échelle, hachures par famille. */
export function wallSectionSvg(layers: WallLayer[], w = 320, h = 86) {
  const T = layersThickness(layers) || 1
  const pad = 8, inner = w - pad * 2
  let x = pad
  const defs = `<defs>
    <pattern id="hInsul" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 4 Q2 0 4 4 T8 4" fill="none" stroke="#b9902a" stroke-width="0.9"/></pattern>
    <pattern id="hMasonry" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="rgba(0,0,0,.28)" stroke-width="1"/></pattern>
    <pattern id="hConcrete" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="2" cy="3" r="0.9" fill="rgba(0,0,0,.35)"/><circle cx="7" cy="7" r="0.7" fill="rgba(0,0,0,.3)"/><path d="M5 1 l2 1 -1 1z" fill="rgba(0,0,0,.25)"/></pattern>
    <pattern id="hWood" width="12" height="6" patternUnits="userSpaceOnUse"><path d="M0 3 Q3 1 6 3 T12 3" fill="none" stroke="rgba(90,50,20,.4)" stroke-width="0.8"/></pattern>
    <pattern id="hStone" width="16" height="12" patternUnits="userSpaceOnUse"><path d="M0 6 L6 5 L10 7 L16 6 M6 0 L6 5 M10 7 L11 12" fill="none" stroke="rgba(0,0,0,.3)" stroke-width="0.8"/></pattern>
  </defs>`
  const H = { insul: 'hInsul', masonry: 'hMasonry', concrete: 'hConcrete', wood: 'hWood', stone: 'hStone' }
  const bands = layers.map((l) => {
    const m = matOf(l.mat)
    const bw = Math.max(2, (l.t / T) * inner)
    const r = `<rect x="${x.toFixed(1)}" y="14" width="${bw.toFixed(1)}" height="${h - 28}" fill="${m.color}"/>${m.hatch ? `<rect x="${x.toFixed(1)}" y="14" width="${bw.toFixed(1)}" height="${h - 28}" fill="url(#${H[m.hatch]})"/>` : ''}<line x1="${(x + bw).toFixed(1)}" y1="14" x2="${(x + bw).toFixed(1)}" y2="${h - 14}" stroke="rgba(19,32,30,.35)" stroke-width="0.8"/>`
    x += bw
    return r
  }).join('')
  return `<svg class="wall-cut" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Coupe du mur">${defs}
    <text x="${pad}" y="10" font-size="9" fill="#7A8683">côté pièce</text><text x="${w - pad}" y="10" font-size="9" fill="#7A8683" text-anchor="end">autre face</text>
    ${bands}<rect x="${pad}" y="14" width="${inner}" height="${h - 28}" fill="none" stroke="#13201E" stroke-width="1.2"/>
    <text x="${w / 2}" y="${h - 2}" font-size="10" fill="#13201E" text-anchor="middle" font-weight="600">${cmTxt(T)} cm</text></svg>`
}

/** Composition en une ligne, couches identiques regroupées : « 2 × Plaque de plâtre BA13 1,25 + Laine minérale 4,8 + … ». */
export function compositionText(layers: WallLayer[]) {
  const out: string[] = []
  for (let i = 0; i < layers.length;) {
    let k = 1
    while (layers[i + k] && layers[i + k].mat === layers[i].mat && layers[i + k].t === layers[i].t) k++
    out.push(`${k > 1 ? k + ' × ' : ''}${matOf(layers[i].mat).label} ${cmTxt(layers[i].t)}`)
    i += k
  }
  return out.join(' + ')
}
