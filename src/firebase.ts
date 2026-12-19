import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getAuth, Auth, GoogleAuthProvider, signInWithRedirect } from 'firebase/auth';
import { initializeFirestore, getFirestore, Firestore } from 'firebase/firestore';
import defaultConfig from '../firebase-applet-config.json';

const resolvedConfig = {
  projectId: (import.meta as any).env?.VITE_FIREBASE_PROJECT_ID || defaultConfig.projectId,
  appId: (import.meta as any).env?.VITE_FIREBASE_APP_ID || defaultConfig.appId,
  apiKey: (import.meta as any).env?.VITE_FIREBASE_API_KEY || defaultConfig.apiKey,
  // Use the project's native Firebase Auth domain so password-reset and
  // verification action links are handled by Firebase's hosted action handler.
  // The Vercel /__/auth/* rewrite proxies Firebase's sign-in helper on this same origin.
  authDomain: (import.meta as any).env?.VITE_FIREBASE_AUTH_DOMAIN || defaultConfig.authDomain,
  firestoreDatabaseId: (import.meta as any).env?.VITE_FIREBASE_DATABASE_ID || defaultConfig.firestoreDatabaseId,
  storageBucket: (import.meta as any).env?.VITE_FIREBASE_STORAGE_BUCKET || defaultConfig.storageBucket,
  messagingSenderId: (import.meta as any).env?.VITE_FIREBASE_MESSAGING_SENDER_ID || defaultConfig.messagingSenderId,
};

function createFirestoreInstance(firebaseApp: FirebaseApp): Firestore {
  const dbId = resolvedConfig.firestoreDatabaseId;
  try {
    return dbId
      ? initializeFirestore(firebaseApp, { experimentalAutoDetectLongPolling: true }, dbId)
      : initializeFirestore(firebaseApp, { experimentalAutoDetectLongPolling: true });
  } catch {
    return dbId ? getFirestore(firebaseApp, dbId) : getFirestore(firebaseApp);
  }
}

const app: FirebaseApp = getApps().length === 0 ? initializeApp(resolvedConfig) : getApps()[0];
const db: Firestore = createFirestoreInstance(app);
// Use Firebase's standard browser Auth initialization. It configures the
// supported persistence and popup/redirect resolver together, avoiding a
// manually assembled dependency configuration on mobile browsers.
const auth: Auth = getAuth(app);

// Keep the Google provider and redirect call in the same Firebase Auth module
// instance as getAuth(). The same-origin /__/auth proxy avoids third-party storage partitioning.
export const signInWithGoogleRedirect = async (): Promise<void> => {
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithRedirect(auth, provider);
};

export { app, db, auth, resolvedConfig as firebaseConfig };
export default app;

