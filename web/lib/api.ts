// TODO: move tokens to httpOnly cookies before production.
let refreshing: Promise<boolean> | null = null;
function refresh() {
  // One refresh at a time: reusing a refresh token revokes the whole session.
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh: sessionStorage.getItem('refresh') }) })
    .then(async r => { if (!r.ok) return false; const t = await r.json(); sessionStorage.setItem('access', t.access); sessionStorage.setItem('refresh', t.refresh); return true; })
    .finally(() => { refreshing = null; });
  return refreshing;
}
export async function request(path: string, body?: object | FormData, method = body ? 'POST' : 'GET') {
  const send = () => {
    const token = sessionStorage.getItem('access'), form = body instanceof FormData;
    return fetch(`/api/${path}`, { method, body: form ? body : body && JSON.stringify(body),
      headers: { ...(form ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  };
  let res = await send();
  if (res.status === 401 && !path.startsWith('auth/log') && sessionStorage.getItem('refresh') && await refresh()) res = await send();
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(res.status === 401 && d.message === 'Unauthorized' ? 'Sign in to continue.' : d.message ?? 'That did not work. Try again.'); }
  return res;
}
export const api = async (path: string, body?: object | FormData, method?: string) => (await request(path, body, method)).json();
