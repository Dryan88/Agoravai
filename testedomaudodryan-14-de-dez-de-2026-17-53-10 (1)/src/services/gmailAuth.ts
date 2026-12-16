import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth } from './firebaseClient';

// OAuth access token is kept strictly in JS memory for security (never persisted to storage)
let cachedAccessToken: string | null = null;

export interface GmailSession {
  user: {
    uid: string;
    email: string;
    displayName: string;
    photoURL?: string;
  } | null;
  hasAccessToken: boolean;
}

function toSession(user: User | null): GmailSession {
  if (!user) {
    return { user: null, hasAccessToken: false };
  }
  return {
    user: {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || user.email || 'Conta Google',
      photoURL: user.photoURL || undefined,
    },
    hasAccessToken: Boolean(cachedAccessToken),
  };
}

function mapGoogleAuthError(err: unknown): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return new Error(
      `Domínio não autorizado no Firebase Authentication (${host || 'domínio atual'}). Adicione este domínio em Authentication → Settings → Authorized domains.`
    );
  }
  if (code === 'auth/popup-blocked') {
    return new Error(
      'O navegador bloqueou a janela de login do Google. Permita pop-ups para este site e tente novamente.'
    );
  }
  if (code === 'auth/popup-closed-by-user') {
    return new Error('O login com o Google foi cancelado antes da conclusão.');
  }
  if (
    code === 'auth/access-denied' ||
    msg.toLowerCase().includes('access_denied') ||
    msg.toLowerCase().includes('verification')
  ) {
    return new Error(
      'O acesso ao Gmail foi bloqueado para esta conta Google. Use uma conta autorizada nos usuários de teste do projeto ou tente conectar com a conta Google principal do painel.'
    );
  }
  return err instanceof Error ? err : new Error('Erro ao autenticar com o Google.');
}

export async function signInWithGmail(): Promise<{
  session: GmailSession;
  accessToken: string;
}> {
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/gmail.send');
  provider.setCustomParameters({
    prompt: 'select_account',
  });

  let result;
  try {
    result = await signInWithPopup(auth, provider);
  } catch (err) {
    throw mapGoogleAuthError(err);
  }
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken || null;

  if (!token) {
    throw new Error(
      'Não foi possível obter a permissão de envio do Gmail. Tente conectar novamente.'
    );
  }

  cachedAccessToken = token;
  return {
    session: toSession(result.user),
    accessToken: token,
  };
}

export async function signInWithGoogleCloud(): Promise<{
  user: User;
  idToken: string;
  session: GmailSession;
}> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  let result;
  try {
    result = await signInWithPopup(auth, provider);
  } catch (err) {
    throw mapGoogleAuthError(err);
  }
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken && !cachedAccessToken) {
    cachedAccessToken = credential.accessToken;
  }
  const idToken = await result.user.getIdToken(true);
  return {
    user: result.user,
    idToken,
    session: toSession(result.user),
  };
}

export async function getCurrentFirebaseIdToken(): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

export async function logoutGmail(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

export function getGmailAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGmailAccessToken(): void {
  cachedAccessToken = null;
}

export function getCurrentGmailSession(): GmailSession {
  return toSession(auth.currentUser);
}

export function subscribeGmailAuthState(
  callback: (session: GmailSession, rawUser: User | null) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
    }
    callback(toSession(user), user);
  });
}
