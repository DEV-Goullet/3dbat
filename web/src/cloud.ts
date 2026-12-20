// Synchronisation des projets avec Firebase (connexion Google + Firestore).
// Sans connexion, la WebApp fonctionne en local (stockage du navigateur).
import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, type User } from 'firebase/auth'
import { getFirestore, collection, doc, getDocs, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore'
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
