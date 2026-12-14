import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  linkWithCredential,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig, {
  firebaseConfigError,
  isFirebaseConfigValid,
} from './firebaseProjectConfig';
import { resolveApiUrl } from './apiClient';
import {
  exchangeFirebaseTokenForJwt,
  getValidMemoryAccessToken,
  refreshBackendJwt,
  revokeBackendJwt,
} from './apiSession';

const safeInitConfig = isFirebaseConfigValid
  ? firebaseConfig
  : {
      ...firebaseConfig,
      apiKey: firebaseConfig.apiKey || 'unconfigured',
      authDomain: firebaseConfig.authDomain || 'unconfigured.firebaseapp.com',
      projectId: firebaseConfig.projectId || 'unconfigured',
      appId: firebaseConfig.appId || '1:0:web:unconfigured',
    };

const app = getApps().length ? getApp() : initializeApp(safeInitConfig);

function createPersistentAuth() {
  try {
    return initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    const existing = getAuth(app);
    void setPersistence(existing, indexedDBLocalPersistence).catch(() =>
      setPersistence(existing, browserLocalPersistence).catch(() => undefined)
    );
    return existing;
  }
}

function createResilientFirestore(): Firestore {
  const databaseId =
    firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
      ? firebaseConfig.firestoreDatabaseId
      : undefined;
  try {
    return databaseId
      ? initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, databaseId)
      : initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
  } catch {
    return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
}

export const auth = createPersistentAuth();
export const db = createResilientFirestore();
export { firebaseConfigError, isFirebaseConfigValid };
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

async function ensureLocalAuthPersistence(): Promise<void> {
  try {
    await setPersistence(auth, indexedDBLocalPersistence);
  } catch {
    await setPersistence(auth, browserLocalPersistence).catch(() => undefined);
  }
}

const PROVISIONER_APP_NAME = 'ithuteng-user-provisioner';

function getProvisionerAuth() {
  let secondaryApp: FirebaseApp;
  const existing = getApps().find((a) => a.name === PROVISIONER_APP_NAME);
  secondaryApp = existing ?? initializeApp(safeInitConfig, PROVISIONER_APP_NAME);
  return getAuth(secondaryApp);
}

export function generateStrongPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const all = upper + lower + digits + symbols;

  const getIndex = (max: number) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % max;
  };

  const chars = [
    upper[getIndex(upper.length)],
    lower[getIndex(lower.length)],
    digits[getIndex(digits.length)],
    symbols[getIndex(symbols.length)],
  ];

  while (chars.length < Math.max(8, length)) {
    chars.push(all[getIndex(all.length)]);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = getIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
    case 'auth/admin-restricted-operation':
      return `Email & Password login is not enabled yet in Firebase Authentication for project "${firebaseConfig.projectId}". In Firebase Console -> Authentication -> Sign-in method, enable "Email/Password" and try again.`;
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password, or your institutional account has not been provisioned yet.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'This email already has a Firebase login account. Use Change Password (with current password) or Send Reset Email instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a minute before trying again.';
    case 'auth/requires-recent-login':
      return 'Please enter your current password to confirm this password change.';
    case 'auth/provider-already-linked':
      return 'Email & Password login is already linked to this account.';
    case 'auth/unauthorized-domain':
      return `This preview domain (${typeof window !== 'undefined' ? window.location.hostname : ''}) is not yet authorized in Firebase Console for "${firebaseConfig.projectId}". Add it under Authentication -> Settings -> Authorized domains, or sign in using Email & Password.`;
    default:
      return err instanceof Error ? err.message : 'Authentication request failed.';
  }
}

export const signInWithGoogle = async () => {
  try {
    await ensureLocalAuthPersistence();
    return await signInWithPopup(auth, googleAuthProvider);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
};

export const signInWithEmail = async (email: string, password: string) => {
  try {
    await ensureLocalAuthPersistence();
    return await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
};

export const requestPasswordResetEmail = async (email: string) => {
  try {
    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
};

export const ADMIN_BOOTSTRAP_EMAIL = 'maven8562@gmail.com';
export const ADMIN_BOOTSTRAP_EMAILS = [
  'maven8562@gmail.com',
  'richardramashala6@gmail.com',
];

export function isBootstrapAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return ADMIN_BOOTSTRAP_EMAILS.includes(email.trim().toLowerCase());
}

export async function createBootstrapAdminAccount(email: string, password: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isBootstrapAdminEmail(cleanEmail)) {
    throw new Error(
      `Self-registration is closed. Only the designated Administrator (${ADMIN_BOOTSTRAP_EMAIL}) can initialize the workspace.`
    );
  }
  try {
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    await sendEmailVerification(cred.user).catch(() => undefined);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function sendCurrentUserVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('No active user session found.');
  }
  try {
    await sendEmailVerification(auth.currentUser);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function reloadCurrentUser(): Promise<User | null> {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

export async function provisionEmailPasswordAccount(
  email: string,
  password: string
): Promise<{ uid: string }> {
  const provisionerAuth = getProvisionerAuth();
  try {
    const cred = await createUserWithEmailAndPassword(
      provisionerAuth,
      email.trim().toLowerCase(),
      password
    );
    return { uid: cred.user.uid };
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  } finally {
    await signOut(provisionerAuth).catch(() => undefined);
  }
}

export async function updateUserPasswordWithCurrent(
  email: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const provisionerAuth = getProvisionerAuth();
  try {
    const cred = await signInWithEmailAndPassword(
      provisionerAuth,
      email.trim().toLowerCase(),
      currentPassword
    );
    await updatePassword(cred.user, newPassword);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  } finally {
    await signOut(provisionerAuth).catch(() => undefined);
  }
}

export async function changeCurrentUserPassword(
  newPassword: string,
  currentPassword?: string
): Promise<'updated' | 'linked'> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('You must be signed in with an email account to update your password.');
  }

  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');

  try {
    if (!hasPasswordProvider) {
      const cred = EmailAuthProvider.credential(user.email, newPassword);
      await linkWithCredential(user, cred);
      return 'linked';
    }

    if (currentPassword) {
      const cred = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, cred);
    }

    await updatePassword(user, newPassword);
    return 'updated';
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export const logOut = async () => {
  await revokeBackendJwt();
  await signOut(auth);
};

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
  path: string | null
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
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  let token = await getValidMemoryAccessToken();

  if (!token) {
    await auth.authStateReady();
    const user: User | null = auth.currentUser;
    if (!user) {
      throw new Error('Please sign in to access this feature.');
    }
    const firebaseToken = await user.getIdToken();
    try {
      await exchangeFirebaseTokenForJwt(firebaseToken);
      token = await getValidMemoryAccessToken();
    } catch {
      token = firebaseToken;
    }
  }

  const buildHeaders = (bearer: string) => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${bearer}`);
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }
    if (!headers.has('X-Requested-With')) {
      headers.set('X-Requested-With', 'XMLHttpRequest');
    }
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return headers;
  };

  const targetUrl = resolveApiUrl(input);
  let res = await fetch(targetUrl, { ...init, headers: buildHeaders(token!) });

  if (res.status === 401) {
    const rotated = await refreshBackendJwt();
    if (rotated) {
      res = await fetch(targetUrl, { ...init, headers: buildHeaders(rotated) });
    } else if (auth.currentUser) {
      const freshFirebase = await auth.currentUser.getIdToken(true);
      await exchangeFirebaseTokenForJwt(freshFirebase).catch(() => undefined);
      const nextToken = (await getValidMemoryAccessToken()) || freshFirebase;
      res = await fetch(targetUrl, { ...init, headers: buildHeaders(nextToken) });
    }
  }

  return res;
}
