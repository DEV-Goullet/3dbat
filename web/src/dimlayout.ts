// Placement des cotes et des étiquettes du plan : rien ne se superpose.
// Chaque élément propose plusieurs positions ; on garde la moins gênante, et on masque
// ce qui ne tient pas à ce niveau de zoom (il réapparaît en zoomant).
import type { P2 } from './geometry'

type Poly = P2[]
interface Shape { q: Poly; x0: number; x1: number; z0: number; z1: number }

const shape = (q: Poly): Shape => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (const v of q) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z) }
  return { q, x0, x1, z0, z1 }
}

/** Deux formes convexes (ou segments) se touchent-elles ? Théorème des axes séparateurs. */
function hit(a: Shape, b: Shape) {
  if (a.x1 <= b.x0 || b.x1 <= a.x0 || a.z1 <= b.z0 || b.z1 <= a.z0) return false
  for (const s of [a.q, b.q]) for (let i = 0; i < s.length; i++) {
    const p = s[i], r = s[(i + 1) % s.length]
    const nx = r.z - p.z, nz = p.x - r.x
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity
    for (const v of a.q) { const d = v.x * nx + v.z * nz; a0 = Math.min(a0, d); a1 = Math.max(a1, d) }
    for (const v of b.q) { const d = v.x * nx + v.z * nz; b0 = Math.min(b0, d); b1 = Math.max(b1, d) }
    if (a1 <= b0 + 1e-9 || b1 <= a0 + 1e-9) return false
  }
  return true
}

/** Largeur approchée d'un texte (police Inter). */
export function textWidth(s: string, size: number) {
  let w = 0
  for (const c of s) w += /[,.:·' ]/.test(c) ? 0.3 : /[A-ZÉÈÀm×²]/.test(c) ? 0.72 : 0.62
  return w * size
}

/** Rectangle d'un texte centré en c, orienté selon u. */
export function textBox(c: P2, u: P2, s: string, size: number): Poly {
  const w = textWidth(s, size) / 2 + size * 0.12, h = size * 0.5
  const k = (a: number, b: number) => ({ x: c.x + u.x * a - u.z * b, z: c.z + u.z * a + u.x * b })
  return [k(-w, -h), k(w, -h), k(w, h), k(-w, h)]
}

export class DimLayout {
  private walls: Shape[] = []
  private texts: Shape[] = []
  private lines: Shape[] = []
  addWall(q: Poly) { this.walls.push(shape(q)) }
  addText(q: Poly) { this.texts.push(shape(q)) }
  addLine(a: P2, b: P2) { this.lines.push(shape([a, b])) }
  /** Tous les points dessinés, pour cadrer la vue. */
  points(): P2[] { return [...this.texts, ...this.lines].flatMap((s) => s.q) }
  /** Le texte recouvrirait-il un mur ou un autre texte ? */
  textBlocked(q: Poly) {
    const s = shape(q)
    return this.texts.some((t) => hit(s, t)) || this.walls.some((w) => hit(s, w))
  }
  /** Nombre de traits de cote que le texte recouvrirait. */
  textCrossings(q: Poly) { const s = shape(q); return this.lines.filter((l) => hit(s, l)).length }
  lineOnText(a: P2, b: P2) { const s = shape([a, b]); return this.texts.some((t) => hit(s, t)) }
  lineOnWall(a: P2, b: P2) { const s = shape([a, b]); return this.walls.some((w) => hit(s, w)) }
  lineCrossings(a: P2, b: P2) { const s = shape([a, b]); return this.lines.filter((l) => hit(s, l)).length }
}
