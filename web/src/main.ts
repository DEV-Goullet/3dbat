import './style.css'
import type { Project, LayerKind, Settings } from './types'
import { ELEC_EQUIPMENT, PLUMB_EQUIPMENT, ELEC_NETWORKS, PLUMB_NETWORKS, eqDef, netDef, defaultSettings } from './types'
import { loadProjects, saveProjects, validateProject } from './store'
import { demoProject } from './demo'
import { PlanEditor } from './plan'
import { Viewer3D } from './view3d'
import { roomMetrics, finishesBom, technicalBom, networkLength, networkChecks, type BomLine } from './metres'
import { exportOBJ, exportDXF, exportIFC, download, safeName } from './exports'
import * as cloud from './cloud'

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T
const nf = (v: number, d = 2) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d })
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

let projects: Project[] = loadProjects()
let currentId: string | null = localStorage.getItem('bat3d.current')
let tab = 'plan'

const current = () => projects.find((p) => p.id === currentId) ?? null

let syncTimer: number | undefined

function persist() {
  const p = current()
  if (p) p.updatedAt = new Date().toISOString()
  saveProjects(projects)
  if (currentId) localStorage.setItem('bat3d.current', currentId)
  if (p && cloud.user) {
    clearTimeout(syncTimer)
    setSyncState('Enregistrement…')
    syncTimer = window.setTimeout(() => {
      cloud.pushProject(p).then(() => setSyncState('Enregistré dans le cloud')).catch((e) => setSyncState('Erreur cloud : ' + e.message))
    }, 1200)
  }
}

function setSyncState(text: string) { $('#syncState').textContent = text }

// ---------- Compte et synchronisation ----------

async function syncAll() {
  try {
    setSyncState('Synchronisation…')
    const remote = await cloud.fetchProjects()
    for (const r of remote) {
      const i = projects.findIndex((x) => x.id === r.id)
      if (i < 0) projects.push(r)
      else if ((r.updatedAt ?? '') > (projects[i].updatedAt ?? '')) projects[i] = r
    }
    const remoteIds = new Set(remote.map((r) => r.id))
    for (const p of projects) {
      const r = remote.find((x) => x.id === p.id)
      if (!remoteIds.has(p.id) || (p.updatedAt ?? '') > (r?.updatedAt ?? '')) await cloud.pushProject(p)
    }
    projects.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    saveProjects(projects)
    if (!current() && projects.length) currentId = projects[0].id
    renderProjectSelect()
    refreshTab()
    editor.fit()
    setSyncState('Synchronisé')
  } catch (e) {
    setSyncState('Erreur cloud : ' + (e as Error).message)
  }
}

cloud.onUser((u) => {
  const btn = $<HTMLButtonElement>('#loginBtn')
  btn.textContent = u ? 'Déconnexion' : 'Se connecter'
  btn.title = u ? `Connecté : ${u.email ?? ''}` : 'Connexion Google pour retrouver vos projets partout'
  if (u) syncAll()
  else setSyncState('Local (non connecté)')
})

$('#loginBtn').addEventListener('click', () => {
  if (cloud.user) cloud.logout()
  else cloud.login().catch((e) => alert('Connexion impossible : ' + e.message))
})

$('#deleteBtn').addEventListener('click', () => {
  const p = current()
  if (!p || !confirm(`Supprimer le projet « ${p.name} » ?`)) return
  projects = projects.filter((x) => x.id !== p.id)
  cloud.removeProject(p.id).catch(() => {})
  openProject(projects[0]?.id ?? null)
  saveProjects(projects)
})

const editor = new PlanEditor($('#planHost'), current, () => { persist(); editor.render(); renderInspector() })
let viewer: Viewer3D | null = null

// ---------- Projets ----------

function renderProjectSelect() {
  const sel = $<HTMLSelectElement>('#projectSelect')
  sel.innerHTML = projects.map((p) => `<option value="${p.id}" ${p.id === currentId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')
  sel.style.display = projects.length ? '' : 'none'
  $('#empty').classList.toggle('show', !current())
}

function openProject(id: string | null) {
  currentId = id
  persist()
  renderProjectSelect()
  editor.select(null)
  editor.fit()
  refreshTab()
}

function addProject(p: Project) {
  const i = projects.findIndex((x) => x.id === p.id)
  if (i >= 0) {
    if (!confirm(`Le projet « ${p.name} » existe déjà. Le remplacer par le fichier importé ?`)) return
    projects[i] = p
  } else projects.unshift(p)
  openProject(p.id)
  persist()
}

$('#projectSelect').addEventListener('change', (e) => openProject((e.target as HTMLSelectElement).value))
$('#demoBtn').addEventListener('click', () => addProject(demoProject()))
$('#demoBtn2').addEventListener('click', () => addProject(demoProject()))
const onImport = async (e: Event) => {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    addProject(validateProject(JSON.parse(await file.text())))
  } catch (err) {
    alert((err as Error).message)
  }
}
$<HTMLInputElement>('#importInput').addEventListener('change', onImport)
$<HTMLInputElement>('#importInput2').addEventListener('change', onImport)

// ---------- Onglets ----------

document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) =>
  b.addEventListener('click', () => {
    tab = b.dataset.tab!
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b))
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${tab}`))
    refreshTab()
  }),
)

function refreshTab() {
  const p = current()
  if (tab === 'plan') { editor.render() }
  if (tab === 'view3d') {
    viewer ??= new Viewer3D($('#view3dHost'))
    viewer.show(p)
  }
  if (tab === 'metres') renderMetres()
  if (tab === 'export') renderExports()
}

// ---------- Outils du plan ----------

let layer: LayerKind | 'archi' = 'archi'

document.querySelectorAll<HTMLButtonElement>('.layer-switch button').forEach((b) =>
  b.addEventListener('click', () => {
    layer = b.dataset.layer as LayerKind | 'archi'
    document.querySelectorAll('.layer-switch button').forEach((x) => x.classList.toggle('active', x === b))
    editor.activeLayer = layer
    editor.setTool({ kind: 'select' })
    renderTools()
  }),
)

function renderTools() {
  const host = $('#toolList')
  const t = editor.tool
  const active = (kind: string, type?: string) => (t.kind === kind && (!type || (t as { type?: string }).type === type) ? 'active' : '')
  let html = `<button class="tool ${active('select')}" data-kind="select"><span class="sym" style="border-color:#0c4a6e;color:#0c4a6e">✋</span>Déplacer, sélectionner</button>`
  if (layer === 'archi') {
    html += `<p class="note">Le plan vient du scan de l'iPhone. Choisissez le calque Électricité ou Plomberie pour placer des équipements et tracer des réseaux.</p>`
  } else {
    const eqs = layer === 'elec' ? ELEC_EQUIPMENT : PLUMB_EQUIPMENT
    const nets = layer === 'elec' ? ELEC_NETWORKS : PLUMB_NETWORKS
    html += `<div class="group-title">Équipements</div>`
    html += eqs.map((d) => `<button class="tool ${active('equipment', d.type)}" data-kind="equipment" data-type="${d.type}"><span class="sym ${layer === 'plumb' ? 'sq' : ''}" style="border-color:${d.color};color:${d.color}">${d.symbol}</span>${d.label}</button>`).join('')
    html += `<div class="group-title">Réseaux</div>`
    html += nets.map((d) => `<button class="tool ${active('network', d.type)}" data-kind="network" data-type="${d.type}" title="${d.detail}"><span class="swatch" style="background:${d.color}"></span>${d.label}</button>`).join('')
  }
  host.innerHTML = html
  host.querySelectorAll<HTMLButtonElement>('.tool').forEach((b) =>
    b.addEventListener('click', () => {
      const kind = b.dataset.kind!
      if (kind === 'select') editor.setTool({ kind: 'select' })
      else editor.setTool({ kind: kind as 'equipment' | 'network', type: b.dataset.type!, layer: layer as LayerKind })
      renderTools()
      updateHint()
    }),
  )
  updateHint()
}

function updateHint() {
  const h = $('#hint')
  const t = editor.tool
  const msg = t.kind === 'equipment'
    ? `Cliquez sur le plan pour placer : ${eqDef(t.type)?.label}. Les équipements s'aimantent aux murs.`
    : t.kind === 'network'
      ? `Cliquez pour tracer « ${netDef(t.type)?.label} ». Passez par les équipements pour les raccorder. Double-clic ou Entrée pour terminer, Échap pour annuler.`
      : ''
  h.textContent = msg
  h.classList.toggle('show', !!msg)
}

$('#zoomIn').addEventListener('click', () => editor.zoom(0.8))
$('#zoomOut').addEventListener('click', () => editor.zoom(1.25))
$('#fitBtn').addEventListener('click', () => editor.fit())

// ---------- Inspecteur ----------

editor.onSelect = () => renderInspector()

function renderInspector() {
  const host = $('#inspector')
  const p = current()
  const id = editor.selected
  if (!p || !id) { host.innerHTML = ''; return }
  const eq = p.equipments?.find((e) => e.id === id)
  const net = p.networks?.find((n) => n.id === id)
  if (eq) {
    const def = eqDef(eq.type)
    host.innerHTML = `<h4>${def?.label ?? eq.type}</h4>
      <label>Hauteur (m) <input id="insH" type="number" step="0.05" value="${eq.h}"></label>
      <label>Repère <input id="insL" value="${esc(eq.label ?? '')}" placeholder="ex. cuisine plan de travail"></label>
      <button id="insDel" class="danger">Supprimer</button>`
    $<HTMLInputElement>('#insH').onchange = (e) => { eq.h = +(e.target as HTMLInputElement).value; persist() }
    $<HTMLInputElement>('#insL').onchange = (e) => { eq.label = (e.target as HTMLInputElement).value; persist() }
  } else if (net) {
    const L = networkLength(p, net)
    const checks = networkChecks(p, net)
    const def = netDef(net.type)
    host.innerHTML = `<h4>${esc(net.name)}</h4>
      <label>Nom <input id="insN" value="${esc(net.name)}"></label>
      <div class="note">${def?.detail ?? ''}</div>
      <p>Tracé : ${nf(L.horiz)} m · Descentes : ${nf(L.vertical)} m<br><strong>Total avec marge : ${nf(L.total)} m</strong><br>${L.equipments.length} équipement(s) raccordé(s)</p>
      ${checks.map((c) => `<div class="check ${c.level}">${esc(c.text)}</div>`).join('')}
      <button id="insDel" class="danger">Supprimer</button>`
    $<HTMLInputElement>('#insN').onchange = (e) => { net.name = (e.target as HTMLInputElement).value; persist() }
  } else { host.innerHTML = ''; return }
  $('#insDel').onclick = () => editor.deleteSelected()
}

// ---------- Métrés ----------

function bomTable(lines: BomLine[]) {
  if (!lines.length) return '<p class="note">Rien à calculer pour l\'instant.</p>'
  return `<table><tr><th>Article</th><th class="num">Quantité</th><th>Unité</th><th>Détail</th></tr>${lines.map((l) => `<tr><td>${esc(l.item)}</td><td class="num">${nf(l.qty, l.unit === 'u' ? 0 : 1)}</td><td>${l.unit}</td><td class="note">${esc(l.note ?? '')}</td></tr>`).join('')}</table>`
}

function renderMetres() {
  const p = current()
  const host = $('#metres')
  if (!p) { host.innerHTML = ''; return }
  const s: Settings = { ...defaultSettings, ...p.settings }
  const rows = p.rooms.map((r) => {
    const m = roomMetrics(r)
    return `<tr><td>${esc(r.name)}</td><td class="num">${m.floorArea != null ? nf(m.floorArea) : '–'}</td><td class="num">${nf(m.height)}</td><td class="num">${nf(m.perimeter)}</td><td class="num">${nf(m.wallGross)}</td><td class="num">${nf(m.openings)}</td><td class="num">${nf(m.wallNet)}</td><td class="num">${nf(m.skirting)}</td></tr>`
  }).join('')
  const tech = technicalBom(p)
  const nets = (p.networks ?? []).map((n) => {
    const L = networkLength(p, n)
    const worst = networkChecks(p, n).reduce((a, c) => (c.level === 'error' ? 'error' : c.level === 'warn' && a !== 'error' ? 'warn' : a), 'ok')
    return `<tr><td>${esc(n.name)}</td><td>${netDef(n.type)?.detail ?? ''}</td><td class="num">${L.equipments.length}</td><td class="num">${nf(L.total)}</td><td><span class="check ${worst}">${worst === 'ok' ? 'OK' : worst === 'warn' ? 'À vérifier' : 'Non conforme'}</span></td></tr>`
  }).join('')
  host.innerHTML = `
    <h2>Pièces</h2>
    <table><tr><th>Pièce</th><th class="num">Sol (m²)</th><th class="num">Hauteur (m)</th><th class="num">Périmètre (m)</th><th class="num">Murs brut (m²)</th><th class="num">Ouvertures (m²)</th><th class="num">Murs net (m²)</th><th class="num">Plinthes (m)</th></tr>${rows}</table>
    <h2>Finitions</h2>
    <div class="settings">
      <label>Couches de peinture<input data-s="coats" type="number" min="1" value="${s.coats}"></label>
      <label>Rendement (m²/L)<input data-s="paintCoverage" type="number" min="1" value="${s.paintCoverage}"></label>
      <label>Chute sol (%)<input data-s="floorWaste" type="number" min="0" value="${s.floorWaste}"></label>
      <label>Marge câbles et tubes (%)<input data-s="cableMargin" type="number" min="0" value="${s.cableMargin}"></label>
    </div>
    ${bomTable(finishesBom(p))}
    <h2>Électricité</h2>
    ${bomTable(tech.elec)}
    <h2>Plomberie</h2>
    ${bomTable(tech.plumb)}
    <h2>Réseaux</h2>
    ${nets ? `<table><tr><th>Réseau</th><th>Caractéristiques</th><th class="num">Équipements</th><th class="num">Longueur (m)</th><th>Contrôle</th></tr>${nets}</table>` : '<p class="note">Aucun réseau tracé. Utilisez les calques Électricité et Plomberie de l\'onglet Plan.</p>'}
    <p class="note">Les contrôles reprennent des repères courants (NF C 15-100, pentes d'évacuation). Ils aident à préparer le chantier et ne remplacent pas la validation par un professionnel.</p>
    <p><button id="printMetres">Imprimer / PDF</button></p>`
  host.querySelectorAll<HTMLInputElement>('[data-s]').forEach((i) =>
    i.addEventListener('change', () => {
      p.settings = { ...s, [i.dataset.s!]: +i.value }
      persist()
      renderMetres()
    }),
  )
  $('#printMetres').onclick = () => window.print()
}

// ---------- Exports ----------

function renderExports() {
  const p = current()
  const host = $('#exports')
  if (!p) { host.innerHTML = ''; return }
  const items = [
    { id: 'ifc', ico: '🏗️', title: 'IFC (SketchUp Pro, BIM)', text: 'Murs, portes et fenêtres reconnus comme tels. Dans SketchUp Pro : Fichier > Importer > IFC.' },
    { id: 'obj', ico: '🧊', title: 'OBJ (SketchUp, Blender)', text: 'Modèle 3D simple en volumes. Dans SketchUp : Fichier > Importer > OBJ.' },
    { id: 'dxf', ico: '📐', title: 'DXF (plan 2D)', text: 'Plan coté par calques (murs, ouvertures, électricité, plomberie). AutoCAD, LibreCAD, SketchUp Pro.' },
    { id: 'pdf', ico: '🖨️', title: 'PDF (plan)', text: "Ouvre la fenêtre d'impression sur le plan : choisissez « Enregistrer au format PDF »." },
    { id: 'json', ico: '💾', title: 'Sauvegarde du projet', text: 'Fichier .bat3d.json avec le scan et vos calques, à réimporter plus tard.' },
  ]
  host.innerHTML = `<h2>Exporter mon projet</h2><div class="cards">${items.map((i) => `<div class="card"><div class="ico">${i.ico}</div><h3>${i.title}</h3><p>${i.text}</p><button data-x="${i.id}">Télécharger</button></div>`).join('')}</div>`
  host.querySelectorAll<HTMLButtonElement>('[data-x]').forEach((b) =>
    b.addEventListener('click', () => {
      const n = safeName(p)
      switch (b.dataset.x) {
        case 'ifc': download(`${n}.ifc`, exportIFC(p)); break
        case 'obj': download(`${n}.obj`, exportOBJ(p)); break
        case 'dxf': download(`${n}.dxf`, exportDXF(p), 'application/dxf'); break
        case 'json': download(`${n}.bat3d.json`, JSON.stringify(p, null, 2), 'application/json'); break
        case 'pdf':
          document.querySelector<HTMLButtonElement>('.tabs button[data-tab="plan"]')!.click()
          editor.activeLayer = 'archi'
          editor.fit()
          setTimeout(() => window.print(), 300)
          break
      }
    }),
  )
}

// ---------- Démarrage ----------

if (!current() && projects.length) currentId = projects[0].id
renderProjectSelect()
renderTools()
requestAnimationFrame(() => editor.fit())
