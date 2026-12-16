// Holds the authenticated user's Bearer token exclusively in JS memory
// (never persisted in localStorage or sessionStorage).
let memoryAuthToken: string | null = null;

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function clearAuthToken(): void {
  memoryAuthToken = null;
}

export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  return fetch(input, { ...init, headers });
}
