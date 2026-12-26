import type {SaveFailure} from './autosave';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
  get saveFailure(): SaveFailure {
    if (this.status === 0) return 'network';
    if (this.status === 401) return 'signed-out';
    if (this.status === 409) return this.code === 'conflict' ? 'conflict' : 'server';
    return this.status >= 500 || this.status === 429 ? 'server' : 'rejected';
  }
}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method, cache: 'no-store', headers: method === 'GET' ? undefined : {'content-type': 'application/json'},
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'You seem to be offline. Check your connection and try again.');
  }
  const result = await response.json().catch(() => null) as {error?: {code: string; message: string}} | null;
  if (!response.ok) throw new ApiError(response.status, result?.error?.code ?? 'server', result?.error?.message ?? 'Something went wrong. Try again.');
  return result as T;
}

export const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
