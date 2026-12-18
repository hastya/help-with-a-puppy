'use client';
import { Alert, Box, Button, Card, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormGroup, Stack, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Confirm, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { api, ApiError, fmtDateTime } from '@/lib/api';

const ROLE_RU: Record<string, string> = { superadmin: 'Суперадмин', manager: 'Менеджер', content: 'Контент', veterinarian: 'Ветеринар', support: 'Поддержка', analyst: 'Аналитик' };
const p2 = (n: number) => String(n).padStart(2, '0');
const localDate = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const endOfDay = (date: string) => new Date(`${date}T23:59:59`).toISOString();

/**
 * W-47/W-48 Команда и роли (только superadmin). Системные роли: superadmin, manager, content, veterinarian, support, analyst.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этап 3.3c-1), работает с GET/POST/PATCH /admin/team (admin-misc.controller.ts):
 *  - ДОБАВЛЕНО: в форме назначения показываются и роли, созданные в справочнике «Роли сотрудников» (roleInfo: название, описание, права);
 *    можно назначить несколько ролей, ниже показываются итоговые права (объединение по ролям, для ролей с заданными правами в справочнике);
 *  - ДОБАВЛЕНО: срок доступа (accessUntil, включительно по конец выбранного дня по времени браузера), правка ФИО, подтверждение сброса 2FA,
 *    ошибки сервера (например, «нельзя деактивировать самого себя») показываются на странице, ссылка на справочник ролей.
 *  - Изменения ролей применяются к правам сотрудника при его следующем входе.
 */
export default function Team() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['team'], queryFn: () => api<any>('/admin/team') });
  const [f, setF] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pageErr, setPageErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [totp, setTotp] = useState<any>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;

  const info: Record<string, any> = Object.fromEntries((q.data.roleInfo ?? []).map((r: any) => [r.code, r]));
  const roleLabel = (code: string) => info[code]?.nameRu ?? ROLE_RU[code] ?? code;
  const refresh = () => qc.invalidateQueries({ queryKey: ['team'] });
  const upd = async (id: string, body: any, ok?: string) => {
    setPageErr(null);
    try { await api(`/admin/team/${id}`, { method: 'PATCH', body }); await refresh(); if (ok) setMsg(ok); return true; } catch (e) { setPageErr((e as ApiError).message ?? 'Ошибка'); return false; }
  };
  const open = (v: any) => { setErr(null); setF(v); };
  const toggle = (code: string, on: boolean) => setF({ ...f, roles: on ? [...f.roles, code] : f.roles.filter((x: string) => x !== code) });
  const perms: string[] = Array.from(new Set<string>((f?.roles ?? []).flatMap((c: string) => info[c]?.permissions ?? [])));
  const expired = (a: any) => !!a.accessUntil && new Date(a.accessUntil) < new Date();

  const save = async () => {
    setErr(null);
    try {
      if (f.edit) {
        await api(`/admin/team/${f.id}`, { method: 'PATCH', body: { roles: f.roles, fullName: f.fullName, accessUntil: f.accessUntil ? endOfDay(f.accessUntil) : null } });
        setMsg('Изменения сохранены. Новые права применятся при следующем входе сотрудника');
      } else {
        await api('/admin/team', { body: { email: f.email, fullName: f.fullName, password: f.password, roles: f.roles, accessUntil: f.accessUntil ? endOfDay(f.accessUntil) : undefined } });
        setMsg('Сотрудник добавлен');
      }
      await refresh(); setF(null);
    } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); }
  };

  return (
    <>
      <PageHeader title="Команда и роли" subtitle={<>Сотруднику можно назначить несколько ролей, права объединяются. Роли с собственным набором прав — в <Link href="/admin/dictionaries/admin-roles">справочнике «Роли сотрудников»</Link></>}
        actions={<Button variant="contained" onClick={() => open({ email: '', fullName: '', password: '', roles: ['manager'], accessUntil: '' })}>Добавить сотрудника</Button>} />
      {msg && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg}</Alert>}
      {pageErr && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setPageErr(null)}>{pageErr}</Alert>}
      <Card sx={{ overflowX: 'auto' }}><Table><TableHead><TableRow><TableCell>Сотрудник</TableCell><TableCell>Роли</TableCell><TableCell>2FA</TableCell><TableCell>Доступ до</TableCell><TableCell>Последний вход</TableCell><TableCell>Активен</TableCell><TableCell /></TableRow></TableHead>
        <TableBody>{q.data.items.map((a: any) => (
          <TableRow key={a.id}><TableCell><b>{a.fullName}</b><Typography variant="caption" display="block">{a.email}</Typography></TableCell>
            <TableCell>{a.roles.map((r: string) => <Chip key={r} size="small" label={roleLabel(r)} variant={info[r]?.isSystem ? 'filled' : 'outlined'} color={info[r] ? 'default' : 'warning'} sx={{ mr: 0.5, mb: 0.5 }} />)}</TableCell>
            <TableCell>{a.totpEnabled ? <Chip size="small" color="success" label="Подключена" /> : <Chip size="small" label="Не подключена" />}</TableCell>
            <TableCell>{a.accessUntil ? <Chip size="small" color={expired(a) ? 'error' : 'default'} label={`${localDate(a.accessUntil).split('-').reverse().join('.')}${expired(a) ? ' (истёк)' : ''}`} /> : 'бессрочно'}</TableCell>
            <TableCell>{fmtDateTime(a.lastLoginAt)}</TableCell>
            <TableCell><Switch checked={a.isActive} onChange={(e) => upd(a.id, { isActive: e.target.checked })} /></TableCell>
            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}><Button size="small" onClick={() => open({ ...a, edit: true, accessUntil: localDate(a.accessUntil) })}>Роли и доступ</Button><Button size="small" onClick={() => setTotp(a)}>Сбросить 2FA</Button></TableCell></TableRow>
        ))}</TableBody></Table></Card>

      <Dialog open={!!f} onClose={() => setF(null)} fullWidth maxWidth="sm"><DialogTitle>{f?.edit ? `Роли и доступ: ${f.fullName}` : 'Новый сотрудник'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {err && <Alert severity="error">{err}</Alert>}
          <TextField label="ФИО" value={f?.fullName ?? ''} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
          {!f?.edit && <><TextField label="Email" value={f?.email ?? ''} onChange={(e) => setF({ ...f, email: e.target.value })} /><TextField label="Временный пароль (≥10 символов)" value={f?.password ?? ''} onChange={(e) => setF({ ...f, password: e.target.value })} helperText="Сотрудник подключит 2FA при первом входе и сменит пароль в профиле" /></>}
          <TextField type="date" label="Доступ действует до (включительно)" value={f?.accessUntil ?? ''} onChange={(e) => setF({ ...f, accessUntil: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} helperText="Пусто — бессрочно. После этой даты войти нельзя (уже выданные токены действуют до своего срока)" />
          <Typography variant="subtitle2">Роли (можно выбрать несколько)</Typography>
          <FormGroup>{q.data.roles.map((r: string) => (
            <FormControlLabel key={r} control={<Checkbox checked={f?.roles?.includes(r) ?? false} onChange={(e) => toggle(r, e.target.checked)} />}
              label={<Box><Typography>{roleLabel(r)}{!info[r]?.isSystem && <Chip size="small" label="своя роль" sx={{ ml: 1 }} />}</Typography>{info[r]?.description && <Typography variant="caption" color="text.secondary">{info[r].description}</Typography>}</Box>} />
          ))}</FormGroup>
          <Box>
            <Typography variant="subtitle2" gutterBottom>Итоговые права выбранных ролей</Typography>
            {perms.length ? <Stack direction="row" flexWrap="wrap" gap={0.5}>{perms.map((p) => <Chip key={p} size="small" variant="outlined" label={p} />)}</Stack> : <Typography variant="body2" color="text.secondary">У выбранных ролей нет заданных в справочнике прав: действуют правила системных ролей.</Typography>}
          </Box>
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setF(null)}>Отмена</Button><Button variant="contained" disabled={!f?.roles?.length || !f?.fullName?.trim()} onClick={save}>Сохранить</Button></DialogActions></Dialog>

      <Confirm open={!!totp} danger title={`Сбросить 2FA для ${totp?.fullName ?? ''}?`} text="При следующем входе сотрудник заново настроит приложение-аутентификатор. Действие записывается в аудит." confirmText="Сбросить" onClose={() => setTotp(null)} onConfirm={async () => { await upd(totp.id, { resetTotp: true }, '2FA сброшена'); }} />
    </>
  );
}
