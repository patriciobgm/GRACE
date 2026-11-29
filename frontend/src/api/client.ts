import axios, { type InternalAxiosRequestConfig } from 'axios';

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1' });

type Tokens = { access: string; refresh?: string };
export function saveTokens(tokens: Tokens) {
  localStorage.setItem('grace_access', tokens.access);
  if (tokens.refresh) localStorage.setItem('grace_refresh', tokens.refresh);
}

export function clearTokens() {
  localStorage.removeItem('grace_access');
  localStorage.removeItem('grace_refresh');
}

api.interceptors.request.use(config => {
  const token = localStorage.getItem('grace_access');
  if (token) config.headers.Authorization = 'Bearer ' + token;
  return config;
});

let refreshInFlight: Promise<void> | undefined;
function refreshSession(refresh: string) {
  refreshInFlight ??= axios.post<Tokens>(api.defaults.baseURL + '/auth/refresh/', { refresh })
    .then(({ data }) => {
      if (localStorage.getItem('grace_refresh') === refresh) saveTokens(data);
    })
    .catch(error => {
      if (localStorage.getItem('grace_refresh') === refresh && [400, 401].includes(error.response?.status)) {
        clearTokens();
        if (window.location.pathname !== '/login') {
          const next = window.location.pathname + window.location.search;
          window.location.assign('/login?next=' + encodeURIComponent(next));
        }
      }
      throw error;
    })
    .finally(() => { refreshInFlight = undefined; });
  return refreshInFlight;
}

api.interceptors.response.use(response => response, async error => {
  const original: (InternalAxiosRequestConfig & { sessionRetried?: boolean }) | undefined = error.config;
  const refresh = localStorage.getItem('grace_refresh');
  if (error.response?.status !== 401 || !original || original.sessionRetried || !refresh
    || ['/auth/login/', '/auth/logout/'].includes(original.url ?? '')) throw error;
  original.sessionRetried = true;
  const access = localStorage.getItem('grace_access');
  if (!access || original.headers.Authorization === 'Bearer ' + access) await refreshSession(refresh);
  if (!localStorage.getItem('grace_access')) throw error;
  return api(original);
});

export type Page<T> = { count: number; next: string | null; previous: string | null; results: T[] };
export const getResults = <T>(data: Page<T> | T[]): T[] => Array.isArray(data) ? data : data.results;
