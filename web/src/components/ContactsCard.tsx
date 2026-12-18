'use client';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/EditOutlined';
import { Alert, Button, Card, CardContent, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, List, ListItem, ListItemText, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Confirm, Loading } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

const PHONE_RE = /^\+?[0-9]{10,15}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const cleanPhone = (v: string) => v.replace(/[\s()\-]/g, '');
const EMPTY = { id: '', messenger: '', nick: '', phone: '', email: '', comment: '' };

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4a): карточка «Контакты» в настройках кабинета: основной телефон и блок контактов
 * (мессенджер, ник, телефон, почта, комментарий). Маршруты me-contacts.controller.ts: GET /me/contacts, PATCH /me/phone, POST /me/contacts, PATCH|DELETE /me/contacts/:cid.
 * Список мессенджеров приходит с сервера (справочник «Значения списков», group = messenger); если он пуст, поле «Мессенджер» не показывается.
 * Проверки телефона и email на клиенте зеркалят серверные; сервер решает окончательно.
 */
export function ContactsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['my-contacts'], queryFn: () => api<any>('/me/contacts') });
  const [phone, setPhone] = useState('');
  const [f, setF] = useState<typeof EMPTY | null>(null);
  const [rm, setRm] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [dlgErr, setDlgErr] = useState<string | null>(null);
  useEffect(() => { if (q.data) setPhone(q.data.phoneMain ?? ''); }, [q.data]);
  if (q.isLoading) return <Loading />;
  if (q.error) return <Alert severity="error">{(q.error as ApiError).message ?? 'Не удалось загрузить контакты'}</Alert>;

  const messengers: { code: string; nameRu: string }[] = q.data.messengers ?? [];
  const label = (code: string | null) => messengers.find((m) => m.code === code)?.nameRu ?? code ?? 'Контакт';
  const refresh = () => qc.invalidateQueries({ queryKey: ['my-contacts'] });

  const savePhone = async () => {
    setErr(null); setMsg(null);
    const p = cleanPhone(phone);
    if (p && !PHONE_RE.test(p)) { setErr('Основной телефон в формате +79001234567 (10–15 цифр)'); return; }
    try { await api('/me/phone', { method: 'PATCH', body: { phone: p } }); await refresh(); setMsg(p ? 'Телефон сохранён' : 'Телефон удалён'); } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); }
  };

  const saveContact = async () => {
    if (!f) return;
    setDlgErr(null);
    const p = cleanPhone(f.phone);
    if (p && !PHONE_RE.test(p)) { setDlgErr('Телефон в формате +79001234567 (10–15 цифр)'); return; }
    if (f.email.trim() && !EMAIL_RE.test(f.email.trim())) { setDlgErr('Email указан некорректно'); return; }
    if (!f.nick.trim() && !p && !f.email.trim() && !f.comment.trim()) { setDlgErr('Заполните хотя бы одно поле: ник, телефон, email или комментарий'); return; }
    const body = { messenger: f.messenger, nick: f.nick, phone: p, email: f.email.trim(), comment: f.comment };
    try {
      if (f.id) await api(`/me/contacts/${f.id}`, { method: 'PATCH', body });
      else await api('/me/contacts', { body });
      setF(null); await refresh(); setMsg('Контакт сохранён');
    } catch (e) { setDlgErr((e as ApiError).message ?? 'Ошибка'); }
  };

  const open = (c?: any) => { setDlgErr(null); setF(c ? { id: c.id, messenger: c.messenger ?? '', nick: c.nick ?? '', phone: c.phone ?? '', email: c.email ?? '', comment: c.comment ?? '' } : { ...EMPTY }); };

  return (
    <Card><CardContent>
      <Typography variant="h6" gutterBottom>Контакты</Typography>
      {msg && <Alert severity="success" sx={{ mb: 1 }} onClose={() => setMsg(null)}>{msg}</Alert>}
      {err && <Alert severity="error" sx={{ mb: 1 }} onClose={() => setErr(null)}>{err}</Alert>}
      <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
        <TextField fullWidth size="small" label="Основной телефон" placeholder="+79001234567" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Button variant="outlined" onClick={savePhone}>Сохранить</Button>
      </Stack>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography variant="subtitle2">Дополнительные контакты</Typography>
        <Button size="small" onClick={() => open()}>Добавить</Button>
      </Stack>
      {q.data.contacts.length === 0 ? <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>Контактов пока нет.</Typography> : (
        <List dense>{q.data.contacts.map((c: any) => (
          <ListItem key={c.id} disableGutters secondaryAction={<><IconButton size="small" aria-label="Править" onClick={() => open(c)}><EditIcon fontSize="small" /></IconButton><IconButton size="small" aria-label="Удалить" onClick={() => setRm(c)}><DeleteIcon fontSize="small" /></IconButton></>}>
            <ListItemText primary={`${label(c.messenger)}${c.nick ? ` · ${c.nick}` : ''}`} secondary={[c.phone, c.email, c.comment].filter(Boolean).join(' · ') || undefined} />
          </ListItem>
        ))}</List>
      )}

      <Dialog open={!!f} onClose={() => setF(null)} fullWidth maxWidth="xs">
        <DialogTitle>{f?.id ? 'Редактирование контакта' : 'Новый контакт'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {dlgErr && <Alert severity="error">{dlgErr}</Alert>}
          {messengers.length > 0 && <TextField select label="Мессенджер" value={f?.messenger ?? ''} onChange={(e) => setF({ ...f!, messenger: e.target.value })}><MenuItem value="">—</MenuItem>{messengers.map((m) => <MenuItem key={m.code} value={m.code}>{m.nameRu}</MenuItem>)}</TextField>}
          <TextField label="Ник" value={f?.nick ?? ''} onChange={(e) => setF({ ...f!, nick: e.target.value })} slotProps={{ htmlInput: { maxLength: 64 } }} />
          <TextField label="Телефон" placeholder="+79001234567" value={f?.phone ?? ''} onChange={(e) => setF({ ...f!, phone: e.target.value })} />
          <TextField label="Email" value={f?.email ?? ''} onChange={(e) => setF({ ...f!, email: e.target.value })} />
          <TextField label="Комментарий" multiline minRows={2} value={f?.comment ?? ''} onChange={(e) => setF({ ...f!, comment: e.target.value })} slotProps={{ htmlInput: { maxLength: 500 } }} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setF(null)}>Отмена</Button><Button variant="contained" onClick={saveContact}>Сохранить</Button></DialogActions>
      </Dialog>
      <Confirm open={!!rm} danger title="Удалить контакт?" text="Контакт будет удалён без возможности восстановления." confirmText="Удалить" onClose={() => setRm(null)}
        onConfirm={async () => { try { await api(`/me/contacts/${rm.id}`, { method: 'DELETE' }); await refresh(); setMsg('Контакт удалён'); } catch (e) { setErr((e as ApiError).message ?? 'Не удалось удалить'); } }} />
    </CardContent></Card>
  );
}
