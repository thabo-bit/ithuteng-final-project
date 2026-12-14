export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

// Optional local fallback for AI Studio workspace when firebase-applet-config.json is present
// (Uses import.meta.glob so Vercel/CI builds succeed even when the gitignored JSON file is absent)
const localConfigModules = import.meta.glob<{ default: Partial<FirebaseClientConfig> }>(
  '../../firebase-applet-config.json',
  { eager: true }
);
const localFileConfig: Partial<FirebaseClientConfig> =
  Object.values(localConfigModules)[0]?.default ?? {};

const envConfig: Partial<FirebaseClientConfig> = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim(),
  measurementId: (import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || '').trim(),
  firestoreDatabaseId: (import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '').trim(),
};

export const firebaseProjectConfig: FirebaseClientConfig = {
  apiKey: envConfig.apiKey || localFileConfig.apiKey || '',
  authDomain: envConfig.authDomain || localFileConfig.authDomain || '',
  projectId: envConfig.projectId || localFileConfig.projectId || '',
  storageBucket: envConfig.storageBucket || localFileConfig.storageBucket || '',
  messagingSenderId: envConfig.messagingSenderId || localFileConfig.messagingSenderId || '',
  appId: envConfig.appId || localFileConfig.appId || '',
  measurementId: envConfig.measurementId || localFileConfig.measurementId || '',
  firestoreDatabaseId:
    envConfig.firestoreDatabaseId || localFileConfig.firestoreDatabaseId || '(default)',
  oAuthClientId: localFileConfig.oAuthClientId || '',
  recaptchaSiteKey: localFileConfig.recaptchaSiteKey || '',
};

const missingFields = (['apiKey', 'authDomain', 'projectId', 'appId'] as const).filter(
  (key) => !firebaseProjectConfig[key]
);

export const isFirebaseConfigValid = missingFields.length === 0;
export const firebaseConfigError = isFirebaseConfigValid
  ? null
  : `Missing Firebase client configuration (${missingFields.join(', ')}). Configure VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, and VITE_FIREBASE_APP_ID in your Vercel environment variables.`;

if (!isFirebaseConfigValid) {
  console.error(`[Firebase Config] ${firebaseConfigError}`);
}

export default firebaseProjectConfig;
