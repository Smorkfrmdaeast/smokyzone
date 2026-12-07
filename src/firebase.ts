import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { initializeAuth, getAuth, browserLocalPersistence, browserPopupRedirectResolver, Auth } from 'firebase/auth';
import { initializeFirestore, getFirestore, Firestore } from 'firebase/firestore';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import defaultConfig from '../firebase-applet-config.json';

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
// Initialize Auth with durable browser-local persistence before any app listeners
// attach. Calling setPersistence() without awaiting it races the first auth-state
// callback on mobile browsers and can make a successful sign-in appear signed out.
let authInstance: Auth;
try {
  authInstance = initializeAuth(app, {
    persistence: browserLocalPersistence,
    // Required for signInWithPopup() and getRedirectResult() when Auth is manually initialized.
    popupRedirectResolver: browserPopupRedirectResolver,
  });
} catch (error) {
  // A hot-reloaded module may already have initialized Auth for this app.
  authInstance = getAuth(app);
}
const auth: Auth = authInstance;
const storage: FirebaseStorage = resolvedConfig.storageBucket
  ? getStorage(app, `gs://${resolvedConfig.storageBucket}`)
  : getStorage(app);

export { app, db, auth, storage, resolvedConfig as firebaseConfig };
export default app;

