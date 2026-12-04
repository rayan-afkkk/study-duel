/** Firebase — used ONLY for Google Auth + Firestore (groups, battles, doubts, focus, call signaling). */
import { initializeApp, type FirebaseApp } from 'firebase/app'
import {
  connectAuthEmulator,
  signInAnonymously,
  updateProfile,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut as fbSignOut,
  type Auth,
  type User,
} from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore'
import { useEffect, useState } from 'react'

/**
 * Public Firebase web config (safe to ship — access is enforced by firestore.rules).
 * Env vars override these defaults; empty env vars (e.g. blank entries copied from .env.example) are ignored.
 */
const DEFAULT_CONFIG = {
  apiKey: 'AIzaSyBFGyufDob1sIBhqPc4uPzgAithoAMJiwk',
  authDomain: 'studyduel-88d3e.firebaseapp.com',
  projectId: 'studyduel-88d3e',
  storageBucket: 'studyduel-88d3e.firebasestorage.app',
  messagingSenderId: '218566633142',
  appId: '1:218566633142:web:a359f9e7e9c9babea22817',
}
const env = (v: string | undefined, fallback: string) => (v && v.trim() ? v.trim() : fallback)

const config = {
  apiKey: env(import.meta.env.VITE_FIREBASE_API_KEY, DEFAULT_CONFIG.apiKey),
  authDomain: env(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, DEFAULT_CONFIG.authDomain),
  projectId: env(import.meta.env.VITE_FIREBASE_PROJECT_ID, DEFAULT_CONFIG.projectId),
  storageBucket: env(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET, DEFAULT_CONFIG.storageBucket),
  messagingSenderId: env(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID, DEFAULT_CONFIG.messagingSenderId),
  appId: env(import.meta.env.VITE_FIREBASE_APP_ID, DEFAULT_CONFIG.appId),
}

/** Local testing without a Firebase project: `firebase emulators:start --only auth,firestore` + VITE_FIREBASE_EMULATORS=true */
export const useEmulators = import.meta.env.VITE_FIREBASE_EMULATORS === 'true'

export const firebaseEnabled = useEmulators || Boolean(config.apiKey && config.projectId && config.appId)

let app: FirebaseApp | undefined
let _auth: Auth | undefined
let _db: Firestore | undefined

if (firebaseEnabled) {
  app = initializeApp(useEmulators ? { ...config, apiKey: config.apiKey || 'demo-key', projectId: config.projectId || 'demo-studyduel', appId: config.appId || 'demo-app' } : config)
  _auth = getAuth(app)
  _db = getFirestore(app)
  if (useEmulators) {
    const host = location.hostname
    connectAuthEmulator(_auth, `http://${host}:9099`, { disableWarnings: true })
    connectFirestoreEmulator(_db, host, 8080)
  }
}

/** Emulator-only quick sign-in (lets you test groups/battles/calls in several tabs without Google accounts). */
export async function signInTestUser(name: string) {
  const cred = await signInAnonymously(auth())
  await updateProfile(cred.user, { displayName: name })
  listeners.forEach((l) => l())
}

export const auth = () => {
  if (!_auth) throw new Error('Firebase is not configured. Add VITE_FIREBASE_* variables to .env.')
  return _auth
}
export const fs = () => {
  if (!_db) throw new Error('Firebase is not configured. Add VITE_FIREBASE_* variables to .env.')
  return _db
}

/**
 * Browsers built into other apps (Instagram, Facebook, TikTok, Snapchat, LinkedIn…) are blocked by Google
 * sign-in ("disallowed_useragent"). Detect them so we can tell the student to open the real browser instead.
 */
export function inAppBrowser(): string | null {
  if (typeof navigator === 'undefined') return null
  const ua = navigator.userAgent || ''
  if (/Instagram/i.test(ua)) return 'Instagram'
  if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua)) return 'Facebook'
  if (/musical_ly|TikTok|BytedanceWebview/i.test(ua)) return 'TikTok'
  if (/Snapchat/i.test(ua)) return 'Snapchat'
  if (/LinkedInApp/i.test(ua)) return 'LinkedIn'
  if (/Line\//i.test(ua)) return 'LINE'
  if (/MicroMessenger/i.test(ua)) return 'WeChat'
  if (/Twitter/i.test(ua)) return 'X (Twitter)'
  // generic Android WebView (most other in-app browsers)
  if (/Android/i.test(ua) && /; wv\)/.test(ua)) return 'this app'
  return null
}

/** Firebase auth error → something a student can act on. */
export function authErrorMessage(e: unknown): string {
  const code = (e as { code?: string }).code ?? ''
  switch (code) {
    case 'auth/unauthorized-domain':
      return `Google sign-in isn't switched on for this web address (${location.host}). Open StudyDuel from its main link, or add this address in Firebase → Authentication → Settings → Authorized domains.`
    case 'auth/network-request-failed':
      return 'No internet connection — check it and try again.'
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Wait a minute and try again.'
    case 'auth/user-disabled':
      return 'This Google account has been disabled.'
    case 'auth/web-storage-unsupported':
    case 'auth/operation-not-supported-in-this-environment':
      return 'This browser is blocking sign-in (private mode or blocked cookies). Try Chrome or Safari in normal mode.'
    case 'auth/internal-error':
      return 'Google sign-in hit a hiccup. Please try again.'
    default:
      return (e as Error)?.message?.replace(/^Firebase: /, '') || 'Could not sign in. Please try again.'
  }
}

export async function signInWithGoogle() {
  const app = inAppBrowser()
  if (app) throw new Error(`Google sign-in doesn't work inside ${app}'s built-in browser. Tap ⋯ (menu) and choose “Open in browser” (Chrome/Safari), then sign in.`)
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  try {
    await signInWithPopup(auth(), provider)
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth(), provider).catch((err) => {
        throw new Error(authErrorMessage(err))
      })
    } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') throw new Error(authErrorMessage(e))
  }
}

export const signOut = () => (firebaseEnabled ? fbSignOut(auth()) : Promise.resolve())

let currentUser: User | null = null
let resolved = !firebaseEnabled
const listeners = new Set<() => void>()
if (_auth) {
  // finish a redirect sign-in (used when a popup was blocked); errors are reported, never left unhandled
  getRedirectResult(_auth).catch((e) => console.warn('[auth] redirect sign-in failed:', authErrorMessage(e)))
  onAuthStateChanged(_auth, (u) => {
    currentUser = u
    resolved = true
    listeners.forEach((l) => l())
  })
}

export const getCurrentUser = () => currentUser

export function useAuth() {
  const [, force] = useState(0)
  useEffect(() => {
    const l = () => force((x) => x + 1)
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, [])
  return { user: currentUser, loading: !resolved, enabled: firebaseEnabled }
}

export const displayName = (u: User | null) => u?.displayName || u?.email?.split('@')[0] || 'Student'
