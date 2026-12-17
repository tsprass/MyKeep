import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Guard concurrent sign-in popup flow
let isSigningIn = false;
// Keep Google Drive OAuth access token strictly in memory (never in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export function initAuth(
  onUserRestored?: (user: User, accessToken: string | null) => void,
  onSignedOut?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      onUserRestored?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onSignedOut?.();
    }
  });
}

export async function googleSignIn(loginHint?: string | null): Promise<{
  user: User;
  accessToken: string;
}> {
  try {
    isSigningIn = true;
    const authProvider = new GoogleAuthProvider();
    for (const scope of SCOPES) {
      authProvider.addScope(scope);
    }
    if (loginHint) {
      authProvider.setCustomParameters({ login_hint: loginHint });
    }
    const result = await signInWithPopup(auth, authProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Não foi possível obter permissão de acesso ao Google Drive.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
}

export async function logout(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

export function generateDocId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${randomPart}`;
}
