/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.3a):
 * Разбор ссылок на видео Rutube и VK Видео (справочник «Видео» в админке). Распознаются форматы:
 *  - Rutube: https://rutube.ru/video/<32 hex-символа>/ , также /video/private/<id>/?p=<ключ> и адрес плеера /play/embed/<id>;
 *  - VK: https://vk.com/video-12345_67890 (также vkvideo.ru и m.vk.com) и адрес плеера video_ext.php?oid=...&id=....
 * Для встраивания разрешены только домены из EMBED_HOSTS (требование ТЗ: белый список доменов плеера). Для некоторых видео VK плееру
 * может потребоваться параметр hash — если превью не открывается, вставьте в поле «Адрес для встроенного плеера» ссылку «Поделиться → Экспорт» из VK.
 */
export interface ParsedVideo { provider: 'rutube' | 'vk'; externalId: string; embedUrl: string }

export const EMBED_HOSTS = ['rutube.ru', 'vk.com'];

export function parseVideoUrl(raw: string): ParsedVideo | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.replace(/^(www|m)\./, '').toLowerCase();

  if (host === 'rutube.ru') {
    const m = u.pathname.match(/\/(?:video|play\/embed)\/(private\/)?([0-9a-f]{32})/i);
    if (!m) return null;
    const key = u.searchParams.get('p');
    return { provider: 'rutube', externalId: m[2].toLowerCase(), embedUrl: `https://rutube.ru/play/embed/${m[2].toLowerCase()}${m[1] && key ? `?p=${encodeURIComponent(key)}` : ''}` };
  }
  if (host === 'vk.com' || host === 'vkvideo.ru') {
    const m = u.pathname.match(/\/video(-?\d+)_(\d+)/);
    if (m) return { provider: 'vk', externalId: `${m[1]}_${m[2]}`, embedUrl: `https://vk.com/video_ext.php?oid=${m[1]}&id=${m[2]}` };
    const oid = u.searchParams.get('oid');
    const id = u.searchParams.get('id');
    if (u.pathname.includes('video_ext') && oid && id && /^-?\d+$/.test(oid) && /^\d+$/.test(id)) return { provider: 'vk', externalId: `${oid}_${id}`, embedUrl: `https://vk.com/video_ext.php?oid=${oid}&id=${id}` };
  }
  return null;
}

/** Вернёт адрес только если домен в белом списке плееров, иначе null */
export function safeEmbed(url?: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return null;
    return EMBED_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) ? url : null;
  } catch { return null; }
}
