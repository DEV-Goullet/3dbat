// Dossier de visite (PDF par l'impression) : plan avec repères des photos, points relevés sur les murs, photos légendées.
import type { Project } from './types'
import { planSvg, planBox } from './drawing'
import { roomPoly, pointInPoly } from './arch'
import { roomMetrics } from './metres'
import { company } from './quote'
import { wallTwins, compositionText, layersThickness, cmTxt, BEARING_LABEL, STATE_LABEL } from './wallinfo'
import { getPhoto } from './photos'

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const FOOT = 'Document établi d’après le relevé 3DBat et la visite. Les constats visuels ne remplacent pas un diagnostic réglementaire (plomb, amiante, structure).'
const nf = (v: number, d = 2) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d })

export function roomAt(p: Project, x: number, z: number) {
  return p.rooms.find((r) => { const q = roomPoly(r); return q && pointInPoly({ x, z }, q) })
}

/** Points relevés sur les murs : défauts, état, murs porteurs, notes (cloisons communes une seule fois). */
export function wallFindings(p: Project) {
  const seen = new Set<string>()
  const out: { rooms: string; len: number; area: number; state?: string; issues: string[]; bearing?: string; comp: string; notes?: string; bad: boolean }[] = []
  for (const r of p.rooms) for (const w of r.walls) {
    const info = p.wallInfo?.[w.id]
    if (!info || seen.has(w.id)) continue
    const twins = wallTwins(p, w.id)
    seen.add(w.id); twins.forEach((t) => seen.add(t))
    const rooms = [r.name, ...twins.map((t) => p.rooms.find((x) => x.walls.some((y) => y.id === t))?.name).filter(Boolean)].join(' / ')
    const notable = !!(info.issues?.length || (info.state && info.state !== 'good') || info.notes)
    if (!notable) continue
    out.push({
      rooms, len: w.width, area: w.width * w.height,
      state: info.state ? STATE_LABEL[info.state] : undefined, issues: info.issues ?? [],
      bearing: info.bearing ? BEARING_LABEL[info.bearing] : undefined,
      comp: info.layers.length ? `${compositionText(info.layers)} (${cmTxt(layersThickness(info.layers))} cm)` : '',
      notes: info.notes, bad: !!(info.issues?.length || info.state === 'bad' || info.state === 'fair'),
    })
  }
  return out.sort((a, b) => Number(b.bad) - Number(a.bad))
}

export async function printVisit(p: Project, opts: { visitor?: string } = {}) {
  const c = company()
  const date = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
  const photos = p.photos ?? []
  const imgs = await Promise.all(photos.map((ph) => getPhoto(ph.id)))
  // plan : échelle choisie pour tenir dans 190 × 150 mm, repères numérotés des photos par-dessus
  const fs = 0.16
  const box = planBox(p, fs)
  const pins = photos.map((ph, i) => `<g transform="translate(${ph.x} ${ph.z})"><circle r="${fs * 2.4}" fill="#1D8494" stroke="#fff" stroke-width="${fs * 0.4}"/><text font-size="${fs * 2.6}" text-anchor="middle" dominant-baseline="central" fill="#fff" font-weight="700">${i + 1}</text></g>`).join('')
  const plan = `<svg viewBox="${box.x} ${box.y} ${box.w} ${box.h}" width="100%" style="max-height:150mm" font-family="Inter Variable, Arial, sans-serif">${planSvg(p, { fs, print: true, furniture: false, sections: false })}${pins}</svg>`
  const area = p.rooms.reduce((s, r) => s + (roomMetrics(r).floorArea ?? 0), 0)
  const finds = wallFindings(p)
  const defects = finds.filter((f) => f.bad).length
  // murs porteurs, en une ligne par pièce
  const bearing = new Set<string>()
  for (const r of p.rooms) if (r.walls.some((w) => p.wallInfo?.[w.id]?.bearing === 'yes')) bearing.add(r.name)
  const head = `<div class="v-head"><div><div class="v-co">${esc(c.name || '3DBat')}</div>${c.address ? `<div class="v-small">${esc(c.address)}</div>` : ''}${c.phone || c.email ? `<div class="v-small">${esc([c.phone, c.email].filter(Boolean).join(' · '))}</div>` : ''}</div>
    <div class="v-right"><div class="v-title">Dossier de visite</div><div class="v-small">${esc(p.name)}</div><div class="v-small">${date}${opts.visitor ? ' · ' + esc(opts.visitor) : ''}</div></div></div>`
  const stats = `<div class="v-stats"><div><b>${p.rooms.length}</b>pièces</div><div><b>${nf(area, 1)} m²</b>surface au sol</div><div><b>${defects}</b>mur${defects > 1 ? 's' : ''} à traiter</div><div><b>${photos.length}</b>photo${photos.length > 1 ? 's' : ''}</div></div>`
  const findRows = finds.length ? `<table class="v-table"><tr><th>Mur</th><th>Constat</th><th>Structure</th><th>Composition</th></tr>${finds.map((f) => `<tr class="${f.bad ? 'bad' : ''}"><td><b>${esc(f.rooms)}</b><br><span class="v-small">${nf(f.len)} m · ${nf(f.area)} m²</span></td><td>${esc([f.state, ...f.issues].filter(Boolean).join(', ') || '–')}${f.notes ? `<br><span class="v-small">${esc(f.notes)}</span>` : ''}</td><td>${esc(f.bearing ?? '–')}</td><td class="v-small">${esc(f.comp || '–')}</td></tr>`).join('')}</table>` : '<p class="v-small">Aucun défaut relevé sur les murs.</p>'
  const photoCards = photos.map((ph, i) => {
    const r = roomAt(p, ph.x, ph.z)
    return `<figure class="v-photo">${imgs[i] ? `<img src="${imgs[i]}">` : '<div class="v-noimg">Photo indisponible sur cet appareil</div>'}<figcaption><span class="v-num">${i + 1}</span><span><b>${esc(r?.name ?? 'Hors pièce')}</b>${ph.caption ? ' · ' + esc(ph.caption) : ''}<br><span class="v-small">${new Date(ph.at).toLocaleDateString('fr-FR')}</span></span></figcaption></figure>`
  }).join('')
  let root = document.getElementById('printRoot')
  if (!root) { root = document.createElement('div'); root.id = 'printRoot'; document.body.appendChild(root) }
  let style = document.getElementById('pageStyle')
  if (!style) { style = document.createElement('style'); style.id = 'pageStyle'; document.head.appendChild(style) }
  style.textContent = '@page { size: A4 portrait; margin: 12mm }'
  root.innerHTML = `<div class="visit">
    <section class="v-page">${head}${stats}<h2>Plan et repères des photos</h2><div class="v-plan">${plan}</div>
    <h2>Défauts et points relevés sur les murs</h2>${findRows}
      ${bearing.size ? `<h2>Murs porteurs</h2><p>Pièces ayant au moins un mur porteur : ${esc([...bearing].join(', '))}. Toute ouverture ou suppression de mur porteur demande une étude de structure.</p>` : ''}
      ${photos.length ? '' : '<p class="v-foot">' + FOOT + '</p>'}</section>
      ${photos.length ? `<section class="v-page"><h2>Photos</h2><div class="v-photos">${photoCards}</div><p class="v-foot">${FOOT}</p></section>` : ''}
  </div>`
  document.body.classList.add('printing')
  const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done) }
  window.addEventListener('afterprint', done)
  await Promise.all([...root.querySelectorAll('img')].map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r }))))
  setTimeout(() => window.print(), 150)
}
