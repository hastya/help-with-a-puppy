'use client';
import { Alert, Button, Card, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormGroup, Stack, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Loading, PageHeader } from '@/components/ui';
import { api, fmtDateTime } from '@/lib/api';

/** W-47/W-48 Команда и роли (только superadmin). Роли: superadmin, manager, content, veterinarian, support, analyst. */
const ROLE_RU: Record<string, string> = { superadmin: 'Суперадмин', manager: 'Менеджер', content: 'Контент', veterinarian: 'Ветеринар', support: 'Поддержка', analyst: 'Аналитик' };
export default function Team() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['team'], queryFn: () => api('/admin/team') });
  const [f, setF] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  if (q.isLoading) return <Loading />;
  const upd = async (id: string, body: any) => { await api(`/admin/team/${id}`, { method: 'PATCH', body }); qc.invalidateQueries({ queryKey: ['team'] }); };
  return (
    <>
      <PageHeader title="Команда и роли" actions={<Button variant="contained" onClick={() => setF({ email: '', fullName: '', password: '', roles: ['manager'] })}>Добавить сотрудника</Button>} />
      <Card sx={{ overflowX: 'auto' }}><Table><TableHead><TableRow><TableCell>Сотрудник</TableCell><TableCell>Роли</TableCell><TableCell>2FA</TableCell><TableCell>Последний вход</TableCell><TableCell>Активен</TableCell><TableCell /></TableRow></TableHead>
        <TableBody>{q.data.items.map((a: any) => (
          <TableRow key={a.id}><TableCell><b>{a.fullName}</b><Typography variant="caption" display="block">{a.email}</Typography></TableCell>
            <TableCell>{a.roles.map((r: string) => <Chip key={r} size="small" label={ROLE_RU[r] ?? r} sx={{ mr: 0.5 }} />)}</TableCell>
            <TableCell>{a.totpEnabled ? <Chip size="small" color="success" label="Подключена" /> : <Chip size="small" label="Не подключена" />}</TableCell>
            <TableCell>{fmtDateTime(a.lastLoginAt)}</TableCell>
            <TableCell><Switch checked={a.isActive} onChange={(e) => upd(a.id, { isActive: e.target.checked })} /></TableCell>
            <TableCell align="right"><Button size="small" onClick={() => setF({ ...a, edit: true })}>Роли</Button><Button size="small" onClick={() => upd(a.id, { resetTotp: true })}>Сбросить 2FA</Button></TableCell></TableRow>
        ))}</TableBody></Table></Card>
      <Dialog open={!!f} onClose={() => setF(null)} fullWidth maxWidth="sm"><DialogTitle>{f?.edit ? `Роли: ${f.fullName}` : 'Новый сотрудник'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {err && <Alert severity="error">{err}</Alert>}
          {!f?.edit && <><TextField label="ФИО" value={f?.fullName ?? ''} onChange={(e) => setF({ ...f, fullName: e.target.value })} /><TextField label="Email" value={f?.email ?? ''} onChange={(e) => setF({ ...f, email: e.target.value })} /><TextField label="Временный пароль (≥10 символов)" value={f?.password ?? ''} onChange={(e) => setF({ ...f, password: e.target.value })} helperText="Сотрудник подключит 2FA при первом входе и сменит пароль в профиле" /></>}
          <FormGroup>{q.data.roles.map((r: string) => <FormControlLabel key={r} control={<Checkbox checked={f?.roles?.includes(r) ?? false} onChange={(e) => setF({ ...f, roles: e.target.checked ? [...f.roles, r] : f.roles.filter((x: string) => x !== r) })} />} label={ROLE_RU[r] ?? r} />)}</FormGroup>
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setF(null)}>Отмена</Button><Button variant="contained" onClick={async () => { setErr(null); try { if (f.edit) await upd(f.id, { roles: f.roles }); else { await api('/admin/team', { body: f }); qc.invalidateQueries({ queryKey: ['team'] }); } setF(null); } catch (e: any) { setErr(e.message); } }}>Сохранить</Button></DialogActions></Dialog>
    </>
  );
}
