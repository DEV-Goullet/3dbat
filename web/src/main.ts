import '@fontsource-variable/inter'
import './style.css'
import { ic, hydrateIcons } from './icons'
import type { Project, LayerKind, Settings, Section } from './types'
import { ELEC_EQUIPMENT, PLUMB_EQUIPMENT, ELEC_NETWORKS, PLUMB_NETWORKS, eqDef, netDef, defaultSettings, unconnectedNetworks } from './types'
import { loadProjects, mend, saveProjects, validateProject } from './store'
import { demoProject, DEMO_ID, isStaleDemo, upgradeDemo } from './demo'
import { sectionDims, sectionSkew, setSection, sideNames } from './planedit'
import { PlanEditor } from './plan'
import { Viewer3D, networkClashes } from './view3d'
import { roomMetrics, finishesBom, technicalBom, networkLength, networkChecks, structureBom, joinery, type BomLine, doorLead } from './metres'
import { exportOBJ, exportDXF, exportIFC, download, safeName } from './exports'
import * as cloud from './cloud'
import { markReceived, mergeDetails, mergeRooms, recoverRooms } from './rescan'
import { newerVersion } from './version'
import { FURNITURE, furnDef, isRound, furnOptions, ensureFurniture, newFurniture, furniturePlanSvg } from './furniture'
import { autoSections, duplicateSection, straightenSection, sectionSvg, printSheets, standardSheets, fm, planBox, planSvg, wallElevationSvg, elevationTitle } from './drawing'
import { attachPanZoom } from './panzoom'
import { analyzeFlatness, flatnessObject, flatColor, flatFindings, demoFlatMesh } from './flatness'
import { setOnOutline, registerObjects, stashObjects, uploadMissingObjects, importGLB, library } from './objects'
import { assetsText, isEmpty, makeBackup, restoreAssets, type Restored } from './backup'
import { stashMesh, loadMesh, detectFromMesh, meshObject, meshWhere, uploadMissingMeshes } from './mesh'
import { splitRoom } from './split'
import { openNicheEditor, openDetectReview } from './niche-editor'
import QRCode from 'qrcode'
import { printVisit } from './visit'
import { compressImage, savePhoto, getPhoto, deletePhoto, uploadMissingPhotos } from './photos'
import { WALL_MATERIALS, WALL_PRESETS, WALL_ISSUES, BEARING_LABEL, STATE_LABEL, matOf, layersThickness, wallInfoOf, saveWallInfo, applyThickness, isExterior, wallTwins, wallSectionSvg, cmTxt, compositionText } from './wallinfo'
import type { WallInfo } from './types'
import { renderQuote, settingsSync, mergeSettings, worksOf, wallColorOf, PRESETS, FLOORS, PALETTE, totals, eur } from './quote'
import type { RoomWorks } from './quote'
import { Edit3D } from './edit3d'
import { modeRow, Wall3D, type PartAct, type WallPart } from './wall3d'
import { Eq3D, type Eq3DHooks } from './eq3d'
import { Net3D } from './net3d'
import { addPoint, hasRunHeight, removePoint, setRunHeight } from './route'
import { Furn3D } from './furn3d'
import { Group3D } from './group3d'
import { RoomList } from './roomlist'
import { canTurn, groupKind, groupNames } from './group'
import { applyBox, boxOf, canBeColumn, columnNote, keepRound, norm, setFurnDim, setFurnType, type FurnDim } from './furnedit'
import { ceilingOver, hasHeight, isManifold, isWallOut, manifoldIssues, manifoldPlan, MAX_OUTS, MIN_OUTS, outside, outsOf, placeEquipment, setHeight, setMount, SLOPE, usedOuts } from './plumbing'
import { canStraighten, connect, nextReach, setWallDim, straighten, wallDims, wallMode, wallTarget, type WallEdit } from './walls'
import { addAcross, closeRooms, detach, duplicateWall, openPart, removePart, removeWall, suggestPart, type Done } from './build'
import { fitFloors } from './floors'
import { Room3D } from './room3d'
import { duplicateRoom, moveRoom, roomContent, roomSpan } from './rooms'
import { canTidy, giveZone, overlaps, tidyCorner, tidyWalls, type Overlap } from './tidy'
import { flipHinge, flipSide, addNiche, addOpening, applyRect, dimsOf, duplicateNear, noRoomFor, editTarget, removeElement, setDim, setFrench, setKind, toggleTransom, type DimKey, type OpKind } from './edit'
import { setReveal, doorBlockers, frenchOf, settingsOf, wallFrames, roomPoly, archBounds, pointInPoly } from './arch'

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T
const nf = (v: number, d = 2) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d })
const cmR = (v: number) => Math.round(v * 100)
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

let projects: Project[] = loadProjects().filter((p) => !isStaleDemo(p))
registerObjects(projects)
setOnOutline(() => { thumbCache.clear(); editor?.render(); renderTools(); persist() })
projects.forEach(ensureFurniture)
// Démo : la plante était posée devant la porte du séjour
for (const p of projects) if (p.id === DEMO_ID) for (const f of p.furniture ?? []) if (f.type === 'plant' && Math.abs(f.x - 6.55) < 0.01 && Math.abs(f.z - 4.0) < 0.01) f.z = 0.45
if (projects.some((p) => upgradeDemo(p) && (p.updatedAt = new Date().toISOString()))) saveProjects(projects)
let currentId: string | null = localStorage.getItem('bat3d.current')
let tab = 'plan'

const current = () => projects.find((p) => p.id === currentId) ?? null

let syncTimer: number | undefined

// ---------- Annuler / refaire ----------
const undoStack: string[] = [], redoStack: string[] = []
let lastSnap = ''
let snapOf = ''
const snap = (p: Project) => JSON.stringify({ ...p, updatedAt: undefined })

function trackHistory(p: Project | null) {
  if (!p) { lastSnap = ''; snapOf = ''; return }
  const s = snap(p)
  if (snapOf !== p.id) { undoStack.length = 0; redoStack.length = 0; lastSnap = s; snapOf = p.id; return }
  if (s === lastSnap) return
  undoStack.push(lastSnap)
  if (undoStack.length > 80) undoStack.shift()
  redoStack.length = 0
  lastSnap = s
  updateUndoButtons()
}

function restore(s: string) {
  const p = JSON.parse(s) as Project
  const i = projects.findIndex((x) => x.id === p.id)
  if (i < 0) return
  const keep = editor.selected, group = editor.multi, mode = editor.multiMode
  projects[i] = p
  lastSnap = s
  p.updatedAt = new Date().toISOString()
  saveProjects(projects)
  if (cloud.user) cloud.pushProject(p).catch(() => {})
  freshNotes()
  editor.select(null)
  // l'élément en cours de correction reste choisi s'il existe toujours
  if (keep && (editTarget(p, keep) || wallTarget(p, keep) || [...(p.equipments ?? []), ...(p.networks ?? [])].some((e) => e.id === keep) || [...p.rooms, ...(p.furniture ?? []), ...(p.sections ?? []), ...(p.photos ?? [])].some((e) => e.id === keep))) editor.select(keep)
  if (group.length || mode) editor.setGroup(group, mode)
  updateUndoButtons()
  refreshTab()
  renderTools()
}

function undo() { editor.settle(); const p = current(); if (!p || !undoStack.length) return; redoStack.push(lastSnap); restore(undoStack.pop()!) }
function redo() { editor.settle(); const p = current(); if (!p || !redoStack.length) return; undoStack.push(lastSnap); restore(redoStack.pop()!) }
function updateUndoButtons() {
  const u = document.getElementById('undoBtn') as HTMLButtonElement | null, r = document.getElementById('redoBtn') as HTMLButtonElement | null
  if (u) u.disabled = !undoStack.length
  if (r) r.disabled = !redoStack.length
}
window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo() }
})

function persist() {
  const p = current()
  trackHistory(p)
  if (p) p.updatedAt = new Date().toISOString()
  if (tab === 'split') sync3d()
  saveProjects(projects)
  if (currentId) localStorage.setItem('bat3d.current', currentId)
  freshNotes()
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
    let remote = await cloud.fetchProjects()
    for (const r of remote.filter(isStaleDemo)) cloud.removeProject(r.id).catch(() => {})
    remote = remote.filter((r) => !isStaleDemo(r))
    for (const r of remote) {
      const i = projects.findIndex((x) => x.id === r.id)
      ensureFurniture(r)
      mend(r)
      if (upgradeDemo(r)) r.updatedAt = new Date().toISOString()
      if (i < 0) projects.push(r)
      else {
        const mine = projects[i], theirs = (r.updatedAt ?? '') > (mine.updatedAt ?? '')
        if (theirs) {
          projects[i] = r
          if (snapOf === r.id) snapOf = '' // version venue d'ailleurs : elle devient le point de départ de l'historique
        }
        // une pièce reçue de l'iPhone par une seule des deux copies n'est jamais perdue
        if (recoverRooms(projects[i], theirs ? mine : r)) {
          projects[i].updatedAt = new Date().toISOString()
          if (snapOf === r.id) snapOf = ''
        }
      }
    }
    const remoteIds = new Set(remote.map((r) => r.id))
    for (const p of projects) {
      const r = remote.find((x) => x.id === p.id)
      if (!remoteIds.has(p.id) || (p.updatedAt ?? '') > (r?.updatedAt ?? '')) await cloud.pushProject(p)
    }
    projects.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    saveProjects(projects)
    mergeSettings(cloud.cloudSettings)
    uploadMissingMeshes(projects).catch(() => {})
    uploadMissingObjects(projects).catch(() => {})
    uploadMissingPhotos(projects.flatMap((x) => (x.photos ?? []).map((ph) => ph.id))).catch(() => {})
    if (!current() && projects.length) currentId = projects[0].id
    if (snapOf !== (current()?.id ?? '')) trackHistory(current())
    renderProjectSelect()
    refreshTab()
    editor.fit()
    setSyncState('Synchronisé')
  } catch (e) {
    setSyncState('Erreur cloud : ' + (e as Error).message)
  }
}

settingsSync.push = (at, data) => { if (cloud.user) cloud.pushSettings(at, data).catch(() => {}) }

cloud.onUser((u) => {
  const btn = $<HTMLButtonElement>('#loginBtn')
  btn.innerHTML = u ? `<span class="acc-dot">${esc((u.email ?? '?')[0].toUpperCase())}</span><span class="lbl">Mon compte</span>` : `${ic('user')}<span class="lbl">Se connecter</span>`
  btn.title = u ? `Connecté : ${u.email ?? ''}. Touchez pour gérer le compte ou vous déconnecter.` : 'Se connecter pour retrouver vos projets partout'
  if (u) syncAll().then(() => cloud.watchInbox(receiveScan)).catch(() => {})
  else { cloud.stopInbox(); setSyncState('Local (non connecté)') }
})

// ---------- Installation comme application (Chrome, Edge) ----------

type InstallPrompt = Event & { prompt(): Promise<void> }
let installPrompt: InstallPrompt | null = null
function setInstallPrompt(e: InstallPrompt | null) {
  installPrompt = e
  $<HTMLButtonElement>('#installBtn').hidden = !e
}
// Le navigateur n'envoie cet événement que si l'application est installable et pas encore installée
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); setInstallPrompt(e as InstallPrompt) })
window.addEventListener('appinstalled', () => setInstallPrompt(null))
$('#installBtn').addEventListener('click', () => {
  const p = installPrompt
  // Une proposition ne sert qu'une fois : le navigateur en renvoie une si la personne annule
  setInstallPrompt(null)
  p?.prompt().catch(() => {})
})

// ---------- Mise à jour de la page ----------

/** Recharge la page si une version plus récente est en ligne. Une seule fois par version. */
async function reloadIfOutdated(): Promise<boolean> {
  const next = await newerVersion()
  if (!next || sessionStorage.getItem('bat3d.reloaded') === next) return false
  sessionStorage.setItem('bat3d.reloaded', next)
  editor.settle()
  saveProjects(projects)
  location.reload()
  return true
}
/** Version déjà proposée : le message ne revient pas à chaque retour sur la page. */
let offered = ''
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return
  const next = await newerVersion()
  if (!next || next === offered) return
  offered = next
  toast('Une nouvelle version de 3DBat est en ligne.', () => { editor.settle(); saveProjects(projects); location.reload() }, 'refresh', 60000, 'Recharger')
})

// ---------- Scans reçus de l'iPhone ----------

async function receiveScan(raw: unknown, name: string) {
  // une ancienne version pourrait ignorer ce que l'app envoie : la page se met à jour, l'envoi l'attend dans le compte
  if (await reloadIfOutdated()) await new Promise(() => {})
  const p = validateProject(raw)
  await stashMesh(p).catch(() => { delete p.mesh })
  await stashObjects(p).catch(() => {})
  ensureFurniture(p)
  const now = new Date().toISOString()
  p.updatedAt = now
  let replaced = true
  const i = projects.findIndex((x) => x.id === p.id)
  let msg = `Nouveau scan reçu de l’iPhone : « ${p.name || name} »`
  if (i >= 0) {
    const old = projects[i]
    if (old.receivedSig && old.receivedSig === receivedSig(old)) { projects[i] = p; markReceived(p) }
    else {
      replaced = false
      // Projet déjà retouché dans la WebApp : on garde ces retouches et on ajoute les nouvelles pièces et niches.
      const { added, redone } = mergeRooms(old, p)
      if (p.meshInfo) old.meshInfo = p.meshInfo
      const { niches: add, reveals } = mergeDetails(old, p)
      const oids = new Set((old.objects ?? []).map((o) => o.id))
      const addO = (p.objects ?? []).filter((o) => !oids.has(o.id))
      old.objects = [...(old.objects ?? []), ...addO]
      old.updatedAt = now
      const several = (l: string[]) => l.map((n) => `« ${n} »`).join(', ')
      msg = added.length ? `${added.length > 1 ? 'Pièces ajoutées' : 'Pièce ajoutée'} à « ${old.name} » depuis l’iPhone : ${several(added)}`
        : redone.length ? `${redone.length > 1 ? 'Pièces mises à jour' : 'Pièce mise à jour'} dans « ${old.name} » depuis l’iPhone : ${several(redone)}` : addO.length ? `${addO.length} objet${addO.length > 1 ? 's' : ''} scanné${addO.length > 1 ? 's' : ''} reçu${addO.length > 1 ? 's' : ''} pour « ${old.name} » : à poser depuis Mobilier, Objets scannés` : add.length ? `${add.length} niche${add.length > 1 ? 's' : ''} reçue${add.length > 1 ? 's' : ''} de l’iPhone pour « ${old.name} »` : reveals ? `${reveals} embrasure${reveals > 1 ? 's' : ''} reçue${reveals > 1 ? 's' : ''} de l’iPhone pour « ${old.name} »` : `« ${old.name} » renvoyé par l’iPhone (vos retouches sont gardées)`
    }
  } else { markReceived(p); projects.unshift(p) }
  const target = projects.find((x) => x.id === p.id)!
  renderProjectSelect()
  if (!current() || current()!.id === p.id) openProject(p.id)
  if (replaced) target.receivedSig = receivedSig(target)
  saveProjects(projects)
  cloud.pushProject(target).catch(() => {})
  toast(msg, current()?.id === p.id ? null : () => openProject(p.id))
}

// Empreinte du projet reçu, pour savoir s'il a été retouché depuis dans la WebApp
function receivedSig(p: Project): string {
  const str = JSON.stringify({ ...p, updatedAt: undefined, receivedSig: undefined, receivedRooms: undefined, receivedDetails: undefined })
  let h = 5381
  for (let k = 0; k < str.length; k++) h = (h * 33 + str.charCodeAt(k)) | 0
  return `${str.length}:${(h >>> 0).toString(36)}`
}

/** Action proposée par le dernier message : un message dépassé est retiré. */
let toastFor: (() => void) | null = null
function toast(text: string, onOpen: (() => void) | null, icon = 'phone', ms = 12000, action = 'Ouvrir') {
  document.querySelector('.toast')?.remove()
  const t = document.createElement('div')
  // au-dessus de la consigne de tracé quand elle est affichée
  t.className = document.querySelector('.hint.show') ? 'toast up' : 'toast'
  t.innerHTML = `${ic(icon, 18)}<span>${esc(text)}</span>${onOpen ? `<button class="btn primary">${action}</button>` : ''}<button class="ne-x" title="Fermer">${ic('x', 16)}</button>`
  t.querySelector('.btn')?.addEventListener('click', () => { onOpen?.(); t.remove() })
  t.querySelector('.ne-x')!.addEventListener('click', () => t.remove())
  toastFor = onOpen
  // au-dessus des boutons de l'élément choisi dans la 3D
  const bar = [...document.querySelectorAll('.e3d:not([hidden]) .e3d-bar')].find((x) => x.getClientRects().length)
  if (bar) t.style.bottom = `${Math.round(innerHeight - bar.getBoundingClientRect().top + 10)}px`
  document.body.append(t)
  setTimeout(() => t.remove(), ms)
}

async function openPhoneLink() {
  const back = document.createElement('div')
  back.className = 'ne-back'
  back.innerHTML = `<div class="ne-sheet pl-sheet" role="dialog"><div class="ne-head"><h3>${ic('phone')} Connecter mon iPhone</h3><button class="ne-x" title="Fermer">${ic('x')}</button></div><div class="ne-body pl-body"></div></div>`
  const body = back.querySelector('.pl-body') as HTMLElement
  const close = () => back.remove()
  back.querySelector('.ne-x')!.addEventListener('click', close)
  // fermeture par la croix ou Échap seulement (un clic à côté ne ferme plus la fenêtre)
  document.body.append(back)

  if (!cloud.user) {
    body.innerHTML = `<p class="pl-lead">Pour recevoir les scans automatiquement, connectez-vous d’abord à votre compte.</p>
      <div class="ne-foot"><button class="btn primary pl-login">${ic('user')} Se connecter</button></div>`
    body.querySelector('.pl-login')!.addEventListener('click', () => { close(); openLogin({ then: () => openPhoneLink() }) })
    return
  }
  body.innerHTML = `<p class="pl-lead">Préparation du code…</p>`
  try {
    let links = await cloud.listLinks()
    if (!links.length) { await cloud.createLink('iPhone'); links = await cloud.listLinks(); cloud.watchInbox(receiveScan) }
    const token = links[0].token
    const url = `bat3d://link?t=${token}`
    const qr = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0B2E35', light: '#ffffff' } })
    const onIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
    body.innerHTML = `
      <div class="pl-grid">
        <div class="pl-qr">${qr}</div>
        <ol class="pl-steps">
          <li>Ouvrez l’appareil photo de l’iPhone et visez ce code.</li>
          <li>Touchez « Ouvrir dans 3DBat », puis « Connecter ».</li>
          <li>C’est fini : chaque scan arrive ici tout seul, en quelques secondes.</li>
        </ol>
      </div>
      ${onIOS ? `<a class="btn primary lg pl-open" href="${url}">${ic('phone')} Ouvrir dans l’app 3DBat</a>` : ''}
      <p class="pl-note">Ce code permet seulement d’envoyer des scans vers votre compte. Gardez-le pour vous.</p>
      <div class="ne-foot"><button class="btn danger pl-revoke">${ic('trash')} Déconnecter les iPhone liés</button><span class="spacer"></span><button class="btn secondary pl-done">Terminé</button></div>`
    body.querySelector('.pl-done')!.addEventListener('click', close)
    body.querySelector('.pl-revoke')!.addEventListener('click', async () => {
      if (!confirm('Les iPhone liés ne pourront plus envoyer de scans. Continuer ?')) return
      for (const l of links) await cloud.deleteLink(l.token).catch(() => {})
      cloud.watchInbox(receiveScan)
      close()
    })
  } catch (e) {
    body.innerHTML = `<p class="pl-lead">Impossible de préparer le code : ${esc((e as Error).message)}</p>`
  }
}
$('#phoneBtn').addEventListener('click', openPhoneLink)
if (location.search.includes('e2e')) Object.assign(window, { __editor: () => editor, __openAccount: openAccount, __receiveScan: receiveScan, __v3: () => viewer, __unconnected: () => { const p = current(); return p ? unconnectedNetworks(p).map((n) => n.name) : [] }, __clashes: (e = false) => { const p = current(); return p ? networkClashes(p, e).map((c) => `${c.a}/${c.b} @ ${c.at.x.toFixed(2)},${c.at.y.toFixed(2)},${c.at.z.toFixed(2)}`) : [] }, __doorBlockers: () => { const p = current(); return p ? doorBlockers(p).map((b) => ({ ...b, type: p.furniture?.find((f) => f.id === b.furn)?.type })) : [] } })

$('#loginBtn').addEventListener('click', () => {
  if (cloud.user) openAccount()
  else openLogin()
})

// Échap ferme la fenêtre du dessus
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  const backs = document.querySelectorAll<HTMLElement>('.ne-back')
  backs[backs.length - 1]?.querySelector<HTMLButtonElement>('.ne-x')?.click()
})

/** Fenêtre du compte : adresse, synchronisation, déconnexion. */
function openAccount(test?: typeof cloud.user) {
  const u = test ?? cloud.user
  if (!u) return
  const prov = u.providerData.map((d) => d.providerId === 'google.com' ? 'Google' : d.providerId === 'password' ? 'e-mail' : d.providerId).join(', ')
  const back = document.createElement('div')
  back.className = 'ne-back'
  back.innerHTML = `<div class="ne-sheet acc-sheet" role="dialog"><div class="ne-head"><h3>${ic('user')} Mon compte</h3><button class="ne-x" title="Fermer">${ic('x')}</button></div>
    <div class="ne-body">
      <div class="acc-id"><span class="acc-avatar">${esc((u.email ?? '?')[0].toUpperCase())}</span><div><b>${esc(u.email ?? u.displayName ?? 'Compte')}</b><small>Connecté avec ${esc(prov || 'un compte')}</small></div></div>
      <p class="note">Vos projets sont enregistrés sur ce compte et sur cet appareil.</p>
      <button class="btn danger-ghost acc-out">${ic('logout', 16)}Se déconnecter</button>
    </div></div>`
  const close = () => back.remove()
  back.querySelector('.ne-x')!.addEventListener('click', close)
  back.querySelector('.acc-out')!.addEventListener('click', async () => { close(); await cloud.logout(); toast('Vous êtes déconnecté. Les projets restent dans ce navigateur.', null, 'user', 5000) })
  document.body.append(back)
}

const GOOGLE_LOGO = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.4 5.7c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.9-4.7l-7.8-6A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.9-6z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6C6.6 42.6 14.6 48 24 48z"/></svg>'

/** Fenêtre de connexion : Google ou e-mail (mot de passe ou lien). Microsoft est prêt dans cloud.ts mais masqué, choix du propriétaire. */
function openLogin(opts: { then?: () => void; needEmail?: boolean } = {}) {
  document.querySelector('.login-back')?.remove()
  const back = document.createElement('div')
  back.className = 'ne-back login-back'
  back.innerHTML = `<div class="ne-sheet login-sheet" role="dialog" aria-label="Se connecter">
    <div class="ne-head"><h3>${ic('user')} Se connecter</h3><button class="ne-x" title="Fermer">${ic('x')}</button></div>
    <div class="ne-body login-body">
      <p class="login-lead">${opts.needEmail ? 'Pour terminer la connexion, confirmez l’adresse e-mail à laquelle le lien a été envoyé.' : 'Vos projets sont sauvegardés sur votre compte et vous les retrouvez sur tous vos appareils. Sans compte, ils restent dans ce navigateur.'}</p>
      ${opts.needEmail ? '' : `<button class="btn login-prov" data-p="google">${GOOGLE_LOGO}<span>Continuer avec Google</span></button>
      <div class="login-sep"><span>ou avec votre e-mail</span></div>`}
      <label class="login-field"><span>Adresse e-mail</span><input type="email" class="login-email" autocomplete="email" inputmode="email" placeholder="nom@exemple.fr"></label>
      ${opts.needEmail ? '' : `<label class="login-field"><span>Mot de passe</span><span class="pw-wrap"><input type="password" class="login-pw" autocomplete="current-password" placeholder="6 caractères au moins"><button type="button" class="pw-eye" title="Afficher le mot de passe" aria-label="Afficher le mot de passe">${ic('eye', 18)}</button></span></label>`}
      <p class="login-msg" role="status"></p>
      <div class="login-actions">
        ${opts.needEmail ? `<button class="btn primary" data-a="finish">${ic('check')} Terminer la connexion</button>` : `<button class="btn primary" data-a="login">Se connecter</button>
        <button class="btn" data-a="signup">Créer un compte</button>`}
      </div>
      ${opts.needEmail ? '' : `<div class="login-links">
        <button class="linkbtn" data-a="link">${ic('mail', 15)} Recevoir un lien de connexion par e-mail</button>
        <button class="linkbtn" data-a="reset">Mot de passe oublié</button>
      </div>`}
    </div></div>`
  const $$ = <T extends Element>(sel: string) => back.querySelector(sel) as T
  const msg = $$<HTMLElement>('.login-msg')
  const email = $$<HTMLInputElement>('.login-email')
  const pw = back.querySelector('.login-pw') as HTMLInputElement | null
  const close = () => back.remove()
  const say = (text: string, ok = false) => { msg.textContent = text; msg.classList.toggle('ok', ok) }
  const done = () => { close(); opts.then?.() }
  const run = async (btn: HTMLButtonElement, fn: () => Promise<unknown>) => {
    say('')
    back.querySelectorAll('button').forEach((b) => (b.disabled = b === btn ? true : b.disabled))
    try { await fn() } catch (e) { say((e as Error).message) } finally { btn.disabled = false }
  }
  const sent = (kind: 'link' | 'reset') => {
    const body = $$<HTMLElement>('.login-body')
    const addr = email.value.trim()
    const what = kind === 'link' ? 'un lien de connexion' : 'un lien pour choisir votre mot de passe'
    const next = kind === 'link' ? 'Touchez le lien : vous serez connecté directement.' : 'Touchez le lien, choisissez un mot de passe, puis revenez ici pour vous connecter avec.'
    const wrap = document.createElement('div')
    wrap.className = 'login-sent'
    wrap.innerHTML = `<div class="ls-ic">${ic('mail', 28)}</div>
      <h4>E-mail envoyé</h4>
      <p>Nous venons d’envoyer ${what} à <b></b>.</p>
      <ol><li>Ouvrez vos e-mails <b>sur cet appareil</b>. L’envoi peut prendre une minute.</li>
      <li>Pas de message ? Regardez dans les <b>courriers indésirables</b> (expéditeur : noreply@dbat-d2b5d.firebaseapp.com).</li>
      <li>${next}</li></ol>
      <div class="login-actions"><button class="btn" data-s="back">Retour</button><button class="btn primary" data-s="again">Renvoyer l’e-mail</button></div>`
    wrap.querySelector('p b')!.textContent = addr
    const prev = [...body.children] as HTMLElement[]
    prev.forEach((el) => (el.hidden = true))
    body.append(wrap)
    wrap.querySelector<HTMLButtonElement>('[data-s="back"]')!.onclick = () => { wrap.remove(); prev.forEach((el) => (el.hidden = false)) }
    const again = wrap.querySelector<HTMLButtonElement>('[data-s="again"]')!
    again.onclick = async () => {
      again.disabled = true
      try { kind === 'link' ? await cloud.sendLink(addr) : await cloud.resetPassword(addr); again.textContent = 'Renvoyé ✓' }
      catch (e) { again.textContent = (e as Error).message.slice(0, 60) }
      setTimeout(() => { again.disabled = false; again.textContent = 'Renvoyer l’e-mail' }, 20000)
    }
  }
  const needMail = () => { if (!email.value.trim()) { say('Saisissez votre adresse e-mail.'); email.focus(); return true } return false }
  back.querySelector('.ne-x')!.addEventListener('click', close)
  const eye = back.querySelector<HTMLButtonElement>('.pw-eye')
  eye?.addEventListener('click', (e) => {
    e.preventDefault()
    if (!pw) return
    const show = pw.type === 'password'
    pw.type = show ? 'text' : 'password'
    eye.innerHTML = ic(show ? 'eyeOff' : 'eye', 18)
    const t = show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
    eye.title = t; eye.setAttribute('aria-label', t)
    pw.focus()
  })
  // fermeture par la croix ou Échap seulement (un clic à côté ne ferme plus la fenêtre)
  back.querySelectorAll<HTMLButtonElement>('.login-prov').forEach((b) => b.addEventListener('click', () => run(b, async () => {
    const r = b.dataset.p === 'google' ? await cloud.login() : await cloud.loginMicrosoft()
    if (r) done()
  })))
  back.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) => b.addEventListener('click', () => run(b, async () => {
    const a = b.dataset.a
    if (needMail()) return
    if (a === 'finish') { if (await cloud.finishLink(email.value.trim()) === 'done') done(); return }
    if (a === 'link') { await cloud.sendLink(email.value); sent('link'); return }
    if (a === 'reset') { await cloud.resetPassword(email.value); sent('reset'); return }
    if (!pw?.value) { say('Saisissez votre mot de passe.'); pw?.focus(); return }
    if (a === 'signup') await cloud.signupEmail(email.value, pw.value)
    else await cloud.loginEmail(email.value, pw.value)
    done()
  })))
  back.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close()
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') (back.querySelector('[data-a="finish"], [data-a="login"]') as HTMLButtonElement).click()
  })
  document.body.append(back)
  setTimeout(() => (opts.needEmail ? email : null)?.focus(), 50)
}

// retour depuis un lien de connexion reçu par e-mail
cloud.finishLink().then((r) => {
  if (r === 'done') toast('Vous êtes connecté.', null, 'check', 5000)
  if (r === 'need-email') openLogin({ needEmail: true })
}).catch((e) => toast('Connexion impossible : ' + (e as Error).message, null, 'user', 10000))

$('#deleteBtn').addEventListener('click', () => {
  const p = current()
  if (!p || !confirm(`Supprimer le projet « ${p.name} » ?`)) return
  projects = projects.filter((x) => x.id !== p.id)
  cloud.removeProject(p.id).catch(() => {})
  openProject(projects[0]?.id ?? null)
  saveProjects(projects)
})

const editor = new PlanEditor($('#planHost'), current, () => { shutRooms(); persist(); editor.render(); renderInspector() })
editor.onNotice = (msg) => { if (msg) toast(msg, null, 'network', 5000) }
let viewer: Viewer3D | null = null
let viewerProject: string | null = null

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
  if (typeof renderTools === 'function') renderTools()
}

function addProject(p: Project) {
  ensureFurniture(p)
  const i = projects.findIndex((x) => x.id === p.id)
  if (i >= 0) projects[i] = p
  else projects.unshift(p)
  openProject(p.id)
  persist()
}

$('#projectSelect').addEventListener('change', (e) => openProject((e.target as HTMLSelectElement).value))
function openDemo() {
  if (projects.some((x) => x.id === DEMO_ID)) { openProject(DEMO_ID); return }
  addProject(demoProject())
}
$('#demoBtn').addEventListener('click', openDemo)

// Bouton « Ajouter » sur le plan (surtout utile sur téléphone, où les outils sont sous le plan)
$('#addFab').addEventListener('click', () => {
  // vue double sur iPad : le bouton ouvre le panneau d'outils complet (plan, électricité, eau)
  if (tab === 'split') { showTools(!$('main').classList.contains('tools-open')); return }
  const back = document.createElement('div')
  back.className = 'ne-back'
  const groups = [...new Set(FURNITURE.map((f) => f.group))]
  back.innerHTML = `<div class="ne-sheet add-sheet" role="dialog"><div class="ne-head"><h3>${ic('plus')} Ajouter</h3><button class="ne-x" title="Fermer">${ic('x')}</button></div>
    <div class="ne-body">
      <div class="ne-step">Sur un mur</div>
      <div class="add-grid">
        <button data-add="opening" data-cat="window">${ic('window', 22)}Fenêtre</button>
        <button data-add="opening" data-cat="door">${ic('door', 22)}Porte</button>
        <button data-add="opening" data-cat="french">${ic('french', 22)}Porte-fenêtre 2 vantaux</button>
        <button data-add="opening" data-cat="opening">${ic('bay', 22)}Baie libre</button>
        <button data-add="opening" data-cat="opening" data-posts="4">${ic('claustra', 22)}Claustra (poteaux)</button>
        <button data-add="niche">${ic('niche', 22)}Niche</button>
      </div>
      <div class="ne-step">Un mur, une pièce</div>
      <div class="add-grid"><button data-add="wall">${ic('wall', 22)}Ajouter un mur</button>${strayCount() ? `<button data-add="clean">${ic('sparkles', 22)}Nettoyer les petits murs (${strayCount()})</button>` : ''}<button data-add="room">${ic('square', 22)}Dessiner une pièce</button><button data-add="photo">${ic('camera', 22)}Photo</button></div>
      <div class="ne-step">Objets scannés</div>
      <div class="add-grid">${library().map((o) => `<button data-add="furniture" data-type="scan:${o.id}">${furnThumb(`scan:${o.id}`)}${esc(o.name)}</button>`).join('')}<button data-add="glb">${ic('upload', 22)}Importer un GLB</button></div>
      ${groups.map((g) => `<div class="ne-step">${esc(g)}</div><div class="add-grid">${FURNITURE.filter((f) => f.group === g).map((f) => `<button data-add="furniture" data-type="${f.type}">${furnThumb(f.type)}${esc(f.label)}</button>`).join('')}</div>`).join('')}
    </div></div>`
  const close = () => back.remove()
  back.querySelector('.ne-x')!.addEventListener('click', close)
  back.addEventListener('click', (e) => { if (e.target === back) close() })
  back.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) => b.addEventListener('click', () => {
    document.querySelector<HTMLButtonElement>('.layer-switch button[data-layer="archi"]')?.click()
    const k = b.dataset.add!
    if (k === 'opening') editor.setTool({ kind: 'opening', cat: b.dataset.cat as OpKind, posts: b.dataset.posts ? +b.dataset.posts : undefined })
    else if (k === 'furniture') editor.setTool({ kind: 'furniture', type: b.dataset.type! })
    else if (k === 'photo') { close(); pickPhoto(); return }
    else if (k === 'clean') { close(); cleanUI(); return }
    else if (k === 'glb') { close(); pickGLB(); return }
    else editor.setTool({ kind: k as 'room' | 'niche' | 'wall' })
    renderTools()
    updateHint()
    close()
  }))
  document.body.append(back)
})
$('#newBtn').addEventListener('click', () => {
  const name = prompt('Nom du projet ?', 'Mon projet')
  if (name === null) return
  addProject({ format: 'bat3d', version: 1, id: crypto.randomUUID(), name: name || 'Mon projet', createdAt: new Date().toISOString(), rooms: [], equipments: [], networks: [], furniture: [], sections: [] })
  document.querySelector<HTMLButtonElement>('.layer-switch button[data-layer="archi"]')!.click()
  editor.setTool({ kind: 'room' })
  renderTools()
})
$('#demoBtn2').addEventListener('click', openDemo)
/** Dit ce qui est revenu avec le fichier, et surtout ce qui manque. */
function tellRestored(p: Project, r: Restored) {
  const lost = [
    isEmpty(r.missing) ? '' : `Absent du fichier et de cet appareil : ${assetsText(r.missing, p)}. Refaites une sauvegarde depuis l’appareil d’origine.`,
    isEmpty(r.unsaved) ? '' : `Non enregistré sur cet appareil (fichier abîmé ou mémoire pleine) : ${assetsText(r.unsaved, p)}.`,
  ].filter(Boolean)
  if (lost.length) toast(`« ${p.name} » est importé, mais incomplet. ${lost.join(' ')}`, null, 'alert', 60000)
  else if (r.backup) toast(`« ${p.name} » est restauré${isEmpty(r.joined) ? '' : `, avec ${assetsText(r.joined)}`}.`, null, 'check', 8000)
}
const onImport = async (e: Event) => {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const p = validateProject(JSON.parse(await file.text()))
    // la question vient avant de ranger quoi que ce soit : refuser ne change rien au projet présent
    if (projects.some((x) => x.id === p.id) && !confirm(`Le projet « ${p.name} » existe déjà. Le remplacer par le fichier importé ?`)) return
    const got = await restoreAssets(p)
    thumbCache.clear()
    addProject(p)
    tellRestored(p, got)
    if (got.backup) return
    const big = p.rooms.length === 1 && (roomMetrics(p.rooms[0]).floorArea ?? 0) > 30
    if (big || got.gotMesh) setTimeout(() => alert([
      big ? `Le scan contient une seule grande pièce. Touchez-la puis « Découper en pièces » pour la séparer en pièces.` : '',
      got.gotMesh ? `Le maillage LiDAR est reçu. Dans Construire, touchez « Détecter niches et corniches ».` : '',
    ].filter(Boolean).join('\n\n')), 300)
  } catch (err) {
    alert((err as Error).message)
  }
}
$<HTMLInputElement>('#importInput').addEventListener('change', onImport)
$<HTMLInputElement>('#importInput2').addEventListener('change', onImport)

// ---------- Onglets ----------

document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) =>
  b.addEventListener('click', () => {
    const was = tab
    tab = b.dataset.tab!
    const on = tab === 'split' ? ['tab-plan', 'tab-view3d'] : [`tab-${tab}`]
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b))
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', on.includes(t.id)))
    $('main').classList.toggle('split', tab === 'split')
    showTools(false)
    placeInspector()
    if (was === 'split' && tab !== 'split') leaveSplit()
    refreshTab()
    if (was !== 'split' && tab === 'split') enterSplit()
    // la place du plan change entre le plan seul et la vue double : on recadre
    if ((tab === 'plan' || tab === 'split') && planLayout !== tab) { planLayout = tab; editor.fit() }
  }),
)

function refreshTab() {
  registerObjects(projects)
  const p = current()
  if (tab === 'plan' || tab === 'split') editor.render()
  if (tab === 'view3d' || tab === 'split') refresh3d()
  if (tab === 'sections') renderSections()
  if (tab === 'metres') renderMetres()
  if (tab === 'quote') { $('#quoteNote').innerHTML = overlapNote(); bindOverlap($('#quoteNote')); if (p) renderQuote($('#quote'), p, persist, () => showAfter(true)); else $('#quote').innerHTML = '' }
  if (tab === 'export') renderExports()
  warnOverlap()
}

function refresh3d() {
  const p = current()
  const first = !viewer
  viewer ??= new Viewer3D($('#view3dHost'))
  if (first) {
    edit3d = makeEdit3D(viewer)
    wall3d = makeWall3D(viewer)
    eq3d = new Eq3D(viewer, $('#view3dHost'), techHooks)
    net3d = new Net3D(viewer, $('#view3dHost'), techHooks)
    furn3d = makeFurn3D(viewer)
    group3d = makeGroup3D(viewer)
    room3d = makeRoom3D(viewer)
    viewer.onFrame = () => { edit3d!.place(); wall3d!.place(); eq3d!.place(); net3d!.place(); furn3d!.place(); group3d!.place(); room3d!.place() }
    Object.assign(window, { __edit3d: edit3d, __wall3d: wall3d, __eq3d: eq3d, __net3d: net3d, __furn3d: furn3d, __group3d: group3d, __room3d: room3d })
    viewer.onAdd = (id) => { renderWallSheet($('#wallSheet'), null); editor.toggle(id); syncEdit() }
    viewer.onTechPick = (id) => { renderWallSheet($('#wallSheet'), null); editor.select(id); syncEdit(true) }
    viewer.onFurnPick = (id) => { renderWallSheet($('#wallSheet'), null); editor.select(id); syncEdit(true) }
    viewer.onOpPick = (id) => {
      if (!id && !edit3d?.active && !eq3d?.active && !net3d?.active && !furn3d?.active && !group3d?.active && !room3d?.active) return // un mur en cours de correction : onWallPick décide
      if (id) renderWallSheet($('#wallSheet'), null)
      editor.select(id)
      syncEdit(true)
    }
    viewer.onWallPick = (id, at) => { // vue double : la fiche est à gauche
      if (tab === 'split') return
      if (wall3d?.active) { if (id !== wall3d.id) { editor.select(id); syncEdit(true) } else viewer!.highlight(id); return }
      wallTouch = id && at ? { id, at } : null
      renderWallSheet($('#wallSheet'), id)
    }
    let idle = true
    $('#view3dHost').addEventListener('pointerdown', () => { idle = !anyEdit() && !$('#wallSheet').classList.contains('show') }, true)
    // toucher le sol referme d'abord ce qui est ouvert ; sinon il choisit la pièce
    viewer.onFloorPick = (id) => { if (idle && tab === 'view3d') { editor.select(id); syncEdit() } }
    viewer.onPhotoPick = (id) => { openPhotoViewer(id) }
    viewer.onRoomPick = (id) => renderFinishSheet($('#wallSheet'), id)
    viewer.onPick = (id) => {
      editor.stack = viewer!.stack.filter((x) => !current()?.rooms.some((r) => r.id === x))
      editor.select(id)
      const c = viewer!.selectionCenter()
      if (c) editor.reveal(c)
      syncEdit(true)
    }
  }
  ;(window as unknown as { __v3d: Viewer3D }).__v3d = viewer
  const changedProj = first || viewerProject !== p?.id
  viewer.setHidden(hiddenRooms(), false)
  viewer.show(p, changedProj)
  viewerProject = p?.id ?? null
  roomList.render()
  insetPanel()
  // l'élément choisi sur le plan reste mis en valeur en 3D
  if (tab === 'split' || !$('#wallSheet').classList.contains('show')) viewer.highlight(picked())
  syncEdit()
  const lb = $<HTMLButtonElement>('#v3dLidar')
  lb.hidden = !p?.meshInfo
  if (changedProj) { lidarOn = false; lb.classList.remove('active'); viewer.setLidar(null) }
  $('#v3dFlat').hidden = !p?.meshInfo && p?.id !== DEMO_ID
  if (changedProj) setFlat(false)
  updateCutRanges()
}

// ---------- Correction des ouvertures et des niches dans la 3D ----------

let edit3d: Edit3D | null = null
let wall3d: Wall3D | null = null
let eq3d: Eq3D | null = null
let net3d: Net3D | null = null
let furn3d: Furn3D | null = null
let group3d: Group3D | null = null
let room3d: Room3D | null = null
const anyEdit = () => [edit3d, wall3d, eq3d, net3d, furn3d, group3d, room3d].some((x) => x?.active)
/** Élément choisi, ou liste des éléments choisis ensemble. */
const picked = () => (editor.multi.length ? editor.multi : editor.selected)
/** Dernier mur touché en 3D, et l'endroit : une ouverture ajoutée se place là. */
let wallTouch: { id: string; at: { x: number; z: number } } | null = null

function makeEdit3D(v: Viewer3D) {
  const redraw = () => { if (tab === 'split') editor.render(); refresh3d() }
  const done = (id: string | null) => { persist(); editor.select(id); redraw() }
  return new Edit3D(v, $('#view3dHost'), {
    commit: () => { persist(); if (tab === 'split') renderInspector(); redraw() },
    live: () => { if (tab === 'split') editor.render() },
    close: () => { editor.select(null); syncEdit() },
    remove: (id) => { const p = current(); if (p) { removeElement(p, id); done(null); toast('Élément supprimé. « Annuler » (Ctrl+Z) le rétablit.', null, 'trash', 5000) } },
    duplicate: (id) => { const p = current(); if (!p) return; const n = duplicateNear(p, id); if (n) { done(n.id); edit3d!.focus(); if (n.elsewhere) edit3d!.say('Ce mur est plein : copie posée sur un mur proche.') } else edit3d!.say('Aucun mur n’a la place pour une copie.') },
    setKind: (id, k) => { const p = current(); if (p) { setKind(p, id, k); done(id) } },
    hinge: (id) => { const p = current(); if (p) { flipHinge(p, id); done(id) } },
    side: (id) => { const p = current(); if (p) { flipSide(p, id); done(id) } },
    undo, redo,
    history: () => ({ undo: !!undoStack.length, redo: !!redoStack.length }),
  })
}

function makeWall3D(v: Viewer3D) {
  return new Wall3D(v, $('#view3dHost'), {
    commit: () => { shutRooms(); persist(); if (tab === 'split') { renderInspector(); editor.render() } refresh3d() },
    live: () => { if (tab === 'split') editor.render() },
    close: () => { editor.select(null); syncEdit() },
    mode: setWallMode,
    tidy: tidyUI,
    remove: (id) => wallDo(id, 'del'),
    duplicate: dupWall,
    part: (v, live) => { if (v === 'start') startPart(wall3d!.id!); else setPart(v, !!live, false) },
    partAct: (a) => partDo(a),
    sheet: (id) => { if (tab === 'split') { openWallSheetModal(id); return } editor.select(null); syncEdit(); viewer?.highlight(id); renderWallSheet($('#wallSheet'), id) },
    undo, redo,
    history: () => ({ undo: !!undoStack.length, redo: !!redoStack.length }),
  })
}

/** Équipements et tracés : mêmes suites à donner. */
const techHooks: Eq3DHooks = {
  commit: () => { persist(); if (tab === 'split') { renderInspector(); editor.render() } refresh3d() },
  live: () => { if (tab === 'split') editor.render() },
  close: () => { editor.select(null); syncEdit() },
  remove: (id) => { editor.select(id); editor.deleteSelected(); refresh3d(); toast('Élément supprimé. « Annuler » (Ctrl+Z) le rétablit.', null, 'trash', 5000) },
  duplicate: (id) => { editor.select(id); editor.duplicateSelected(); refresh3d() },
  undo: () => undo(), redo: () => redo(),
  history: () => ({ undo: !!undoStack.length, redo: !!redoStack.length }),
}

function makeFurn3D(v: Viewer3D) {
  const redraw = () => { if (tab === 'split') { renderInspector(); editor.render() } refresh3d() }
  return new Furn3D(v, $('#view3dHost'), {
    commit: () => { persist(); redraw() },
    live: () => { if (tab === 'split') editor.render() },
    close: () => { editor.select(null); syncEdit() },
    remove: (id) => { editor.select(id); editor.deleteSelected(); refresh3d(); toast('Meuble supprimé. « Annuler » (Ctrl+Z) le rétablit.', null, 'trash', 5000) },
    duplicate: (id) => { editor.select(id); editor.duplicateSelected(); redraw() },
    more: multiUI,
    undo, redo,
    history: () => ({ undo: !!undoStack.length, redo: !!redoStack.length }),
  })
}

function makeGroup3D(v: Viewer3D) {
  return new Group3D(v, $('#view3dHost'), {
    commit: () => { shutRooms(); techHooks.commit() }, live: techHooks.live, close: techHooks.close, undo, redo, history: techHooks.history,
    remove: removeMulti,
    busy: () => editor.grouping,
    duplicate: () => { editor.duplicateSelected(); refresh3d() },
    turn: () => { editor.rotateSelected(90); refresh3d() },
  })
}
function makeRoom3D(v: Viewer3D) {
  return new Room3D(v, $('#view3dHost'), {
    commit: () => { shutRooms(); techHooks.commit() }, live: techHooks.live, close: techHooks.close, undo, redo, history: techHooks.history,
    remove: (id) => { editor.select(id); editor.deleteSelected(); refresh3d() },
    duplicate: dupRoom, turn: turnRoom,
  })
}

// ---------- Pièce entière ----------

/** Une pièce déplacée change ce qui se recouvre : le sol et les avertissements sont recalculés. */
function roomDone(id: string, msg: string, icon: 'copy' | 'rotate') {
  shutRooms()
  persist()
  editor.select(id)
  renderTools()
  if (tab === 'view3d' || tab === 'split') { refresh3d(); syncEdit() }
  toast(msg, undo, icon, 8000, 'Annuler')
}
function dupRoom(id: string) {
  const p = current(), n = p && duplicateRoom(p, id)
  if (!p || !n) return
  roomDone(n, `Copie créée : «\u00a0${p.rooms.find((r) => r.id === n)!.name}\u00a0». Tirez la croix pour la placer.`, 'copy')
  editor.showRoom(n)
  if (room3d?.active) room3d.focus()
}
function turnRoom(id: string, deg: number) {
  const p = current()
  if (!p || !moveRoom(p, id, { x: 0, z: 0 }, deg)) return
  roomDone(id, `Pièce tournée de ${deg}°.`, 'rotate')
}
function removeMulti() {
  const n = editor.multi.length
  editor.deleteSelected()
  if (tab !== 'plan') refresh3d()
  toast(`${n > 1 ? `${n} éléments supprimés` : 'Élément supprimé'}.`, undo, 'trash', 8000, 'Annuler')
}
/** Bouton « Plusieurs » : commence le choix, ou l'arrête. */
function multiUI() {
  if (editor.multiMode) editor.select(null)
  else { renderWallSheet($('#wallSheet'), null); editor.startMulti() }
  syncEdit()
}

/** Passe de la fiche du mur à ses poignées, dans la 3D. */
function editWall3d(id: string) {
  renderWallSheet($('#wallSheet'), null)
  editor.select(id)
  syncEdit(true)
}
/** « Ce mur seul » ou « Avec ses voisins », pour les poignées et les cotes du plan et de la 3D. */
function setWallMode(alone: boolean) {
  wallMode.alone = alone
  editor.render()
  if (tab === 'plan' || tab === 'split') renderInspector()
  syncEdit()
}
/** Correction d'un mur depuis un bouton ou un champ. */
function changeWall(id: string, f: (p: Project, t: NonNullable<ReturnType<typeof wallTarget>>) => WallEdit) {
  const p = current(), t = p && wallTarget(p, id, wallMode.alone)
  if (!p || !t) return
  const r = f(p, t)
  shutRooms()
  persist()
  document.querySelector('.toast')?.remove()
  if (r.limit) toast(`${r.limit}.`, null, 'wall', 5000)
}

// ---------- Supprimer, couper, ouvrir un mur ----------

/** Une cloison ajoutée qui ferme une pièce la partage en deux. */
function shutRooms() {
  const p = current()
  if (!p) return
  const made = closeRooms(p)
  fitFloors(p)
  if (made.length) setTimeout(() => toast(`Pièce partagée en deux : « ${made[0]} » est créée, vous pouvez la renommer.`, undo, 'wall', 9000, 'Annuler'))
}
/** Choix d'une partie du mur, montré à la fois sur le plan et dans la 3D. */
function setPart(v: WallPart | null, live = false, to3d = true) {
  editor.part = v
  if (to3d || !v) wall3d?.setPart(v)
  if (tab !== 'view3d') editor.render()
  const w = document.querySelector<HTMLInputElement>('#pW')
  if (v && w) w.value = String(Math.round((v.s1 - v.s0) * 100))
  else if (!live) renderInspector()
}
function startPart(id: string) {
  const p = current(), f = p && wallFrames(p).find((x) => x.w.id === id)
  if (!p || !f) return
  // autour de l'endroit touché, sinon au milieu
  const at = [viewer?.lastAt, editor.lastAt].map((q) => q && ({ s: (q.x - f.a.x) * f.u.x + (q.z - f.a.z) * f.u.z, d: Math.abs((q.x - f.a.x) * f.n.x + (q.z - f.a.z) * f.n.z) })).filter((x) => x && x.d < 0.45 && x.s > -0.1 && x.s < f.L + 0.1)
  const hit = tab === 'plan' ? at[at.length - 1] : at[0]
  setPart(suggestPart(p, id, hit ? hit.s : f.L / 2))
}
function partDo(a: PartAct) { if (editor.selected && editor.part) wallDo(editor.selected, a, editor.part) }
function wallDo(id: string, a: PartAct | 'del', v: WallPart = { s0: 0, s1: 0 }) {
  const p = current()
  if (!p) return
  const r: Done = a === 'del' ? removeWall(p, id) : a === 'cut' ? removePart(p, id, v.s0, v.s1) : a === 'detach' ? detach(p, id, v.s0, v.s1) : openPart(p, id, v.s0, v.s1, a === 'posts')
  if (!r.ok) { if (wall3d?.active) wall3d.say(`${r.why}. Déplacez la limite.`); else toast(`${r.why}. Déplacez la limite.`, null, 'wall', 6000); return }
  editor.part = null
  wall3d?.setPart(null)
  const gone = [r.gone.ops ? `${r.gone.ops} ouverture${r.gone.ops > 1 ? 's' : ''}` : '', r.gone.eqs ? `${r.gone.eqs} appareillage${r.gone.eqs > 1 ? 's' : ''}` : ''].filter(Boolean).join(' et ')
  persist()
  editor.select(a === 'del' || a === 'cut' ? null : r.id)
  renderTools()
  if (tab === 'view3d' || tab === 'split') { refresh3d(); syncEdit() }
  if (a === 'del' || a === 'cut') toast(`${a === 'del' ? 'Mur supprimé' : 'Partie supprimée'}${gone ? `, avec ${gone}` : ''}.`, undo, 'trash', 8000, 'Annuler')
  else if (gone) toast(`Retiré à cet endroit : ${gone}.`, undo, 'wall', 8000, 'Annuler')
}
/** Copie parallèle du mur, prête à être tirée à sa place ; elle partage la pièce une fois posée. */
function dupWall(id: string) {
  const p = current()
  if (!p) return
  const n = duplicateWall(p, id)
  if (!n) { toast('Pas assez de place dans la pièce pour une copie.', null, 'wall', 5000); return }
  persist()
  editor.select(n)
  renderTools()
  if (tab === 'view3d' || tab === 'split') { refresh3d(); syncEdit() }
  toast('Mur dupliqué. Tirez la copie à sa place.', undo, 'copy', 8000, 'Annuler')
}
/** Nombre de petits murs parasites que le nettoyage peut retirer. */
let strayKey = '', strayN = 0
function strayCount() {
  const p = current()
  if (!p) return 0
  const q = { format: p.format, rooms: p.rooms, niches: p.niches, openingProps: p.openingProps }, k = JSON.stringify(q)
  if (k !== strayKey) { strayKey = k; strayN = tidyWalls(JSON.parse(k) as Project) }
  return strayN
}
/** Remplace les petits murs d'un coin par un coin franc. */
function tidyUI(id: string) {
  const p = current()
  if (!p) return
  const n = tidyCorner(p, id)
  if (!n) { toast('Ce coin ne peut pas être simplifié davantage.', null, 'wall', 5000); return }
  afterTidy()
  toast(`Coin simplifié : ${n > 1 ? `${n} petits murs` : '1 petit mur'} en moins.`, undo, 'sparkles', 9000, 'Annuler')
}
function afterTidy() {
  const p = current()
  if (p) fitFloors(p)
  persist()
  editor.select(null)
  renderTools()
  if (tab === 'view3d' || tab === 'split') { refresh3d(); syncEdit() }
}

// ---------- Pièces scannées deux fois au même endroit ----------

let overKey = '', overList: Overlap[] = []
function overlapList(): Overlap[] {
  const p = current()
  if (!p) return []
  const k = JSON.stringify(p.rooms.map((r) => [r.id, r.name, r.floors, r.walls]))
  if (k !== overKey) { overKey = k; overList = overlaps(p) }
  return overList
}
const m2 = (v: number) => `${v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`
/** Avertissement affiché sur le plan, les métrés et le devis. */
function overlapNote() {
  const o = overlapList()[0]
  return o ? `<div class="overlap-note"><p>${ic('layers', 18)}<span><b>${esc(o.names[0])}</b> et <b>${esc(o.names[1])}</b> se recouvrent : ${m2(o.area)} comptés deux fois dans les surfaces et le devis.</span></p><button class="btn primary" data-overlap>Corriger</button></div>` : ''
}
const warned = new Set<string>()
/** À l'ouverture d'un projet, une seule fois : propose de corriger les pièces qui se recouvrent. */
function warnOverlap() {
  const p = current(), o = overlapList()[0]
  if (!p || !o || warned.has(p.id) || ['plan', 'split', 'metres', 'quote'].includes(tab)) return
  warned.add(p.id)
  toast(`${o.names[0]} et ${o.names[1]} se recouvrent sur ${m2(o.area)}.`, overlapUI, 'layers', 15000, 'Corriger')
}
let shownNotes = ''
const wallNotes = () => (layer === 'archi' ? `${overlapNote()}|${strayCount()}` : '')
/** Après chaque modification : l'avertissement de recouvrement suit le plan, et un message qui proposait d'annuler l'étape d'avant disparaît. */
function freshNotes() {
  const stale = wallNotes() !== shownNotes
  if (toastFor === undo || (toastFor === overlapUI && stale)) { document.querySelector('.toast')?.remove(); toastFor = null }
  if (stale) renderTools()
}
function bindOverlap(host: HTMLElement) { host.querySelector<HTMLButtonElement>('[data-overlap]')?.addEventListener('click', overlapUI) }
function overlapUI() {
  const p = current(), o = overlapList()[0]
  if (!p || !o) return
  const total = (q: Project) => q.rooms.reduce((s, r) => s + (roomMetrics(r).floorArea ?? 0), 0)
  // aperçu : le plan obtenu selon la pièce qui garde la zone
  const tries = [[0, 1], [1, 0]].flatMap(([a, b], i) => {
    const q = JSON.parse(JSON.stringify({ ...p, scan: undefined, photos: undefined, sections: [], sheets: undefined })) as Project
    if (!giveZone(q, o.rooms[a], o.rooms[b])) return []
    fitFloors(q)
    const fs = 0.34, B = planBox(q, fs, false)
    return [{ a, b, i, total: total(q), svg: `<svg viewBox="${B.x} ${B.y} ${B.w} ${B.h}" aria-hidden="true">${planSvg(q, { fs, sel: o.rooms[a], dims: false, sections: false, furniture: false })}</svg>` }]
  })
  if (!tries.length) { toast('Ces deux pièces ne peuvent pas être séparées automatiquement.', null, 'wall', 6000); return }
  document.querySelector('.toast')?.remove()
  const back = document.createElement('div')
  back.className = 'ne-back'
  back.innerHTML = `<div class="ne-sheet ov-sheet" role="dialog" aria-label="Pièces qui se recouvrent"><div class="ne-head"><h3>${ic('layers')} À quelle pièce appartient ce passage ?</h3><button class="ne-x" title="Fermer">${ic('x')}</button></div>
    <div class="ne-body"><p>Les scans de ${esc(o.names[0])} et ${esc(o.names[1])} se recouvrent sur ${m2(o.area)}. Les murs en double seront réunis. Surface totale : ${m2(total(p))} aujourd'hui, ${m2(tries[0].total)} après.</p>
    <div class="ov-choices">${tries.map((t) => `<button data-t="${t.i}">${t.svg}<b>${esc(o.names[t.a])}</b><span>${t.i === 0 ? 'Conseillé : un mur le sépare déjà' : `${esc(o.names[t.b])} s'arrête à sa limite`}</span></button>`).join('')}</div></div></div>`
  const close = () => { back.remove(); removeEventListener('keydown', esc1, true) }
  const esc1 = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
  addEventListener('keydown', esc1, true)
  back.querySelector('.ne-x')!.addEventListener('click', close)
  back.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((x) => (x.onclick = () => {
    const t = tries.find((k) => k.i === +x.dataset.t!)!
    close()
    giveZone(p, o.rooms[t.a], o.rooms[t.b])
    afterTidy()
    refreshTab()
    toast(`Le passage appartient à ${o.names[t.a]}. Total : ${m2(t.total)}.`, undo, 'sparkles', 9000, 'Annuler')
  }))
  document.body.append(back)
}

function cleanUI() {
  const p = current()
  if (!p) return
  const n = tidyWalls(p)
  fitFloors(p)
  persist()
  editor.select(null)
  renderTools()
  if (tab === 'split') refresh3d()
  toast(n > 1 ? `${n} petits murs retirés, leurs coins sont refermés.` : 'Petit mur retiré, son coin est refermé.', undo, 'sparkles', 9000, 'Annuler')
}

/** Montre les poignées de l'élément choisi, ou les retire. */
function syncEdit(focus = false) {
  if (!viewer || !edit3d || !wall3d || !eq3d || !net3d || !furn3d || !group3d) return
  const on = (tab === 'view3d' || tab === 'split') && viewer.mode === 'orbit' && !viewer.after && viewer.split == null
  const p = current(), id = on && !viewer.hides(editor.selected) ? editor.selected : null, wall = !!p?.rooms.some((r) => r.walls.some((w) => w.id === id))
  edit3d.target(p, wall ? null : id, focus)
  wall3d.target(p, wall ? id : null, focus)
  if (!editor.part) wall3d.setPart(null)
  eq3d.target(p, id, focus)
  net3d.target(p, id, focus)
  furn3d.target(p, id, focus)
  group3d.target(p, on ? editor.multi : [], on && editor.multiMode)
  room3d?.target(p, id, focus)
  // les poignées de la pièce passent avant l'avertissement, qui reste écrit sur le plan
  if (room3d?.active && toastFor === overlapUI) { document.querySelector('.toast')?.remove(); toastFor = null }
  viewer.multi = editor.multiMode
  const editing = anyEdit()
  $('#view3dHost').parentElement?.classList.toggle('editing', editing)
  viewer.setDimsHidden(editing)
}

/** Boutons « ajouter ici » de la fiche du mur, dans la 3D. */
function addOnWall3d(kind: OpKind | 'niche' | 'wall', wallId: string) {
  const p = current(), f = p && wallFrames(p).find((x) => x.w.id === wallId)
  if (!p || !f) return
  const at = wallTouch?.id === wallId ? wallTouch.at : null
  const s = at ? (at.x - f.a.x) * f.u.x + (at.z - f.a.z) * f.u.z : f.L / 2
  const id = kind === 'wall' ? addAcross(p, wallId, s) : kind === 'niche' ? addNiche(p, wallId, s) : addOpening(p, wallId, s, kind)
  if (!id) { toast(kind === 'wall' ? 'Pas assez de place sur ce mur.' : noRoomFor(p, wallId, kind), null, 'wall', 6000); return }
  renderWallSheet($('#wallSheet'), null)
  persist()
  editor.select(id)
  refresh3d()
  if (kind === 'wall') wall3d?.focus(); else edit3d?.focus()
}

// ---------- Vue double (plan à gauche, 3D à droite ; l'un sous l'autre quand l'écran est en hauteur) ----------

/** iPad : pas de colonne d'outils, les deux vues prennent toute la place. Mêmes bornes que dans style.css. */
const compactSplit = matchMedia('(min-width: 700px) and (max-width: 1199.98px) and (min-height: 500px)')
const canSplit = matchMedia('(min-width: 1200px), (min-width: 700px) and (min-height: 500px)')
const stackedSplit = matchMedia('(min-width: 700px) and (max-width: 1199.98px) and (min-height: 500px) and (orientation: portrait)')

/** Vue double sur iPad : ouvre ou referme le panneau d'outils posé sur le plan. */
function showTools(on: boolean) {
  $('main').classList.toggle('tools-open', on)
  $('#addFab').setAttribute('aria-expanded', String(on))
}
// un outil choisi, ou un appui à côté, referme le panneau
$('#toolList').addEventListener('click', (e) => { if (compactSplit.matches && (e.target as Element).closest('.tool, .ftool')) showTools(false) })
$('main').addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('.tools, #addFab')) showTools(false) }, true)

let planLayout = 'plan'
let syncFrame = 0
/** Vue double : la 3D suit chaque modification du plan, au plus une fois par image. */
function sync3d() {
  syncFrame ||= requestAnimationFrame(() => { syncFrame = 0; if (tab === 'split') refresh3d() })
}

type LayerName = 'furn' | LayerKind
const LAYER_BTN = { furn: ['#furnBtn', '#v3dFurn'], elec: ['#elecBtn', '#v3dElec'], plumb: ['#plumbBtn', '#v3dPlumb'] } as const
/** Affiche ou masque un calque sur le plan, en 3D, ou des deux côtés dans la vue double. */
function setLayerShown(l: LayerName, on: boolean, side: 'plan' | '3d') {
  if (side === 'plan' || tab === 'split') {
    if (l === 'furn') editor.showFurniture = on; else editor.showLayer[l] = on
    $(LAYER_BTN[l][0]).classList.toggle('on', on)
    editor.render()
  }
  if (viewer && (side === '3d' || tab === 'split')) {
    if (l === 'furn') viewer.setFurn(on); else viewer.setLayer(l, on)
    $(LAYER_BTN[l][1]).classList.toggle('active', on)
  }
}
const planShows = (l: LayerName) => (l === 'furn' ? editor.showFurniture : editor.showLayer[l])
const view3dShows = (l: LayerName) => (l === 'furn' ? v3().showFurn : l === 'elec' ? v3().showElec : v3().showPlumb)
/** Calques de la 3D seule, retrouvés en quittant la vue double. */
let solo3d: Record<LayerName, boolean> | null = null

function enterSplit() {
  const v = v3()
  v.linked = true
  solo3d = { furn: v.showFurn, elec: v.showElec, plumb: v.showPlumb }
  for (const l of ['furn', 'elec', 'plumb'] as const) setLayerShown(l, planShows(l), 'plan')
  renderWallSheet($('#wallSheet'), null)
  onSelection()
}
function leaveSplit() {
  const v = v3()
  v.linked = false
  if (solo3d) for (const l of ['furn', 'elec', 'plumb'] as const) setLayerShown(l, solo3d[l], '3d')
  solo3d = null
  renderWallSheet($('#wallSheet'), null)
}

/** Élément choisi sur le plan ou en 3D : sa fiche s'ouvre et il change de couleur des deux côtés. */
function onSelection() {
  renderInspector()
  updateHint()
  // une fois la fiche en place, et un double appui passé
  if (tab === 'plan' && editor.selected) setTimeout(() => editor.showCross(), 320)
  for (const [sel, on] of [['#multiBtn', 'on'], ['#v3dMulti', 'active']]) $(sel).classList.toggle(on, editor.multiMode)
  if (tab === 'view3d' && viewer) viewer.highlight(picked())
  if (tab !== 'split' || !viewer) return
  viewer.select(editor.selected)
  if (editor.multi.length) viewer.highlight(editor.multi); else viewer.revealSelection()
  syncEdit()
  // après travaux : une pièce ouvre ses finitions
  const room = viewer.after && viewer.split == null ? current()?.rooms.find((r) => r.id === editor.selected) : undefined
  if (room || $('#wallSheet').classList.contains('show')) renderFinishSheet($('#wallSheet'), room?.id ?? null)
}

// Séparateur : on le glisse pour agrandir le plan ou la 3D, double-clic pour revenir à la moitié
{
  const main = $('main'), bar = $('#splitBar')
  const set = (r: number) => { main.style.setProperty('--split', String(r)); bar.setAttribute('aria-valuenow', String(Math.round(r * 100))); localStorage.setItem('bat3d.split', String(r)) }
  const clamp = (r: number) => Math.min(0.7, Math.max(0.3, r))
  const saved = parseFloat(localStorage.getItem('bat3d.split') ?? '')
  set(clamp(Number.isFinite(saved) ? saved : 0.5))
  const ratio = () => parseFloat(main.style.getPropertyValue('--split'))
  bar.addEventListener('pointerdown', (e) => { e.preventDefault(); bar.setPointerCapture(e.pointerId) })
  bar.addEventListener('pointermove', (e) => {
    if (!bar.hasPointerCapture(e.pointerId)) return
    const r = main.getBoundingClientRect(), tools = compactSplit.matches ? 0 : $('#tab-plan .tools').offsetWidth
    if (stackedSplit.matches) set(clamp((e.clientY - r.top) / r.height))
    else set(clamp((e.clientX - r.left - tools) / (r.width - tools)))
  })
  // l'un sous l'autre, la hauteur du plan change : on le garde entier
  const refit = () => { if (stackedSplit.matches) requestAnimationFrame(() => editor.fit()) }
  bar.addEventListener('lostpointercapture', refit)
  bar.addEventListener('dblclick', () => { set(0.5); refit() })
  bar.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -0.02, ArrowUp: -0.02, ArrowRight: 0.02, ArrowDown: 0.02 }[e.key]
    if (d) { e.preventDefault(); set(clamp(ratio() + d)); refit() }
  })
  // fenêtre devenue trop petite : on revient au plan seul
  canSplit.addEventListener('change', (e) => { if (!e.matches && tab === 'split') $('.tabs button[data-tab="plan"]').click() })
  // iPad tourné : la fiche et les outils changent de place, le plan se recadre
  const turned = () => {
    bar.setAttribute('aria-orientation', stackedSplit.matches ? 'horizontal' : 'vertical')
    if (tab !== 'split') return
    showTools(false)
    placeInspector()
    requestAnimationFrame(() => editor.fit())
  }
  for (const q of [compactSplit, stackedSplit]) q.addEventListener('change', turned)
  turned()
}

// ---------- Outils du plan ----------

let layer: LayerKind | 'archi' = 'archi'

document.querySelectorAll<HTMLButtonElement>('.layer-switch button').forEach((b) =>
  b.addEventListener('click', () => {
    layer = b.dataset.layer as LayerKind | 'archi'
    document.querySelectorAll('.layer-switch button').forEach((x) => x.classList.toggle('active', x === b))
    editor.activeLayer = layer
    if (layer !== 'archi') setLayerShown(layer, true, 'plan')
    editor.setTool({ kind: 'select' })
    renderTools()
  }),
)

const thumbCache = new Map<string, string>()
function furnThumb(type: string) {
  let t = thumbCache.get(type)
  if (!t) {
    const f = newFurniture(type, 0, 0)
    f.rot = 0
    const m = Math.max(f.w, f.d) * 0.08
    t = `<svg class="fthumb" viewBox="${-f.w / 2 - m} ${-f.d / 2 - m} ${f.w + 2 * m} ${f.d + 2 * m}">${furniturePlanSvg(f, {})}</svg>`
    thumbCache.set(type, t)
  }
  return t
}

function renderTools() {
  document.getElementById('measureBtn')?.classList.toggle('on', editor.tool.kind === 'measure')
  const host = $('#toolList')
  const t = editor.tool
  shownNotes = wallNotes()
  const active = (kind: string, type?: string) => (t.kind === kind && (!type || (t as { type?: string }).type === type) ? 'active' : '')
  let html = `<button class="tool ${active('select')}" data-kind="select"><span class="sym">${ic('pointer')}</span>Sélectionner, déplacer</button>`
  if (layer === 'archi') {
    const st = current() ? settingsOf(current()!) : null
    html += `${overlapNote()}<div class="group-title">Construire</div>
      <button class="tool ${active('room')}" data-kind="room"><span class="sym">${ic('square')}</span>Dessiner une pièce</button>
      <button class="tool ${active('wall')}" data-kind="wall"><span class="sym">${ic('wall')}</span>Ajouter un mur</button>
      ${strayCount() ? `<button class="tool" id="cleanWalls" title="Retire les petits murs que le scan a ajoutés dans les coins, et referme ces coins"><span class="sym accent">${ic('sparkles')}</span>Nettoyer les petits murs (${strayCount()})</button>` : ''}
      <div class="tool-row">
        <button class="tool ${active('opening') && (t as { cat?: string }).cat === 'door' ? 'active' : ''}" data-kind="opening" data-cat="door">${ic('door', 16)}Porte</button>
        <button class="tool ${active('opening') && (t as { cat?: string }).cat === 'french' ? 'active' : ''}" data-kind="opening" data-cat="french" title="Porte-fenêtre à deux vantaux">${ic('french', 16)}Porte-fenêtre</button>
        <button class="tool ${active('opening') && (t as { cat?: string }).cat === 'window' ? 'active' : ''}" data-kind="opening" data-cat="window">${ic('window', 16)}Fenêtre</button>
        <button class="tool ${active('opening') && (t as { cat?: string; posts?: number }).cat === 'opening' && !(t as { posts?: number }).posts ? 'active' : ''}" data-kind="opening" data-cat="opening">${ic('bay', 16)}Baie</button>
        <button class="tool ${active('opening') && (t as { posts?: number }).posts ? 'active' : ''}" data-kind="opening" data-cat="opening" data-posts="4">${ic('claustra', 16)}Claustra</button>
        <button class="tool ${active('niche')}" data-kind="niche" title="Renfoncement creusé dans un mur">${ic('niche', 16)}Niche</button>
      </div>
      ${current()?.meshInfo ? `<button class="tool lidar-btn" id="lidarDetect"><span class="sym accent">${ic('sparkles')}</span>Détecter niches et corniches</button>` : ''}
      <button class="tool ${active('section')}" data-kind="section"><span class="sym" style="border-color:#7c3aed;color:#7c3aed">A</span>Ligne de coupe</button>
      <button class="tool ${active('photo')}" data-kind="photo"><span class="sym" style="border-color:#1D8494;color:#1D8494">${ic('camera', 14)}</span>Épingler une photo</button>
      ${st ? `<div class="group-title">Épaisseur des murs</div>
      <div class="thick"><label>Extérieurs (cm)<input id="wExt" type="number" min="5" max="80" step="1" value="${Math.round((st.wallExt ?? 0.2) * 100)}"></label>
      <label>Cloisons (cm)<input id="wInt" type="number" min="3" max="50" step="1" value="${Math.round((st.wallInt ?? 0.1) * 100)}"></label></div>
      <p class="note">Touchez un mur pour lui donner sa propre épaisseur.</p>` : ''}
      <div class="group-title">Mobilier</div>`
    html += `<div class="sub-title">Objets scannés</div><div class="furn-grid">${library().map((o) => `<button class="ftool ${active('furniture', `scan:${o.id}`)}" data-kind="furniture" data-type="scan:${o.id}" title="${esc(o.name)} · ${cmR(o.w)} × ${cmR(o.d)} cm, h ${cmR(o.h)} cm">${furnThumb(`scan:${o.id}`)}<span class="fl">${esc(o.name)}</span></button>`).join('')}<button class="ftool scan-import" data-kind="glb" title="Importer un modèle 3D (GLB) depuis l'ordinateur">${ic('upload', 22)}<span class="fl">Importer un GLB</span></button></div>
      ${library().length ? '' : `<p class="note">Scannez un meuble avec l'app iPhone (fiche du projet, « Scanner un meuble ») : il apparaît ici à sa vraie taille.</p>`}`
    let grp = ''
    for (const d of FURNITURE) {
      if (d.group !== grp) { if (grp) html += '</div>'; grp = d.group; html += `<div class="sub-title">${grp}</div><div class="furn-grid">` }
      html += `<button class="ftool ${active('furniture', d.type)}" data-kind="furniture" data-type="${d.type}" title="${d.label}">${furnThumb(d.type)}<span class="fl">${d.label}</span></button>`
    }
    html += '</div>'
    } else {
    const eqs = layer === 'elec' ? ELEC_EQUIPMENT : PLUMB_EQUIPMENT
    const nets = layer === 'elec' ? ELEC_NETWORKS : PLUMB_NETWORKS
    html += `<div class="group-title">Équipements</div>`
    html += eqs.map((d) => `<button class="tool ${active('equipment', d.type)}" data-kind="equipment" data-type="${d.type}"><span class="sym ${layer === 'plumb' ? 'sq' : ''}" style="border-color:${d.color};color:${d.color}">${d.symbol}</span>${d.label}</button>`).join('')
    html += `<div class="group-title">Réseaux</div>`
    html += nets.map((d) => `<button class="tool ${active('network', d.type)}" data-kind="network" data-type="${d.type}" title="${d.detail}"><span class="swatch" style="background:${d.color}"></span>${d.label}</button>`).join('')
  }
  host.innerHTML = html
  host.querySelectorAll<HTMLButtonElement>('.tool[data-kind], .ftool').forEach((b) =>
    b.addEventListener('click', () => {
      const kind = b.dataset.kind!
      if (kind === 'select') editor.setTool({ kind: 'select' })
      else if (kind === 'photo') { pickPhoto(); return }
      else if (kind === 'glb') { pickGLB(); return }
      else if (kind === 'room' || kind === 'wall' || kind === 'section' || kind === 'niche') editor.setTool({ kind })
      else if (kind === 'opening') editor.setTool({ kind, cat: b.dataset.cat as OpKind, posts: b.dataset.posts ? +b.dataset.posts : undefined })
      else if (kind === 'furniture') editor.setTool({ kind, type: b.dataset.type! })
      else editor.setTool({ kind: kind as 'equipment' | 'network', type: b.dataset.type!, layer: layer as LayerKind })
      renderTools()
      updateHint()
    }),
  )
  const cw = host.querySelector<HTMLButtonElement>('#cleanWalls')
  if (cw) cw.onclick = cleanUI
  bindOverlap(host)
  const ld = host.querySelector<HTMLButtonElement>('#lidarDetect')
  if (ld) ld.onclick = async () => {
    const p = current()
    if (!p) return
    const m = await loadMesh(p.id)
    if (!m) { alert("Le maillage LiDAR n'est pas sur cet appareil. Importez ici le fichier .bat3d.json reçu de l'iPhone."); return }
    const d = detectFromMesh(p, m)
    if (!d.niches.length && !d.cornices.length) { alert("Rien de net trouvé dans le maillage. Touchez un mur puis « Ajouter une niche », ou choisissez une corniche dans la fiche d'une pièce."); return }
    openDetectReview(p, d, (ns, cs) => {
      p.niches = [...(p.niches ?? []), ...ns]
      for (const c of cs) { const r = p.rooms.find((x) => x.id === c.roomId); if (r) r.cornice = { h: c.h, d: c.d } }
      persist()
      editor.render()
    })
  }
  const thick = (id: string, key: 'wallExt' | 'wallInt') => {
    const i = host.querySelector<HTMLInputElement>(id)
    if (!i) return
    i.onchange = () => {
      const p = current()
      if (!p) return
      p.settings = { ...settingsOf(p), [key]: Math.max(0.03, +i.value / 100) }
      persist(); editor.render()
    }
  }
  thick('#wExt', 'wallExt'); thick('#wInt', 'wallInt')
  updateHint()
}

function updateHint() {
  const h = $('#hint')
  const t = editor.tool
  const msg = t.kind === 'equipment'
    ? `Cliquez sur le plan pour placer : ${eqDef(t.type)?.label}. ${t.type === 'drain_out' ? "Près d'un mur, elle le traverse ; ailleurs, elle part dans le sol." : "Les équipements s'aimantent aux murs."}`
    : t.kind === 'network'
      ? `Cliquez pour tracer « ${netDef(t.type)?.label} ». Passez par les équipements pour les raccorder. Double-clic ou Entrée pour terminer, Échap pour annuler.`
      : t.kind === 'room'
        ? 'Cliquez chaque coin de la pièce (angles droits et coins aimantés). Recliquez le premier coin, double-cliquez ou Entrée pour fermer.'
        : t.kind === 'wall'
          ? matchMedia('(pointer: coarse)').matches ? 'Touchez le début du mur, puis sa fin. Retouchez la fin pour arrêter.' : 'Cliquez le début du mur, puis sa fin. Échap pour arrêter.'
        : t.kind === 'section'
          ? 'Cliquez le début puis la fin de la ligne de coupe. Les flèches montrent le sens du regard.'
          : t.kind === 'opening'
            ? 'Cliquez sur un mur pour y poser l\'ouverture, puis réglez ses dimensions dans la fiche qui s\'ouvre.'
            : t.kind === 'measure'
              ? 'Cliquez deux points pour mesurer (les coins de murs sont aimantés). Échap pour effacer.'
            : t.kind === 'furniture'
              ? `Cliquez pour poser : ${furnDef(t.type).label}. Il se plaque contre le mur proche (Maj pour le poser librement).`
              : t.kind === 'photo'
                ? 'Cliquez sur le plan à l\u2019endroit où la photo a été prise.'
                : editor.multiMode && !editor.multi.length ? 'Cliquez les éléments à déplacer ensemble, ou tracez un cadre autour.'
                : ''
  h.textContent = matchMedia('(pointer: coarse)').matches ? msg.replace(/Cliquez sur/g, 'Touchez').replace(/Cliquez/g, 'Touchez').replace(/cliquez/g, 'touchez').replace(/Recliquez/g, 'Retouchez').replace(/double-cliquez ou Entrée/g, 'touchez deux fois').replace(/Double-clic ou Entrée/g, 'Touchez deux fois') : msg
  h.classList.toggle('show', !!msg)
}

$('#undoBtn').addEventListener('click', undo)
$('#multiBtn').addEventListener('click', multiUI)
$('#v3dMulti').addEventListener('click', () => {
  if (!viewer) return
  if (v3().mode !== 'orbit') $('.v3d-bar [data-mode="orbit"]').click()
  if (v3().split != null) setCompare(false)
  if (v3().after) $('#v3dAfter').click()
  multiUI()
})
$('#measureBtn').addEventListener('click', () => {
  editor.setTool(editor.tool.kind === 'measure' ? { kind: 'select' } : { kind: 'measure' })
  $('#measureBtn').classList.toggle('on', editor.tool.kind === 'measure')
  renderTools()
})
$('#redoBtn').addEventListener('click', redo)
$('#zoomIn').addEventListener('click', () => editor.zoom(0.8))
$('#zoomOut').addEventListener('click', () => editor.zoom(1.25))
$('#fitBtn').addEventListener('click', () => editor.fit())

// ---------- Inspecteur ----------

editor.onSelect = onSelection
editor.onPart = (v, live) => { editor.part = v; setPart(v, live) }
editor.onWallDuplicate = dupWall
editor.onRoomDuplicate = dupRoom
editor.onRoomTurn = turnRoom
editor.onWallDelete = (id) => { if (editor.part) partDo('cut'); else wallDo(id, 'del') }
editor.onDrag = () => { if (tab === 'split') sync3d() }
editor.onToolDone = () => { renderTools() }
editor.onNichePlaced = (id) => editNiche(id, true)
function editNiche(id: string, isNew = false) {
  const p = current()
  if (!p) return
  openNicheEditor(p, id, () => { persist(); editor.render(); renderInspector() }, { isNew, onDelete: () => { editor.select(id); editor.deleteSelected() } })
}
function addNicheOn(wallId: string) {
  const p = current()
  const f = p && wallFrames(p).find((x) => x.w.id === wallId)
  if (!p || !f) return
  const nid = addNiche(p, wallId, f.L / 2)
  if (!nid) { toast(noRoomFor(p, wallId, 'niche'), null, 'wall', 5000); return }
  persist(); editor.select(nid); editor.render()
  editNiche(nid, true)
}

const CORNICES = [null, { label: 'Fine', h: 0.05, d: 0.05 }, { label: 'Moyenne', h: 0.1, d: 0.08 }, { label: 'Large', h: 0.15, d: 0.12 }] as const
function corIcon(c: { h: number; d: number } | null) {
  if (!c) return '<svg viewBox="0 0 40 30"><path d="M4 4H36M4 4V28" stroke="#78350f" stroke-width="3" fill="none"/></svg>'
  const k = c.h / 0.15
  return `<svg viewBox="0 0 40 30"><path d="M4 4H36M4 4V28" stroke="#78350f" stroke-width="3" fill="none"/><path d="M5 5H${5 + 18 * k}Q${5 + 10 * k} ${5 + 6 * k} 5 ${5 + 20 * k}Z" fill="#fbbf24" stroke="#b45309" stroke-width="1.5"/></svg>`
}

/** Fiche de plusieurs éléments choisis ensemble. */
function groupInspector(p: Project, host: HTMLElement) {
  const l = editor.multi, n = l.length, touch = matchMedia('(pointer: coarse)').matches, turn = canTurn(p, l)
  host.innerHTML = `<button class="ins-close" title="Fermer">${ic('x', 16)}</button><h4>${ic('multi')}${n > 1 ? `${n} éléments choisis` : '1 élément choisi'}<span class="ins-chev">${ic('chevron', 16)}</span></h4>
    <div class="ins-acts"><button id="gDup" title="Dupliquer (Ctrl+D)">${ic('copy', 16)}Dupliquer</button>${turn ? `<button id="gTurn" title="Tourner le groupe d'un quart de tour (R)">${ic('rotate', 16)}Tourner</button>` : ''}<button id="gDel" class="danger" title="Supprimer (Suppr)">${ic('trash', 16)}Supprimer</button></div>
    <p>${esc(groupNames(p, l))}</p>
    <p class="note">Tirez la croix ou l'un des éléments : tout le groupe suit. ${editor.multiMode ? `${touch ? 'Touchez' : 'Cliquez'} un élément pour l'ajouter ou le retirer, ou tracez un cadre.` : 'Maj + clic pour ajouter ou retirer un élément.'}</p>`
  host.querySelector<HTMLButtonElement>('.ins-close')!.onclick = (e) => { e.stopPropagation(); editor.select(null) }
  $('#gDup').onclick = () => editor.duplicateSelected()
  $('#gDel').onclick = removeMulti
  if (turn) $('#gTurn').onclick = () => editor.rotateSelected(90)
  if (lastInspected !== 'multi') { lastInspected = 'multi'; host.classList.toggle('folded', isDrawer()) }
}

/** Nom court d'un élément du plan, pour le proposer dans une liste. */
function shortName(p: Project, id: string): string {
  const f = p.furniture?.find((x) => x.id === id), e = p.equipments?.find((x) => x.id === id), s = p.sections?.find((x) => x.id === id), n = p.networks?.find((x) => x.id === id)
  if (f) return f.label || furnDef(f.type).label
  if (e) return e.label || eqDef(e.type)?.label || 'Équipement'
  if (n) return n.name || 'Tracé'
  if (s) return s.kind === 'facade' ? s.name : `Coupe ${s.name}-${s.name}`
  if (p.rooms.some((r) => r.walls.some((w) => w.id === id))) return 'Mur'
  return p.photos?.some((x) => x.id === id) ? 'Photo' : editTarget(p, id)?.name ?? 'Ouverture'
}
/** Éléments superposés au point touché : un bouton chacun, pour ne pas avoir à retoucher plusieurs fois. */
function stackRow(p: Project, host: HTMLElement, id: string) {
  const l = editor.stack
  if (l.length < 2 || !l.includes(id)) return
  const names = l.map((x) => shortName(p, x)), row = document.createElement('div')
  row.className = 'ins-stack'
  row.setAttribute('role', 'group')
  row.setAttribute('aria-label', 'Au même endroit')
  row.innerHTML = `<span>Au même endroit</span>${l.map((x, i) => {
    // deux éléments du même nom se distinguent par un numéro
    const same = names.filter((n) => n === names[i]).length > 1 ? ` ${names.slice(0, i + 1).filter((n) => n === names[i]).length}` : ''
    return `<button class="chip${x === id ? ' active' : ''}" aria-pressed="${x === id}" data-pick="${x}">${esc(names[i])}${same}</button>`
  }).join('')}`
  row.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); editor.select(b.dataset.pick!) } })
  host.querySelector('h4')?.after(row)
}

function renderInspector() {
  const host = $('#inspector')
  const p = current()
  const id = editor.selected
  if (p && editor.multi.length) { groupInspector(p, host); return }
  if (!p || !id) { host.innerHTML = ''; return }
  const eq = p.equipments?.find((e) => e.id === id)
  const net = p.networks?.find((n) => n.id === id)
  const fu = p.furniture?.find((f) => f.id === id)
  const sec = p.sections?.find((x) => x.id === id)
  const room = p.rooms.find((r) => r.id === id)
  const wallRoom = p.rooms.find((r) => r.walls.some((w) => w.id === id))
  const opRoom = p.rooms.find((r) => [...r.doors, ...r.windows, ...r.openings].some((x) => x.id === id))
  const niche = p.niches?.find((n) => n.id === id)
  const cm = (v: number) => Math.round(v * 100)
  // un champ vidé ou illisible ne change rien : la mesure d'avant revient
  const num = (sel: string, fn: (v: number) => void) => { const i = host.querySelector<HTMLInputElement>(sel); if (i) i.onchange = () => { if (i.value.trim() !== '' && Number.isFinite(+i.value)) { fn(+i.value); persist(); editor.render() } renderInspector() } }
  // ouvertures et niches : mêmes limites qu'en 3D, et la copie de la pièce voisine suit
  const dim = (k: DimKey, v: number) => { const t = editTarget(p, id); if (!t) return; const r = setDim(t, k, v / 100); applyRect(p, t, r.rect); if (r.limit) toast(`${r.limit}.`, null, 'ruler', 5000) }
  const placeRow = () => {
    const t = editTarget(p, id)
    if (!t) return ''
    const D = dimsOf(t, t.rect), n = sideNames(t.pc.u), f = { l: `<label>${n.l} (cm)<input id="oL" type="number" min="0" value="${cm(D.l)}"></label>`, r: `<label>${n.r} (cm)<input id="oR" type="number" min="0" value="${cm(D.r)}"></label>` }
    return `<div class="sub-title">Distance au bout du mur</div><div class="grid2">${n.l === 'À gauche' || n.l === 'En haut' ? f.l + f.r : f.r + f.l}</div>`
  }
  const placeActs = () => { num('#oL', (v) => dim('l', v)); num('#oR', (v) => dim('r', v)); $('#oDup').onclick = () => editor.duplicateSelected() }
  /** Mesure tapée : champ vidé, l'ancienne valeur revient ; hors limites, on s'arrête à la limite et on le dit. */
  const typed = (sel: string, fn: (v: number | null) => string | null) => { const i = host.querySelector<HTMLInputElement>(sel); if (i) i.onchange = () => { const t = i.value.trim(), v = t === '' ? null : +t; const limit = Number.isNaN(v) ? null : fn(v); persist(); editor.render(); renderInspector(); if (limit) toast(`${limit}.`, null, 'ruler', 5000) } }
  let del = true
  if (eq) {
    const def = eqDef(eq.type)
    const wall = isWallOut(eq), hub = isManifold(eq)
    const issues = hub ? manifoldIssues(p, eq) : (p.networks ?? []).filter((n) => n.type === 'drain' && n.points.some((q) => q.eq === eq.id)).flatMap((n) => networkChecks(p, n).filter((c) => c.level === 'error'))
    host.innerHTML = `<h4>${eq.type === 'drain_out' ? "Sortie d'évacuation" : def?.label ?? eq.type}</h4>
      ${eq.type === 'drain_out' ? `<div class="seg2" role="group" aria-label="Emplacement"><button id="eFloor" class="${wall ? '' : 'active'}">Au sol</button><button id="eWall" class="${wall ? 'active' : ''}">Sur un mur</button></div>
      <p class="note">${wall ? 'Elle traverse le mur. Glissez-la le long des murs, ici ou dans la 3D.' : "Elle part dans le sol. Glissez-la où vous voulez, ici ou dans la 3D."}</p>` : ''}
      ${outside(p, eq) ? `<label class="check-row"><input id="eCol" type="checkbox"${eq.column === false ? '' : ' checked'}> Rejoint une colonne de descente extérieure</label>` : ''}
      ${hub ? `<label>Nombre de départs</label><div class="stepper"><button id="eLess" aria-label="Un départ de moins"${outsOf(eq) <= Math.max(MIN_OUTS, usedOuts(p, eq)) ? ' disabled' : ''}>−</button><b>${outsOf(eq)}</b><button id="eMore" aria-label="Un départ de plus"${outsOf(eq) >= MAX_OUTS ? ' disabled' : ''}>+</button></div>
      <p class="note">${usedOuts(p, eq)} utilisé(s) sur ${outsOf(eq)}. Tracez une alimentation depuis la nourrice vers chaque appareil.</p>
      ${(() => { const m = manifoldPlan(p, eq); return m.slots.size ? `<ul class="outs">${(p.networks ?? []).filter((n) => m.slots.has(n.id)).map((n) => `<li>${esc(n.name)}</li>`).join('')}</ul>` : '' })()}` : ''}
      ${issues.map((c) => `<div class="check ${c.level}">${esc(c.text)}</div>`).join('')}
      ${hasHeight(eq) ? `<label>Hauteur depuis le sol (cm) <input id="eH" type="number" inputmode="numeric" min="${wall || hub ? 5 : 0}" max="${cm(ceilingOver(p, eq))}" value="${cmR(eq.h)}"></label>` : ''}
      <label>Repère <input id="insL" value="${esc(eq.label ?? '')}" placeholder="ex. cuisine plan de travail"></label>
      <div class="row"><button id="oDup" title="Dupliquer (Ctrl+D)">${ic('copy', 16)}Dupliquer</button><button id="insDel" class="danger">Supprimer</button></div>`
    $('#oDup').onclick = () => editor.duplicateSelected()
    const tap = (sel: string, fn: () => void) => { const b = host.querySelector<HTMLElement>(sel); if (b) b.onclick = () => { fn(); persist(); editor.render(); renderInspector() } }
    tap('#eFloor', () => setMount(p, eq, 'floor'))
    tap('#eWall', () => { if (!setMount(p, eq, 'wall')) toast("Dessinez d'abord une pièce : il n'y a pas encore de mur.", null, 'wall', 5000) })
    tap('#eCol', () => { eq.column = eq.column === false ? undefined : false })
    tap('#eLess', () => { eq.outs = outsOf(eq) - 1 })
    tap('#eMore', () => { eq.outs = outsOf(eq) + 1; placeEquipment(p, eq, eq) })
    typed('#eH', (v) => { if (v === null) return null; const limit = setHeight(p, eq, v / 100); placeEquipment(p, eq, eq); return limit })
    $<HTMLInputElement>('#insL').onchange = (e) => { eq.label = (e.target as HTMLInputElement).value; persist() }
  } else if (net) {
    const L = networkLength(p, net)
    const checks = networkChecks(p, net)
    const def = netDef(net.type)
    host.innerHTML = `<h4>${esc(net.name)}</h4>
      <label>Nom <input id="insN" value="${esc(net.name)}"></label>
      <div class="note">${def?.detail ?? ''}</div>
      <p>Tracé : ${nf(L.horiz)} m · Descentes : ${nf(L.vertical)} m<br><strong>Total avec marge : ${nf(L.total)} m</strong><br>${L.equipments.length} équipement(s) raccordé(s)</p>
      ${net.type === 'drain' ? `<label>Pente (cm par mètre) <input id="nS" type="number" min="1" max="5" step="0.5" value="${net.slope ?? SLOPE}"></label>` : ''}
      ${hasRunHeight(net) ? `<label>Hauteur de passage (cm) <input id="nH" type="number" inputmode="numeric" min="2" value="${net.h == null ? '' : cmR(net.h)}" placeholder="${net.layer === 'elec' ? 'Auto, au plafond' : 'Auto, au ras du sol'}"></label>` : ''}
      <label>Points du tracé</label><div class="grid2"><button id="nAdd" title="Ajouter un point au milieu du tronçon">${ic('plus', 15)}Ajouter</button><button id="nCut" title="Retirer le point choisi sur le plan"${editor.vertex === null || net.points.length < 3 ? ' disabled' : ''}>${ic('x', 15)}Retirer</button></div>
      <p class="note">Sur le plan, tirez un rond pour déplacer un point, un trait pour décaler le tronçon.</p>
      ${checks.map((c) => `<div class="check ${c.level}">${esc(c.text)}</div>`).join('')}
      <div class="row"><button id="oDup" title="Dupliquer le tracé (Ctrl+D)">${ic('copy', 16)}Dupliquer</button><button id="insDel" class="danger" title="Supprimer le tracé">Supprimer</button></div>`
    $('#oDup').onclick = () => editor.duplicateSelected()
    typed('#nH', (v) => setRunHeight(p, net, v === null ? null : v / 100))
    $('#nAdd').onclick = () => { editor.vertex = addPoint(net, editor.vertex === null ? -1 : Math.min(editor.vertex, net.points.length - 2)); persist(); editor.render(); renderInspector() }
    $('#nCut').onclick = () => { if (editor.vertex !== null && removePoint(p, net, editor.vertex)) { editor.vertex = null; persist(); editor.render(); renderInspector() } }
    num('#nS', (v) => { net.slope = Math.max(1, Math.min(5, v || SLOPE)) })
    $<HTMLInputElement>('#insN').onchange = (e) => { net.name = (e.target as HTMLInputElement).value; persist() }
  } else if (fu) {
    const def = furnDef(fu.type)
    const scanned = p.rooms.some((r) => r.objects.some((o) => o.id === fu.id))
    const fixed = ['counter', 'cooktop_unit', 'kitchen_sink', 'wall_cabinet', 'oven_column', 'fridge', 'island', 'bathtub', 'shower', 'wc', 'washbasin'].includes(fu.type)
    host.innerHTML = `<h4>${ic('box')}${esc(fu.label || def.label)}</h4>
      <p class="note tag">${fu.type.startsWith('scan:') ? 'Objet scanné en 3D' : fixed ? 'Équipement fixe' : 'Meuble'}${scanned ? ' repéré par le scan' : ''}</p>
      ${fu.type.startsWith('scan:') && (Math.abs(fu.w - def.w) > 0.005 || Math.abs(fu.d - def.d) > 0.005 || Math.abs(fu.h - def.h) > 0.005) ? `<button id="fReal" class="btn">Revenir à la taille réelle (${cmR(def.w)} × ${cmR(def.d)} × ${cmR(def.h)} cm)</button>` : ''}
      ${fu.type.startsWith('scan:') ? '' : `<label>Type<select id="fT">${furnOptions(fu.type)}</select></label>`}
      ${canBeColumn(fu) ? `<button id="fCol" class="btn secondary wide">${ic('oven', 16)}En faire une colonne de fours</button>` : ''}
      <p class="note">Il ne compte ni dans les surfaces ni dans les murs. Touchez l'œil en haut du plan pour masquer tout le mobilier.</p>
      <div class="grid2">
        <label>${isRound(fu.type) ? 'Diamètre' : 'Largeur'} (cm)<input id="fW" type="number" value="${cm(fu.w)}"></label>
        ${isRound(fu.type) ? '' : `<label>Profondeur (cm)<input id="fD" type="number" value="${cm(fu.d)}"></label>`}
        <label>Hauteur (cm)<input id="fH" type="number" value="${cm(fu.h)}"></label>
        <label>Rotation (°)<input id="fR" type="number" step="15" value="${Math.round(norm(fu.rot) * 10) / 10}"></label>
        <label>Surélévation (cm)<input id="fY" type="number" value="${cm(fu.y ?? 0)}"></label>
        <label>Nom<input id="fL" value="${esc(fu.label ?? '')}" placeholder="${esc(def.label)}"></label>
      </div>
      <div class="row"><button id="fRot">⟳ 90°</button><button id="fDup">⧉ Dupliquer</button><button id="insDel" class="danger">Supprimer</button></div>
      <p class="note">Glissez pour déplacer. R pour tourner, Maj+R par 15°, Ctrl+D pour dupliquer.</p>`
    // mêmes limites que dans la 3D ; un champ vide ou illisible ne change rien
    const dim = (sel: string, k: FurnDim) => {
      const i = host.querySelector<HTMLInputElement>(sel)
      if (i) i.onchange = () => {
        const v = i.value.trim() === '' ? NaN : +i.value
        if (Number.isFinite(v)) {
          const r = setFurnDim(p, boxOf(fu), k, k === 'a' ? v : v / 100)
          applyBox(fu, keepRound(fu, boxOf(fu), r.box)); persist(); editor.render()
          if (r.limit) toast(r.limit, null, 'sofa', 4000)
        }
        renderInspector()
      }
    }
    dim('#fW', 'w'); dim('#fD', 'd'); dim('#fH', 'h'); dim('#fR', 'a'); dim('#fY', 'b')
    $<HTMLInputElement>('#fL').onchange = (e) => { fu.label = (e.target as HTMLInputElement).value || undefined; persist(); renderInspector() }
    const retype = (t: string) => { const n = columnNote(setFurnType(p, fu, t)); persist(); editor.render(); renderInspector(); if (n) toast(n, null, 'oven', 5000) }
    const ft = host.querySelector<HTMLSelectElement>('#fT'), fc = host.querySelector<HTMLButtonElement>('#fCol')
    if (ft) ft.onchange = () => retype(ft.value)
    if (fc) fc.onclick = () => retype('oven_column')
    $('#fRot').onclick = () => { editor.rotateSelected(90); renderInspector() }
    $('#fDup').onclick = () => editor.duplicateSelected()
    const real = document.querySelector<HTMLButtonElement>('#fReal')
    if (real) real.onclick = () => { fu.w = def.w; fu.d = def.d; fu.h = def.h; persist(); editor.render(); renderInspector() }
  } else if (sec) {
    const sd = sectionDims(p, sec), secSet = (k: 'pos' | 'len' | 'angle', v: number) => { const l = setSection(p, sec, k, v); if (l) toast(`${l}.`, null, 'scissors', 5000) }
    host.innerHTML = `<h4>${ic('scissors')}${sec.kind === 'facade' ? esc(sec.name) : `Coupe ${esc(sec.name)}-${esc(sec.name)}`}</h4>
      <label>Nom <input id="sN" value="${esc(sec.name)}"></label>
      <div class="grid2">
        <label>${sd.from === 'gauche' ? 'De la gauche' : 'Du haut'} (cm)<input id="sP" type="number" value="${cm(sd.pos)}"></label>
        <label>Longueur (cm)<input id="sL" type="number" min="50" value="${cm(sd.L)}"></label>
        <label>Angle (°)<input id="sA" type="number" step="15" value="${Math.round(sd.angle * 10) / 10}"></label>
      </div>
      ${sectionSkew(p, sec) ? `<p class="note skew">${ic('alert', 15)}De travers : ${Math.round(sectionSkew(p, sec))}° avec les murs. Leurs épaisseurs paraissent plus grandes.</p><button id="sFix" class="btn secondary wide">${ic('ruler', 16)}Redresser</button>` : ''}
      <p class="note">Glissez la ligne pour la déplacer, tirez un bout pour l'allonger ou la faire pivoter.</p>
      <div class="ins-acts more"><button id="sDup">${ic('copy', 16)}Dupliquer</button><button id="sTurn" title="Tourner de 90°">${ic('rotate', 16)}Tourner</button><button id="sFlip" title="Regarder de l'autre côté">${ic('flip', 16)}Inverser</button><button id="sSee">${ic('eye', 16)}Voir</button><button id="insDel" class="danger">${ic('trash', 16)}Supprimer</button></div>`
    $<HTMLInputElement>('#sN').onchange = (e) => { sec.name = (e.target as HTMLInputElement).value || sec.name; persist(); editor.render() }
    num('#sP', (v) => secSet('pos', v / 100))
    num('#sL', (v) => secSet('len', v / 100))
    num('#sA', (v) => secSet('angle', v))
    $('#sTurn').onclick = () => { secSet('angle', sd.angle + 90); persist(); editor.render(); renderInspector() }
    $('#sDup').onclick = () => editor.duplicateSelected()
    const fix = host.querySelector<HTMLButtonElement>('#sFix')
    if (fix) fix.onclick = () => { straightenSection(p, sec); persist(); editor.render(); renderInspector() }
    $('#sFlip').onclick = () => { const a = sec.a; sec.a = sec.b; sec.b = a; persist(); editor.render() }
    $('#sSee').onclick = () => { selectedSection = sec.id; document.querySelector<HTMLButtonElement>('.tabs button[data-tab="sections"]')!.click() }
  } else if (niche) {
    const nm = niche.label && !niche.label.startsWith('Détectée') ? niche.label : 'Niche'
    host.innerHTML = `<h4>${ic('niche')}${esc(nm)}</h4>
      ${niche.label?.startsWith('Détectée') ? '<p class="note tag">Trouvée par le LiDAR : à vérifier</p>' : ''}
      <p><b>${cm(niche.w)} × ${cm(niche.h)} cm</b>, à ${cm(niche.b)} cm du sol<br>Profondeur ${cm(niche.d)} cm</p>
      <button id="nEdit" class="btn primary wide">${ic('pencil', 16)}Ajuster sur le mur</button>
      <details class="ne-exact"><summary>Mesures exactes</summary>
      <div class="grid2">
        <label>Largeur (cm)<input id="nW" type="number" value="${cm(niche.w)}"></label>
        <label>Hauteur (cm)<input id="nH" type="number" value="${cm(niche.h)}"></label>
        <label>Depuis le sol (cm)<input id="nB" type="number" value="${cm(niche.b)}"></label>
        <label>Profondeur (cm)<input id="nD" type="number" value="${cm(niche.d)}"></label>
      </div></details>
      ${placeRow()}
      <div class="row"><button id="oDup">${ic('copy', 16)}Dupliquer</button><button id="insDel" class="danger">Supprimer</button></div>`
    host.querySelector<HTMLButtonElement>('#nEdit')!.onclick = () => editNiche(niche.id)
    num('#nW', (v) => dim('w', v))
    num('#nH', (v) => dim('h', v))
    num('#nB', (v) => dim('b', v))
    num('#nD', (v) => dim('d', v))
    placeActs()
  } else if (room) {
    const m = roomMetrics(room), span = roomSpan(p, room.id), inside = roomContent(p, room.id), nIn = inside.furniture.size + inside.equipments.size
    host.innerHTML = `<h4>${ic('square')}${esc(room.name)}</h4>
      <div class="ins-acts"><button id="rDup" title="Dupliquer la pièce et son contenu (Ctrl+D)">${ic('copy', 16)}Dupliquer</button><button id="rTurn" title="Tourner la pièce d'un quart de tour (R)">${ic('rotate', 16)}Tourner 90°</button></div>
      <p class="note">Tirez la croix pour déplacer toute la pièce${nIn ? `, avec ses ${nIn > 1 ? `${nIn} éléments` : 'meubles et équipements'}` : ''}. La flèche ronde la fait tourner.</p>
      <label>Nom <input id="rN" value="${esc(room.name)}"></label>
      <label>Hauteur sous plafond (cm)<input id="rH" type="number" value="${cm(m.height)}"></label>
      <p>${m.floorArea != null ? `Surface : <b>${nf(m.floorArea)} m²</b><br>` : ''}${span ? `Hors tout : ${nf(span[0])} × ${nf(span[1])} m<br>` : ''}Périmètre : ${nf(m.perimeter)} m<br>Murs nets : ${nf(m.wallNet)} m²</p>
      <div class="sub-title">Corniche au plafond</div>
      <div class="cor-chips">${CORNICES.map((c, k) => `<button data-c="${k}" class="${(c ? room.cornice && Math.abs(room.cornice.h - c.h) < 0.005 && Math.abs(room.cornice.d - c.d) < 0.005 : !room.cornice) ? 'active' : ''}">${corIcon(c)}<span>${c ? c.label : 'Aucune'}</span></button>`).join('')}</div>
      ${room.cornice ? `<details class="ne-exact"${CORNICES.some((c) => c && Math.abs(room.cornice!.h - c.h) < 0.005 && Math.abs(room.cornice!.d - c.d) < 0.005) ? '' : ' open'}><summary>Mesures exactes</summary><div class="grid2"><label>Hauteur (cm)<input id="rCh" type="number" value="${cm(room.cornice.h)}"></label><label>Saillie (cm)<input id="rCd" type="number" value="${cm(room.cornice.d)}"></label></div></details>` : ''}
      ${room.walls.length > 4 && (m.floorArea ?? 0) > 20 ? `<button id="rSplit" class="btn primary wide">${ic('split', 16)}Découper en pièces</button>` : ''}
      <button id="insDel" class="danger">Supprimer la pièce</button>`
    $<HTMLInputElement>('#rN').onchange = (e) => { room.name = (e.target as HTMLInputElement).value || room.name; persist(); editor.render(); renderInspector() }
    host.querySelectorAll<HTMLButtonElement>('.cor-chips button').forEach((b) => (b.onclick = () => { const c = CORNICES[+b.dataset.c!]; room.cornice = c ? { h: c.h, d: c.d } : null; persist(); editor.render(); renderInspector() }))
    num('#rCh', (v) => { room.cornice = { ...room.cornice!, h: Math.max(0.02, v / 100) } })
    num('#rCd', (v) => { room.cornice = { ...room.cornice!, d: Math.max(0.01, v / 100) } })
    $('#rDup').onclick = () => dupRoom(room.id)
    $('#rTurn').onclick = () => turnRoom(room.id, 90)
    const spb = host.querySelector<HTMLButtonElement>('#rSplit')
    if (spb) spb.onclick = () => splitRoomUI(room.id)
    num('#rH', (v) => {
      if (!(v >= 150 && v <= 800)) { toast('Hauteur gardée : elle va de 150 à 800 cm.', null, 'wall', 5000); return }
      const H = v / 100
      for (const w of room.walls) { const b0 = w.transform[13] - w.height / 2; w.height = H; w.transform[13] = b0 + H / 2 }
    })
  } else if (wallRoom && editor.part) {
    const v = editor.part
    host.innerHTML = `<h4>${ic('scissors')}Partie du mur</h4>
      <div class="ins-acts"><button data-pa="cut" class="danger">${ic('trash', 16)}Supprimer</button><button data-pa="pass">${ic('bay', 16)}Passage</button><button data-pa="posts">${ic('claustra', 16)}Claustra</button><button data-pa="detach" title="Couper aux deux limites pour déplacer cette partie seule">${ic('split', 16)}Détacher</button></div>
      <p>Tirez les deux limites sur le mur, puis choisissez.</p>
      <label>Longueur de la partie (cm)<input id="pW" type="number" min="5" value="${cm(v.s1 - v.s0)}"></label>
      <button id="pBack" class="btn secondary wide">Revenir au mur entier</button>`
    del = false
    host.querySelectorAll<HTMLButtonElement>('[data-pa]').forEach((b) => (b.onclick = () => partDo(b.dataset.pa as PartAct)))
    $('#pBack').onclick = () => setPart(null)
    $<HTMLInputElement>('#pW').onchange = (e) => {
      const L = wallFrames(p).find((f) => f.w.id === id)!.L, x = Math.max(0.05, +(e.target as HTMLInputElement).value / 100), q = editor.part!
      // une limite posée au bout du mur y reste
      setPart(q.s1 > L - 0.01 && q.s0 > 0.01 ? { s0: Math.max(0, L - x), s1: L } : { s0: q.s0, s1: Math.min(L, q.s0 + x) })
    }
  } else if (wallRoom) {
    const w = wallRoom.walls.find((x) => x.id === id)!
    const st = settingsOf(p)
    const ext = isExterior(p, id)
    const own = p.wallThickness?.[id]
    const def = ext ? st.wallExt ?? 0.2 : st.wallInt ?? 0.1
    const wt = wallTarget(p, id, wallMode.alone), far = wt && ([0, 1] as const).flatMap((e) => { const r = nextReach(p, wt, e); return r ? [{ e, d: r.d }] : [] }).sort((a, b) => a.d - b.d)[0]
    const small = canTidy(p, id), skew = !small && wt && canStraighten(p, wt) && wallDims(wt).a
    host.innerHTML = `<h4>${ic('wall')}Mur · ${esc(wallRoom.name)}</h4>
      <div class="ins-acts"><button id="wDel" class="danger" title="Supprimer ce mur (Suppr)">${ic('trash', 16)}Supprimer</button><button id="wPart" title="Supprimer, ouvrir ou détacher une partie du mur">${ic('scissors', 16)}Une partie…</button><button id="wDup" title="Copie parallèle de ce mur (Ctrl+D)">${ic('copy', 16)}Dupliquer</button>${far ? `<button id="wJoin" title="Étirer le mur jusqu'au suivant">${ic('link', 16)}Raccorder (+${cm(far.d)} cm)</button>` : ''}</div>
      ${modeRow()}
      <p>${ext ? 'Mur extérieur' : w.free ? 'Cloison dans la pièce' : 'Cloison entre deux pièces'} · hauteur ${fm(w.height)} m</p>
      ${small ? `<button id="wTidy" class="btn primary wide" title="Remplacer les petits murs de ce coin par un coin franc">${ic('sparkles', 16)}Simplifier ce coin</button>` : ''}
      ${skew ? `<button id="wSq" class="btn primary wide">${ic('compass', 16)}Redresser (${(Math.round(skew * 10) / 10).toLocaleString('fr-FR')}° de travers)</button>` : ''}
      <label>Longueur intérieure (cm)<input id="wL" type="number" min="10" value="${cm(w.width)}"></label>
      <label>Hauteur (cm)<input id="wH" type="number" min="30" max="800" value="${cm(w.height)}"></label>
      <label>Épaisseur (cm)<input id="wT" type="number" min="3" max="100" value="${cm(own ?? def)}"></label>
      ${own != null ? '<button id="wReset">Revenir à l\'épaisseur par défaut</button>' : `<p class="note">Épaisseur par défaut (${cm(def)} cm), modifiable ici pour ce mur seul.</p>`}
      <button id="wInfo" class="btn primary wide">${ic('layers', 16)}Composition et état du mur</button>
      <button id="wNiche" class="btn secondary wide">${ic('niche', 16)}Ajouter une niche</button>
      <button id="wElev" class="btn secondary wide">${ic('eye', 16)}Voir l'élévation</button>`
    del = false
    host.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => (b.onclick = () => setWallMode(b.dataset.mode === '1')))
    $('#wDel').onclick = () => wallDo(id, 'del')
    $('#wDup').onclick = () => dupWall(id)
    $('#wPart').onclick = () => startPart(id)
    const wj = host.querySelector<HTMLButtonElement>('#wJoin')
    if (wj) wj.onclick = () => { changeWall(id, (q, t) => connect(q, t, far!.e)); editor.render(); renderInspector() }
    const wti = host.querySelector<HTMLButtonElement>('#wTidy')
    if (wti) wti.onclick = () => tidyUI(id)
    const wsq = host.querySelector<HTMLButtonElement>('#wSq')
    if (wsq) wsq.onclick = () => { changeWall(id, straighten); editor.render(); renderInspector() }
    num('#wH', (v) => { if (v >= 30 && v <= 800) changeWall(id, (q, t) => setWallDim(q, t, 'h', v / 100)); else toast('Hauteur gardée : elle va de 30 à 800 cm.', null, 'wall', 5000) })
    num('#wL', (v) => changeWall(id, (q, t) => setWallDim(q, t, 'w', v / 100)))
    host.querySelector<HTMLButtonElement>('#wNiche')!.onclick = () => addNicheOn(id)
    host.querySelector<HTMLButtonElement>('#wInfo')!.onclick = () => openWallSheetModal(id)
    host.querySelector<HTMLButtonElement>('#wElev')!.onclick = () => { selectedSection = 'elev:' + id; document.querySelector<HTMLButtonElement>('.tabs button[data-tab="sections"]')!.click() }
    num('#wT', (v) => { p.wallThickness = { ...(p.wallThickness ?? {}), [id]: Math.max(0.03, v / 100) } })
    const rb = host.querySelector<HTMLButtonElement>('#wReset')
    if (rb) rb.onclick = () => { if (p.wallThickness) delete p.wallThickness[id]; persist(); editor.render(); renderInspector() }
  } else if (opRoom) {
    const o = [...opRoom.doors, ...opRoom.windows, ...opRoom.openings].find((x) => x.id === id)!
    const fy = Math.min(...p.rooms.flatMap((r) => r.walls.map((w) => w.transform[13] - w.height / 2)))
    const bottom = o.transform[13] - o.height / 2 - fy
    const props = (p.openingProps ??= {})[id] ?? {}
    const isCl = o.category === 'opening' && !!props.posts, lead = o.category === 'door' ? doorLead(p, id) : null, pf = o.category === 'door' ? frenchOf(p, id) : null
    const title = pf ? ic('french') + 'Porte-fenêtre 2 vantaux' : o.category === 'door' ? ic('door') + 'Porte' : o.category === 'window' ? ic('window') + 'Fenêtre' : isCl ? ic('claustra') + 'Claustra (poteaux bois)' : ic('bay') + 'Baie libre'
    host.innerHTML = `<h4>${title}</h4>
      <div class="grid2">
        <label>Largeur (cm)<input id="oW" type="number" value="${cm(o.width)}"></label>
        <label>Hauteur (cm)<input id="oH" type="number" value="${cm(o.height)}"></label>
        ${o.category === 'door' ? '' : `<label>${o.category === 'window' ? 'Allège' : 'Depuis le sol'} (cm)<input id="oB" type="number" min="0" value="${Math.max(0, cm(bottom))}"></label>`}
        ${o.category === 'opening' ? '' : `<label title="Mur épais : distance entre la face du mur, côté pièce, et le cadre">Retrait (cm)<input id="oR0" type="number" min="0" max="150" placeholder="au milieu" value="${props.reveal ? cm(props.reveal) : ''}"></label>`}
        ${pf ? `<label title="Hauteur du bas du vitrage ; 0 pour un vitrage sur toute la hauteur">Soubassement (cm)<input id="oFp" type="number" min="0" value="${cm(pf.panel)}"></label><label title="Barres horizontales dans chaque vitrage">Petits bois<input id="oFb" type="number" min="0" max="6" value="${pf.bars}"></label>${pf.transom ? `<label title="Vitrage fixe au-dessus des vantaux, compris dans la hauteur">Imposte (cm)<input id="oFt" type="number" min="20" value="${cm(pf.transom)}"></label>` : ''}` : ''}
        ${isCl ? `<label>Poteaux<input id="oN" type="number" min="1" max="30" value="${props.posts}"></label><label>Muret (cm)<input id="oM" type="number" min="0" value="${cm(props.base ?? 0)}"></label>` : ''}
      </div>
      ${o.category === 'opening' ? `<div class="row"><button id="oCl">${ic(isCl ? 'bay' : 'claustra', 16)}${isCl ? 'Changer en baie libre' : 'Garnir de poteaux (claustra)'}</button></div>${isCl ? '<p>On voit au travers : cette partie n’est comptée ni dans les surfaces de mur ni dans la peinture.</p>' : ''}` : ''}
      ${o.category === 'door' ? `<div class="row"><button id="oHinge">${ic('flip', 16)}${pf ? 'Côté poignée' : 'Charnière'}</button><button id="oSide">${ic('refresh', 16)}Sens d'ouverture</button></div>
      <div class="row">${pf ? `<button id="oTr">${ic('window', 16)}${pf.transom ? "Retirer l'imposte" : 'Ajouter une imposte'}</button>` : ''}<button id="oFr">${ic(pf ? 'door' : 'french', 16)}${pf ? 'Porte simple' : 'Changer en porte-fenêtre'}</button></div>
      <label class="check-row"><input id="oExt" type="checkbox"${lead!.outside ? ' checked' : ''}> Donne sur l'extérieur ou le palier</label>${lead!.why && props.outside === undefined ? `<p class="note">${esc(lead!.why)}</p>` : ''}` : ''}
      ${placeRow()}
      <div class="row"><button id="oDup">${ic('copy', 16)}Dupliquer</button><button id="insDel" class="danger">Supprimer</button></div>
      <p class="note">Glissez sur le plan pour déplacer, même jusqu'à un autre mur.</p>`
    placeActs()
    num('#oW', (v) => dim('w', v))
    num('#oH', (v) => dim('h', v))
    num('#oB', (v) => dim('b', v))
    typed('#oR0', (v) => { setReveal(p, id, Math.max(0, Math.min(1.5, (v ?? 0) / 100))); return null })
    num('#oN', (v) => { p.openingProps![id] = { ...props, posts: Math.max(1, Math.min(30, Math.round(v))) } })
    num('#oM', (v) => { p.openingProps![id] = { ...props, base: Math.max(0, Math.min(o.height - 0.2, v / 100)) } })
    num('#oFp', (v) => setFrench(p, id, { panel: Math.max(0, Math.min(o.height - (pf?.transom ?? 0) - 0.4, v / 100)) }))
    num('#oFb', (v) => setFrench(p, id, { bars: Math.max(0, Math.min(6, Math.round(v))) }))
    num('#oFt', (v) => setFrench(p, id, { transom: Math.max(0.2, Math.min(o.height - 1.2, v / 100)) }))
    const frb = host.querySelector<HTMLButtonElement>('#oFr'), trb = host.querySelector<HTMLButtonElement>('#oTr')
    if (frb) frb.onclick = () => { setKind(p, id, pf ? 'door' : 'french'); persist(); editor.render(); renderInspector() }
    if (trb) trb.onclick = () => { toggleTransom(p, id); persist(); editor.render(); renderInspector() }
    const clb = host.querySelector<HTMLButtonElement>('#oCl')
    if (clb) clb.onclick = () => { p.openingProps![id] = { ...props, posts: isCl ? undefined : 4 }; persist(); editor.render(); renderInspector() }
    const ob = host.querySelector<HTMLInputElement>('#oExt')
    if (ob) ob.onchange = () => { p.openingProps![id] = { ...p.openingProps![id], outside: ob.checked }; persist(); renderInspector() }
    const hb = host.querySelector<HTMLButtonElement>('#oHinge')
    if (hb) hb.onclick = () => { flipHinge(p, id); persist(); editor.render(); renderInspector() }
    const sb = host.querySelector<HTMLButtonElement>('#oSide')
    if (sb) sb.onclick = () => { flipSide(p, id); persist(); editor.render(); renderInspector() }
  } else { host.innerHTML = ''; return }
  if (del) $('#insDel').onclick = () => editor.deleteSelected()
  stackRow(p, host, id)
  if (groupKind(p, id) && !editor.part) {
    const more = document.createElement('button')
    more.className = 'btn secondary wide ins-more'
    more.innerHTML = `${ic('multi', 16)}Choisir d'autres éléments`
    more.title = 'Pour les déplacer ensemble'
    more.onclick = () => { editor.startMulti(); syncEdit() }
    if (del) { const d = $('#insDel'); (d.closest('.row') ?? d).before(more) }
    else host.querySelector('.ins-acts')!.after(more)
  }
  const x = document.createElement('button')
  x.className = 'ins-close'
  x.innerHTML = ic('x', 16)
  x.title = 'Fermer'
  x.onclick = (e) => { e.stopPropagation(); editor.select(null) }
  host.prepend(x)
  const h4 = host.querySelector('h4')
  if (h4) h4.insertAdjacentHTML('beforeend', `<span class="ins-chev">${ic('chevron', 16)}</span>`)
  if (id !== lastInspected) {
    lastInspected = id
    host.classList.toggle('folded', isDrawer())
    if (wallRoom && isDrawer()) editor.keepWallAbove(id, host.getBoundingClientRect().top)
    if (!isDrawer()) host.closest('.tools')?.scrollTo({ top: 0, behavior: 'smooth' })
  }
}

function splitRoomUI(id: string) {
  const p = current()
  if (!p) return
  const n = splitRoom(p, id)
  if (!n) { alert("Je n'ai pas trouvé de cloisons qui ferment des pièces dans ce scan. Vous pouvez redessiner les pièces avec « Dessiner une pièce ».") ; return }
  persist()
  editor.select(null)
  editor.render()
  alert(`${n} pièces créées. Touchez chacune pour vérifier son nom (annulable avec ↶).`)
}

// Fiche de l'élément sélectionné : dans le panneau de gauche sur iPad et PC, en tiroir repliable en bas du plan
// sur téléphone et dans la vue double sur iPad.
let lastInspected: string | null = null
const isDrawer = () => (tab === 'split' ? compactSplit.matches : window.innerWidth <= 760)
function placeInspector() {
  const ins = $('#inspector')
  const target = isDrawer() ? $('#tab-plan .plan-wrap') : $('#tab-plan .tools')
  if (ins.parentElement !== target) {
    if (isDrawer()) target.insertBefore(ins, target.querySelector('.plan-ctrl'))
    else target.querySelector('.layer-switch')!.after(ins)
  }
  if (!isDrawer()) ins.classList.remove('folded')
}
placeInspector()
window.addEventListener('resize', placeInspector)
$('#inspector').addEventListener('click', (e) => {
  if (!isDrawer() || !(e.target as Element).closest('h4')) return
  $('#inspector').classList.toggle('folded')
})
$('#planHost').addEventListener('pointerdown', () => { if (isDrawer()) $('#inspector').classList.add('folded') }, true)

// ---------- 3D ----------

const v3 = () => viewer!
document.querySelectorAll<HTMLButtonElement>('.v3d-bar [data-mode]').forEach((b) =>
  b.addEventListener('click', () => {
    if (!viewer) return
    v3().setMode(b.dataset.mode as 'orbit' | 'walk')
    document.querySelectorAll('.v3d-bar [data-mode]').forEach((x) => x.classList.toggle('active', x === b))
    $('#walkHelp').classList.toggle('show', b.dataset.mode === 'walk')
  }),
)
$('#v3dTop').addEventListener('click', () => {
  viewer?.topView()
  document.querySelectorAll('.v3d-bar [data-mode]').forEach((x) => x.classList.toggle('active', (x as HTMLElement).dataset.mode === 'orbit'))
  $('#walkHelp').classList.remove('show')
})
function updateDimChip(label: string | null) {
  const chip = $('#dimChip')
  const on = !!viewer?.showDims
  chip.classList.toggle('show', on)
  chip.classList.toggle('sel', !!label)
  chip.innerHTML = label ? `${ic('ruler', 16)}Cotes : <b>${esc(label)}</b> <button id="dimChipX" title="Tout revoir">${ic('x', 14)}</button>` : `${ic('pointer', 16)}Touchez une pièce, un mur ou une fenêtre`
  const x = chip.querySelector<HTMLButtonElement>('#dimChipX')
  if (x) x.onclick = () => v3().selectDim(null)
}
$('#v3dDims').addEventListener('click', (e) => {
  if (!viewer) return
  v3().onDimSelect = updateDimChip
  v3().setDims(!v3().showDims)
  ;(e.currentTarget as HTMLElement).classList.toggle('active', v3().showDims)
  updateDimChip(null)
  // vue double : les cotes portent tout de suite sur l'élément déjà choisi
  if (tab === 'split' && v3().showDims) v3().select(editor.selected)
})
for (const l of ['furn', 'elec', 'plumb'] as const) {
  $(LAYER_BTN[l][0]).addEventListener('click', () => setLayerShown(l, !planShows(l), 'plan'))
  $(LAYER_BTN[l][1]).addEventListener('click', () => { if (viewer) setLayerShown(l, !view3dShows(l), '3d') })
}
$('#v3dXray').addEventListener('click', (e) => { if (!viewer) return; v3().setXray(!v3().xray); (e.currentTarget as HTMLElement).classList.toggle('active', v3().xray) })
function setAfterUI(on: boolean) {
  $('#v3dAfter').classList.toggle('active', on)
  const b = $('#v3dBadge')
  b.hidden = false
  b.className = 'v3d-badge ' + (on ? 'after' : 'before')
  b.innerHTML = on ? `${ic('sparkles', 15)} Après travaux · touchez une pièce pour ses finitions` : 'Avant travaux'
  if (!on && document.querySelector('#wallSheet.finish')) renderFinishSheet($('#wallSheet'), null)
}
function showAfter(on: boolean) {
  $<HTMLButtonElement>('.tabs button[data-tab="view3d"]').click()
  setCompare(on)
}
$('#v3dAfter').addEventListener('click', () => { if (!viewer) return; if (v3().split != null) setCompare(false); v3().setAfter(!v3().after); setAfterUI(v3().after) })

// Comparaison : avant à gauche, après à droite, séparateur à glisser
function setCompare(on: boolean) {
  const host = $('#view3dHost')
  host.querySelector('.v3d-split')?.remove()
  v3().setCompare(on)
  $('#v3dCompare').classList.toggle('active', on)
  if (!on) { setAfterUI(v3().after); return }
  $('#v3dAfter').classList.remove('active')
  $('#v3dBadge').hidden = true
  const el = document.createElement('div')
  el.className = 'v3d-split'
  el.innerHTML = `<span class="lb l">Avant</span><span class="lb r">Après</span><div class="bar"><div class="knob">${ic('flip', 18)}</div></div>`
  host.append(el)
  const bar = el.querySelector('.bar') as HTMLElement
  const place = () => { bar.style.left = `${(v3().split ?? 0.5) * 100}%` }
  place()
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation()
    bar.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      const r = host.getBoundingClientRect()
      v3().split = Math.min(0.97, Math.max(0.03, (ev.clientX - r.left) / r.width))
      place()
    }
    bar.addEventListener('pointermove', move)
    bar.addEventListener('pointerup', () => bar.removeEventListener('pointermove', move), { once: true })
  })
}
$('#v3dCompare').addEventListener('click', () => { if (!viewer) return; setCompare(v3().split == null) })
let lidarOn = false
/** Maillage et carte de planéité : limités aux pièces affichées. */
let lidarMesh: Awaited<ReturnType<typeof loadMesh>> = null
let flatSurfs: ReturnType<typeof analyzeFlatness> = []
function drawLidar() { const p = current(); if (lidarOn && lidarMesh && p) v3().setLidar(meshObject(p, hiddenRooms().size ? meshWhere(lidarMesh, (x, z) => v3().showsAt(x, z)) : lidarMesh)) }
function drawFlat() { if (flatOn) v3().setFlat(flatnessObject(flatSurfs.map((s) => ({ ...s, cells: s.cells.filter((c) => v3().showsAt((c.quad[0][0] + c.quad[2][0]) / 2, (c.quad[0][2] + c.quad[2][2]) / 2)) })))) }
$('#v3dLidar').addEventListener('click', async (e) => {
  const p = current(), b = e.currentTarget as HTMLElement
  if (!viewer || !p) return
  lidarOn = !lidarOn
  b.classList.toggle('active', lidarOn)
  if (!lidarOn) { v3().setLidar(null); return }
  const m = await loadMesh(p.id)
  if (!m) { alert("Le maillage LiDAR n'est pas sur cet appareil. Importez le fichier .bat3d.json reçu de l'iPhone ici."); lidarOn = false; b.classList.remove('active'); return }
  lidarMesh = m
  drawLidar()
})
let flatOn = false
async function setFlat(on: boolean) {
  const p = current(), card = $('#flatCard')
  flatOn = on
  $('#v3dFlat').classList.toggle('active', on)
  if (!on || !viewer || !p) { viewer?.setFlat(null); card.hidden = true; return }
  const demo = p.id === DEMO_ID
  const m = demo ? demoFlatMesh(p) : await loadMesh(p.id)
  if (!m) { alert("Le maillage LiDAR n'est pas sur cet appareil. Importez le fichier .bat3d.json reçu de l'iPhone ici."); setFlat(false); return }
  if (!flatOn) return
  const surfs = analyzeFlatness(p, m)
  flatSurfs = surfs
  drawFlat()
  $('#wallSheet').classList.remove('show')
  const finds = flatFindings(surfs)
  const legend: [string, string][] = [[flatColor(-0.012), 'Creux > 1 cm'], [flatColor(-0.007), 'Creux 5 à 10 mm'], [flatColor(0), '± 5 mm'], [flatColor(0.007), 'Bosse 5 à 10 mm'], [flatColor(0.012), 'Bosse > 1 cm']]
  card.innerHTML = `
    <div class="fc-head"><button class="fc-fold" title="Replier">${ic('scan', 16)}Planéité <em>indicative</em><span class="chev">${ic('chevron', 14)}</span></button><button class="fc-x" title="Fermer">${ic('x', 16)}</button></div>
    <div class="fc-body">
      <div class="fc-legend">${legend.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</div>
      <p class="fc-note">Écart de chaque zone de 15 cm au plan moyen de la surface. Le LiDAR de l'iPhone mesure à 1 à 2 cm près : à confirmer à la règle de 2 m avant un ragréage ou un enduit.${demo ? ' Démo : maillage simulé.' : ''}</p>
      ${finds.length ? `<h6>À vérifier sur place</h6><ul>${finds.slice(0, 5).map((f, i) => `<li data-i="${i}" title="Voir cette surface"><b>${esc(f.text)}</b><span>${f.detail}</span></li>`).join('')}</ul>${finds.length > 5 ? `<p class="fc-more">et ${finds.length - 5} autres surfaces</p>` : ''}` : '<p class="fc-ok">Aucun écart de plus de 8 mm relevé.</p>'}
    </div>`
  card.hidden = false
  card.classList.toggle('folded', matchMedia('(max-width: 760px)').matches)
  card.querySelectorAll<HTMLElement>('li[data-i]').forEach((li) => (li.onclick = () => {
    const f = finds[+li.dataset.i!].surf.focus
    v3().focusOn(f.at, f.from)
    if (matchMedia('(max-width: 760px)').matches) card.classList.add('folded')
  }))
  card.querySelector<HTMLButtonElement>('.fc-x')!.onclick = () => setFlat(false)
  card.querySelector<HTMLButtonElement>('.fc-fold')!.onclick = () => card.classList.toggle('folded')
}
$('#v3dFlat').addEventListener('click', () => setFlat(!flatOn))

// Pièces masquées : gardées par projet le temps de la session, jamais enregistrées dans le projet
const hiddenBy = new Map<string, Set<string>>()
const hiddenRooms = (): ReadonlySet<string> => hiddenBy.get(currentId ?? '') ?? new Set()
const roomList = new RoomList($('#roomPanel'), $('#roomChip'), {
  project: current,
  hidden: hiddenRooms,
  close: () => showRoomPanel(false),
  set: (h, frame) => {
    if (!viewer || !currentId) return
    hiddenBy.set(currentId, h)
    viewer.setHidden(h)
    // ce qui était choisi dans une pièce masquée ne l'est plus
    if ((editor.multi.length ? editor.multi : [editor.selected]).some((id) => viewer!.hides(id))) editor.select(null)
    if (viewer.hides($('#wallSheet').dataset.of ?? null)) renderWallSheet($('#wallSheet'), null)
    if (editor.multi.length) viewer.highlight(editor.multi)
    syncEdit()
    drawLidar()
    drawFlat()
    roomList.render()
    insetPanel()
    if (frame) viewer.frameRooms()
  },
})
function showRoomPanel(on: boolean) {
  if (on) { $('#cutPanel').classList.remove('show'); $('#v3dCut').classList.remove('active'); renderWallSheet($('#wallSheet'), null) }
  $('#roomPanel').classList.toggle('show', on)
  $('#v3dRooms').classList.toggle('active', on)
  viewer?.setRoomTags(on ? (id) => roomList.toggle(id) : null)
  roomList.render()
  insetPanel()
}
/** Vue étroite : la liste occupe le bas, la maquette se centre au-dessus. */
function insetPanel() {
  const l = $('#roomPanel'), host = $('#view3dHost')
  viewer?.setInset(l.offsetWidth > host.offsetWidth * 0.8 ? host.getBoundingClientRect().bottom - l.getBoundingClientRect().top : 0)
}
addEventListener('resize', insetPanel)
$('#v3dRooms').addEventListener('click', () => { if (viewer) showRoomPanel(!$('#roomPanel').classList.contains('show')) })
$('#v3dCut').addEventListener('click', (e) => { showRoomPanel(false); const on = $('#cutPanel').classList.toggle('show'); $('#cutPanel').classList.remove('folded'); (e.currentTarget as HTMLElement).classList.toggle('active', on) })
$('#cutFold').addEventListener('click', () => $('#cutPanel').classList.toggle('folded'))
$('#cutClose').addEventListener('click', () => { $('#cutPanel').classList.remove('show'); $('#v3dCut').classList.remove('active') })
$('#v3dShot').addEventListener('click', () => {
  const p = current()
  if (!viewer || !p) return
  const a = document.createElement('a')
  a.href = v3().screenshot()
  a.download = `${safeName(p)}-3d.png`
  a.click()
})
let cutFlip = false
function applyCut() {
  if (!viewer) return
  const hOn = $<HTMLInputElement>('#cutHOn').checked
  const h = +$<HTMLInputElement>('#cutH').value
  $('#cutHVal').textContent = hOn ? `à ${fm(h)} m` : ''
  const axis = ($<HTMLSelectElement>('#cutAxis').value || null) as 'x' | 'z' | null
  const b = v3().bounds()
  const t = +$<HTMLInputElement>('#cutPos').value
  const pos = axis === 'x' ? b.minX + (b.maxX - b.minX) * t : b.minZ + (b.maxZ - b.minZ) * t
  v3().setClip({ h: hOn ? h : null, axis, pos, flip: cutFlip })
}
function updateCutRanges() { applyCut() }
;['#cutHOn', '#cutH', '#cutAxis', '#cutPos'].forEach((id) => $(id).addEventListener('input', applyCut))
$('#cutFlip').addEventListener('click', () => { cutFlip = !cutFlip; applyCut() })

// ---------- Coupes ----------

let selectedSection: string | null = null

function keyPlanSvg(p: Project, hi?: { a: { x: number; z: number }; b: { x: number; z: number }; n: { x: number; z: number } }, secLine?: { a: { x: number; z: number }; b: { x: number; z: number } }) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
  const polys = p.rooms.map((r) => roomPoly(r)).filter(Boolean) as number[][][]
  for (const q of polys) for (const c of q) { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); z0 = Math.min(z0, c[2]); z1 = Math.max(z1, c[2]) }
  if (!isFinite(x0)) return ''
  const pad = 1
  let body = polys.map((q) => `<polygon points="${q.map((c) => `${c[0]},${c[2]}`).join(' ')}" fill="#fffdf7" stroke="#5c4a3d" stroke-width="0.12"/>`).join('')
  if (hi) {
    const m = { x: (hi.a.x + hi.b.x) / 2, z: (hi.a.z + hi.b.z) / 2 }
    const e = { x: m.x - hi.n.x * 1.1, z: m.z - hi.n.z * 1.1 }
    body += `<line x1="${hi.a.x}" y1="${hi.a.z}" x2="${hi.b.x}" y2="${hi.b.z}" stroke="#e11d48" stroke-width="0.35" stroke-linecap="round"/><circle cx="${e.x}" cy="${e.z}" r="0.35" fill="#e11d48"/><line x1="${e.x}" y1="${e.z}" x2="${m.x - hi.n.x * 0.3}" y2="${m.z - hi.n.z * 0.3}" stroke="#e11d48" stroke-width="0.15"/>`
  }
  if (secLine) body += `<line x1="${secLine.a.x}" y1="${secLine.a.z}" x2="${secLine.b.x}" y2="${secLine.b.z}" stroke="#7c3aed" stroke-width="0.2" stroke-dasharray="0.6 0.3"/>`
  return `<svg class="keyplan" viewBox="${x0 - pad} ${z0 - pad} ${x1 - x0 + 2 * pad} ${z1 - z0 + 2 * pad}">${body}</svg>`
}

function renderSections() {
  const p = current()
  const list = $('#secList'), host = $('#secHost')
  if (!p) { list.innerHTML = ''; host.innerHTML = ''; return }
  if (!(p.sections ?? []).length && p.rooms.length) { p.sections = autoSections(p); persist() }
  const secs = p.sections ?? []
  const frames = wallFrames(p)
  const isElev = selectedSection?.startsWith('elev:')
  const elevFrame = isElev ? frames.find((f) => f.w.id === selectedSection!.slice(5)) : undefined
  if (!elevFrame && !secs.find((x) => x.id === selectedSection)) selectedSection = secs[0]?.id ?? (frames[0] ? 'elev:' + frames[0].w.id : null)
  const cuts = secs.filter((x) => x.kind !== 'facade'), facs = secs.filter((x) => x.kind === 'facade')
  const btn = (x: Section) => `<button class="tool ${x.id === selectedSection ? 'active' : ''}" data-sec="${x.id}"><span class="sym">${x.kind === 'facade' ? ic('building') : `<b>${esc(x.name)}</b>`}</span>${x.kind === 'facade' ? esc(x.name) : `Coupe ${esc(x.name)}-${esc(x.name)}`}</button>`
  const curRoom = elevFrame?.i
  const elevs = p.rooms.map((r, i) => {
    const fr = frames.filter((f) => f.i === i)
    if (!fr.length) return ''
    return `<details class="elev-room" ${i === curRoom ? 'open' : ''}><summary>${esc(r.name)} <span class="note">${fr.length} murs</span></summary><div class="elev-walls">${fr.map((f) => {
      const t = elevationTitle(p, f).split(', mur ')[1] ?? ''
      const n = r.doors.concat(r.windows, r.openings).filter((o) => o.parentId === f.w.id).length
      return `<button class="chip ${'elev:' + f.w.id === selectedSection ? 'active' : ''}" data-sec="elev:${f.w.id}">${esc(t)}${n ? ` <b>${n}</b>` : ''}</button>`
    }).join('')}</div></details>`
  }).join('')
  list.innerHTML = `<div class="group-title">Élévations intérieures</div>
    <p class="note">Chaque mur vu de face, avec portes, fenêtres, prises et cotes de hauteur.</p>
    ${elevs || '<p class="note">Dessinez des pièces pour voir leurs murs.</p>'}
    <div class="group-title">Façades</div>${facs.map(btn).join('') || '<p class="note">Aucune façade.</p>'}
    <div class="group-title">Coupes</div>${cuts.map(btn).join('') || '<p class="note">Aucune coupe.</p>'}
    <button id="autoSec" class="btn secondary wide">${ic('refresh', 16)}Recalculer coupes et façades</button>
    <p class="note">Coupe sur mesure : onglet Plan, outil « Ligne de coupe ».</p>
    ${selectedSection ? `<button id="secPrint" class="btn primary wide">${ic('print', 16)}Imprimer à l'échelle</button>${isElev ? '' : `<button id="secMove" class="btn secondary wide">${ic('move', 16)}Déplacer sur le plan</button><button id="secDup" class="btn secondary wide">${ic('copy', 16)}Dupliquer</button><button id="secDel" class="danger wide">Supprimer</button>`}` : ''}`
  list.querySelectorAll<HTMLButtonElement>('[data-sec]').forEach((b) => b.addEventListener('click', () => { selectedSection = b.dataset.sec!; renderSections(); if (window.innerWidth <= 760) host.scrollIntoView({ behavior: 'smooth' }) }))
  $('#autoSec').onclick = () => {
    const auto = autoSections(p)
    const keep = (p.sections ?? []).filter((x) => x.kind !== 'facade' && !['A', 'B'].includes(x.name))
    p.sections = [...auto, ...keep]
    selectedSection = auto[0]?.id ?? null
    persist(); renderSections()
  }
  const ab = archBounds(p)
  // texte plus grand sur téléphone, où tout le dessin tient sur quelques centimètres
  const small = host.clientWidth < 600
  const fs = Math.min(small ? 0.6 : 0.3, Math.max(0.13, Math.max(ab.maxX - ab.minX, ab.maxZ - ab.minZ) / (small ? 32 : 75)))
  const pb = list.querySelector<HTMLButtonElement>('#secPrint')
  if (elevFrame) {
    const title = elevationTitle(p, elevFrame)
    if (pb) pb.onclick = () => printSheets(p, [{ title: `Élévation : ${title}`, kind: 'section', build: (z) => wallElevationSvg(p, elevFrame.w.id, z, true) }], 'A4')
    const r = wallElevationSvg(p, elevFrame.w.id, Math.min(0.25, Math.max(0.1, Math.max(elevFrame.L, elevFrame.h * 1.3) / 32)))
    host.innerHTML = `<div class="sec-head"><div class="sec-title">Élévation : ${esc(title)}</div>${keyPlanSvg(p, elevFrame)}</div><svg class="plan" viewBox="${r.box.x} ${r.box.y} ${r.box.w} ${r.box.h}" font-family="Inter Variable, Inter, sans-serif">${r.body}</svg>`
    attachPanZoom(host.querySelector<SVGSVGElement>('svg.plan')!)
    return
  }
  const sec = secs.find((x) => x.id === selectedSection)
  if (pb && sec) pb.onclick = () => printSheets(p, [{ title: sec.kind === 'facade' ? sec.name : `Coupe ${sec.name}-${sec.name}`, kind: 'section', build: (z) => sectionSvg(p, sec, z, true) }], 'A4')
  const mb = list.querySelector<HTMLButtonElement>('#secMove')
  if (mb && sec) mb.onclick = () => { document.querySelector<HTMLButtonElement>('.layer-switch button[data-layer="archi"]')!.click(); document.querySelector<HTMLButtonElement>('.tabs button[data-tab="plan"]')!.click(); editor.select(sec.id) }
  const dup = list.querySelector<HTMLButtonElement>('#secDup')
  if (dup && sec) dup.onclick = () => { const c = duplicateSection(p, sec.id); if (c) { selectedSection = c.id; persist(); renderSections() } }
  const db = list.querySelector<HTMLButtonElement>('#secDel')
  if (db && sec) db.onclick = () => { p.sections = secs.filter((x) => x.id !== sec.id); persist(); renderSections() }
  if (!sec) { host.innerHTML = `<div class="sec-empty">${ic('scissors', 40)}<br>Choisissez une vue</div>`; return }
  const r = sectionSvg(p, sec, fs), skew = sectionSkew(p, sec), all = secs.filter((x) => sectionSkew(p, x))
  host.innerHTML = `${skew ? `<div class="overlap-note skew-note"><p>${ic('alert', 18)}<span><b>${sec.kind === 'facade' ? 'Cette façade est vue' : 'Cette coupe est'} de travers</b>, à ${Math.round(skew)}° des murs : les longueurs et les épaisseurs sont faussées.</span></p><button id="secFix" class="btn primary">Redresser</button>${all.length > 1 ? `<button id="secFixAll" class="btn secondary">Tout redresser (${all.length})</button>` : ''}</div>` : ''}<div class="sec-head"><div class="sec-title">${sec.kind === 'facade' ? esc(sec.name) : `Coupe ${esc(sec.name)}-${esc(sec.name)}`}</div>${keyPlanSvg(p, undefined, sec)}</div><svg class="plan" viewBox="${r.box.x} ${r.box.y} ${r.box.w} ${r.box.h}" font-family="Inter Variable, Inter, sans-serif">${r.body}</svg>`
  const mend = (l: Section[]) => { for (const x of l) straightenSection(p, x); persist(); renderSections() }
  host.querySelector<HTMLButtonElement>('#secFix')?.addEventListener('click', () => mend([sec]))
  host.querySelector<HTMLButtonElement>('#secFixAll')?.addEventListener('click', () => mend(all))
  attachPanZoom(host.querySelector<SVGSVGElement>('svg.plan')!)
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
  host.innerHTML = `${overlapNote()}
    <h2>Pièces</h2>
    <table><tr><th>Pièce</th><th class="num">Sol (m²)</th><th class="num">Hauteur (m)</th><th class="num">Périmètre (m)</th><th class="num">Murs brut (m²)</th><th class="num">Ouvertures (m²)</th><th class="num">Murs net (m²)</th><th class="num">Plinthes (m)</th></tr>${rows}</table>
    <h2>Murs, cloisons et menuiseries</h2>
    ${bomTable(structureBom(p))}
    ${(() => { const j = joinery(p); return j.length ? `<table><tr><th>Repère</th><th>Type</th><th>Pièce</th><th class="num">Largeur</th><th class="num">Hauteur</th><th class="num">Allège</th><th>Mur</th></tr>${j.map((r) => `<tr><td><b>${r.ref}</b></td><td>${r.kind}</td><td>${esc(r.room)}</td><td class="num">${nf(r.w)}</td><td class="num">${nf(r.h)}</td><td class="num">${r.kind === 'Fenêtre' ? nf(r.sill) : '–'}</td><td>${r.where}</td></tr>`).join('')}</table>` : '' })()}
    <h2>Composition et état des murs</h2>
    ${wallInfoTable(p)}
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
    <p><button id="printMetres" class="btn secondary">${ic('print', 16)}Imprimer / PDF</button></p>`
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
    { id: 'ifc', ico: 'building', title: 'IFC (SketchUp Pro, BIM)', text: 'Murs, portes, fenêtres, sols et pièces (nom, surface, hauteur) reconnus comme tels. Sols de 20 cm par convention : le scan ne mesure pas leur épaisseur. Dans SketchUp Pro : Fichier > Importer > IFC.' },
    { id: 'obj', ico: 'cube', title: 'OBJ (SketchUp, Blender)', text: 'Modèle 3D simple en volumes. Dans SketchUp : Fichier > Importer > OBJ.' },
    { id: 'dxf', ico: 'compass', title: 'DXF (plan 2D)', text: 'Plan coté par calques (murs, ouvertures, électricité, plomberie). AutoCAD, LibreCAD, SketchUp Pro.' },

    { id: 'json', ico: 'save', title: 'Sauvegarde du projet', text: 'Fichier .bat3d.json complet : plan, calques, photos, objets scannés et maillage LiDAR. À réimporter ici ou sur un autre appareil.' },
  ]
  const opt = (id: string, label: string, on = true) => `<label class="chk"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> ${label}</label>`
  host.innerHTML = `<h2>Plans à l'échelle</h2>
    <div class="card print-card"><div class="ico">${ic('print', 22)}</div><h3>Dossier de plans (PDF)</h3>
      <p>Plans cotés à l'échelle (1:50, 1:100…) avec cartouche, flèche du nord et légende. Dans la fenêtre d'impression, choisissez « Enregistrer au format PDF ».</p>
      <div class="chks">${opt('pPlan', 'Plan coté')}${opt('pFurn', 'avec mobilier')}${opt('pElec', 'Plan électricité', !!p.equipments?.some((e) => e.layer === 'elec'))}${opt('pPlumb', 'Plan plomberie', !!p.equipments?.some((e) => e.layer === 'plumb'))}${opt('pSec', 'Coupes')}${opt('pFac', 'Façades')}${opt('pElv', 'Élévations des murs', false)}</div>
      <div class="row"><select id="pPaper"><option value="A3">A3 paysage</option><option value="A4">A4 paysage</option></select><button id="pGo" class="btn primary">${ic('filedown', 16)}Créer le PDF</button></div>
    </div>
    <h2>Visite</h2>
    <div class="card print-card"><div class="ico">${ic('clipboard', 22)}</div><h3>Dossier de visite (PDF)</h3>
      <p>Plan avec les repères des photos, points relevés sur les murs (défauts, murs porteurs, compositions) et photos légendées. ${(p.photos ?? []).length} photo(s), ${Object.keys(p.wallInfo ?? {}).length ? 'fiches de murs renseignées' : 'aucune fiche de mur'}.</p>
      <div class="row"><button id="vGo" class="btn primary">${ic('filedown', 16)}Créer le dossier de visite</button></div>
    </div>
    <h2>Exporter mon projet</h2><div class="cards">${items.map((i) => `<div class="card"><div class="ico">${ic(i.ico, 22)}</div><h3>${i.title}</h3><p>${i.text}</p><button class="btn secondary" data-x="${i.id}">${ic('download', 16)}Télécharger</button></div>`).join('')}</div>`
  $('#vGo').onclick = () => { printVisit(p) }
  $('#pGo').onclick = () => {
    const c = (id: string) => $<HTMLInputElement>(id).checked
    if ((c('#pSec') || c('#pFac')) && !(p.sections ?? []).length) { p.sections = autoSections(p); persist() }
    const sheets = standardSheets(p, { plan: c('#pPlan'), furniture: c('#pFurn'), elec: c('#pElec'), plumb: c('#pPlumb'), sections: c('#pSec'), facades: c('#pFac'), elevations: c('#pElv') })
    if (!sheets.length) { alert('Cochez au moins une planche.'); return }
    printSheets(p, sheets, $<HTMLSelectElement>('#pPaper').value as 'A3' | 'A4')
  }
  host.querySelectorAll<HTMLButtonElement>('[data-x]').forEach((b) =>
    b.addEventListener('click', () => {
      const n = safeName(p)
      switch (b.dataset.x) {
        case 'ifc': download(`${n}.ifc`, exportIFC(p)); break
        case 'obj': download(`${n}.obj`, exportOBJ(p)); break
        case 'dxf': download(`${n}.dxf`, exportDXF(p), 'application/dxf'); break
        case 'json': saveBackup(p, b); break
      }
    }),
  )
}

/** Télécharge la sauvegarde complète et dit sous le bouton ce qu'elle contient et ce qui lui manque. */
async function saveBackup(p: Project, b: HTMLButtonElement) {
  const was = b.innerHTML, card = b.closest('.card')!
  card.querySelector('.save-note')?.remove()
  b.disabled = true
  b.textContent = 'Préparation…'
  const note = document.createElement('div')
  note.className = 'save-note'
  note.setAttribute('role', 'status')
  try {
    const { json, joined, missing } = await makeBackup(p)
    const blob = new Blob([json], { type: 'application/json' })
    download(`${safeName(p)}.bat3d.json`, blob)
    const mo = blob.size / 1e6, size = mo < 0.1 ? `${Math.ceil(blob.size / 1e3)}\u00a0ko` : `${mo.toFixed(1).replace('.', ',')}\u00a0Mo`
    if (isEmpty(missing)) note.innerHTML = `${ic('check', 16)}<span>Sauvegarde complète (${size})${isEmpty(joined) ? '' : `, avec ${esc(assetsText(joined))}`}.</span>`
    else {
      note.classList.add('warn')
      note.innerHTML = `${ic('alert', 16)}<span>Sauvegarde incomplète (${size}). Absent de cet appareil : ${esc(assetsText(missing, p))}. ${cloud.user ? 'Refaites-la depuis l’appareil d’origine.' : 'Connectez-vous à votre compte ou refaites-la depuis l’appareil d’origine.'}</span>`
    }
  } catch (e) {
    note.classList.add('warn')
    note.innerHTML = `${ic('alert', 16)}<span>Sauvegarde impossible : ${esc((e as Error).message)}</span>`
  }
  b.disabled = false
  b.innerHTML = was
  card.append(note)
}

// ---------- Démarrage ----------

if (!current() && projects.length) currentId = projects[0].id
trackHistory(current()) // sans ce point de départ, la première modification ne pourrait pas être annulée
hydrateIcons()
renderProjectSelect()
renderTools()
requestAnimationFrame(() => editor.fit())
document.addEventListener('gesturestart', (e) => e.preventDefault())

// ---------- Fiche du mur (composition, porteur, état) ----------

function wallTitle(p: Project, wallId: string) {
  const room = p.rooms.find((r) => r.walls.some((w) => w.id === wallId))
  const others = wallTwins(p, wallId).map((t) => p.rooms.find((r) => r.walls.some((w) => w.id === t))?.name).filter(Boolean)
  return { room, title: room ? `Mur · ${room.name}` : 'Mur', sub: others.length ? `Cloison commune avec ${others.join(', ')}` : isExterior(p, wallId) ? 'Mur extérieur' : 'Mur intérieur' }
}

/** Fiche du mur dans un conteneur (panneau de la 3D ou fenêtre du plan). */
function renderWallSheet(host: HTMLElement, wallId: string | null, onClose?: () => void) {
  host.classList.remove('finish')
  const p = current()
  if (!p || !wallId) { host.classList.remove('show'); host.innerHTML = ''; return }
  const { room, title, sub } = wallTitle(p, wallId)
  const w = room?.walls.find((x) => x.id === wallId)
  if (!room || !w) { host.classList.remove('show'); return }
  host.dataset.of = wallId
  const ext = isExterior(p, wallId)
  const saved = wallInfoOf(p, wallId)
  const info: WallInfo = saved ? JSON.parse(JSON.stringify(saved)) : { layers: [], bearing: 'unknown', state: undefined, issues: [], notes: '' }
  const st = settingsOf(p)
  const curT = p.wallThickness?.[wallId] ?? (ext ? st.wallExt ?? 0.2 : st.wallInt ?? 0.1)
  const T = layersThickness(info.layers)
  const save = (redraw3d = false) => {
    saveWallInfo(p, wallId, info.layers.length || info.notes || info.issues?.length || info.state || (info.bearing && info.bearing !== 'unknown') ? info : null)
    persist()
    if (redraw3d) editor.render()
    if (viewer && tab === 'view3d') viewer.show(p, false)
    renderWallSheet(host, wallId, onClose)
  }
  const presets = WALL_PRESETS.filter((x) => x.ext === ext).concat(WALL_PRESETS.filter((x) => x.ext !== ext))
  const opt = (v: string, l: string, sel: boolean) => `<option value="${v}"${sel ? ' selected' : ''}>${esc(l)}</option>`
  host.innerHTML = `<div class="ws-head"><div><h4>${ic('wall', 18)}${esc(title)}</h4><p>${esc(sub)} · ${fm(w.width)} × ${fm(w.height)} m · ${fm(w.width * w.height)} m²</p></div><button class="ne-x ws-x" title="Fermer">${ic('x', 16)}</button></div>
    <div class="ws-body">
      ${host.id === 'wallSheet' && tab === 'view3d' ? `<button class="btn primary wide ws-move">${ic('move', 17)}Déplacer, allonger, couper</button><button class="btn danger wide ws-kill">${ic('trash', 17)}Supprimer ce mur</button><button class="btn wide ws-room">${ic('square', 17)}Choisir toute la pièce</button><div class="ws-sec"><h5>Ajouter ici</h5><div class="ws-add3d">${([['window', 'window', 'Fenêtre'], ['door', 'door', 'Porte'], ['french', 'french', 'Porte-fenêtre'], ['opening', 'bay', 'Baie'], ['niche', 'niche', 'Niche'], ['wall', 'wall', 'Cloison']] as const).filter(([k]) => k !== 'wall' || !w.free).map(([k, i, l]) => `<button data-add3d="${k}">${ic(i, 18)}${l}</button>`).join('')}</div></div>` : ''}
      <div class="ws-sec"><h5>Composition</h5>
        ${info.layers.length ? wallSectionSvg(info.layers) : '<p class="ws-empty">Composition non renseignée. Choisissez un modèle courant ou ajoutez les couches une à une, de la pièce vers l\u2019autre face.</p>'}
        <label class="ws-row"><span>Modèle</span><select class="ws-preset"><option value="">${info.layers.length ? 'Remplacer par un modèle…' : 'Choisir un modèle…'}</option>${presets.map((x) => opt(x.id, x.label, false)).join('')}</select></label>
        <ol class="ws-layers">${info.layers.map((l, i) => `<li data-i="${i}"><span class="ws-sw" style="background:${matOf(l.mat).color}"></span>
          <select class="ws-mat">${WALL_MATERIALS.map((m) => opt(m.id, m.label, m.id === l.mat)).join('')}</select>
          <label class="ws-t"><input type="number" min="0.1" max="100" step="0.05" value="${Math.round(l.t * 10000) / 100}" inputmode="decimal"><span>cm</span></label>
          <span class="ws-mv"><button class="ws-up" title="Monter"${i ? '' : ' disabled'}>↑</button><button class="ws-del" title="Retirer">${ic('x', 14)}</button></span></li>`).join('')}</ol>
        <button class="btn ws-add">${ic('plus', 16)}Ajouter une couche</button>
        ${info.layers.length && Math.abs(T - curT) > 0.004 ? `<div class="ws-thick"><span>Épaisseur du plan : ${cmTxt(curT)} cm, composition : <b>${cmTxt(T)} cm</b></span><button class="btn primary ws-apply">Appliquer au plan</button></div>` : info.layers.length ? `<p class="ws-ok">${ic('check', 14)} Épaisseur du plan conforme (${cmTxt(T)} cm)</p>` : ''}
      </div>
      <div class="ws-sec"><h5>Structure</h5><div class="ws-seg" data-k="bearing">${(['yes', 'no', 'unknown'] as const).map((k) => `<button data-v="${k}" class="${(info.bearing ?? 'unknown') === k ? 'on' : ''}">${BEARING_LABEL[k]}</button>`).join('')}</div>
        ${info.bearing === 'yes' ? '<p class="ws-note">Mur porteur : toute ouverture demande une étude de structure et un linteau ou une poutre.</p>' : ''}</div>
      <div class="ws-sec"><h5>État</h5><div class="ws-seg" data-k="state">${(['good', 'fair', 'bad'] as const).map((k) => `<button data-v="${k}" class="${info.state === k ? 'on ' + k : ''}">${STATE_LABEL[k]}</button>`).join('')}</div>
        <div class="ws-chips">${WALL_ISSUES.map((x) => `<button data-v="${esc(x)}" class="${info.issues?.includes(x) ? 'on' : ''}">${esc(x)}</button>`).join('')}</div>
        ${info.issues?.length ? `<p class="ws-ok">${ic('receipt', 14)} Traitement repris dans le devis (lot Préparation)</p>` : ''}</div>
      <div class="ws-sec"><h5>Notes</h5><textarea class="ws-notes" rows="3" placeholder="Ex. : sondage fait le 12/03, gaine électrique à 1,10 m, ancien conduit de cheminée…">${esc(info.notes ?? '')}</textarea></div>
      ${saved?.updatedAt ? `<p class="ws-meta">Modifié le ${new Date(saved.updatedAt).toLocaleDateString('fr-FR')}${wallTwins(p, wallId).length ? ' · enregistré aussi pour la pièce voisine' : ''}</p>` : ''}
    </div>`
  host.classList.add('show')
  const q = <T extends Element>(sel: string) => host.querySelector(sel) as T
  q<HTMLButtonElement>('.ws-x').onclick = () => { host.classList.remove('show'); host.innerHTML = ''; viewer?.highlight(null); onClose?.() }
  const mv = host.querySelector<HTMLButtonElement>('.ws-move')
  if (mv) mv.onclick = () => editWall3d(wallId)
  const all = host.querySelector<HTMLButtonElement>('.ws-room')
  if (all) all.onclick = () => { const r = p.rooms.find((x) => x.walls.some((k) => k.id === wallId)); if (r) editWall3d(r.id) }
  const kill = host.querySelector<HTMLButtonElement>('.ws-kill')
  if (kill) kill.onclick = () => { renderWallSheet(host, null); wallDo(wallId, 'del') }
  host.querySelectorAll<HTMLButtonElement>('[data-add3d]').forEach((b) => (b.onclick = () => addOnWall3d(b.dataset.add3d as 'window', wallId)))
  q<HTMLSelectElement>('.ws-preset').onchange = (e) => {
    const pr = WALL_PRESETS.find((x) => x.id === (e.target as HTMLSelectElement).value)
    if (!pr) return
    info.layers = pr.layers.map((l) => ({ ...l }))
    if (!info.bearing || info.bearing === 'unknown') info.bearing = pr.bearing
    save()
  }
  host.querySelectorAll<HTMLLIElement>('.ws-layers li').forEach((li) => {
    const i = +li.dataset.i!
    li.querySelector<HTMLSelectElement>('.ws-mat')!.onchange = (e) => { const m = matOf((e.target as HTMLSelectElement).value); info.layers[i] = { mat: m.id, t: m.t }; save() }
    li.querySelector<HTMLInputElement>('input')!.onchange = (e) => { const v = parseFloat((e.target as HTMLInputElement).value.replace(',', '.')); if (v > 0) { info.layers[i].t = Math.round(v * 100) / 10000; save() } }
    li.querySelector<HTMLButtonElement>('.ws-up')!.onclick = () => { if (i) { [info.layers[i - 1], info.layers[i]] = [info.layers[i], info.layers[i - 1]]; save() } }
    li.querySelector<HTMLButtonElement>('.ws-del')!.onclick = () => { info.layers.splice(i, 1); save() }
  })
  q<HTMLButtonElement>('.ws-add').onclick = () => { info.layers.push({ mat: 'ba13', t: matOf('ba13').t }); save() }
  const ap = host.querySelector<HTMLButtonElement>('.ws-apply')
  if (ap) ap.onclick = () => { applyThickness(p, wallId, Math.round(T * 1000) / 1000); save(true) }
  host.querySelectorAll<HTMLElement>('.ws-seg').forEach((g) => g.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => {
    const v = b.dataset.v!
    if (g.dataset.k === 'bearing') info.bearing = v as WallInfo['bearing']
    else info.state = info.state === v ? undefined : (v as WallInfo['state'])
    save()
  })))
  host.querySelectorAll<HTMLButtonElement>('.ws-chips button').forEach((b) => (b.onclick = () => {
    const v = b.dataset.v!
    info.issues = info.issues?.includes(v) ? info.issues.filter((x) => x !== v) : [...(info.issues ?? []), v]
    save()
  }))
  q<HTMLTextAreaElement>('.ws-notes').onchange = (e) => { info.notes = (e.target as HTMLTextAreaElement).value; save() }
}

function openWallSheetModal(wallId: string) {
  const back = document.createElement('div')
  back.className = 'ne-back'
  back.innerHTML = '<div class="ne-sheet ws-modal" role="dialog" aria-label="Fiche du mur"></div>'
  const close = () => back.remove()
  // fermeture par la croix ou Échap seulement (un clic à côté ne ferme plus la fenêtre)
  document.body.append(back)
  renderWallSheet(back.querySelector('.ws-modal')!, wallId, close)
}

/** Tableau des fiches de murs pour les métrés (une ligne par mur, cloisons communes comptées une fois). */
function wallInfoTable(p: Project) {
  const seen = new Set<string>()
  const rows: string[] = []
  const mats = new Map<string, number>()
  const tips = '<p class="note">Touchez un mur dans la vue 3D (ou sélectionnez-le dans le plan) pour renseigner sa composition, s\u2019il est porteur et son état.</p>'
  for (const r of p.rooms) for (const w of r.walls) {
    if (seen.has(w.id)) continue
    const info = p.wallInfo?.[w.id]
    if (!info) continue
    const twins = wallTwins(p, w.id)
    twins.forEach((t) => seen.add(t))
    seen.add(w.id)
    const rooms = [r.name, ...twins.map((t) => p.rooms.find((x) => x.walls.some((y) => y.id === t))?.name).filter(Boolean)].join(' / ')
    const area = w.width * w.height
    for (const l of info.layers) if (!['lame_air', 'autre'].includes(l.mat)) mats.set(l.mat, (mats.get(l.mat) ?? 0) + area)
    const comp = compositionText(info.layers) || '–'
    const state = [info.state ? STATE_LABEL[info.state] : '', ...(info.issues ?? [])].filter(Boolean).join(', ') || '–'
    rows.push(`<tr><td>${esc(rooms)}</td><td class="num">${nf(w.width)}</td><td class="num">${nf(area)}</td><td>${esc(comp)}</td><td class="num">${info.layers.length ? cmTxt(layersThickness(info.layers)) : '–'}</td><td>${info.bearing ? BEARING_LABEL[info.bearing] : '–'}</td><td>${esc(state)}${info.notes ? `<br><span class="note">${esc(info.notes)}</span>` : ''}</td></tr>`)
  }
  if (!rows.length) return tips
  const matRows = [...mats].sort((a, b) => b[1] - a[1]).map(([m, a]) => `<tr><td>${esc(matOf(m).label)}</td><td class="num">${nf(a)}</td></tr>`).join('')
  return `<table><tr><th>Mur (pièces)</th><th class="num">Longueur (m)</th><th class="num">Surface (m²)</th><th>Composition (cm, depuis la pièce)</th><th class="num">Épaisseur (cm)</th><th>Structure</th><th>État</th></tr>${rows.join('')}</table>
    ${matRows ? `<table><tr><th>Matériau en place</th><th class="num">Surface de mur (m²)</th></tr>${matRows}</table>` : ''}${tips}`
}

// ---------- Photos épinglées ----------

/** Choisit une photo (appareil photo ou galerie), puis on touche le plan pour l'épingler. */
function pickGLB() {
  const p = current()
  if (!p) return
  const inp = document.createElement('input')
  inp.type = 'file'
  inp.accept = '.glb,model/gltf-binary'
  inp.onchange = async () => {
    const file = inp.files?.[0]
    if (!file) return
    try {
      const o = await importGLB(p, file)
      persist()
      thumbCache.delete(`scan:${o.id}`)
      document.querySelector<HTMLButtonElement>('.layer-switch button[data-layer="archi"]')?.click()
      editor.setTool({ kind: 'furniture', type: `scan:${o.id}` })
      renderTools()
      updateHint()
      toast(`« ${o.name} » importé : ${cmR(o.w)} × ${cmR(o.d)} cm, hauteur ${cmR(o.h)} cm. Touchez le plan pour le poser.`, null, 'box', 8000)
    } catch {
      alert("Ce fichier n'a pas pu être lu. Utilisez un modèle GLB (glTF binaire), en mètres.")
    }
  }
  inp.click()
}

function pickPhoto() {
  const inp = document.createElement('input')
  inp.type = 'file'
  inp.accept = 'image/*'
  inp.onchange = async () => {
    const f = inp.files?.[0]
    if (!f) return
    try {
      const data = await compressImage(f)
      const id = crypto.randomUUID()
      await savePhoto(id, data)
      document.querySelector<HTMLButtonElement>('.layer-switch button[data-layer="archi"]')?.click()
      editor.setTool({ kind: 'photo', id })
      renderTools()
      updateHint()
    } catch (e) { toast('Photo impossible à lire : ' + (e as Error).message, null, 'camera', 6000) }
  }
  inp.click()
}

async function openPhotoViewer(id: string) {
  const p = current()
  const ph = p?.photos?.find((x) => x.id === id)
  if (!p || !ph) return
  document.querySelector('.photo-back')?.remove()
  const back = document.createElement('div')
  back.className = 'ne-back photo-back'
  const room = p.rooms.find((r) => { const q = roomPoly(r); return q && pointInPoly({ x: ph.x, z: ph.z }, q) })
  back.innerHTML = `<div class="ne-sheet photo-sheet" role="dialog" aria-label="Photo">
    <div class="ne-head"><h3>${ic('camera')} Photo${room ? ' · ' + esc(room.name) : ''}</h3><button class="ne-x" title="Fermer">${ic('x')}</button></div>
    <div class="photo-img"><span class="photo-wait">Chargement…</span></div>
    <div class="photo-foot">
      <input class="photo-cap" type="text" maxlength="140" placeholder="Légende : ex. fissure au-dessus de la porte" value="${esc(ph.caption ?? '')}">
      <span class="photo-date">${new Date(ph.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
      <button class="btn danger-ghost photo-del">${ic('trash', 16)}Supprimer</button>
    </div></div>`
  const close = () => back.remove()
  back.querySelector('.ne-x')!.addEventListener('click', close)
  // fermeture par la croix ou Échap seulement (un clic à côté ne ferme plus la fenêtre)
  back.addEventListener('keydown', (e) => { if (e.key === 'Escape') close() })
  back.querySelector<HTMLInputElement>('.photo-cap')!.onchange = (e) => { ph.caption = (e.target as HTMLInputElement).value.trim() || undefined; persist(); if (viewer && tab === 'view3d') viewer.show(p, false) }
  back.querySelector<HTMLButtonElement>('.photo-del')!.onclick = async () => {
    if (!confirm('Supprimer cette photo ?')) return
    p.photos = (p.photos ?? []).filter((x) => x.id !== id)
    persist()
    editor.render()
    if (viewer && tab === 'view3d') viewer.show(p, false)
    close()
    await deletePhoto(id)
  }
  document.body.append(back)
  const data = await getPhoto(id)
  const box = back.querySelector('.photo-img')!
  box.innerHTML = data ? `<img src="${data}" alt="${esc(ph.caption ?? 'Photo du chantier')}">` : '<span class="photo-wait">Photo pas encore disponible sur cet appareil : connectez-vous au même compte que l\u2019appareil qui l\u2019a prise.</span>'
}
editor.onPhotoOpen = (id) => { openPhotoViewer(id) }
editor.onPhotoPlaced = (id) => { openPhotoViewer(id).then(() => document.querySelector<HTMLInputElement>('.photo-cap')?.focus()) }

// ---------- Finitions en 3D avec devis en direct ----------

function renderFinishSheet(host: HTMLElement, roomId: string | null, delta?: number) {
  const p = current()
  const r = p?.rooms.find((x) => x.id === roomId)
  host.classList.remove('finish')
  if (!p || !r) { host.classList.remove('show'); host.innerHTML = ''; return }
  host.dataset.of = r.id
  if (tab !== 'split') viewer?.highlight(null)
  const w: RoomWorks = { ...worksOf(p, r) }
  const t = totals(p)
  const without = totals({ ...p, works: { ...(p.works ?? {}), [r.id]: PRESETS.find((x) => x.id === 'none')!.works(r) } })
  const roomHt = t.ht - without.ht
  const color = wallColorOf(r, w)
  const seg = (k: string, opts: { v: string; l: string }[], cur: string) => `<div class="ws-seg" data-k="${k}">${opts.map((o) => `<button data-v="${o.v}" class="${cur === o.v ? 'on' : ''}">${o.l}</button>`).join('')}</div>`
  const tog = (k: keyof RoomWorks, label: string) => `<label class="fs-tog"><input type="checkbox" data-t="${k}" ${w[k] ? 'checked' : ''}><span>${label}</span></label>`
  host.innerHTML = `<div class="ws-head"><div><h4>${ic('roller', 18)}Finitions · ${esc(r.name)}</h4><p>Chaque choix met à jour la 3D et le devis.</p></div><button class="ne-x ws-x" title="Fermer">${ic('x', 16)}</button></div>
    <div class="fs-total"><div><span>Total du devis TTC</span><b>${eur(t.ttc)}</b></div><div><span>Cette pièce HT</span><b>${eur(roomHt)}</b></div>${delta ? `<em class="${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '+' : '−'} ${eur(Math.abs(delta))} TTC</em>` : ''}</div>
    <div class="ws-body">
      <div class="ws-sec"><h5>En un geste</h5><div class="ws-chips fs-presets">${PRESETS.map((x) => `<button data-preset="${x.id}">${x.label}</button>`).join('')}</div></div>
      <div class="ws-sec"><h5>Murs</h5>${tog('paintWalls', 'Peinture des murs')}
        <div class="fs-swatches">${PALETTE.map((c) => `<button data-c="${c.c}" title="${c.label}" class="${c.c.toLowerCase() === color.toLowerCase() ? 'on' : ''}" style="background:${c.c}"></button>`).join('')}</div>
        ${tog('wallpaper', 'Décoller le papier peint')}</div>
      <div class="ws-sec"><h5>Sol</h5><div class="ws-chips fs-pick" data-k="floor">${FLOORS.map((f) => `<button data-v="${f.id}" class="${(w.floor ?? 'none') === f.id ? 'on' : ''}">${f.label}</button>`).join('')}</div>${tog('removeFloor', 'Déposer l\u2019ancien sol')}${tog('skirting', 'Plinthes neuves')}</div>
      <div class="ws-sec"><h5>Faïence</h5>${seg('tiling', [{ v: 'none', l: 'Aucune' }, { v: 'half', l: 'Mi-hauteur' }, { v: 'full', l: 'Toute hauteur' }], w.tiling ?? 'none')}</div>
      <div class="ws-sec"><h5>Plafond et menuiseries</h5>${tog('paintCeiling', 'Peinture du plafond')}${r.cornice ? tog('cornice', 'Peinture des corniches') : ''}${r.doors.length ? tog('doors', 'Portes neuves') : ''}${r.windows.length ? tog('windows', 'Fenêtres neuves') : ''}</div>
      <button class="btn secondary fs-quote">${ic('receipt', 16)}Voir le devis détaillé</button>
    </div>`
  host.classList.add('show', 'finish')
  const apply = (nw: RoomWorks) => {
    const before = totals(p).ttc
    p.works = { ...(p.works ?? {}), [r.id]: nw }
    persist()
    viewer?.show(p, false)
    renderFinishSheet(host, r.id, totals(p).ttc - before)
  }
  host.querySelector<HTMLButtonElement>('.ws-x')!.onclick = () => renderFinishSheet(host, null)
  host.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => (b.onclick = () => { const pr = PRESETS.find((x) => x.id === b.dataset.preset)!; apply({ ...pr.works(r), wallColor: w.wallColor }) }))
  host.querySelectorAll<HTMLInputElement>('[data-t]').forEach((i) => (i.onchange = () => apply({ ...w, [i.dataset.t!]: i.checked })))
  host.querySelectorAll<HTMLButtonElement>('.fs-swatches button').forEach((b) => (b.onclick = () => apply({ ...w, wallColor: b.dataset.c, paintWalls: true })))
  host.querySelectorAll<HTMLElement>('.ws-seg, .fs-pick').forEach((g) => g.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => apply({ ...w, [g.dataset.k!]: b.dataset.v }))))
  host.querySelector<HTMLButtonElement>('.fs-quote')!.onclick = () => $<HTMLButtonElement>('.tabs button[data-tab="quote"]').click()
}
