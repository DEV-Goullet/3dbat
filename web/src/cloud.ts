// Synchronisation des projets avec Firebase (connexion Google + Firestore).
// Sans connexion, la WebApp fonctionne en local (stockage du navigateur).
import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, type User } from 'firebase/auth'
import { getFirestore, collection, doc, getDocs, setDoc, deleteDoc, serverTimestamp, query, where, onSnapshot, type Unsubscribe } from 'firebase/firestore'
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

export const login = () => signInWithPopup(auth, new GoogleAuthProvider())
export const logout = () => signOut(auth)

const col = (uid: string) => collection(db, 'users', uid, 'projects')

// Firestore refuse les tableaux imbriqués : le projet est stocké en JSON texte.
export async function fetchProjects(): Promise<Project[]> {
  if (!user) return []
  const snap = await getDocs(col(user.uid))
  return snap.docs.map((d) => JSON.parse(d.get('json')) as Project)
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

/** Écoute les scans envoyés par les iPhone liés au compte. */
export async function watchInbox(onScan: (raw: unknown, name: string) => Promise<void>) {
  stopInbox()
  if (!user) return
  for (const { token } of await listLinks()) {
    const scans = collection(db, 'links', token, 'scans')
    inboxSubs.set(token, onSnapshot(scans, (snap) => {
      for (const ch of snap.docChanges()) {
        if (ch.type !== 'added' || seenScans.has(ch.doc.id)) continue
        seenScans.add(ch.doc.id)
        const meta = ch.doc
        const n = meta.get('parts') as number
        ;(async () => {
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
        })().catch((e) => { seenScans.delete(meta.id); console.error('Réception du scan', e) })
      }
    }, (e) => console.error('Boîte de réception', e)))
  }
}

export function stopInbox() {
  inboxSubs.forEach((u) => u())
  inboxSubs.clear()
}
