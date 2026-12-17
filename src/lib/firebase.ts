import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  getFirestore,
  doc,
  getDocFromServer,
  collection,
  setDoc,
  updateDoc,
  getDocs,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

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

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (err) {
    if (err instanceof Error && err.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

void testConnection();

const HorusNativeAuth = registerPlugin<{ openExternal(options: { url: string }): Promise<void> }>('HorusNative');

/**
 * Di APK, Google menolak login di dalam WebView dan popup tidak bisa dibuka. Jadi login dilakukan di
 * browser HP, lalu tokennya dikirim balik ke app lewat tautan horus-auth://callback.
 */
function signInViaSystemBrowser(): Promise<User> {
  return new Promise<User>((resolve, reject) => {
    const onToken = (event: Event) => {
      const detail = (event as CustomEvent<{ idToken?: string; accessToken?: string }>).detail;
      cleanup();
      if (!detail?.idToken) return reject(new Error('Token Google tidak diterima'));
      signInWithCredential(auth, GoogleAuthProvider.credential(detail.idToken, detail.accessToken || undefined))
        .then((result) => resolve(result.user))
        .catch(reject);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Waktu login habis. Coba lagi.'));
    }, 5 * 60 * 1000);
    function cleanup() {
      clearTimeout(timer);
      window.removeEventListener('horus-google-token', onToken);
    }
    window.addEventListener('horus-google-token', onToken);
    HorusNativeAuth.openExternal({ url: `${window.location.origin}/?horus_auth=google` }).catch((error) => {
      cleanup();
      reject(error instanceof Error ? error : new Error('Browser tidak bisa dibuka'));
    });
  });
}

/** Dipakai halaman jembatan di browser: login popup biasa, hasilnya berupa token untuk dikirim ke APK. */
export async function signInForAppHandoff(): Promise<{ idToken: string; accessToken: string }> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.idToken) throw new Error('Google tidak memberi token');
  return { idToken: credential.idToken, accessToken: credential.accessToken || '' };
}

export async function signInWithGoogle(): Promise<User> {
  if (Capacitor.isNativePlatform()) return signInViaSystemBrowser();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function logOut(): Promise<void> {
  await signOut(auth);
}

export async function getIdToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
}

export {
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  collection,
  doc,
  setDoc,
  updateDoc,
  getDocs,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  type User,
};
