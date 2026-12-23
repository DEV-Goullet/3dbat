// Synchronisation des projets avec Firebase (connexion Google + Firestore).
// Sans connexion, la WebApp fonctionne en local (stockage du navigateur).
import { initializeApp } from 'firebase/app'
import {
  getAuth, GoogleAuthProvider, OAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, sendSignInLinkToEmail,
  isSignInWithEmailLink, signInWithEmailLink, linkWithCredential, type AuthCredential, type AuthProvider, onAuthStateChanged, type User } from 'firebase/auth'
import { getFirestore, collection, doc, getDocs, getDoc, setDoc, deleteDoc, serverTimestamp, query, where, onSnapshot, type Unsubscribe } from 'firebase/firestore'
import type { Project } from './types'

const firebaseConfig = {
  apiKey: 'AIzaSyBMfxbTEqz3ydYGA2reX-Iw1O1T4HUB-2k',
  authDomain: 'dbat-d2b5d.firebaseapp.com',
  projectId: 'dbat-d2b5d',
  storageBucket: 'dbat-d2b5d.firebasestorage.app',
  messagingSenderId: '872392738136',
  appId: '1:872392738136:web:e0a104dec30788af4c912d',
}

const app = initializeApp(firebaseConfig)
const auth = getAuth(app)
const db = getFirestore(app)

export let user: User | null = null

export function onUser(cb: (u: User | null) => void) {
  onAuthStateChanged(auth, (u) => { user = u; cb(u) })
}

auth.languageCode = 'fr'

// Connexion avec un autre mode pour une adresse déjà connue : on garde l'identifiant
// en attente et on le relie au compte dès que la personne s'est connectée avec le mode d'origine.
let pending: AuthCredential | null = null
const PENDING_NAME = 'bat3d.pendingProvider'
async function linkPending() {
  if (!pending || !auth.currentUser) return
  const c = pending
  pending = null
  sessionStorage.removeItem(PENDING_NAME)
  await linkWithCredential(auth.currentUser, c).catch(() => {})
}

export class AuthMessage extends Error {}

function explain(e: unknown, provider?: string): never {
  const code = (e as { code?: string }).code ?? ''
  if (code === 'auth/account-exists-with-different-credential') {
    pending = OAuthProvider.credentialFromError(e as never) ?? null
    if (pending && provider) sessionStorage.setItem(PENDING_NAME, provider)
    throw new AuthMessage(`Cette adresse e-mail est déjà utilisée avec un autre mode de connexion. Connectez-vous avec celui-ci : ${provider ?? 'ce mode'} y sera relié automatiquement.`)
  }
  const msg: Record<string, string> = {
    'auth/operation-not-allowed': 'Ce mode de connexion n’est pas encore activé.',
    'auth/invalid-email': 'Adresse e-mail invalide.',
    'auth/missing-password': 'Saisissez votre mot de passe.',
    'auth/weak-password': 'Mot de passe trop court : 6 caractères au moins.',
    'auth/email-already-in-use': 'Un compte existe déjà avec cette adresse : utilisez « Se connecter » ou « Mot de passe oublié ».',
    'auth/invalid-credential': 'Adresse ou mot de passe incorrect. Si vous vous êtes connecté avec un lien reçu par e-mail, ce compte n’a pas encore de mot de passe : utilisez « Recevoir un lien de connexion » ou « Mot de passe oublié » pour en choisir un.',
    'auth/wrong-password': 'Adresse ou mot de passe incorrect. Si vous vous êtes connecté avec un lien reçu par e-mail, ce compte n’a pas encore de mot de passe : utilisez « Recevoir un lien de connexion » ou « Mot de passe oublié » pour en choisir un.',
    'auth/user-not-found': 'Aucun compte avec cette adresse : utilisez « Créer un compte ».',
    'auth/too-many-requests': 'Trop d’essais. Réessayez dans quelques minutes.',
    'auth/network-request-failed': 'Pas de connexion Internet.',
    'auth/invalid-action-code': 'Ce lien a expiré ou a déjà servi. Demandez-en un nouveau.',
    'auth/unauthorized-domain': 'Cette adresse du site n’est pas autorisée pour la connexion.',
  }
  throw new AuthMessage(msg[code] ?? (e as Error).message)
}

async function withPopup(provider: AuthProvider, name: string) {
  try {
    const r = await signInWithPopup(auth, provider)
    await linkPending()
    return r
  } catch (e) {
    const code = (e as { code?: string }).code ?? ''
    // fenêtre bloquée ou non prise en charge : connexion dans la page elle-même
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment' || code === 'auth/web-storage-unsupported') {
      await signInWithRedirect(auth, provider)
      return null
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return null
    explain(e, name)
  }
}

getRedirectResult(auth).then((r) => { if (r) return linkPending() }).catch(() => {})

export function login() {
  const p = new GoogleAuthProvider()
  p.setCustomParameters({ prompt: 'select_account' })
  return withPopup(p, 'Google')
}

export function loginMicrosoft() {
  const p = new OAuthProvider('microsoft.com')
  p.setCustomParameters({ prompt: 'select_account' })
  return withPopup(p, 'Microsoft')
}

export async function loginEmail(email: string, password: string) {
  try { await signInWithEmailAndPassword(auth, email.trim(), password); await linkPending() } catch (e) { explain(e) }
}

export async function signupEmail(email: string, password: string) {
  try { await createUserWithEmailAndPassword(auth, email.trim(), password); await linkPending() } catch (e) { explain(e) }
}

export async function resetPassword(email: string) {
  try { await sendPasswordResetEmail(auth, email.trim(), { url: location.origin }) } catch (e) { explain(e) }
}

const LINK_EMAIL = 'bat3d.linkEmail'
export async function sendLink(email: string) {
  try {
    await sendSignInLinkToEmail(auth, email.trim(), { url: location.origin + '/', handleCodeInApp: true })
    localStorage.setItem(LINK_EMAIL, email.trim())
  } catch (e) { explain(e) }
}

/** Retour depuis le lien reçu par e-mail. Renvoie 'done', 'need-email' (autre appareil) ou null. */
export async function finishLink(email?: string): Promise<'done' | 'need-email' | null> {
  if (!isSignInWithEmailLink(auth, location.href)) return null
  const mail = email ?? localStorage.getItem(LINK_EMAIL)
  if (!mail) return 'need-email'
  try {
    await signInWithEmailLink(auth, mail, location.href)
    localStorage.removeItem(LINK_EMAIL)
    history.replaceState(null, '', location.pathname)
    await linkPending()
    return 'done'
  } catch (e) { explain(e) }
}

export const logout = () => signOut(auth)

const col = (uid: string) => collection(db, 'users', uid, 'projects')

// Firestore refuse les tableaux imbriqués : le projet est stocké en JSON texte.
// Documents spéciaux rangés dans la même collection (les règles n'autorisent qu'elle) :
// _settings (entreprise et prix), _mesh_{id} et _mesh_{id}_{n} (maillage LiDAR compressé).
export const cloudMeshes = new Set<string>()
/** modèles d'objets scannés présents dans le compte (_obj_{id}) */
export const cloudObjects = new Set<string>()
/** photos du compte (document _photo_{id}, image JPEG en data URL) */
export const cloudPhotos = new Map<string, string>()
export let cloudSettings: { at: string; data: unknown } | null = null

export async function fetchProjects(): Promise<Project[]> {
  if (!user) return []
  const snap = await getDocs(col(user.uid))
  cloudMeshes.clear()
  cloudSettings = null
  const out: Project[] = []
  for (const d of snap.docs) {
    if (d.id === '_settings') { cloudSettings = { at: d.get('at') as string, data: JSON.parse(d.get('json') as string) }; continue }
    const ph = /^_photo_(.+)$/.exec(d.id)
    if (ph) { cloudPhotos.set(ph[1], d.get('d') as string); continue }
    const ob = /^_obj_([^_]+)$/.exec(d.id)
    if (ob) { if (d.get('parts') !== undefined) cloudObjects.add(ob[1]); continue }
    const mm = /^_mesh_(.+)$/.exec(d.id)
    if (mm) { if (d.get('parts') !== undefined) cloudMeshes.add(mm[1]); continue }
    if (d.id.startsWith('_')) continue
    out.push(JSON.parse(d.get('json')) as Project)
  }
  return out
}

export async function pushSettings(at: string, data: unknown) {
  if (!user) return
  await setDoc(doc(col(user.uid), '_settings'), { at, json: JSON.stringify(data), savedAt: serverTimestamp() })
  cloudSettings = { at, data }
}

const MESH_CHUNK = 900_000

async function gzip(bytes: Uint8Array, mode: 'gzip-in' | 'gzip-out'): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(mode === 'gzip-in' ? new CompressionStream('gzip') : new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
export function toB64(u: Uint8Array) {
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}
export function fromB64(b: string) {
  const bin = atob(b)
  const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return u
}

/** Envoie le maillage LiDAR d'un projet (compressé, découpé) pour le retrouver sur les autres appareils. */
export async function pushMesh(id: string, m: { positions: Float32Array; indices: Uint32Array }) {
  if (!user || typeof CompressionStream === 'undefined') return
  const head = new Uint32Array([m.positions.length, m.indices.length])
  const raw = new Uint8Array(8 + m.positions.byteLength + m.indices.byteLength)
  raw.set(new Uint8Array(head.buffer), 0)
  raw.set(new Uint8Array(m.positions.buffer, m.positions.byteOffset, m.positions.byteLength), 8)
  raw.set(new Uint8Array(m.indices.buffer, m.indices.byteOffset, m.indices.byteLength), 8 + m.positions.byteLength)
  const b64 = toB64(await gzip(raw, 'gzip-in'))
  const parts = Math.max(1, Math.ceil(b64.length / MESH_CHUNK))
  if (parts > 40) return
  for (let i = 0; i < parts; i++) await setDoc(doc(col(user.uid), `_mesh_${id}_${i}`), { d: b64.slice(i * MESH_CHUNK, (i + 1) * MESH_CHUNK) })
  await setDoc(doc(col(user.uid), `_mesh_${id}`), { parts, savedAt: serverTimestamp() })
  cloudMeshes.add(id)
}

export async function fetchMesh(id: string): Promise<{ positions: Float32Array; indices: Uint32Array } | null> {
  if (!user || typeof DecompressionStream === 'undefined') return null
  const snap = await getDocs(col(user.uid))
  const meta = snap.docs.find((d) => d.id === `_mesh_${id}`)
  if (!meta) return null
  const parts = meta.get('parts') as number
  let b64 = ''
  for (let i = 0; i < parts; i++) {
    const d = snap.docs.find((x) => x.id === `_mesh_${id}_${i}`)
    if (!d) return null
    b64 += d.get('d') as string
  }
  const raw = await gzip(fromB64(b64), 'gzip-out')
  const head = new Uint32Array(raw.buffer.slice(0, 8))
  const positions = new Float32Array(raw.buffer.slice(8, 8 + head[0] * 4))
  const indices = new Uint32Array(raw.buffer.slice(8 + head[0] * 4, 8 + head[0] * 4 + head[1] * 4))
  return { positions, indices }
}

/** Modèle GLB d'un objet scanné, découpé en morceaux de 900 ko. */
export async function pushObject(id: string, bytes: Uint8Array) {
  if (!user) return
  const b64 = toB64(bytes)
  const parts = Math.max(1, Math.ceil(b64.length / MESH_CHUNK))
  if (parts > 30) return
  for (let i = 0; i < parts; i++) await setDoc(doc(col(user.uid), `_obj_${id}_${i}`), { d: b64.slice(i * MESH_CHUNK, (i + 1) * MESH_CHUNK) })
  await setDoc(doc(col(user.uid), `_obj_${id}`), { parts, savedAt: serverTimestamp() })
  cloudObjects.add(id)
}

export async function fetchObject(id: string): Promise<Uint8Array | null> {
  if (!user) return null
  const meta = await getDoc(doc(col(user.uid), `_obj_${id}`))
  if (!meta.exists()) return null
  const parts = meta.get('parts') as number
  const docs = await Promise.all(Array.from({ length: parts }, (_, i) => getDoc(doc(col(user!.uid), `_obj_${id}_${i}`))))
  if (docs.some((d) => !d.exists())) return null
  return fromB64(docs.map((d) => d.get('d') as string).join(''))
}

async function removeMesh(id: string) {
  if (!user || !cloudMeshes.has(id)) return
  const snap = await getDocs(col(user.uid))
  await Promise.all(snap.docs.filter((d) => d.id === `_mesh_${id}` || d.id.startsWith(`_mesh_${id}_`)).map((d) => deleteDoc(d.ref)))
  cloudMeshes.delete(id)
}

export async function pushProject(p: Project) {
  if (!user) return
  await setDoc(doc(col(user.uid), p.id), {
    name: p.name,
    updatedAt: p.updatedAt ?? new Date().toISOString(),
    savedAt: serverTimestamp(),
    json: JSON.stringify(p),
  })
}

export async function removeProject(id: string) {
  if (!user) return
  await deleteDoc(doc(col(user.uid), id))
  await removeMesh(id).catch(() => {})
}

// ---------- Liaison iPhone -> WebApp ----------
// La WebApp connectée crée un jeton secret, montré en QR code. L'iPhone le garde
// et dépose ses scans sous links/{jeton}/scans (JSON découpé en morceaux base64).
// La WebApp les reçoit en direct, les ajoute aux projets puis les efface.

export interface LinkInfo { token: string; label: string }

export async function listLinks(): Promise<LinkInfo[]> {
  if (!user) return []
  const snap = await getDocs(query(collection(db, 'links'), where('uid', '==', user.uid)))
  return snap.docs.map((d) => ({ token: d.id, label: (d.get('label') as string) ?? '' }))
}

export async function createLink(label: string): Promise<string> {
  if (!user) throw new Error('Connectez-vous d’abord.')
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  const rnd = crypto.getRandomValues(new Uint8Array(32))
  const token = Array.from(rnd, (b) => abc[b % abc.length]).join('')
  await setDoc(doc(db, 'links', token), { uid: user.uid, label, createdAt: serverTimestamp() })
  return token
}

export async function deleteLink(token: string) {
  await deleteDoc(doc(db, 'links', token))
}

function decodeParts(parts: string[]): string {
  const chunks = parts.map((b64) => {
    const bin = atob(b64)
    const u = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
    return u
  })
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let o = 0
  for (const c of chunks) { out.set(c, o); o += c.length }
  return new TextDecoder().decode(out)
}

const inboxSubs = new Map<string, Unsubscribe>()
const seenScans = new Set<string>()
/** Les envois sont reçus un par un, du plus ancien au plus récent. */
let inboxQueue: Promise<unknown> = Promise.resolve()

/** Écoute les scans envoyés par les iPhone liés au compte. */
export async function watchInbox(onScan: (raw: unknown, name: string) => Promise<void>) {
  stopInbox()
  if (!user) return
  for (const { token } of await listLinks()) {
    const scans = collection(db, 'links', token, 'scans')
    inboxSubs.set(token, onSnapshot(scans, (snap) => {
      const sent = (d: { get(k: string): unknown }) => (d.get('sentAt') as { toMillis?(): number } | undefined)?.toMillis?.() ?? 0
      for (const ch of snap.docChanges().sort((a, b) => sent(a.doc) - sent(b.doc))) {
        if (ch.type !== 'added' || seenScans.has(ch.doc.id)) continue
        seenScans.add(ch.doc.id)
        const meta = ch.doc
        const n = meta.get('parts') as number
        inboxQueue = inboxQueue.then(async () => {
          const ps = await getDocs(collection(meta.ref, 'parts'))
          const byIdx = new Map(ps.docs.map((d) => [Number(d.id), d.get('d') as string]))
          const parts: string[] = []
          for (let i = 0; i < n; i++) {
            const d = byIdx.get(i)
            if (d === undefined) { seenScans.delete(meta.id); return } // envoi pas terminé
            parts.push(d)
          }
          await onScan(JSON.parse(decodeParts(parts)), (meta.get('name') as string) ?? 'Scan')
          await Promise.all(ps.docs.map((d) => deleteDoc(d.ref)))
          await deleteDoc(meta.ref)
        }).catch((e) => { seenScans.delete(meta.id); console.error('Réception du scan', e) })
      }
    }, (e) => console.error('Boîte de réception', e)))
  }
}

export function stopInbox() {
  inboxSubs.forEach((u) => u())
  inboxSubs.clear()
}

export async function pushPhoto(id: string, data: string) {
  if (!user) return
  await setDoc(doc(col(user.uid), `_photo_${id}`), { d: data, savedAt: serverTimestamp() })
  cloudPhotos.set(id, data)
}

export async function removePhoto(id: string) {
  if (!user) return
  await deleteDoc(doc(col(user.uid), `_photo_${id}`))
  cloudPhotos.delete(id)
}
