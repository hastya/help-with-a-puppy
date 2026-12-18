/**
 * Клиент API для браузера.
 *
 * ДЛЯ РАЗРАБОТЧИКА:
 *  - Все запросы идут на относительный путь /api/v1/... (проксируется Next.js / Nginx на backend).
 *  - Токены пользователя и сотрудника хранятся раздельно (localStorage, ключи hwp_user / hwp_admin).
 *    TODO (prod-hardening): перенести refresh-токен пользователя в httpOnly Secure cookie.
 *  - При 401 для пользователя выполняется одна попытка обновления токена (ротация refresh).
 *  - Ошибки приходят в формате RFC 7807: { code, detail, request_id } → ApiError.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что добавлено (этап 3.1):
 *  - uploadFile(): отправка файла как multipart/form-data (поле «file» по умолчанию), с тем же обновлением токена и разбором ошибок, что и у api().
 *  - AVATAR_MAX_BYTES / AVATAR_MIME / validateAvatar(): те же ограничения, что на сервере (JPEG/PNG/WebP ≤10 МБ); проверка на клиенте экономит запрос.
 *  - Остальное без изменений.
 */
export type Realm = 'user' | 'admin' | 'none';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public requestId?: string, public body?: any) {
    super(message);
  }
}

const KEY = { user: 'hwp_user', admin: 'hwp_admin' } as const;

export const tokens = {
  get(realm: 'user' | 'admin'): { accessToken: string; refreshToken?: string } | null {
    if (typeof window === 'undefined') return null;
    try { return JSON.parse(localStorage.getItem(KEY[realm]) ?? 'null'); } catch { return null; }
  },
  set(realm: 'user' | 'admin', v: { accessToken: string; refreshToken?: string } | null) {
    if (v) localStorage.setItem(KEY[realm], JSON.stringify(v));
    else localStorage.removeItem(KEY[realm]);
  },
};

let refreshing: Promise<boolean> | null = null;
async function refreshUser(): Promise<boolean> {
  const t = tokens.get('user');
  if (!t?.refreshToken) return false;
  refreshing ??= fetch('/api/v1/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: t.refreshToken }) })
    .then(async (r) => { if (!r.ok) return false; tokens.set('user', await r.json()); return true; })
    .finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any; realm?: Realm; form?: FormData; raw?: boolean } = {}): Promise<T> {
  const realm = opts.realm ?? (path.startsWith('/admin') ? 'admin' : 'user');
  const doFetch = () => {
    const headers: Record<string, string> = { 'Accept-Language': 'ru' };
    if (!opts.form) headers['Content-Type'] = 'application/json';
    const t = realm !== 'none' ? tokens.get(realm) : null;
    if (t) headers.Authorization = `Bearer ${t.accessToken}`;
    return fetch(`/api/v1${path}`, { method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'), headers, body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
  };
  let res = await doFetch();
  if (res.status === 401 && realm === 'user' && (await refreshUser())) res = await doFetch();
  if (res.status === 401 && realm !== 'none') {
    tokens.set(realm, null);
    if (typeof window !== 'undefined') window.location.href = realm === 'admin' ? '/admin/login' : '/login';
  }
  if (!res.ok) {
    let b: any = {};
    try { b = await res.json(); } catch { /* пустое тело */ }
    throw new ApiError(res.status, b.code ?? 'error', b.detail ?? `Ошибка ${res.status}`, b.request_id, b);
  }
  if (opts.raw) return res as any;
  const ct = res.headers.get('content-type') ?? '';
  return (ct.includes('json') ? res.json() : res.text()) as Promise<T>;
}

/** v0.2.0 ДОБАВЛЕНО (3.1): отправка файла (multipart/form-data). Content-Type браузер выставляет сам вместе с boundary. */
export function uploadFile<T = any>(path: string, file: Blob, opts: { field?: string; realm?: Realm; extra?: Record<string, string> } = {}): Promise<T> {
  const form = new FormData();
  form.append(opts.field ?? 'file', file);
  for (const [k, v] of Object.entries(opts.extra ?? {})) form.append(k, v);
  return api<T>(path, { form, realm: opts.realm });
}

/** v0.2.0 ДОБАВЛЕНО (3.1): ограничения аватара — как на сервере (user-avatars.controller.ts) */
export const AVATAR_MAX_BYTES = 10 * 1024 * 1024;
export const AVATAR_MIME = ['image/jpeg', 'image/png', 'image/webp'];

/** Возвращает текст ошибки или null, если файл подходит */
export function validateAvatar(f: File): string | null {
  if (/\.(heic|heif)$/i.test(f.name) || /hei[cf]/i.test(f.type)) return 'Формат HEIC не поддерживается в браузере: сохраните фото как JPEG и повторите';
  if (!AVATAR_MIME.includes(f.type)) return 'Допустимы форматы JPEG, PNG, WebP';
  if (f.size > AVATAR_MAX_BYTES) return 'Файл больше 10 МБ';
  return null;
}

/** Скачивание файла с авторизацией (CSV-экспорт, документы ветпаспорта) */
export async function download(path: string, filename: string) {
  const res: Response = await api(path, { raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

export const fmtDate = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString('ru-RU') : '—');
export const fmtDateTime = (d?: string | Date | null) => (d ? new Date(d).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export const STAGE_RU: Record<string, string> = { puppy: 'Щенок', adult: 'Взрослая', senior: 'Пожилая' };
export const SIZE_RU: Record<string, string> = { small: 'Мелкая', medium: 'Средняя', large: 'Крупная', giant: 'Гигантская' };
export const ageRu = (m: number) => (m < 12 ? `${m} мес` : `${Math.floor(m / 12)} г ${m % 12 ? `${m % 12} мес` : ''}`.trim());
