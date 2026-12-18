'use client';
import { Alert, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Confirm } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

const USAGE: [string, string][] = [['', 'Не указано'], ['training', 'Дрессировка'], ['nutrition', 'Питание'], ['health', 'Здоровье'], ['other', 'Другое']];
const dur = (s: number | null) => (s == null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('ru-RU') : '');

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.3d-2): окно «Подключение и видео» для аккаунта Rutube / VK (справочник «Аккаунты Rutube / VK»).
 * Маршруты admin-video.controller.ts: POST /admin/video/accounts/:id/connect | disconnect | import, GET /admin/video/accounts/:id/videos?page=.
 * VK: токен доступа с правом «video» + (по желанию) ID пользователя или сообщества со знаком «минус». Rutube: только числовой ID канала (токен не нужен).
 * Токен после подключения сервер не возвращает — поле очищается в форме. Выбранные видео добавляются в «Видео (Rutube / VK)», по умолчанию не опубликованными.
 */
export function VideoAccountDialog({ account, onClose, onChanged }: { account: any; onClose: () => void; onChanged: () => void }) {
  const qc = useQueryClient();
  const isVk = account.provider === 'vk';
  const [online, setOnline] = useState(account.status === 'connected');
  const [ownerId, setOwnerId] = useState('');
  const [token, setToken] = useState('');
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<string[]>([]);
  const [usage, setUsage] = useState('');
  const [publish, setPublish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [disc, setDisc] = useState(false);
  const list = useQuery({ queryKey: ['video-acc', account.id, page], enabled: online, retry: false, queryFn: () => api<any>(`/admin/video/accounts/${account.id}/videos?page=${page}`) });

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true); setErr(null); setMsg(null);
    try { await fn(); if (ok) setMsg(ok); return true; } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); return false; } finally { setBusy(false); }
  };
  const connect = async () => {
    const ok = await run(async () => { await api(`/admin/video/accounts/${account.id}/connect`, { body: { ownerId: ownerId.trim(), token: token.trim() } }); }, 'Аккаунт подключён');
    if (ok) { setToken(''); setOnline(true); setPage(1); setSel([]); onChanged(); }
  };
  const disconnect = async () => {
    const ok = await run(async () => { await api(`/admin/video/accounts/${account.id}/disconnect`, { body: {} }); }, 'Аккаунт отключён, токен удалён');
    if (ok) { setOnline(false); setSel([]); qc.removeQueries({ queryKey: ['video-acc', account.id] }); onChanged(); }
  };
  const add = async () => {
    const ok = await run(async () => {
      const r = await api<any>(`/admin/video/accounts/${account.id}/import`, { body: { page, ids: sel, usage: usage || undefined, isPublished: publish } });
      setMsg(`Добавлено: ${r.created}, уже были: ${r.skipped}`);
    });
    if (ok) { setSel([]); await list.refetch(); }
  };
  const toggle = (id: string, on: boolean) => setSel(on ? [...sel, id] : sel.filter((x) => x !== id));

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{account.accountName} · {isVk ? 'VK Видео' : 'Rutube'} — подключение и видео</DialogTitle>
      <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
        {err && <Alert severity="error" onClose={() => setErr(null)}>{err}</Alert>}
        {msg && <Alert severity="success" onClose={() => setMsg(null)}>{msg}</Alert>}

        {!online ? (
          <>
            <Alert severity="info">
              {isVk
                ? 'Укажите токен доступа VK с правом «видео». Токен хранится в базе в зашифрованном виде и после подключения не показывается.'
                : 'Укажите числовой ID канала Rutube (число в адресе канала, rutube.ru/channel/<ID>/). Токен не нужен: список видео канала публичный, скрытые ролики не показываются.'}
            </Alert>
            {isVk && <TextField label="Токен доступа VK *" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />}
            <TextField label={isVk ? 'ID пользователя или сообщества (необязательно)' : 'ID канала Rutube *'} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}
              helperText={isVk ? 'Пусто — ID владельца токена. Для сообщества укажите ID со знаком «минус», например -12345678.' : 'Только цифры.'} />
          </>
        ) : (
          <>
            <Stack direction="row" spacing={1} alignItems="center"><Chip color="success" size="small" label="Подключён" />{list.data?.ownerId && <Typography variant="body2" color="text.secondary">ID: {list.data.ownerId}</Typography>}</Stack>
            {list.isLoading ? <CircularProgress size={24} /> : list.error ? <Alert severity="error">{(list.error as ApiError).message ?? 'Не удалось получить список видео'}</Alert> : (
              <>
                {list.data.items.length === 0 && <Typography color="text.secondary">На этой странице видео нет.</Typography>}
                <Stack>{list.data.items.map((v: any) => (
                  <FormControlLabel key={v.externalId} disabled={v.imported} control={<Checkbox checked={sel.includes(v.externalId)} onChange={(e) => toggle(v.externalId, e.target.checked)} />}
                    label={<span><b>{v.title}</b>{v.imported && <Chip size="small" label="уже в справочнике" sx={{ ml: 1 }} />}<Typography variant="caption" display="block" color="text.secondary">{[dur(v.durationSec), day(v.publishedAt)].filter(Boolean).join(' · ')}</Typography></span>} />
                ))}</Stack>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Button size="small" disabled={page <= 1 || busy} onClick={() => { setPage(page - 1); setSel([]); }}>Назад</Button>
                  <Typography variant="body2">Страница {page}</Typography>
                  <Button size="small" disabled={!list.data.hasNext || busy} onClick={() => { setPage(page + 1); setSel([]); }}>Далее</Button>
                </Stack>
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ md: 'center' }}>
                  <TextField select size="small" label="Где используется" value={usage} onChange={(e) => setUsage(e.target.value)} sx={{ minWidth: 200 }}>{USAGE.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
                  <FormControlLabel control={<Checkbox checked={publish} onChange={(e) => setPublish(e.target.checked)} />} label="Сразу опубликовать" />
                  <Button variant="contained" disabled={!sel.length || busy} onClick={add}>Добавить выбранные ({sel.length})</Button>
                </Stack>
                <Typography variant="caption" color="text.secondary">Добавленные видео появятся в справочнике «Видео (Rutube / VK)». Если не отметить «Сразу опубликовать», они останутся неопубликованными до проверки.</Typography>
              </>
            )}
          </>
        )}
      </Stack></DialogContent>
      <DialogActions>
        {online && <Button color="error" disabled={busy} onClick={() => setDisc(true)}>Отключить аккаунт</Button>}
        <Button onClick={onClose}>Закрыть</Button>
        {!online && <Button variant="contained" disabled={busy || (isVk ? token.trim().length < 20 : !ownerId.trim())} onClick={connect}>{busy ? <CircularProgress size={18} /> : 'Подключить'}</Button>}
      </DialogActions>
      <Confirm open={disc} danger title="Отключить аккаунт?" text="Токен и ID будут удалены из базы. Уже добавленные видео останутся в справочнике. Действие записывается в аудит." confirmText="Отключить" onClose={() => setDisc(false)} onConfirm={disconnect} />
    </Dialog>
  );
}
