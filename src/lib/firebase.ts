import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import rawAppletConfig from '../../firebase-applet-config.json';
import { resolveFirebaseConfig, mapFirebaseErrorToIndonesian } from './firebaseHelpers';

const resolvedConfig = resolveFirebaseConfig(
  import.meta.env as unknown as Record<string, unknown>,
  rawAppletConfig,
);

export const activeFirebaseMeta = {
  projectId: resolvedConfig.projectId,
  authDomain: resolvedConfig.authDomain,
  firestoreDatabaseId: resolvedConfig.firestoreDatabaseId ?? '(default)',
  usingEnvOverride: resolvedConfig.usingEnvOverride,
  isConfigured: resolvedConfig.isConfigured,
  hostname: typeof window !== 'undefined' ? window.location.hostname : '',
};

let appInstance: FirebaseApp;
let dbInstance: Firestore;
let authInstance: Auth;

if (resolvedConfig.isConfigured) {
  appInstance = initializeApp({
    apiKey: resolvedConfig.apiKey,
    authDomain: resolvedConfig.authDomain,
    projectId: resolvedConfig.projectId,
    storageBucket: resolvedConfig.storageBucket,
    messagingSenderId: resolvedConfig.messagingSenderId,
    appId: resolvedConfig.appId,
    measurementId: resolvedConfig.measurementId,
  });
  dbInstance = resolvedConfig.firestoreDatabaseId
    ? getFirestore(appInstance, resolvedConfig.firestoreDatabaseId)
    : getFirestore(appInstance);
  authInstance = getAuth(appInstance);
} else {
  // Keep app bootable in offline mode if config env vars are missing on an external deploy
  appInstance = initializeApp({
    apiKey: 'missing-api-key',
    authDomain: 'localhost',
    projectId: 'unconfigured-project',
    appId: 'unconfigured-app',
  });
  dbInstance = getFirestore(appInstance);
  authInstance = getAuth(appInstance);
  console.warn(
    'Konfigurasi Firebase belum lengkap. Pastikan firebase-applet-config.json ikut ter-push ke GitHub atau atur VITE_FIREBASE_* di Vercel.',
  );
}

export const app = appInstance;
export const db = dbInstance;
export const auth = authInstance;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export { mapFirebaseErrorToIndonesian };

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function signInWithGoogleAdmin(): Promise<FirebaseUser> {
  if (!resolvedConfig.isConfigured) {
    throw new Error(
      'Konfigurasi Firebase belum tersedia. Pastikan firebase-applet-config.json ada di repository GitHub atau atur VITE_FIREBASE_* di Environment Variables Vercel.',
    );
  }
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutCloud(): Promise<void> {
  await signOut(auth);
}

let connectionTested = false;
export async function testConnection(): Promise<boolean> {
  if (!resolvedConfig.isConfigured) return false;
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission denied on /test/connection is expected under default-deny rules and confirms server reachability
    return true;
  }
}

void testConnection();
