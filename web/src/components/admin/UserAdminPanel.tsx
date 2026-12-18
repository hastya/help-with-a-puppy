'use client';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/EditOutlined';
import { Alert, Button, Card, CardContent, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AvatarUploader } from '@/components/AvatarUploader';
import { Confirm, StatusChip } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

const errText = (e: unknown) => (e as ApiError)?.message ?? 'Ошибка';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.2a): вкладка «Управление» в карточке пользователя в админке.
 * Работает с маршрутами admin-users-v020.controller.ts и admin-files.controller.ts:
 *  - аватар: POST/DELETE /admin/users/:id/avatar (ответ содержит подписанную ссылку url);
 *  - контакты и ПДн: GET /admin/users/:id/full (КАЖДОЕ обращение пишется в аудит pii.view, поэтому загружаем по кнопке и перезагружаем после изменений),
 *    PATCH /admin/users/:id/phone, PATCH /admin/users/:id/email (причина обязательна), POST/PATCH/DELETE /admin/users/:id/contacts[/:cid];
 *  - статус: POST /admin/users/:id/block (причина обязательна, сессии завершаются), POST /admin/users/:id/unblock;
 *  - удаление: DELETE /admin/users/:id { confirm: 'DELETE', withPets, reason } — необратимо, только роль manager.
 * Список мессенджеров берётся из справочника «Значения списков» (группа messenger); если его не удалось найти, поле остаётся текстовым
 * (сервер всё равно проверит значение). Права проверяет сервер, его сообщения показываются в верхней части вкладки.
 *
 * [v0.2.0, правка текста] ИЗМЕНЕНО: в диалоге удаления пользователя убрана фраза «файлы пока не очищаются»: файлы (аватары, галерея,
 * файлы занятий) удаляет ночная задача storage-sweeper в 03:30, примерно через сутки после удаления записи.
 */
export function UserAdminPanel({ id, displayName, status, blockedReason, avatarUrl, petsCount, onChanged }: {
  id: string; displayName?: string | null; status: string; blockedReason?: string | null; avatarUrl?: string | null; petsCount: number; onChanged: () => void;
}) {
  const router = useRouter();
  const me = useQuery({ queryKey: ['admin-me'], queryFn: () => api('/admin/auth/me') });
  const roles: string[] = me.data?.roles ?? [];
  const isManager = roles.includes('superadmin') || roles.includes('manager');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [full, setFull] = useState<any>(null);
  const [loadingFull, setLoadingFull] = useState(false);
  const [contact, setContact] = useState<any>(null);
  const [delContact, setDelContact] = useState<any>(null);
  const [phoneDlg, setPhoneDlg] = useState<string | null>(null);
  const [emailDlg, setEmailDlg] = useState<{ email: string; reason: string } | null>(null);
  const [blockDlg, setBlockDlg] = useState<string | null>(null);
  const [unblock, setUnblock] = useState(false);
  const [del, setDel] = useState<{ withPets: boolean; reason: string; confirm: string } | null>(null);

  const dicts = useQuery({ queryKey: ['dicts-meta'], queryFn: () => api<any[]>('/admin/dictionaries') });
  const listName = dicts.data?.find((d) => /значения списков/i.test(d.title ?? ''))?.name;
  const messengers = useQuery({
    queryKey: ['messengers', listName], enabled: !!listName,
    queryFn: async () => ((await api<any>(`/admin/dictionaries/${listName}?pageSize=200`)).items as any[]).filter((i) => i.group === 'messenger' && i.isActive !== false),
  });

  const run = async (fn: () => Promise<any>, ok: string) => {
    setErr(null);
    try { await fn(); setMsg(ok); onChanged(); return true; } catch (e) { setErr(errText(e)); return false; }
  };
  const loadFull = async () => {
    setLoadingFull(true); setErr(null);
    try { setFull(await api(`/admin/users/${id}/full`)); } catch (e) { setErr(errText(e)); } finally { setLoadingFull(false); }
  };
  const saveContact = async () => {
    const b = { messenger: contact.messenger, nick: contact.nick, phone: contact.phone, email: contact.email, comment: contact.comment };
    const ok = await run(() => (contact.id ? api(`/admin/users/${id}/contacts/${contact.id}`, { method: 'PATCH', body: b }) : api(`/admin/users/${id}/contacts`, { body: b })), 'Контакт сохранён');
    if (ok) { setContact(null); await loadFull(); }
  };
  const set = (k: string, v: string) => setContact({ ...contact, [k]: v });

  return (
    <Stack spacing={3}>
      {msg && <Alert severity="success" onClose={() => setMsg(null)}>{msg}</Alert>}
      {err && <Alert severity="error" onClose={() => setErr(null)}>{err}</Alert>}

      <Card><CardContent>
        <Typography variant="h6" gutterBottom>Фото профиля</Typography>
        <AvatarUploader name={displayName ?? '?'} src={avatarUrl} uploadPath={`/admin/users/${id}/avatar`} realm="admin" onChange={onChanged} />
      </CardContent></Card>

      <Card><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
          <Typography variant="h6">Контакты</Typography>
          {full && <Button size="small" onClick={() => setContact({ messenger: '', nick: '', phone: '', email: '', comment: '' })}>Добавить контакт</Button>}
        </Stack>
        {!full ? (
          <>
            <Typography color="text.secondary" paragraph>Email, телефон и контакты скрыты. Каждый просмотр записывается в журнал аудита.</Typography>
            <Button variant="outlined" disabled={loadingFull} onClick={loadFull}>Показать контакты</Button>
          </>
        ) : (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
              <Typography>Email: <b>{full.email}</b></Typography>
              {isManager && <Button size="small" onClick={() => setEmailDlg({ email: full.email ?? '', reason: '' })}>Сменить email</Button>}
            </Stack>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
              <Typography>Основной телефон: <b>{full.phoneMain ?? '—'}</b></Typography>
              <Button size="small" onClick={() => setPhoneDlg(full.phoneMain ?? '')}>Изменить</Button>
            </Stack>
            {full.contacts.length === 0 ? <Typography color="text.secondary">Дополнительных контактов нет</Typography> : (
              <Table size="small">
                <TableHead><TableRow><TableCell>Мессенджер</TableCell><TableCell>Ник</TableCell><TableCell>Телефон</TableCell><TableCell>Почта</TableCell><TableCell>Комментарий</TableCell><TableCell /></TableRow></TableHead>
                <TableBody>{full.contacts.map((c: any) => (
                  <TableRow key={c.id}>
                    <TableCell>{c.messenger ?? '—'}</TableCell><TableCell>{c.nick ?? '—'}</TableCell><TableCell>{c.phone ?? '—'}</TableCell><TableCell>{c.email ?? '—'}</TableCell><TableCell>{c.comment ?? '—'}</TableCell>
                    <TableCell align="right">
                      <IconButton size="small" aria-label="Изменить" onClick={() => setContact({ id: c.id, messenger: c.messenger ?? '', nick: c.nick ?? '', phone: c.phone ?? '', email: c.email ?? '', comment: c.comment ?? '' })}><EditIcon fontSize="small" /></IconButton>
                      <IconButton size="small" aria-label="Удалить" onClick={() => setDelContact(c)}><DeleteIcon fontSize="small" /></IconButton>
                    </TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
            )}
          </Stack>
        )}
      </CardContent></Card>

      <Card><CardContent>
        <Typography variant="h6" gutterBottom>Статус и удаление</Typography>
        <Stack spacing={2} alignItems="flex-start">
          <Stack direction="row" spacing={1} alignItems="center"><Typography>Текущий статус:</Typography><StatusChip status={status} /></Stack>
          {status === 'blocked' && blockedReason && <Alert severity="warning">Причина блокировки: {blockedReason}</Alert>}
          {status === 'blocked'
            ? <Button variant="outlined" onClick={() => setUnblock(true)}>Разблокировать</Button>
            : <Button variant="outlined" color="warning" onClick={() => setBlockDlg('')}>Заблокировать</Button>}
          {isManager && <Button variant="outlined" color="error" onClick={() => setDel({ withPets: false, reason: '', confirm: '' })}>Удалить пользователя из базы</Button>}
        </Stack>
      </CardContent></Card>

      <Dialog open={!!contact} onClose={() => setContact(null)} fullWidth maxWidth="sm">
        <DialogTitle>{contact?.id ? 'Изменить контакт' : 'Новый контакт'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {messengers.data?.length
            ? <TextField select label="Мессенджер" value={contact?.messenger ?? ''} onChange={(e) => set('messenger', e.target.value)}><MenuItem value="">—</MenuItem>{messengers.data.map((m: any) => <MenuItem key={m.code} value={m.code}>{m.nameRu ?? m.label ?? m.title ?? m.code}</MenuItem>)}</TextField>
            : <TextField label="Мессенджер (код из справочника)" value={contact?.messenger ?? ''} onChange={(e) => set('messenger', e.target.value)} />}
          <TextField label="Ник" value={contact?.nick ?? ''} onChange={(e) => set('nick', e.target.value)} />
          <TextField label="Телефон" placeholder="+79001234567" value={contact?.phone ?? ''} onChange={(e) => set('phone', e.target.value)} />
          <TextField label="Почта" value={contact?.email ?? ''} onChange={(e) => set('email', e.target.value)} />
          <TextField label="Комментарий" multiline minRows={2} value={contact?.comment ?? ''} onChange={(e) => set('comment', e.target.value)} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setContact(null)}>Отмена</Button><Button variant="contained" onClick={saveContact}>Сохранить</Button></DialogActions>
      </Dialog>

      <Dialog open={phoneDlg !== null} onClose={() => setPhoneDlg(null)} fullWidth maxWidth="xs">
        <DialogTitle>Основной телефон</DialogTitle>
        <DialogContent><TextField sx={{ mt: 1 }} fullWidth label="Телефон" placeholder="+79001234567" helperText="10–15 цифр; пустое значение очищает номер" value={phoneDlg ?? ''} onChange={(e) => setPhoneDlg(e.target.value)} /></DialogContent>
        <DialogActions><Button onClick={() => setPhoneDlg(null)}>Отмена</Button>
          <Button variant="contained" onClick={async () => { if (await run(() => api(`/admin/users/${id}/phone`, { method: 'PATCH', body: { phone: phoneDlg || null } }), 'Телефон сохранён')) { setPhoneDlg(null); await loadFull(); } }}>Сохранить</Button></DialogActions>
      </Dialog>

      <Dialog open={!!emailDlg} onClose={() => setEmailDlg(null)} fullWidth maxWidth="xs">
        <DialogTitle>Смена email</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          <TextField label="Новый email" value={emailDlg?.email ?? ''} onChange={(e) => setEmailDlg({ ...emailDlg!, email: e.target.value })} />
          <TextField label="Причина (обязательно)" multiline minRows={2} value={emailDlg?.reason ?? ''} onChange={(e) => setEmailDlg({ ...emailDlg!, reason: e.target.value })} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setEmailDlg(null)}>Отмена</Button>
          <Button variant="contained" disabled={!emailDlg?.email || (emailDlg?.reason.trim().length ?? 0) < 5} onClick={async () => { if (await run(() => api(`/admin/users/${id}/email`, { method: 'PATCH', body: emailDlg }), 'Email изменён')) { setEmailDlg(null); await loadFull(); } }}>Сохранить</Button></DialogActions>
      </Dialog>

      <Dialog open={blockDlg !== null} onClose={() => setBlockDlg(null)} fullWidth maxWidth="xs">
        <DialogTitle>Блокировка пользователя</DialogTitle>
        <DialogContent><Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Все активные сессии пользователя будут завершены.</Typography>
          <TextField fullWidth label="Причина (обязательно)" multiline minRows={2} value={blockDlg ?? ''} onChange={(e) => setBlockDlg(e.target.value)} /></DialogContent>
        <DialogActions><Button onClick={() => setBlockDlg(null)}>Отмена</Button>
          <Button variant="contained" color="warning" disabled={(blockDlg ?? '').trim().length < 5} onClick={async () => { if (await run(() => api(`/admin/users/${id}/block`, { body: { reason: blockDlg } }), 'Пользователь заблокирован')) setBlockDlg(null); }}>Заблокировать</Button></DialogActions>
      </Dialog>

      <Dialog open={!!del} onClose={() => setDel(null)} fullWidth maxWidth="sm">
        <DialogTitle>Удаление пользователя</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          <Alert severity="error">Действие необратимо. Питомцев у пользователя: {petsCount}. Файлы пользователя и удалённых питомцев (аватары, галерея, файлы занятий) удалит ночная очистка в 03:30 — примерно через сутки после удаления записи. До этого файлы остаются в хранилище.</Alert>
          <FormControlLabel control={<Checkbox checked={!!del?.withPets} onChange={(e) => setDel({ ...del!, withPets: e.target.checked })} />} label="Удалить питомцев вместе с пользователем (иначе они останутся без владельца)" />
          <TextField label="Причина (обязательно)" multiline minRows={2} value={del?.reason ?? ''} onChange={(e) => setDel({ ...del!, reason: e.target.value })} />
          <TextField label="Для подтверждения введите DELETE" value={del?.confirm ?? ''} onChange={(e) => setDel({ ...del!, confirm: e.target.value })} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setDel(null)}>Отмена</Button>
          <Button variant="contained" color="error" disabled={del?.confirm !== 'DELETE' || (del?.reason.trim().length ?? 0) < 5}
            onClick={async () => { if (await run(() => api(`/admin/users/${id}`, { method: 'DELETE', body: { confirm: 'DELETE', withPets: del!.withPets, reason: del!.reason } }), 'Пользователь удалён')) router.replace('/admin/users'); }}>Удалить</Button></DialogActions>
      </Dialog>

      <Confirm open={!!delContact} title="Удалить контакт?" text={delContact ? `${delContact.messenger ?? ''} ${delContact.nick ?? ''} ${delContact.phone ?? ''}`.trim() || 'Контакт без названия' : ''} danger confirmText="Удалить" onClose={() => setDelContact(null)}
        onConfirm={async () => { if (await run(() => api(`/admin/users/${id}/contacts/${delContact.id}`, { method: 'DELETE' }), 'Контакт удалён')) await loadFull(); }} />
      <Confirm open={unblock} title="Разблокировать пользователя?" onClose={() => setUnblock(false)} onConfirm={async () => { await run(() => api(`/admin/users/${id}/unblock`, { body: {} }), 'Пользователь разблокирован'); }} />
    </Stack>
  );
}
