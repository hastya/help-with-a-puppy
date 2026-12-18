'use client';
import { Alert, Button, Card, CardContent, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, List, ListItem, ListItemText, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AvatarUploader } from '@/components/AvatarUploader';
import { ContactsCard } from '@/components/ContactsCard';
import { useColorMode } from '@/components/Providers';
import { TrustedDevicesCard } from '@/components/TrustedDevicesCard';
import { Loading, PageHeader } from '@/components/ui';
import { api, fmtDateTime, tokens } from '@/lib/api';

/**
 * U-16…U-21 Настройки: профиль, уведомления и тихие часы, тема, согласия, сессии, recovery-коды, удаление аккаунта.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле:
 *  - [3.4a] ДОБАВЛЕНО: в карточке «Профиль» загрузка и удаление аватара (AvatarUploader, маршрут /me/avatar). После загрузки данные профиля
 *    намеренно не перезапрашиваются: форма ниже сбрасывается при каждом обновлении me.data, и несохранённые правки пропали бы.
 *  - [3.4a] ДОБАВЛЕНО: карточка «Контакты» (components/ContactsCard.tsx): основной телефон и блок контактов (маршруты me-contacts.controller.ts).
 *  - [3.4d] ДОБАВЛЕНО: карточка «Доверенные устройства» (components/TrustedDevicesCard.tsx; маршруты auth-trust.controller.ts).
 *  - Остальное без изменений.
 */
export default function Settings() {
  const qc = useQueryClient();
  const router = useRouter();
  const { mode, setMode } = useColorMode();
  const me = useQuery({ queryKey: ['me'], queryFn: () => api('/me') });
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<any[]>('/me/sessions') });
  const [p, setP] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [del, setDel] = useState(false);
  const [word, setWord] = useState('');
  useEffect(() => { if (me.data) setP({ displayName: me.data.displayName ?? '', lastName: me.data.lastName ?? '', firstName: me.data.firstName ?? '', middleName: me.data.middleName ?? '', timezone: me.data.timezone }); }, [me.data]);
  if (me.isLoading || !p) return <Loading />;
  const s = me.data.settings ?? {};
  const setS = async (patch: any) => { await api('/me/settings', { method: 'PATCH', body: patch }); qc.invalidateQueries({ queryKey: ['me'] }); };

  return (
    <>
      <PageHeader title="Настройки" />
      {msg && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg}</Alert>}
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent>
          <Typography variant="h6" gutterBottom>Профиль</Typography>
          <Stack sx={{ mb: 2 }}><AvatarUploader name={me.data.displayName || me.data.email || '?'} src={me.data.avatarUrl} uploadPath="/me/avatar" /></Stack>
          <Typography variant="body2" color="text.secondary" gutterBottom>Email: {me.data.email}</Typography>
          <Stack spacing={1.5}>
            <TextField label="Отображаемое имя" value={p.displayName} onChange={(e) => setP({ ...p, displayName: e.target.value })} />
            <TextField label="Фамилия" value={p.lastName} onChange={(e) => setP({ ...p, lastName: e.target.value })} />
            <TextField label="Имя" value={p.firstName} onChange={(e) => setP({ ...p, firstName: e.target.value })} />
            <TextField label="Отчество" value={p.middleName} onChange={(e) => setP({ ...p, middleName: e.target.value })} />
            <TextField select label="Часовой пояс" value={p.timezone} onChange={(e) => setP({ ...p, timezone: e.target.value })}>{['Asia/Yekaterinburg', 'Europe/Moscow', 'Asia/Omsk', 'Asia/Novosibirsk'].map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}</TextField>
            <Button variant="contained" onClick={async () => { await api('/me', { method: 'PATCH', body: p }); qc.invalidateQueries({ queryKey: ['me'] }); setMsg('Профиль сохранён'); }}>Сохранить</Button>
          </Stack>
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent>
          <Typography variant="h6" gutterBottom>Уведомления и внешний вид</Typography>
          <FormControlLabel control={<Switch checked={!!s.pushEnabled} onChange={(e) => setS({ pushEnabled: e.target.checked })} />} label="Push-уведомления" />
          <FormControlLabel control={<Switch checked={!!s.quietHoursEnabled} onChange={(e) => setS({ quietHoursEnabled: e.target.checked })} />} label="Тихие часы" />
          <Stack direction="row" spacing={1} sx={{ my: 1 }}>
            <TextField type="time" label="С" defaultValue={s.quietHoursStart} onBlur={(e) => setS({ quietHoursStart: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField type="time" label="До" defaultValue={s.quietHoursEnd} onBlur={(e) => setS({ quietHoursEnd: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
          </Stack>
          <TextField select label="Тема" value={mode} onChange={(e) => setMode(e.target.value as any)} sx={{ mt: 1 }}><MenuItem value="system">Системная</MenuItem><MenuItem value="light">Светлая</MenuItem><MenuItem value="dark">Тёмная</MenuItem></TextField>
          <Typography variant="h6" sx={{ mt: 3 }} gutterBottom>Согласия</Typography>
          <FormControlLabel control={<Switch checked={!!s.marketingPushOptIn} onChange={(e) => setS({ marketingPushOptIn: e.target.checked })} />} label="Новости и советы (push)" />
          <FormControlLabel control={<Switch checked={!!s.analyticsOptIn} onChange={(e) => setS({ analyticsOptIn: e.target.checked })} />} label="Анонимная статистика" />
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 6 }}><ContactsCard /></Grid>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent>
          <Typography variant="h6" gutterBottom>Безопасность</Typography>
          <List dense>{(sessions.data ?? []).map((x) => <ListItem key={x.id} secondaryAction={!x.current && <Button size="small" onClick={async () => { await api(`/me/sessions/${x.id}`, { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['sessions'] }); }}>Завершить</Button>}><ListItemText primary={`${x.current ? 'Текущая · ' : ''}${(x.userAgent ?? 'Устройство').slice(0, 60)}`} secondary={`${fmtDateTime(x.issuedAt)} · ${x.ip ?? ''}`} /></ListItem>)}</List>
          <Button variant="outlined" onClick={async () => setCodes((await api('/auth/recovery/regenerate', { body: {} })).codes)}>Новые коды восстановления</Button>
          {codes && <Alert severity="warning" sx={{ mt: 2, fontFamily: 'monospace' }}>Сохраните (старые больше не действуют):<br />{codes.join('  ')}</Alert>}
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 6 }}><TrustedDevicesCard /></Grid>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent>
          <Typography variant="h6" gutterBottom>Данные и конфиденциальность</Typography>
          <Typography variant="body2" color="text.secondary" paragraph>Хранилище: {(me.data.storageUsedBytes / 1048576).toFixed(1)} МБ из {(me.data.storageQuotaBytes / 1073741824).toFixed(0)} ГБ.</Typography>
          <Button color="error" variant="outlined" onClick={() => setDel(true)}>Удалить аккаунт</Button>
        </CardContent></Card></Grid>
      </Grid>
      <Dialog open={del} onClose={() => setDel(false)}>
        <DialogTitle>Удаление аккаунта</DialogTitle>
        <DialogContent><Typography paragraph>Аккаунт и все данные будут удалены через 30 дней. Если войдёте раньше — удаление отменится.</Typography><TextField label="Введите УДАЛИТЬ" value={word} onChange={(e) => setWord(e.target.value)} /></DialogContent>
        <DialogActions><Button onClick={() => setDel(false)}>Отмена</Button><Button color="error" variant="contained" disabled={word !== 'УДАЛИТЬ'} onClick={async () => { await api('/me/delete', { body: { confirm: word } }); tokens.set('user', null); router.replace('/'); }}>Удалить</Button></DialogActions>
      </Dialog>
    </>
  );
}
