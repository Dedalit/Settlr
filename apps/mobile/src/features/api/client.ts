import type { ApiErrorBody } from '@settlr/api-types';

import { ApiError, codeForStatus, messageFor, type ErrorCode } from './errors';

/**
 * How long a request may go without progress: until the headers arrive, and then between two
 * pieces of the body. Not a limit on the total, so a slow download that keeps going can finish.
 */
export const DEFAULT_TIMEOUT_MS = 15_000;

export interface ApiClientOptions {
  baseUrl: string;
  appVersion: string;
  platform: string;
  /** The current access token, or null when signed out. Must not refresh by itself. */
  getAccessToken: () => Promise<string | null>;
  /**
   * Refreshes the session (supabase-js does the actual refresh) and returns the new access
   * token, or null when the session can't be refreshed.
   */
  refreshSession: () => Promise<string | null>;
  /** Called when the API answers 426: this app version is no longer supported. */
  onUpdateRequired?: () => void;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /**
   * Sent as JSON, or as multipart/form-data when it's a FormData (fetch then sets the Content-Type
   * itself, with the boundary). A retry after a 401 sends the same FormData again, so its files
   * must still be readable then.
   */
  body?: unknown;
  headers?: Record<string, string>;
  /** Cancels the request (TanStack Query passes one to every query). */
  signal?: AbortSignal;
  /** Longest wait without progress, see DEFAULT_TIMEOUT_MS. */
  timeoutMs?: number;
}

/** A response whose body has been read. */
interface Answer {
  status: number;
  ok: boolean;
  text: string;
}

export interface ApiClient {
  request<T>(path: string, options?: RequestOptions): Promise<T>;
  get<T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<T>;
  post<T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<T>;
  patch<T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<T>;
  delete<T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<T>;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  const baseUrl = options.baseUrl.replace(/\/+$/, '');

  // One refresh for all requests that hit 401 at the same time.
  let refreshing: Promise<string | null> | null = null;
  function refreshOnce(): Promise<string | null> {
    if (!refreshing) {
      refreshing = options
        .refreshSession()
        .catch(() => null)
        .finally(() => {
          refreshing = null;
        });
    }
    return refreshing;
  }

  async function send(path: string, request: RequestOptions, token: string | null): Promise<Answer> {
    if (request.signal?.aborted) throw clientError('aborted', request.signal.reason);
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Settlr-App-Version': options.appVersion,
      'X-Settlr-Platform': options.platform,
      ...request.headers,
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const body = encodeBody(request.body);
    if (typeof body === 'string') headers['Content-Type'] = 'application/json';

    const controller = new AbortController();
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const restartTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, request.timeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    };
    restartTimer();
    const abortFromCaller = () => controller.abort();
    request.signal?.addEventListener('abort', abortFromCaller);

    try {
      const response = await doFetch(`${baseUrl}${path.startsWith('/') ? path : `/${path}`}`, {
        method: request.method ?? 'GET',
        headers,
        body,
        signal: controller.signal,
      });
      restartTimer();
      const text = await readText(response, restartTimer).catch((error: unknown) => {
        // The status of a failed request says enough without its body.
        if (response.ok || request.signal?.aborted) throw error;
        return '';
      });
      return { status: response.status, ok: response.ok, text };
    } catch (error) {
      if (timedOut) throw clientError('timeout', error);
      if (controller.signal.aborted) throw clientError('aborted', error);
      throw clientError('network', error);
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', abortFromCaller);
    }
  }

  async function request<T>(path: string, request: RequestOptions = {}): Promise<T> {
    const token = await options.getAccessToken();
    let response = await send(path, request, token);

    if (response.status === 401 && token) {
      // Another request may already have refreshed the session; then just use the new token.
      const current = await options.getAccessToken();
      const next = current && current !== token ? current : await refreshOnce();
      if (next) response = await send(path, request, next);
    }

    return readAnswer<T>(response);
  }

  function readAnswer<T>(response: Answer): T {
    const { text } = response;
    let body: unknown = undefined;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = undefined;
      }
    }

    if (response.ok) {
      if (response.status === 204 || !text) return undefined as T;
      if (body === undefined) throw new ApiError('bad_response', response.status, messageFor('bad_response', response.status));
      return body as T;
    }

    const errorBody = isErrorBody(body) ? body : undefined;
    const serverCode = typeof errorBody?.code === 'string' && errorBody.code ? errorBody.code : undefined;
    const serverMessage = typeof errorBody?.message === 'string' && errorBody.message ? errorBody.message : undefined;
    const code: ErrorCode =
      response.status === 426 ? 'update_required' : (serverCode ?? codeForStatus(response.status));
    if (code === 'update_required') options.onUpdateRequired?.();
    throw new ApiError(code, response.status, messageFor(code, response.status, serverMessage));
  }

  return {
    request,
    get: (path, opts) => request(path, { ...opts, method: 'GET' }),
    post: (path, body, opts) => request(path, { ...opts, method: 'POST', body }),
    patch: (path, body, opts) => request(path, { ...opts, method: 'PATCH', body }),
    delete: (path, opts) => request(path, { ...opts, method: 'DELETE' }),
  };
}

function encodeBody(body: unknown): string | FormData | undefined {
  if (body === undefined || body instanceof FormData) return body;
  return JSON.stringify(body);
}

/** Reads the body, reporting every piece that arrives. */
async function readText(response: Response, onProgress: () => void): Promise<string> {
  // React Native's own fetch has no streams; it only answers once the whole body is there.
  const reader = response.body?.getReader();
  if (!reader) return response.text();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    onProgress();
    text += decoder.decode(value, { stream: true });
  }
}

function clientError(code: ErrorCode, cause: unknown): ApiError {
  return new ApiError(code, null, messageFor(code, null), { cause });
}

function isErrorBody(value: unknown): value is Partial<ApiErrorBody> {
  return typeof value === 'object' && value !== null && ('message' in value || 'code' in value);
}
