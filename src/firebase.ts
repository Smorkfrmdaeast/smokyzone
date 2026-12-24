import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getAuth, Auth, GoogleAuthProvider, signInWithPopup, UserCredential } from 'firebase/auth';
import { initializeFirestore, getFirestore, Firestore } from 'firebase/firestore';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import defaultConfig from '../firebase-applet-config.json';

const env = (import.meta as any).env || {};
// Never silently fall back to the retired solid-rush-vn2tx Firebase project.
// Production must supply the active smoky-zone-2026 Firebase environment values.
const requiredFirebaseEnv = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
];
const missingFirebaseEnv = requiredFirebaseEnv.filter((key) => !env[key]);
// Never mix credentials from the retired solid-rush-vn2tx fallback with the
// active smoky-zone-2026 project. Require the complete active config instead.
if (defaultConfig.projectId !== 'smoky-zone-2026' && missingFirebaseEnv.length > 0) {
  throw new Error(`Firebase setup required for smoky-zone-2026. Missing environment variables: ${missingFirebaseEnv.join(', ')}. The retired bundled fallback is intentionally blocked.`);
}

const resolvedConfig = {
  projectId: (import.meta as any).env?.VITE_FIREBASE_PROJECT_ID || defaultConfig.projectId,
  appId: (import.meta as any).env?.VITE_FIREBASE_APP_ID || defaultConfig.appId,
  apiKey: (import.meta as any).env?.VITE_FIREBASE_API_KEY || defaultConfig.apiKey,
  // Use the project's native Firebase Auth domain so password-reset and
  // verification action links are handled by Firebase's hosted action handler.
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
const storage: FirebaseStorage = resolvedConfig.storageBucket
  ? getStorage(app, `gs://${resolvedConfig.storageBucket}`)
  : getStorage(app);

// Keep the Google provider and popup call in the same Firebase Auth module
// instance as getAuth(). This avoids cross-instance provider validation errors.
export const signInWithGooglePopup = async (): Promise<UserCredential> => {
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
};

export { app, db, auth, storage, resolvedConfig as firebaseConfig };
export default app;

