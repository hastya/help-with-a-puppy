'use client';
import { Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Empty, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { api, ApiError, fmtDateTime } from '@/lib/api';

const STATUS: Record<string, string> = { open: 'Открыто', in_progress: 'В работе', closed: 'Закрыто' };
const ACTION: Record<string, string> = {
  created: 'Обращение создано', edited: 'Вы изменили обращение', archived: 'Перенесено в архив', unarchived: 'Возвращено из архива',
  reply: 'Ответ поддержки', reply_edited: 'Ответ поддержки изменён', status: 'Статус изменён',
};

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4c-1): раздел «Поддержка» личного кабинета (me-support.controller.ts).
 *  - Вкладки «Активные» и «Архив»; новое обращение; окно обращения: текст, ответ поддержки, история событий.
 *  - Править обращение можно, пока на него нет ответа и оно не закрыто (прежний текст сохраняется в истории); в архив переносятся обращения с ответом или закрытые.
 *  - Администратор в истории показывается как «Поддержка». Запись событий и времени ответа со стороны админки появится на этапе 3.4c-2.
 */
export default function SupportPage() {
  const [tab, setTab] = useState<'active' | 'archive'>('active');
  const q = useQuery({ queryKey: ['support-tickets', tab], queryFn: () => api<any[]>(`/me/support-tickets?archived=${tab === 'archive'}`) });
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ id: string; subject: string; message: string } | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['support-tickets'] }), qc.invalidateQueries({ queryKey: ['support-ticket'] })]);

  const save = async () => {
    if (!form) return;
    setFormErr(null);
    if (!form.subject.trim() || !form.message.trim()) { setFormErr('Заполните тему и сообщение'); return; }
    try {
      if (form.id) await api(`/me/support-tickets/${form.id}`, { method: 'PATCH', body: { subject: form.subject, message: form.message } });
      else await api('/me/support-tickets', { body: { subject: form.subject, message: form.message } });
      setForm(null); await refresh();
    } catch (e) { setFormErr((e as ApiError).message ?? 'Ошибка'); }
  };

  return (
    <>
      <PageHeader title="Поддержка" subtitle="Обращения и ответы службы поддержки" actions={<Button variant="contained" onClick={() => { setFormErr(null); setForm({ id: '', subject: '', message: '' }); }}>Новое обращение</Button>} />
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="active" label="Активные" /><Tab value="archive" label="Архив" />
      </Tabs>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} onRetry={q.refetch} /> : !q.data?.length ? (
        <Empty title={tab === 'archive' ? 'Архив пуст' : 'Обращений пока нет'} text={tab === 'archive' ? 'Сюда попадают обращения, которые вы перенесли в архив.' : 'Опишите вопрос или проблему — мы ответим на этой странице.'} />
      ) : (
        <Stack spacing={1}>{q.data.map((t) => (
          <Card key={t.id} variant="outlined" sx={{ cursor: 'pointer' }} onClick={() => setOpenId(t.id)}>
            <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography fontWeight={600} noWrap>{t.subject}</Typography>
                  <Typography variant="body2" color="text.secondary">{fmtDateTime(t.createdAt)}{t.editedAt ? ' · изменено' : ''}</Typography>
                </Box>
                <Chip size="small" color={t.answered ? 'success' : 'default'} label={t.answered ? 'Есть ответ' : STATUS[t.status] ?? t.status} />
              </Stack>
            </CardContent>
          </Card>
        ))}</Stack>
      )}

      {openId && <TicketDialog id={openId} onClose={() => setOpenId(null)} onEdit={(t) => { setFormErr(null); setForm({ id: t.id, subject: t.subject, message: t.message }); }} onChanged={refresh} />}

      <Dialog open={!!form} onClose={() => setForm(null)} fullWidth maxWidth="sm">
        <DialogTitle>{form?.id ? 'Правка обращения' : 'Новое обращение'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {formErr && <Alert severity="error">{formErr}</Alert>}
          <TextField label="Тема" value={form?.subject ?? ''} onChange={(e) => setForm({ ...form!, subject: e.target.value })} slotProps={{ htmlInput: { maxLength: 200 } }} />
          <TextField label="Сообщение" multiline minRows={5} value={form?.message ?? ''} onChange={(e) => setForm({ ...form!, message: e.target.value })} slotProps={{ htmlInput: { maxLength: 5000 } }} helperText="Не указывайте пароли и коды из писем" />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setForm(null)}>Отмена</Button><Button variant="contained" onClick={save}>{form?.id ? 'Сохранить' : 'Отправить'}</Button></DialogActions>
      </Dialog>
    </>
  );
}

function TicketDialog({ id, onClose, onEdit, onChanged }: { id: string; onClose: () => void; onEdit: (t: any) => void; onChanged: () => Promise<unknown> }) {
  const d = useQuery({ queryKey: ['support-ticket', id], queryFn: () => api<any>(`/me/support-tickets/${id}`) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const t = d.data;

  const archive = async (archived: boolean) => {
    setBusy(true); setErr(null);
    try { await api(`/me/support-tickets/${id}/archive`, { body: { archived } }); await onChanged(); onClose(); } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); } finally { setBusy(false); }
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
            <Typography variant="caption" color="text.secondary">{fmtDateTime(t.createdAt)}{t.editedAt ? ` · изменено ${fmtDateTime(t.editedAt)}` : ''} · {STATUS[t.status] ?? t.status}{t.archived ? ' · в архиве' : ''}</Typography>
            <Typography sx={{ whiteSpace: 'pre-line' }}>{t.message}</Typography>
            {t.reply ? (
              <Alert severity="success" icon={false}>
                <Typography variant="subtitle2">Ответ поддержки{t.repliedAt ? ` · ${fmtDateTime(t.repliedAt)}` : ''}</Typography>
                <Typography sx={{ whiteSpace: 'pre-line' }}>{t.reply}</Typography>
              </Alert>
            ) : <Alert severity="info">Ответа пока нет.{t.canEdit ? ' Пока обращение не обработано, его можно изменить.' : ''}</Alert>}

            <Typography variant="subtitle2">История</Typography>
            <Stack spacing={1}>
              {!t.events.length && <Typography variant="body2" color="text.secondary">Событий пока нет.</Typography>}
              {t.events.map((e: any) => (
                <Box key={e.id} sx={{ borderLeft: 3, borderColor: e.actor === 'support' ? 'success.main' : 'divider', pl: 1.5 }}>
                  <Typography variant="body2"><b>{ACTION[e.action] ?? e.action}</b>{e.fromStatus || e.toStatus ? ` (${STATUS[e.fromStatus] ?? e.fromStatus ?? '—'} → ${STATUS[e.toStatus] ?? e.toStatus ?? '—'})` : ''} · {fmtDateTime(e.createdAt)}</Typography>
                  {e.text && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-line' }}>{e.text}</Typography>}
                </Box>
              ))}
            </Stack>
          </>
        )}
      </Stack></DialogContent>
      <DialogActions>
        {t?.canEdit && <Button disabled={busy} onClick={() => { onClose(); onEdit(t); }}>Изменить</Button>}
        {t && !t.archived && t.answered && <Button disabled={busy} onClick={() => archive(true)}>В архив</Button>}
        {t?.archived && <Button disabled={busy} onClick={() => archive(false)}>Вернуть из архива</Button>}
        <Button onClick={onClose}>Закрыть</Button>
      </DialogActions>
    </Dialog>
  );
}
