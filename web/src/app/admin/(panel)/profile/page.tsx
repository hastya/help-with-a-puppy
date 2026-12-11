'use client';
import { Alert, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Loading, PageHeader } from '@/components/ui';
import { api, fmtDateTime } from '@/lib/api';

/** W-57 Профиль сотрудника: роли, статус 2FA, смена пароля */
export default function Profile() {
  const me = useQuery({ queryKey: ['admin-me'], queryFn: () => api('/admin/auth/me') });
  const [cur, setCur] = useState(''); const [next, setNext] = useState(''); const [msg, setMsg] = useState<any>(null);
  if (me.isLoading) return <Loading />;
  return (
    <>
      <PageHeader title="Мой профиль" />
      <Card sx={{ maxWidth: 560 }}><CardContent>
        <Typography><b>{me.data.fullName}</b> · {me.data.email}</Typography>
        <Typography color="text.secondary">Роли: {me.data.roles.join(', ')} · 2FA: {me.data.totpEnabled ? 'подключена' : 'не подключена'} · последний вход {fmtDateTime(me.data.lastLoginAt)}</Typography>
        <Typography variant="h6" sx={{ mt: 3 }}>Смена пароля</Typography>
        {msg && <Alert severity={msg.ok ? 'success' : 'error'} sx={{ my: 1 }}>{msg.text}</Alert>}
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField type="password" label="Текущий пароль" value={cur} onChange={(e) => setCur(e.target.value)} />
          <TextField type="password" label="Новый пароль (≥10 символов)" value={next} onChange={(e) => setNext(e.target.value)} />
          <Button variant="contained" disabled={!cur || next.length < 10} onClick={async () => { try { await api('/admin/auth/password', { body: { current: cur, next } }); setMsg({ ok: true, text: 'Пароль изменён' }); setCur(''); setNext(''); } catch (e: any) { setMsg({ ok: false, text: e.message }); } }}>Сменить пароль</Button>
        </Stack>
      </CardContent></Card>
    </>
  );
}
