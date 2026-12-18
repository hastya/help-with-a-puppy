'use client';
import { Alert, Button, Card, CardContent, Chip, List, ListItem, ListItemText, Stack, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Confirm, Loading } from '@/components/ui';
import { api, ApiError, fmtDate, fmtDateTime } from '@/lib/api';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4d): карточка «Доверенные устройства» в настройках (маршруты auth-trust.controller.ts):
 * GET /me/trusted-devices, DELETE /me/trusted-devices/:id, POST /me/trusted-devices/revoke-all. Текущий браузер опознаётся по hwp_install в localStorage;
 * при отзыве текущего устройства из браузера удаляется запись hwp_trust. Отзыв не завершает активные сессии (их завершают в карточке «Безопасность»).
 */
export function TrustedDevicesCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['trusted-devices'], queryFn: () => api<any[]>('/me/trusted-devices') });
  const [rm, setRm] = useState<any>(null);
  const [all, setAll] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <Alert severity="error">{(q.error as ApiError).message ?? 'Не удалось загрузить устройства'}</Alert>;

  const mine = typeof window !== 'undefined' ? localStorage.getItem('hwp_install') : null;
  const refresh = () => qc.invalidateQueries({ queryKey: ['trusted-devices'] });
  const fail = (e: unknown) => setErr((e as ApiError).message ?? 'Ошибка');

  return (
    <Card><CardContent>
      <Typography variant="h6" gutterBottom>Доверенные устройства</Typography>
      <Typography variant="body2" color="text.secondary" paragraph>С этих устройств можно войти без кода из письма в течение 30 дней после последнего входа. Доверие включается галочкой на шаге ввода кода.</Typography>
      {msg && <Alert severity="success" sx={{ mb: 1 }} onClose={() => setMsg(null)}>{msg}</Alert>}
      {err && <Alert severity="error" sx={{ mb: 1 }} onClose={() => setErr(null)}>{err}</Alert>}
      {!q.data?.length ? <Typography variant="body2" color="text.secondary">Доверенных устройств нет.</Typography> : (
        <List dense disablePadding>{q.data.map((d) => (
          <ListItem key={d.id} disableGutters secondaryAction={<Button size="small" color="error" onClick={() => setRm(d)}>Отозвать</Button>}>
            <ListItemText
              primary={<Stack direction="row" spacing={1} alignItems="center"><span>{(d.model ?? d.platform ?? 'Устройство').slice(0, 60)}</span>{mine && d.installId === mine && <Chip size="small" color="primary" label="Это устройство" />}</Stack>}
              secondary={`Доверено ${fmtDateTime(d.trustedAt)} · до ${fmtDate(d.expiresAt)}`}
            />
          </ListItem>
        ))}</List>
      )}
      {!!q.data?.length && <Button size="small" sx={{ mt: 1 }} onClick={() => setAll(true)}>Отозвать все</Button>}

      <Confirm open={!!rm} danger title="Отозвать доверие?" text="С этого устройства потребуется код из письма при следующем входе. Текущие сессии не завершаются." confirmText="Отозвать" onClose={() => setRm(null)}
        onConfirm={async () => { try { await api(`/me/trusted-devices/${rm.id}`, { method: 'DELETE' }); if (mine && rm.installId === mine) localStorage.removeItem('hwp_trust'); await refresh(); setMsg('Доверие отозвано'); } catch (e) { fail(e); } }} />
      <Confirm open={all} danger title="Отозвать доверие всех устройств?" text="При следующем входе с любого устройства потребуется код из письма." confirmText="Отозвать все" onClose={() => setAll(false)}
        onConfirm={async () => { try { await api('/me/trusted-devices/revoke-all', { body: {} }); localStorage.removeItem('hwp_trust'); await refresh(); setMsg('Доверие отозвано для всех устройств'); } catch (e) { fail(e); } }} />
    </CardContent></Card>
  );
}
