// Éditeur de niche pour novice : vue du mur, niche à glisser et redimensionner au doigt, cotes en direct au centimètre.
import type { Project, Niche } from './types'
import { wallFrames } from './arch'
import { wallElevationSvg } from './drawing'
import type { Detection } from './mesh'
import { ic } from './icons'

export interface NicheTemplate { key: string; icon: string; label: string; w: number; h: number; b: number; d: number; full?: boolean }
export const NICHE_TEMPLATES: NicheTemplate[] = [
  { key: 'shelf', icon: 'layers', label: 'Étagère encastrée', w: 0.6, h: 0.4, b: 1.2, d: 0.15 },
  { key: 'shower', icon: 'drop', label: 'Niche de douche', w: 0.3, h: 0.6, b: 1.1, d: 0.1 },
  { key: 'wc', icon: 'square', label: 'Niche au-dessus des WC', w: 0.8, h: 0.5, b: 1.1, d: 0.2 },
  { key: 'alcove', icon: 'door', label: 'Renfoncement du sol au plafond', w: 0.9, h: 0, b: 0, d: 0.3, full: true },
]
const DEPTHS = [0.1, 0.15, 0.2, 0.3]
const cm = (v: number) => Math.round(v * 100)
const r1 = (v: number) => Math.round(v * 100) / 100

function frameOf(p: Project, wallId: string) {
  const f = wallFrames(p).find((g) => g.w.id === wallId)
  if (!f) return null
  const right = { x: -f.n.z, z: f.n.x }
  const mirror = f.u.x * right.x + f.u.z * right.z < 0
  return { f, mirror, L: f.L, H: f.h, X: (s: number) => (mirror ? f.L - s : s) }
}

export function applyTemplate(p: Project, n: Niche, t: NicheTemplate) {
  const fr = frameOf(p, n.wallId)
  const L = fr?.L ?? 3, H = fr?.H ?? 2.5
  n.w = Math.min(t.w, L - 0.1)
  n.h = t.full ? H : Math.min(t.h, H - 0.1)
  n.b = t.full ? 0 : Math.min(t.b, H - n.h)
  n.d = t.d
  n.s = Math.max(n.w / 2, Math.min(L - n.w / 2, n.s))
  if (!n.label || n.label.startsWith('Détectée') || NICHE_TEMPLATES.some((x) => x.label === n.label)) n.label = t.label
}

function sheet(title: string) {
  const back = document.createElement('div')
  back.className = 'ne-back'
  back.innerHTML = `<div class="ne-sheet" role="dialog"><div class="ne-head"><h3>${title}</h3><button class="ne-x" title="Fermer">${ic('x')}</button></div><div class="ne-body"></div></div>`
  document.body.appendChild(back)
  const close = () => back.remove()
  back.querySelector<HTMLButtonElement>('.ne-x')!.onclick = close
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close() })
  return { back, body: back.querySelector<HTMLElement>('.ne-body')!, close }
}

/** Ouvre l'éditeur d'une niche. onChange est appelé à chaque modification validée (enregistrement + annuler). */
export function openNicheEditor(p: Project, nicheId: string, onChange: () => void, opts: { isNew?: boolean; onDelete?: () => void } = {}) {
  const n = p.niches?.find((x) => x.id === nicheId)
  const fr = n && frameOf(p, n.wallId)
  if (!n || !fr) return
  const { L, H, X, mirror } = fr
  const roomName = p.rooms[fr.f.i]?.name ?? ''
  const { back, body, close } = sheet(`${ic('niche')}${opts.isNew ? 'Nouvelle niche' : 'Niche'} · mur de « ${roomName} »`)
  body.innerHTML = `
    <p class="ne-step">${opts.isNew ? '1. Choisissez un modèle' : 'Modèle'}</p>
    <div class="ne-tpl">${NICHE_TEMPLATES.map((t) => `<button data-t="${t.key}">${ic(t.icon, 22)}${t.label}</button>`).join('')}</div>
    <p class="ne-step">${opts.isNew ? '2. ' : ''}Glissez la niche, tirez les ronds dorés pour la taille. Touchez une mesure pour taper la valeur exacte.</p>
    <div class="ne-stage"><svg class="ne-svg"></svg></div>
    <div class="ne-dims"></div>
    <p class="ne-step">Profondeur</p>
    <div class="ne-depth"></div>
    <div class="ne-foot"><button class="btn danger ne-del">${ic('trash', 16)}Supprimer</button><span class="spacer"></span><button class="btn primary ne-ok">${ic('check', 16)}Valider</button></div>`
  const svg = body.querySelector<SVGSVGElement>('.ne-svg')!
  const fs = Math.max(L, H) / 40
  const others = { ...p, niches: (p.niches ?? []).filter((x) => x.id !== n.id) }
  const bg = wallElevationSvg(others, n.wallId, fs)
  svg.setAttribute('viewBox', `${bg.box.x} ${bg.box.y} ${bg.box.w} ${bg.box.h}`)
  svg.innerHTML = `<g class="ne-bg" opacity="0.75">${bg.body}</g><g class="ne-ov"></g>`
  const ov = svg.querySelector('.ne-ov')!
  let dirty = false

  const clamp = () => {
    n.w = r1(Math.max(0.05, Math.min(L, n.w)))
    n.h = r1(Math.max(0.05, Math.min(H, n.h)))
    n.b = r1(Math.max(0, Math.min(H - n.h, n.b)))
    n.s = Math.max(n.w / 2, Math.min(L - n.w / 2, n.s))
    // bord gauche (vu de face) au centimètre
    const left = Math.round((mirror ? L - n.s - n.w / 2 : n.s - n.w / 2) * 100) / 100
    n.s = mirror ? L - left - n.w / 2 : left + n.w / 2
    n.d = r1(Math.max(0.02, Math.min(1, n.d)))
  }
  const geo = () => {
    const xl = Math.min(X(n.s - n.w / 2), X(n.s + n.w / 2))
    return { xl, xr: xl + n.w, yt: -(n.b + n.h), yb: -n.b }
  }
  const pxPerUnit = () => { const m = svg.getScreenCTM(); return m ? Math.hypot(m.a, m.b) : 100 }

  const dimsHost = body.querySelector<HTMLElement>('.ne-dims')!
  const fields: { key: 'w' | 'h' | 'b' | 'left' | 'right'; label: string; get: () => number; set: (v: number) => void }[] = [
    { key: 'w', label: 'Largeur', get: () => n.w, set: (v) => { const g = geo(); n.w = v; n.s = mirror ? L - g.xl - v / 2 : g.xl + v / 2 } },
    { key: 'h', label: 'Hauteur', get: () => n.h, set: (v) => { n.h = v } },
    { key: 'b', label: 'Depuis le sol', get: () => n.b, set: (v) => { n.b = v } },
    { key: 'left', label: 'Depuis le coin gauche', get: () => geo().xl, set: (v) => { n.s = mirror ? L - v - n.w / 2 : v + n.w / 2 } },
    { key: 'right', label: 'Depuis le coin droit', get: () => L - geo().xr, set: (v) => { const xl = L - v - n.w; n.s = mirror ? L - xl - n.w / 2 : xl + n.w / 2 } },
  ]
  const editDim = (key: string) => {
    const fd = fields.find((x) => x.key === key)!
    const chip = dimsHost.querySelector<HTMLElement>(`[data-k="${key}"]`)!
    chip.innerHTML = `${fd.label}<input type="number" inputmode="decimal" value="${cm(fd.get())}"> cm`
    const i = chip.querySelector('input')!
    i.focus(); i.select()
    const done = () => { const v = parseFloat(i.value.replace(',', '.')); if (isFinite(v) && v >= 0) { fd.set(v / 100); clamp(); dirty = true; onChange() } dimsHost.innerHTML = ''; draw() }
    i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); if (e.key === 'Escape') { i.value = String(cm(fd.get())); i.blur() } }
    i.onblur = done
  }
  const drawDims = () => {
    if (dimsHost.querySelector('input')) return
    dimsHost.innerHTML = fields.map((fd) => `<button data-k="${fd.key}">${fd.label} <b>${cm(fd.get())} cm</b></button>`).join('')
    dimsHost.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => editDim(b.dataset.k!)))
  }
  const depthHost = body.querySelector<HTMLElement>('.ne-depth')!
  const drawDepth = () => {
    depthHost.innerHTML = DEPTHS.map((d) => `<button class="${Math.abs(n.d - d) < 0.005 ? 'active' : ''}" data-d="${d}">${cm(d)} cm</button>`).join('') +
      `<label class="ne-other">autre <input type="number" inputmode="decimal" value="${cm(n.d)}"> cm</label>`
    depthHost.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => { n.d = +b.dataset.d!; dirty = true; onChange(); draw() }))
    const i = depthHost.querySelector('input')!
    i.onchange = () => { const v = parseFloat(i.value.replace(',', '.')); if (isFinite(v) && v > 0) { n.d = v / 100; clamp(); dirty = true; onChange() } draw() }
  }

  const draw = () => {
    const g = geo()
    const k = 1 / pxPerUnit()
    const hr = 13 * k, ft = 13 * k
    const txt = (x: number, y: number, s: string, anchor = 'middle') => `<text x="${x}" y="${y}" font-size="${ft}" text-anchor="${anchor}" dominant-baseline="central" class="ne-t" paint-order="stroke">${s}</text>`
    const line = (x1: number, y1: number, x2: number, y2: number) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="ne-dl" stroke-width="${1.5 * k}"/>`
    let o = `<rect class="ne-rect" data-h="move" x="${g.xl}" y="${g.yt}" width="${n.w}" height="${n.h}" stroke-width="${2.5 * k}"/>`
    o += `<text x="${(g.xl + g.xr) / 2}" y="${(g.yt + g.yb) / 2}" font-size="${ft * 1.1}" text-anchor="middle" dominant-baseline="central" class="ne-lbl" pointer-events="none"></text>`
    // cotes en direct
    const ym = g.yt - 18 * k
    o += line(g.xl, ym, g.xr, ym) + txt((g.xl + g.xr) / 2, ym - 10 * k, `${cm(n.w)} cm`)
    const xm = g.xr + 18 * k
    o += line(xm, g.yt, xm, g.yb) + txt(xm + 6 * k, (g.yt + g.yb) / 2, `${cm(n.h)}`, 'start')
    if (n.b > 0.005) { const xs = g.xl - 18 * k; o += line(xs, g.yb, xs, 0) + txt(xs - 6 * k, g.yb / 2, `${cm(n.b)}`, 'end') }
    const yl = Math.min(-0.05, g.yb + 22 * k > 0 ? g.yt - 40 * k : g.yb + 22 * k)
    if (g.xl > 0.005) o += line(0, yl, g.xl, yl) + txt(g.xl / 2, yl + 10 * k, `${cm(g.xl)}`)
    if (L - g.xr > 0.005) o += line(g.xr, yl, L, yl) + txt((g.xr + L) / 2, yl + 10 * k, `${cm(L - g.xr)}`)
    for (const [hx, hy, h] of [[g.xl, g.yt, 'tl'], [g.xr, g.yt, 'tr'], [g.xl, g.yb, 'bl'], [g.xr, g.yb, 'br']] as const)
      o += `<circle class="ne-h" data-h="${h}" cx="${hx}" cy="${hy}" r="${hr}" stroke-width="${2 * k}"/>`
    ov.innerHTML = o
    drawDims()
    drawDepth()
  }

  // glisser au doigt ou à la souris, aimanté au centimètre
  let drag: { h: string; x0: number; y0: number; g: ReturnType<typeof geo> } | null = null
  const toSvg = (e: PointerEvent) => { const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const m = svg.getScreenCTM(); return m ? pt.matrixTransform(m.inverse()) : pt }
  svg.addEventListener('pointerdown', (e) => {
    const t = (e.target as Element).closest('[data-h]')
    if (!t) return
    e.preventDefault()
    const q = toSvg(e)
    drag = { h: t.getAttribute('data-h')!, x0: q.x, y0: q.y, g: geo() }
    svg.setPointerCapture(e.pointerId)
  })
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return
    const q = toSvg(e)
    const dx = q.x - drag.x0, dy = q.y - drag.y0
    let { xl, xr, yt, yb } = drag.g
    const minS = 0.05
    if (drag.h === 'move') {
      const w = xr - xl, h = yb - yt
      xl = Math.max(0, Math.min(L - w, xl + dx)); xr = xl + w
      yb = Math.min(0, Math.max(-H + h, yb + dy)); yt = yb - h
    } else {
      if (drag.h.includes('l')) xl = Math.max(0, Math.min(xr - minS, xl + dx))
      if (drag.h.includes('r')) xr = Math.min(L, Math.max(xl + minS, xr + dx))
      if (drag.h.includes('t')) yt = Math.max(-H, Math.min(yb - minS, yt + dy))
      if (drag.h.includes('b')) yb = Math.min(0, Math.max(yt + minS, yb + dy))
    }
    const rc = (v: number) => Math.round(v * 100) / 100
    xl = rc(xl); xr = rc(xr); yt = rc(yt); yb = rc(yb)
    n.w = xr - xl; n.h = yb - yt; n.b = -yb
    n.s = mirror ? L - xl - n.w / 2 : xl + n.w / 2
    clamp()
    draw()
  })
  const end = () => { if (drag) { drag = null; dirty = true; onChange() } }
  svg.addEventListener('pointerup', end)
  svg.addEventListener('pointercancel', end)

  body.querySelectorAll<HTMLButtonElement>('.ne-tpl button').forEach((b) => (b.onclick = () => {
    applyTemplate(p, n, NICHE_TEMPLATES.find((t) => t.key === b.dataset.t)!)
    clamp(); dirty = true; onChange(); draw()
    body.querySelectorAll('.ne-tpl button').forEach((x) => x.classList.toggle('active', x === b))
  }))
  const tplNow = NICHE_TEMPLATES.find((t) => t.label === n.label)
  if (tplNow) body.querySelector(`.ne-tpl [data-t="${tplNow.key}"]`)?.classList.add('active')
  body.querySelector<HTMLButtonElement>('.ne-ok')!.onclick = () => { if (dirty) onChange(); close() }
  body.querySelector<HTMLButtonElement>('.ne-del')!.onclick = () => { close(); opts.onDelete?.() }
  void back
  requestAnimationFrame(draw)
  window.addEventListener('resize', draw, { once: true })
}

/** Revue des détections LiDAR : chaque niche et corniche se garde ou se retire d'un toucher. */
export function openDetectReview(p: Project, det: Detection, onApply: (keepNiches: Niche[], keepCornices: Detection['cornices']) => void) {
  const keepN = det.niches.map(() => true), keepC = det.cornices.map(() => true)
  const { body, close } = sheet(`${ic('sparkles')}Trouvé par le LiDAR`)
  const frames = wallFrames(p)
  const render = () => {
    const items: string[] = []
    det.niches.forEach((n, i) => {
      const f = frames.find((x) => x.w.id === n.wallId)
      const tmp = { ...p, niches: [...(p.niches ?? []), n] }
      const fs = Math.max(f?.L ?? 3, f?.h ?? 2.5) / 30
      const e = wallElevationSvg(tmp, n.wallId, fs)
      items.push(`<div class="ne-item ${keepN[i] ? '' : 'off'}">
        <svg viewBox="${e.box.x} ${e.box.y} ${e.box.w} ${e.box.h}">${e.body}</svg>
        <div><b>Niche</b> · ${f ? `mur de « ${p.rooms[f.i]?.name ?? ''} »` : ''}<br>${cm(n.w)} × ${cm(n.h)} cm, à ${cm(n.b)} cm du sol, profondeur ${cm(n.d)} cm</div>
        <button data-n="${i}">${keepN[i] ? ic('check', 16) + 'Garder' : ic('x', 16) + 'Retirée'}</button></div>`)
    })
    det.cornices.forEach((c, i) => {
      const r = p.rooms.find((x) => x.id === c.roomId)
      items.push(`<div class="ne-item ${keepC[i] ? '' : 'off'}">
        <span class="ne-cico">${ic('frame', 28)}</span>
        <div><b>Corniche</b> · ${r?.name ?? ''}<br>${cm(c.h)} cm de haut, ${cm(c.d)} cm de saillie, tout autour du plafond</div>
        <button data-c="${i}">${keepC[i] ? ic('check', 16) + 'Garder' : ic('x', 16) + 'Retirée'}</button></div>`)
    })
    body.innerHTML = `<p class="ne-step">Touchez « Garder » pour retirer ce qui ne correspond pas à votre logement.</p>${items.join('')}
      <div class="ne-foot"><span class="spacer"></span><button class="btn primary ne-ok">${ic('check', 16)}Ajouter au projet</button></div>`
    body.querySelectorAll<HTMLButtonElement>('[data-n]').forEach((b) => (b.onclick = () => { keepN[+b.dataset.n!] = !keepN[+b.dataset.n!]; render() }))
    body.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) => (b.onclick = () => { keepC[+b.dataset.c!] = !keepC[+b.dataset.c!]; render() }))
    body.querySelector<HTMLButtonElement>('.ne-ok')!.onclick = () => { close(); onApply(det.niches.filter((_, i) => keepN[i]), det.cornices.filter((_, i) => keepC[i])) }
  }
  render()
}
