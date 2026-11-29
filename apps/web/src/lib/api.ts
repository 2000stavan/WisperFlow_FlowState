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

/** The server's CSRF cookie, repeated in a header on every change (TASKS 8.5). Other sites can't read it. */
function csrfHeader(method: string): Record<string, string> {
  if (method === 'GET' || typeof document === 'undefined') return {};
  const match = document.cookie.match(/(?:^|;\s*)lekhak_csrf=([^;]+)/);
  return match?.[1] ? { 'x-csrf-token': decodeURIComponent(match[1]) } : {};
}

async function request<T>(method: string, path: string, json?: unknown, raw?: RawBody): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        ...csrfHeader(method),
        ...(raw ? { 'content-type': raw.contentType, ...raw.headers } : json !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: raw ? raw.body : json !== undefined ? JSON.stringify(json) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection.', null);
  }
  const isJson = (response.headers.get('content-type') ?? '').includes('application/json');
  if (!response.ok) {
    const body = isJson ? ((await response.json().catch(() => ({}))) as Record<string, unknown>) : {};
    throw new ApiError(String(body.error ?? fallbackMessage(response.status)), response.status, body);
  }
  return (isJson ? await response.json() : response) as T;
}

/** For a failed response with no message of its own (a proxy's page, or a server that is down). */
function fallbackMessage(status: number): string {
  return status >= 500
    ? `The exam server isn't responding (error ${status}). Wait a moment and try again.`
    : `That didn't work (error ${status}). Reload the page and try again.`;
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
