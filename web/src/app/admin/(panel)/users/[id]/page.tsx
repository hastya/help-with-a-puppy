'use client';
import { Alert, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItem, ListItemButton, ListItemText, MenuItem, Stack, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { UserAdminPanel } from '@/components/admin/UserAdminPanel';
import { Confirm, ErrorBox, Loading, PageHeader, StatusChip } from '@/components/ui';
import { STAGE_RU, ageRu, api, fmtDate, fmtDateTime } from '@/lib/api';

/**
 * W-05/W-06 Карточка пользователя: профиль (редактирование), питомцы, устройства и push-токены,
 * согласия, сессии, уведомления, обращения, аудит. ПДн раскрываются только с указанием причины.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этап 3.2a):
 *  - ДОБАВЛЕНО: вкладка «Управление» (components/admin/UserAdminPanel.tsx): фото профиля, контакты и ПДн, смена телефона и email, блокировка, удаление.
 *  - ИЗМЕНЕНО: выбор статуса в форме профиля только для чтения — блокировка и разблокировка выполняются на вкладке «Управление» (с обязательной причиной).
 *  - Остальное без изменений.
 */
export default function UserCard() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-user', id], queryFn: () => api(`/admin/users/${id}`) });
  const [tab, setTab] = useState('profile');
  const [f, setF] = useState<any>(null);
  const [pii, setPii] = useState<any>(null);
  const [unmaskOpen, setUnmaskOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [push, setPush] = useState<any>(null);
  const [revoke, setRevoke] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (q.data) setF({ displayName: q.data.displayName ?? '', birthYear: q.data.birthYear ?? '', regionCode: q.data.regionCode ?? '', experienceLevel: q.data.experienceLevel ?? '', goals: q.data.goals, status: q.data.status, adminNote: q.data.adminNote ?? '', timezone: q.data.timezone }); }, [q.data]);
  if (q.isLoading || !f) return <Loading rows={5} />;
  if (q.error) return <ErrorBox error={q.error} />;
  const u = q.data;
  const save = async () => {
    setErr(null);
    try {
      const body: any = { ...f, birthYear: f.birthYear ? Number(f.birthYear) : null };
      if (pii) Object.assign(body, { firstName: pii.firstName, lastName: pii.lastName, middleName: pii.middleName });
      await api(`/admin/users/${id}`, { method: 'PATCH', body }); qc.invalidateQueries({ queryKey: ['admin-user', id] }); setMsg('Изменения сохранены и записаны в журнал аудита');
    } catch (e: any) { setErr(e.message); }
  };

  return (
    <>
      <PageHeader title={u.displayName ?? 'Пользователь'} subtitle={<>{u.emailMasked} · регистрация {fmtDate(u.createdAt)} · <StatusChip status={u.status} /></>}
        actions={<><Button variant="outlined" onClick={() => setPush({ title: '', body: '' })}>Отправить push</Button><Button variant="outlined" onClick={() => setRevoke(true)}>Завершить все сессии</Button></>} />
      {msg && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg}</Alert>}
      {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" sx={{ mb: 3, borderBottom: 1, borderColor: 'divider' }}>
        {[['profile', 'Профиль'], ['manage', 'Управление'], ['pets', `Питомцы (${u.pets.length})`], ['devices', 'Устройства'], ['consents', 'Согласия'], ['notifications', 'Уведомления'], ['support', 'Обращения'], ['audit', 'Аудит']].map(([k, l]) => <Tab key={k} value={k} label={l} />)}
      </Tabs>
      {tab === 'profile' && (
        <Grid container spacing={3}>
          <Grid size={{ xs: 12, md: 7 }}><Card><CardContent><Stack spacing={2}>
            <Typography variant="h6">Данные профиля</Typography>
            <TextField label="Отображаемое имя" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} />
            <Stack direction="row" spacing={2}><TextField label="Год рождения" value={f.birthYear} onChange={(e) => setF({ ...f, birthYear: e.target.value })} />
              <TextField select label="Регион" value={f.regionCode} onChange={(e) => setF({ ...f, regionCode: e.target.value })}><MenuItem value="tyumen">Тюменская обл.</MenuItem><MenuItem value="sverdlovsk">Свердловская обл.</MenuItem><MenuItem value="other">Другой</MenuItem></TextField></Stack>
            <Stack direction="row" spacing={2}>
              <TextField select label="Опыт владельца" value={f.experienceLevel} onChange={(e) => setF({ ...f, experienceLevel: e.target.value })} helperText="Влияет на план дрессировки"><MenuItem value="none">Нет опыта</MenuItem><MenuItem value="basic">Базовый</MenuItem><MenuItem value="experienced">Опытный</MenuItem><MenuItem value="pro">Профессионал</MenuItem></TextField>
              <TextField select disabled label="Статус" value={f.status} helperText="Меняется на вкладке «Управление»"><MenuItem value="active">Активен</MenuItem><MenuItem value="blocked">Заблокирован</MenuItem><MenuItem value="pending_deletion">Удаляется</MenuItem></TextField>
            </Stack>
            <TextField select SelectProps={{ multiple: true }} label="Цели обучения" value={f.goals} onChange={(e) => setF({ ...f, goals: e.target.value })}>{[['basic', 'Базовые'], ['obedience', 'Послушание'], ['socialization', 'Социализация'], ['household', 'Бытовые'], ['tricks', 'Трюки'], ['correction', 'Коррекция']].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
            <TextField label="Внутренняя заметка (не видна пользователю)" multiline minRows={2} value={f.adminNote} onChange={(e) => setF({ ...f, adminNote: e.target.value })} />
            {pii && <Stack direction="row" spacing={1}>{['lastName', 'firstName', 'middleName'].map((k) => <TextField key={k} label={({ lastName: 'Фамилия', firstName: 'Имя', middleName: 'Отчество' } as any)[k]} value={pii[k] ?? ''} onChange={(e) => setPii({ ...pii, [k]: e.target.value })} />)}</Stack>}
            <Button variant="contained" onClick={save}>Сохранить изменения</Button>
          </Stack></CardContent></Card></Grid>
          <Grid size={{ xs: 12, md: 5 }}><Card><CardContent>
            <Typography variant="h6" gutterBottom>Персональные данные</Typography>
            {pii ? <><Typography>Email: <b>{pii.email}</b></Typography><Typography>ФИО: <b>{[pii.lastName, pii.firstName, pii.middleName].filter(Boolean).join(' ') || '—'}</b></Typography><Alert severity="warning" sx={{ mt: 1 }}>Раскрытие записано в журнал аудита.</Alert></>
              : <><Typography color="text.secondary" paragraph>ФИО и email скрыты. Для просмотра или исправления укажите причину.</Typography><Button variant="outlined" onClick={() => setUnmaskOpen(true)}>Показать ПДн</Button></>}
            <Typography variant="h6" sx={{ mt: 3 }} gutterBottom>Активные сессии</Typography>
            {u.sessions.map((s: any) => <Typography key={s.id} variant="body2">{fmtDateTime(s.issuedAt)} · {s.ip} · {(s.userAgent ?? '').slice(0, 40)}</Typography>)}
            <Typography variant="body2" sx={{ mt: 2 }} color="text.secondary">Хранилище: {(u.storageUsedBytes / 1048576).toFixed(1)} МБ · Последняя активность: {fmtDateTime(u.lastActiveAt)}</Typography>
          </CardContent></Card></Grid>
        </Grid>
      )}
      {tab === 'manage' && <UserAdminPanel id={id} displayName={u.displayName} status={u.status} blockedReason={u.blockedReason} avatarUrl={u.avatarUrl} petsCount={u.pets.length} onChanged={() => qc.invalidateQueries({ queryKey: ['admin-user', id] })} />}
      {tab === 'pets' && <Card><List>{u.pets.map((p: any) => <ListItemButton key={p.id} component={Link} href={`/admin/pets/${p.id}`}><ListItemText primary={`${p.name} · ${p.breed}`} secondary={`${STAGE_RU[p.lifeStage]} · ${ageRu(p.ageMonths)}${p.archivedAt ? ' · в архиве' : ''}`} /></ListItemButton>)}</List></Card>}
      {tab === 'devices' && <Card sx={{ overflowX: 'auto' }}><Table size="small"><TableHead><TableRow><TableCell>Устройство</TableCell><TableCell>Сборка</TableCell><TableCell>Версия</TableCell><TableCell>Push-токены</TableCell><TableCell>Активность</TableCell></TableRow></TableHead>
        <TableBody>{u.devices.map((d: any) => <TableRow key={d.id}><TableCell>{d.model ?? d.platform} {d.osVersion}</TableCell><TableCell>{d.appFlavor}</TableCell><TableCell>{d.appVersion}</TableCell><TableCell>{d.pushTokens.map((t: any) => <Chip key={t.createdAt} size="small" color={t.isValid ? 'success' : 'default'} label={t.provider} sx={{ mr: 0.5 }} />)}</TableCell><TableCell>{fmtDateTime(d.lastSeenAt)}</TableCell></TableRow>)}</TableBody></Table></Card>}
      {tab === 'consents' && <Card sx={{ overflowX: 'auto' }}><Table size="small"><TableHead><TableRow><TableCell>Документ</TableCell><TableCell>Версия</TableCell><TableCell>Действие</TableCell><TableCell>Источник</TableCell><TableCell>IP</TableCell><TableCell>Дата</TableCell></TableRow></TableHead>
        <TableBody>{u.consents.map((c: any) => <TableRow key={c.id}><TableCell>{c.docType}</TableCell><TableCell>{c.docVersion}</TableCell><TableCell>{c.action === 'granted' ? 'Дано' : 'Отозвано'}</TableCell><TableCell>{c.source}</TableCell><TableCell>{c.ip}</TableCell><TableCell>{fmtDateTime(c.occurredAt)}</TableCell></TableRow>)}</TableBody></Table></Card>}
      {tab === 'notifications' && <Card><List>{u.notifications.map((n: any) => <ListItem key={n.id}><ListItemText primary={n.title} secondary={`${n.body} · ${fmtDateTime(n.createdAt)} · ${n.deliveredAt ? 'доставлено' : 'не подтверждено'}${n.readAt ? ', прочитано' : ''}`} /><StatusChip status={n.pushStatus} /></ListItem>)}</List></Card>}
      {tab === 'support' && <Card><List>{u.tickets.map((t: any) => <ListItem key={t.id}><ListItemText primary={t.subject} secondary={t.message} /><StatusChip status={t.status} /></ListItem>)}</List></Card>}
      {tab === 'audit' && <Card><List>{u.audit.map((a: any) => <ListItem key={a.id}><ListItemText primary={a.action} secondary={`${fmtDateTime(a.createdAt)} · ${a.actorType} ${a.actorEmail ?? ''}${a.reason ? ` · причина: ${a.reason}` : ''}`} /></ListItem>)}</List></Card>}

      <Dialog open={unmaskOpen} onClose={() => setUnmaskOpen(false)} fullWidth maxWidth="xs"><DialogTitle>Раскрытие персональных данных</DialogTitle>
        <DialogContent><TextField label="Причина (обязательно)" multiline minRows={2} value={reason} onChange={(e) => setReason(e.target.value)} sx={{ mt: 1 }} /></DialogContent>
        <DialogActions><Button onClick={() => setUnmaskOpen(false)}>Отмена</Button><Button variant="contained" disabled={reason.trim().length < 5} onClick={async () => { try { setPii(await api(`/admin/users/${id}/unmask`, { body: { reason } })); setUnmaskOpen(false); } catch (e: any) { setErr(e.message); } }}>Показать</Button></DialogActions></Dialog>
      <Dialog open={!!push} onClose={() => setPush(null)} fullWidth maxWidth="sm"><DialogTitle>Персональное push-сообщение</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}><TextField label="Заголовок" value={push?.title ?? ''} onChange={(e) => setPush({ ...push, title: e.target.value })} /><TextField label="Текст" multiline minRows={3} value={push?.body ?? ''} onChange={(e) => setPush({ ...push, body: e.target.value })} /></Stack></DialogContent>
        <DialogActions><Button onClick={() => setPush(null)}>Отмена</Button><Button variant="contained" disabled={!push?.title || !push?.body} onClick={async () => { await api(`/admin/users/${id}/push`, { body: push }); setPush(null); setMsg('Сообщение отправлено'); qc.invalidateQueries({ queryKey: ['admin-user', id] }); }}>Отправить</Button></DialogActions></Dialog>
      <Confirm open={revoke} title="Завершить все сессии пользователя?" text="Пользователю потребуется войти заново на всех устройствах." onClose={() => setRevoke(false)} onConfirm={async () => { await api(`/admin/users/${id}/sessions/revoke-all`, { body: {} }); qc.invalidateQueries({ queryKey: ['admin-user', id] }); setMsg('Сессии завершены'); }} />
    </>
  );
}
