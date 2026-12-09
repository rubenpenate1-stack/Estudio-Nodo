export type PinMode = 'setup' | 'unlock';
export type PinSource = 'env' | 'claimed' | 'none';

export interface AuthStatusResponse {
  mode: PinMode;
  pinSource: PinSource;
  authenticated: boolean;
}

// Token de sesión únicamente en memoria JS (nunca en localStorage ni sessionStorage)
let inMemoryAuthToken: string | null = null;
const unauthorizedListeners = new Set<() => void>();

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export function notifyUnauthorized(): void {
  inMemoryAuthToken = null;
  unauthorizedListeners.forEach((fn) => fn());
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const headers: Record<string, string> = {};
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  const res = await fetch('/api/auth/status', { headers });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error('No se pudo verificar el estado de acceso.');
  }
  return {
    mode: data.mode === 'setup' ? 'setup' : 'unlock',
    pinSource:
      data.pinSource === 'env'
        ? 'env'
        : data.pinSource === 'claimed'
        ? 'claimed'
        : 'none',
    authenticated: Boolean(data.authenticated),
  };
}

export async function setupInitialPin(
  pin: string
): Promise<{ token: string; pinSource: PinSource }> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || typeof data.token !== 'string') {
    throw new Error(
      typeof data.error === 'string'
        ? data.error
        : 'No se pudo activar el PIN de acceso.'
    );
  }
  setAuthToken(data.token);
  return {
    token: data.token,
    pinSource: data.pinSource === 'env' ? 'env' : 'claimed',
  };
}

export async function verifyAccessPin(
  pin: string
): Promise<{ token: string; pinSource: PinSource }> {
  const res = await fetch('/api/auth/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || typeof data.token !== 'string') {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'PIN incorrecto.'
    );
  }
  setAuthToken(data.token);
  return {
    token: data.token,
    pinSource: data.pinSource === 'env' ? 'env' : 'claimed',
  };
}

export async function changeAccessPin(
  currentPin: string,
  newPin: string
): Promise<{ token: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  const res = await fetch('/api/auth/change-pin', {
    method: 'POST',
    headers,
    body: JSON.stringify({ currentPin, newPin }),
  });
  const data = await parseJsonSafe(res);
  if (res.status === 401 && !data.error?.toString().includes('actual')) {
    notifyUnauthorized();
  }
  if (!res.ok || typeof data.token !== 'string') {
    throw new Error(
      typeof data.error === 'string'
        ? data.error
        : 'No se pudo cambiar el PIN.'
    );
  }
  setAuthToken(data.token);
  return { token: data.token };
}
