export class ApiError extends Error {
  constructor(
    message: string,
    /** null when the server could not be reached at all. */
    readonly status: number | null,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }

  /** A rejection (4xx) won't succeed on retry; a network failure or 5xx might. */
  get retryable(): boolean {
    return this.status === null || this.status >= 500 || this.status === 429;
  }
}

interface RawBody {
  body: BodyInit;
  contentType: string;
  headers?: Record<string, string>;
}

async function request<T>(method: string, path: string, json?: unknown, raw?: RawBody): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: raw
        ? { 'content-type': raw.contentType, ...raw.headers }
        : json !== undefined
          ? { 'content-type': 'application/json' }
          : undefined,
      body: raw ? raw.body : json !== undefined ? JSON.stringify(json) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection.', null);
  }
  const isJson = (response.headers.get('content-type') ?? '').includes('application/json');
  if (!response.ok) {
    const body = isJson ? ((await response.json().catch(() => ({}))) as Record<string, unknown>) : {};
    throw new ApiError(String(body.error ?? `Request failed (${response.status})`), response.status, body);
  }
  return (isJson ? await response.json() : response) as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
  upload: <T>(path: string, body: BodyInit, contentType: string, headers?: Record<string, string>) =>
    request<T>('POST', path, undefined, { body, contentType, headers }),
};

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
