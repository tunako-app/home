import { type Api, ApiError, useApi } from '@tunako/react';
import { useMemo } from 'react';

/** `send(api, 'PUT', '/api/me/pins', body)`: JSON in, JSON out (204 gives undefined), ApiError on a non-2xx. */
export async function send<T>(api: Api, method: string, path: string, body?: unknown): Promise<T> {
  const res = await api.request(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

/** Home's own API, with the verbs `useApi` does not wrap. */
export function useHome() {
  const api = useApi('home');
  return useMemo(
    () => ({
      get: <T>(path: string) => api.get<T>(path),
      post: <T>(path: string, body?: unknown) => send<T>(api, 'POST', path, body),
      put: <T>(path: string, body: unknown) => send<T>(api, 'PUT', path, body),
      patch: <T>(path: string, body: unknown) => send<T>(api, 'PATCH', path, body),
      del: (path: string) => send<void>(api, 'DELETE', path),
    }),
    [api],
  );
}

export interface TodoAction {
  id: string;
  label: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
  style?: 'primary' | 'neutral' | 'danger';
}

export interface TodoItem {
  urn: string;
  title: string;
  due: string | null;
  actions: TodoAction[];
  app: string;
}

export interface Todo {
  count: number;
  items: TodoItem[];
  unavailable: string[];
}

export interface Tile {
  id: string;
  name: string;
  url: string;
  iconUrl: string | null;
  groupIds: string[];
  position: number;
}

export interface Widget {
  id: string;
  kind: string;
  size: 'small' | 'medium' | 'large';
  config?: Record<string, unknown>;
}

export const fmtDate = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('fr-FR', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso))
    : '';

/** The first letters of a name, for the avatar and the app tile. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
