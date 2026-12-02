import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore/lite';

export const IS_FIREBASE_MODE =
  typeof import.meta !== 'undefined' &&
  Boolean(import.meta.env) &&
  import.meta.env.VITE_FIREBASE_MODE === 'true';

let cachedPromise = null;

export async function getFirebaseClients() {
  if (!IS_FIREBASE_MODE) return null;
  if (!cachedPromise) {
    cachedPromise = (async () => {
      const res = await fetch('/__/firebase/init.json');
      if (!res.ok) {
        throw new Error(`Failed to load Firebase config (${res.status})`);
      }
      const firebaseConfig = await res.json();
      const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
      const auth = getAuth(app);
      const db = getFirestore(app);
      const googleProvider = new GoogleAuthProvider();
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      return { app, auth, db, googleProvider };
    })();
  }
  return cachedPromise;
}
