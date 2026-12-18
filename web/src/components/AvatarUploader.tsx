'use client';
import { Alert, Avatar, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { useRef, useState } from 'react';
import { api, ApiError, Realm, uploadFile, validateAvatar } from '@/lib/api';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.1):
 * Загрузка и удаление аватара. Использование:
 *   <AvatarUploader name={pet.name} src={pet.avatarUrl} uploadPath={`/pets/${pet.id}/avatar`} onChange={() => qc.invalidateQueries({ queryKey: ['pet', pet.id] })} />
 *   <AvatarUploader name={me.displayName} src={me.avatarUrl} uploadPath="/me/avatar" />
 * POST uploadPath — multipart, поле «file»; DELETE uploadPath — удаление. Ответ сервера { avatarUrl } — подписанная ссылка, живёт около часа.
 * Для сотрудников админки передайте realm="admin" и путь соответствующего админского маршрута. onChange вызывается после успеха с новой ссылкой или null.
 * Права (caretaker не меняет аватар питомца и т. п.) проверяет сервер; его сообщение показывается под кнопками.
 *
 * [3.2a] ИЗМЕНЕНО: админские маршруты возвращают { avatarUrl: <ключ файла>, url: <подписанная ссылка> }, пользовательские — только avatarUrl (уже подписанную).
 * Поэтому для показа берётся url, а если его нет — avatarUrl.
 */
export function AvatarUploader({ name, src, uploadPath, size = 96, realm, disabled, onChange }: {
  name: string; src?: string | null; uploadPath: string; size?: number; realm?: Realm; disabled?: boolean; onChange?: (url: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(src ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (file?: File) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    const bad = validateAvatar(file);
    if (bad) { setError(bad); return; }
    setBusy(true); setError(null);
    try {
      const r = await uploadFile<{ avatarUrl: string; url?: string }>(uploadPath, file, { realm });
      const next = r.url ?? r.avatarUrl;
      setUrl(next); onChange?.(next);
    } catch (e) {
      setError((e as ApiError).message ?? 'Не удалось загрузить фото');
    } finally { setBusy(false); }
  };

  const remove = async () => {
    setBusy(true); setError(null);
    try {
      await api(uploadPath, { method: 'DELETE', realm });
      setUrl(null); onChange?.(null);
    } catch (e) {
      setError((e as ApiError).message ?? 'Не удалось удалить фото');
    } finally { setBusy(false); }
  };

  return (
    <Stack direction="row" spacing={2} alignItems="center">
      <Avatar src={url ?? undefined} alt={name} sx={{ width: size, height: size, fontSize: size / 2.5 }}>{name?.[0]?.toUpperCase()}</Avatar>
      <Stack spacing={1} alignItems="flex-start">
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" size="small" disabled={busy || disabled} onClick={() => input.current?.click()}>
            {busy ? <CircularProgress size={18} /> : url ? 'Заменить фото' : 'Загрузить фото'}
          </Button>
          {url && <Button size="small" color="error" disabled={busy || disabled} onClick={remove}>Удалить</Button>}
        </Stack>
        <Typography variant="caption" color="text.secondary">JPEG, PNG или WebP до 10 МБ. Фото будет обрезано до квадрата.</Typography>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      </Stack>
      <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={(e) => pick(e.target.files?.[0])} />
    </Stack>
  );
}
