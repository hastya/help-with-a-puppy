'use client';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { Confirm, Empty, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { api, ApiError, fmtDateTime } from '@/lib/api';

const MB = 1024 * 1024;
const PHOTO = ['image/jpeg', 'image/png', 'image/webp'];
const LEVEL: Record<number, string> = { 5: 'Отлично', 4: 'Хорошо', 3: 'Средне', 2: 'Плохо', 1: 'Не получилось' };
const PLACE: Record<string, string> = { home: 'Дом', yard: 'Двор', park: 'Парк', street: 'Улица' };

/** Длительность видео в секундах; undefined, если браузер не смог прочитать файл (тогда решает сервер) */
const videoDuration = (f: File) => new Promise<number | undefined>((res) => {
  const v = document.createElement('video');
  const url = URL.createObjectURL(f);
  v.preload = 'metadata';
  v.onloadedmetadata = () => { URL.revokeObjectURL(url); res(Number.isFinite(v.duration) ? v.duration : undefined); };
  v.onerror = () => { URL.revokeObjectURL(url); res(undefined); };
  v.src = url;
});

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4b): «Журнал занятий» питомца (маршруты training.controller.ts и pets.controller.ts).
 * GET /pets/:id/training/sessions — список (до 100 последних); GET /pets/:id/training/sessions/:sid — занятие с файлами;
 * POST .../media (multipart: file, durationSec для видео), DELETE .../media/:mid, POST .../cancel { reason }.
 * Лимиты (как в training.service.ts): фото до 10 шт. ≤ 10 МБ; видео одно, ≤ 100 МБ и ≤ 3 мин. Проверки на клиенте — для удобства, решает сервер.
 * Отмена не удаляет запись: занятие получает статус cancelled, прогресс навыка пересчитывается на сервере.
 * Названия навыков берутся из плана питомца и списка своих навыков; для остальных показывается «Навык».
 */
export default function SessionsPage() {
  const { id } = useParams<{ id: string }>();
  const sessions = useQuery({ queryKey: ['training-sessions', id], queryFn: () => api<any[]>(`/pets/${id}/training/sessions`) });
  const plan = useQuery({ queryKey: ['training', id], queryFn: () => api<any>(`/pets/${id}/training`) });
  const custom = useQuery({ queryKey: ['custom-skills'], queryFn: () => api<any[]>('/training/skills/custom') });
  const [open, setOpen] = useState<any>(null);
  if (sessions.isLoading) return <Loading />;
  if (sessions.error) return <ErrorBox error={sessions.error} onRetry={sessions.refetch} />;

  const names = new Map<string, string>();
  (plan.data?.plan?.items ?? []).forEach((i: any) => names.set(i.skill.id, i.skill.nameRu));
  (custom.data ?? []).forEach((s: any) => names.set(s.id, s.nameRu));
  const nameOf = (s: any) => names.get(s.skillId) ?? 'Навык';

  return (
    <>
      <PageHeader title="Журнал занятий" subtitle="Последние 100 занятий. Откройте занятие, чтобы прикрепить фото и видео или отменить его" />
      {!sessions.data?.length ? <Empty title="Занятий пока нет" text="Запишите тренировку на карточке питомца, вкладка «Дрессировка»." /> : (
        <Stack spacing={1}>{sessions.data.map((s) => (
          <Card key={s.id} variant="outlined" sx={{ cursor: 'pointer', opacity: s.status === 'cancelled' ? 0.65 : 1 }} onClick={() => setOpen(s)}>
            <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                <Box>
                  <Typography fontWeight={600}>{nameOf(s)}</Typography>
                  <Typography variant="body2" color="text.secondary">{fmtDateTime(s.startedAt)} · {s.durationMin} мин · {LEVEL[s.successLevel] ?? s.successLevel}{s.locationTag ? ` · ${PLACE[s.locationTag] ?? s.locationTag}` : ''}</Typography>
                </Box>
                {s.status === 'cancelled' && <Chip size="small" label="Отменено" />}
              </Stack>
            </CardContent>
          </Card>
        ))}</Stack>
      )}
      {open && <SessionDialog petId={id} session={open} skillName={nameOf(open)} onClose={() => setOpen(null)} />}
    </>
  );
}

function SessionDialog({ petId, session, skillName, onClose }: { petId: string; session: any; skillName: string; onClose: () => void }) {
  const qc = useQueryClient();
  const base = `/pets/${petId}/training/sessions/${session.id}`;
  const d = useQuery({ queryKey: ['training-session', petId, session.id], queryFn: () => api<any>(base) });
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  const [reason, setReason] = useState('');
  const [rm, setRm] = useState<any>(null);
  const cur = d.data ?? session;
  const media: any[] = d.data?.media ?? [];
  const photos = media.filter((m) => m.kind === 'photo');
  const videos = media.filter((m) => m.kind === 'video');
  const cancelled = cur.status === 'cancelled';

  const refresh = async () => {
    await Promise.all([d.refetch(), qc.invalidateQueries({ queryKey: ['training-sessions', petId] }), qc.invalidateQueries({ queryKey: ['training', petId] })]);
  };
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); await refresh(); return true; } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); return false; } finally { setBusy(false); }
  };

  const upload = async (file?: File) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    await run(async () => {
      const isVideo = file.type.startsWith('video/');
      const isPhoto = PHOTO.includes(file.type);
      if (!isVideo && !isPhoto) throw new Error('Фото: JPEG, PNG, WebP. Видео: MP4, MOV, WebM, 3GP');
      if (isPhoto && file.size > 10 * MB) throw new Error('Фото не больше 10 МБ');
      if (isPhoto && photos.length >= 10) throw new Error('К занятию можно добавить не более 10 фото');
      if (isVideo && file.size > 100 * MB) throw new Error('Видео не больше 100 МБ');
      if (isVideo && videos.length >= 1) throw new Error('К занятию можно добавить одно видео');
      const fd = new FormData();
      fd.append('file', file);
      if (isVideo) {
        const sec = await videoDuration(file);
        if (sec !== undefined && sec > 180) throw new Error('Видео не должно быть длиннее 3 минут');
        if (sec !== undefined) fd.append('durationSec', String(Math.ceil(sec)));
      }
      await api(`${base}/media`, { form: fd });
    });
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{skillName} · {fmtDateTime(cur.startedAt)}</DialogTitle>
      <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
        {err && <Alert severity="error" onClose={() => setErr(null)}>{err}</Alert>}
        <Typography variant="body2" color="text.secondary">{cur.durationMin} мин · {LEVEL[cur.successLevel] ?? cur.successLevel}{cur.locationTag ? ` · ${PLACE[cur.locationTag] ?? cur.locationTag}` : ''}</Typography>
        {cancelled && <Alert severity="warning">Занятие отменено{cur.cancelledAt ? ` ${fmtDateTime(cur.cancelledAt)}` : ''}. В прогрессе навыка оно не учитывается, файлы добавлять нельзя.</Alert>}
        {cur.note && <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>{cur.note}</Typography>}

        <Typography variant="subtitle2">Фото ({photos.length}/10) и видео ({videos.length}/1)</Typography>
        {d.isLoading && <CircularProgress size={22} />}
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
          {photos.map((m) => (
            <Box key={m.id} sx={{ position: 'relative' }}>
              <img src={m.url} alt={m.fileName} width={112} height={112} style={{ objectFit: 'cover', borderRadius: 8, display: 'block' }} />
              {!cancelled && <IconButton size="small" aria-label="Удалить" disabled={busy} onClick={() => setRm(m)} sx={{ position: 'absolute', top: 2, right: 2, bgcolor: 'background.paper' }}><DeleteIcon fontSize="small" /></IconButton>}
            </Box>
          ))}
          {videos.map((m) => (
            <Box key={m.id} sx={{ position: 'relative' }}>
              <video src={m.url} controls preload="metadata" width={280} style={{ borderRadius: 8, display: 'block' }} />
              {!cancelled && <IconButton size="small" aria-label="Удалить" disabled={busy} onClick={() => setRm(m)} sx={{ position: 'absolute', top: 2, right: 2, bgcolor: 'background.paper' }}><DeleteIcon fontSize="small" /></IconButton>}
            </Box>
          ))}
        </Stack>
        {!cancelled && (
          <Stack direction="row" spacing={1} alignItems="center">
            <Button variant="outlined" size="small" disabled={busy} onClick={() => input.current?.click()}>{busy ? <CircularProgress size={18} /> : 'Добавить фото или видео'}</Button>
            <Typography variant="caption" color="text.secondary">Фото JPEG/PNG/WebP до 10 МБ. Видео MP4/MOV/WebM/3GP до 100 МБ и 3 минут.</Typography>
          </Stack>
        )}
        <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,video/3gpp" onChange={(e) => upload(e.target.files?.[0])} />

        {!cancelled && (ask ? (
          <Stack spacing={1}>
            <TextField size="small" label="Причина отмены (необязательно)" value={reason} onChange={(e) => setReason(e.target.value)} slotProps={{ htmlInput: { maxLength: 200 } }} />
            <Stack direction="row" spacing={1}>
              <Button color="error" variant="contained" size="small" disabled={busy} onClick={async () => { if (await run(() => api(`${base}/cancel`, { body: { reason } }))) setAsk(false); }}>Отменить занятие</Button>
              <Button size="small" onClick={() => setAsk(false)}>Не отменять</Button>
            </Stack>
          </Stack>
        ) : <Box><Button color="error" size="small" onClick={() => setAsk(true)}>Отменить занятие</Button></Box>)}
      </Stack></DialogContent>
      <DialogActions><Button onClick={onClose}>Закрыть</Button></DialogActions>
      <Confirm open={!!rm} danger title="Удалить файл?" text="Файл будет удалён, место в хранилище освободится." confirmText="Удалить" onClose={() => setRm(null)} onConfirm={async () => { await run(() => api(`${base}/media/${rm.id}`, { method: 'DELETE' })); }} />
    </Dialog>
  );
}
