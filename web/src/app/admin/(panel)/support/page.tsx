'use client';
import { Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Empty, ErrorBox, Loading, PageHeader, StatusChip } from '@/components/ui';
import { api, ApiError, fmtDateTime } from '@/lib/api';

const STATUS: Record<string, string> = { open: 'Открыто', in_progress: 'В работе', closed: 'Закрыто' };
const ACTION: Record<string, string> = {
  created: 'Обращение создано', edited: 'Пользователь изменил обращение', archived: 'Пользователь перенёс в архив', unarchived: 'Пользователь вернул из архива',
  reply: 'Ответ отправлен', reply_edited: 'Ответ изменён', status: 'Статус изменён',
};

/**
 * W-41/W-42 Обращения пользователей. Ответ отправляется пользователю push-уведомлением.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этап 3.4c-2; маршруты admin-support.controller.ts):
 *  - ИЗМЕНЕНО: страница работает через /admin/support-tickets (раньше GET /admin/support и PATCH /admin/support/:id): теперь пишутся время ответа и история событий.
 *  - ДОБАВЛЕНО: окно обращения с историей (в т. ч. действия пользователя: правка, архив), правка уже отправленного ответа, смена статуса без ответа.
 *  - ДОБАВЛЕНО: фильтры по статусу и по архиву пользователя; отметка «в архиве у пользователя».
 *  - Ответ по умолчанию закрывает обращение (как раньше); можно выбрать «В работе» или «Открыто».
 */
export default function Support() {
  const [status, setStatus] = useState('');
  const [arch, setArch] = useState('');
  const qc = useQueryClient();
  const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(arch ? { archived: arch } : {}) }).toString();
  const q = useQuery({ queryKey: ['support', status, arch], queryFn: () => api<any[]>(`/admin/support-tickets${qs ? `?${qs}` : ''}`) });
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <>
      <PageHeader title="Обращения" />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2 }}>
        <TextField select size="small" label="Статус" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 180 }}>
          <MenuItem value="">Все</MenuItem>{Object.entries(STATUS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Архив пользователей" value={arch} onChange={(e) => setArch(e.target.value)} sx={{ minWidth: 220 }}>
          <MenuItem value="">Показывать все</MenuItem><MenuItem value="hide">Без архива</MenuItem><MenuItem value="only">Только архив</MenuItem>
        </TextField>
      </Stack>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} onRetry={q.refetch} /> : !q.data?.length ? <Empty title="Обращений нет" /> : q.data.map((x) => (
        <Card key={x.id} sx={{ mb: 1.5 }}><CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
            <Typography fontWeight={600}>{x.subject}</Typography>
            <Stack direction="row" spacing={1} alignItems="center">{x.archived && <Chip size="small" label="в архиве у пользователя" />}<StatusChip status={x.status} /></Stack>
          </Stack>
          <Typography variant="caption" color="text.secondary"><Link href={`/admin/users/${x.user?.id}`}>{x.user?.displayName ?? x.user?.emailMasked}</Link> · {fmtDateTime(x.createdAt)}{x.editedAt ? ' · изменено пользователем' : ''}</Typography>
          <Typography sx={{ mt: 1, whiteSpace: 'pre-line' }}>{x.message}</Typography>
          {x.reply && <Typography color="secondary.main" sx={{ mt: 1, whiteSpace: 'pre-line' }}>Ответ ({x.repliedBy}{x.repliedAt ? `, ${fmtDateTime(x.repliedAt)}` : ''}): {x.reply}</Typography>}
          <Button size="small" sx={{ mt: 1 }} onClick={() => setOpenId(x.id)}>{x.reply ? 'Открыть' : 'Ответить'}</Button>
        </CardContent></Card>
      ))}
      {openId && <TicketDialog id={openId} onClose={() => setOpenId(null)} onChanged={() => qc.invalidateQueries({ queryKey: ['support'] })} />}
    </>
  );
}

function TicketDialog({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => unknown }) {
  const d = useQuery({ queryKey: ['support-ticket', id], queryFn: () => api<any>(`/admin/support-tickets/${id}`) });
  const [reply, setReply] = useState<string | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const t = d.data;
  const text = reply ?? t?.reply ?? '';
  const target = next ?? (t?.reply ? t.status : 'closed');

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); setReply(null); setNext(null); await Promise.all([d.refetch(), onChanged()]); } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); } finally { setBusy(false); }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{t?.subject ?? 'Обращение'}</DialogTitle>
      <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
        {d.isLoading && <Loading />}
        {d.error && <ErrorBox error={d.error} onRetry={d.refetch} />}
        {err && <Alert severity="error" onClose={() => setErr(null)}>{err}</Alert>}
        {t && (
          <>
            <Typography variant="caption" color="text.secondary"><Link href={`/admin/users/${t.user?.id}`}>{t.user?.displayName ?? t.user?.emailMasked}</Link> · {fmtDateTime(t.createdAt)}{t.editedAt ? ` · изменено ${fmtDateTime(t.editedAt)}` : ''}{t.archived ? ' · в архиве у пользователя' : ''}</Typography>
            <Typography sx={{ whiteSpace: 'pre-line' }}>{t.message}</Typography>

            <TextField multiline minRows={4} label={t.reply ? 'Ответ (можно изменить)' : 'Ответ'} value={text} onChange={(e) => setReply(e.target.value)} slotProps={{ htmlInput: { maxLength: 5000 } }} />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
              <TextField select size="small" label="Статус" value={target} onChange={(e) => setNext(e.target.value)} sx={{ minWidth: 180 }}>{Object.entries(STATUS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}</TextField>
              <Button variant="contained" disabled={busy || !text.trim() || (!!t.reply && text === t.reply && target === t.status)} onClick={() => run(() => api(`/admin/support-tickets/${id}/reply`, { body: { reply: text, status: target } }))}>{t.reply ? 'Сохранить ответ' : 'Отправить ответ'}</Button>
              <Button disabled={busy || target === t.status} onClick={() => run(() => api(`/admin/support-tickets/${id}/status`, { body: { status: target } }))}>Только сменить статус</Button>
            </Stack>
            {!t.reply && <Typography variant="caption" color="text.secondary">Первый ответ отправляется пользователю push-уведомлением.</Typography>}

            <Typography variant="subtitle2">История</Typography>
            <Stack spacing={1}>
              {!t.events.length && <Typography variant="body2" color="text.secondary">Событий пока нет.</Typography>}
              {t.events.map((e: any) => (
                <Box key={e.id} sx={{ borderLeft: 3, borderColor: e.actor === 'admin' ? 'success.main' : 'divider', pl: 1.5 }}>
                  <Typography variant="body2"><b>{ACTION[e.action] ?? e.action}</b>{e.actorName ? ` (${e.actorName})` : ''}{e.fromStatus || e.toStatus ? ` · ${STATUS[e.fromStatus] ?? e.fromStatus ?? '—'} → ${STATUS[e.toStatus] ?? e.toStatus ?? '—'}` : ''} · {fmtDateTime(e.createdAt)}</Typography>
                  {e.text && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-line' }}>{e.text}</Typography>}
                </Box>
              ))}
            </Stack>
          </>
        )}
      </Stack></DialogContent>
      <DialogActions><Button onClick={onClose}>Закрыть</Button></DialogActions>
    </Dialog>
  );
}
