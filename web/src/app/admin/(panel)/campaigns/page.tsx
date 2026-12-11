'use client';
import { Alert, Box, Button, Card, CardContent, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ErrorBox, Loading, PageHeader, StatusChip } from '@/components/ui';
import { api, fmtDateTime } from '@/lib/api';

/**
 * W-32/W-33 Push-рассылки: сегмент с live-охватом, тестовая отправка, отправка сейчас или по расписанию,
 * статистика отправлено / доставлено / открыто. Маркетинговые — только пользователям с согласием.
 */
const empty = { name: '', title: '', body: '', deeplink: '', segment: { marketing: true, regionCode: '', lifeStage: '', sizeClass: '', appFlavor: '', hasPets: false } };

export default function Campaigns() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['campaigns'], queryFn: () => api<any[]>('/admin/campaigns'), refetchInterval: 15_000 });
  const [f, setF] = useState<any>(null);
  const [aud, setAud] = useState<any>(null);
  const [send, setSend] = useState<any>(null);
  const [test, setTest] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const clean = (s: any) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== '' && v !== false));

  useEffect(() => {
    if (!f) return;
    const t = setTimeout(() => api('/admin/campaigns/audience', { body: { segment: clean(f.segment) } }).then(setAud).catch(() => setAud(null)), 300);
    return () => clearTimeout(t);
  }, [f]);

  const save = async () => {
    setErr(null);
    try {
      const body = { name: f.name, title: f.title, body: f.body, deeplink: f.deeplink || undefined, segment: clean(f.segment) };
      if (f.id) await api(`/admin/campaigns/${f.id}`, { method: 'PATCH', body }); else await api('/admin/campaigns', { body });
      setF(null); qc.invalidateQueries({ queryKey: ['campaigns'] });
    } catch (e: any) { setErr(e.message); }
  };
  const doSend = async (confirmLarge = false) => {
    setErr(null);
    try { await api(`/admin/campaigns/${send.c.id}/send`, { body: { mode: send.mode, scheduledAt: send.mode === 'schedule' ? new Date(send.at).toISOString() : undefined, confirmLarge } }); setSend(null); setMsg('Рассылка запущена'); qc.invalidateQueries({ queryKey: ['campaigns'] }); }
    catch (e: any) { if (e.code === 'campaign.confirm_large' && confirm(e.message)) return doSend(true); setErr(e.message); }
  };

  return (
    <>
      <PageHeader title="Push-рассылки" subtitle="Маркетинг и дайджесты — только push (email-рассылки запрещены ТЗ)" actions={<Button variant="contained" onClick={() => setF(JSON.parse(JSON.stringify(empty)))}>Новая рассылка</Button>} />
      {msg && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg}</Alert>}
      {err && !f && !send && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>{err}</Alert>}
      {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} /> : (
        <Card sx={{ overflowX: 'auto' }}><Table><TableHead><TableRow><TableCell>Рассылка</TableCell><TableCell>Статус</TableCell><TableCell>Охват</TableCell><TableCell>Отправлено</TableCell><TableCell>Доставлено</TableCell><TableCell>Открыто</TableCell><TableCell>Когда</TableCell><TableCell /></TableRow></TableHead>
          <TableBody>{list.data!.map((c) => (
            <TableRow key={c.id}>
              <TableCell><b>{c.name}</b><Typography variant="caption" display="block" color="text.secondary">{c.title}</Typography></TableCell><TableCell><StatusChip status={c.status} /></TableCell>
              <TableCell>{c.audienceSize}</TableCell><TableCell>{c.sentCount}</TableCell><TableCell>{c.deliveredCount}{c.sentCount ? ` (${Math.round((c.deliveredCount / c.sentCount) * 100)}%)` : ''}</TableCell><TableCell>{c.openedCount}</TableCell>
              <TableCell>{fmtDateTime(c.finishedAt ?? c.scheduledAt ?? c.createdAt)}</TableCell>
              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{['draft', 'scheduled'].includes(c.status) && <>
                <Button size="small" onClick={() => setF({ ...c, deeplink: c.deeplink ?? '', segment: { ...empty.segment, ...c.segment } })}>Изменить</Button>
                <Button size="small" onClick={() => setTest({ c, email: '' })}>Тест</Button>
                <Button size="small" variant="contained" onClick={() => setSend({ c, mode: 'now', at: '' })}>Отправить</Button>
                {c.status === 'scheduled' && <Button size="small" color="error" onClick={async () => { await api(`/admin/campaigns/${c.id}/cancel`, { body: {} }); qc.invalidateQueries({ queryKey: ['campaigns'] }); }}>Отменить</Button>}
              </>}</TableCell>
            </TableRow>
          ))}</TableBody></Table></Card>
      )}

      <Dialog open={!!f} onClose={() => setF(null)} fullWidth maxWidth="md">
        <DialogTitle>{f?.id ? 'Редактирование рассылки' : 'Новая рассылка'}</DialogTitle>
        <DialogContent>
          {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
          {f && <Grid container spacing={3} sx={{ pt: 1 }}>
            <Grid size={{ xs: 12, md: 7 }}><Stack spacing={2}>
              <TextField label="Внутреннее название *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
              <TextField label={`Заголовок push * (${f.title.length}/65)`} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value.slice(0, 65) })} />
              <TextField label={`Текст * (${f.body.length}/240)`} multiline minRows={3} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value.slice(0, 240) })} helperText="Без персональных данных: email, телефонов, кличек и диагнозов" />
              <TextField select label="Открывать раздел (deeplink)" value={f.deeplink} onChange={(e) => setF({ ...f, deeplink: e.target.value })}>
                {[['', 'Главный экран'], ['hwp://health/vaccinations', 'Прививки'], ['hwp://health/treatments', 'Обработки от паразитов'], ['hwp://nutrition', 'Питание'], ['hwp://training', 'Дрессировка'], ['hwp://sos', 'SOS'], ['hwp://settings', 'Настройки']].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
              </TextField>
              <Box sx={{ p: 2, borderRadius: 3, bgcolor: 'action.hover' }}><Typography variant="caption" color="text.secondary">Предпросмотр</Typography><Typography fontWeight={700}>🐶 {f.title || 'Заголовок'}</Typography><Typography variant="body2">{f.body || 'Текст уведомления'}</Typography></Box>
            </Stack></Grid>
            <Grid size={{ xs: 12, md: 5 }}><Stack spacing={2}>
              <Typography variant="subtitle1" fontWeight={600}>Сегмент получателей</Typography>
              <TextField select label="Регион" value={f.segment.regionCode} onChange={(e) => setF({ ...f, segment: { ...f.segment, regionCode: e.target.value } })}><MenuItem value="">Все</MenuItem><MenuItem value="tyumen">Тюменская обл.</MenuItem><MenuItem value="sverdlovsk">Свердловская обл.</MenuItem><MenuItem value="other">Другие</MenuItem></TextField>
              <TextField select label="Стадия питомца" value={f.segment.lifeStage} onChange={(e) => setF({ ...f, segment: { ...f.segment, lifeStage: e.target.value } })}><MenuItem value="">Все</MenuItem><MenuItem value="puppy">Щенки</MenuItem><MenuItem value="adult">Взрослые</MenuItem><MenuItem value="senior">Пожилые</MenuItem></TextField>
              <TextField select label="Размер" value={f.segment.sizeClass} onChange={(e) => setF({ ...f, segment: { ...f.segment, sizeClass: e.target.value } })}><MenuItem value="">Все</MenuItem><MenuItem value="small">Мелкие</MenuItem><MenuItem value="medium">Средние</MenuItem><MenuItem value="large">Крупные</MenuItem><MenuItem value="giant">Гигантские</MenuItem></TextField>
              <TextField select label="Сборка приложения" value={f.segment.appFlavor} onChange={(e) => setF({ ...f, segment: { ...f.segment, appFlavor: e.target.value } })}><MenuItem value="">Все</MenuItem><MenuItem value="rustore">RuStore</MenuItem><MenuItem value="play">Google Play</MenuItem><MenuItem value="web">Только веб</MenuItem></TextField>
              <FormControlLabel control={<Checkbox checked={!!f.segment.marketing} onChange={(e) => setF({ ...f, segment: { ...f.segment, marketing: e.target.checked } })} />} label="Маркетинговая (только с согласием на новости)" />
              <Alert severity={aud?.total ? 'info' : 'warning'}>Охват: <b>{aud?.total ?? '…'}</b> пользователей<br />с push-токеном: {aud?.withPushToken ?? '…'}, только в центре уведомлений: {aud?.inboxOnly ?? '…'}</Alert>
            </Stack></Grid>
          </Grid>}
        </DialogContent>
        <DialogActions><Button onClick={() => setF(null)}>Отмена</Button><Button variant="contained" onClick={save}>Сохранить черновик</Button></DialogActions>
      </Dialog>

      <Dialog open={!!send} onClose={() => setSend(null)} fullWidth maxWidth="xs"><DialogTitle>Отправка «{send?.c.name}»</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {err && <Alert severity="error">{err}</Alert>}
          <TextField select label="Когда" value={send?.mode ?? 'now'} onChange={(e) => setSend({ ...send, mode: e.target.value })}><MenuItem value="now">Сейчас</MenuItem><MenuItem value="schedule">По расписанию</MenuItem></TextField>
          {send?.mode === 'schedule' && <TextField type="datetime-local" label="Дата и время" value={send.at} onChange={(e) => setSend({ ...send, at: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />}
          <Typography variant="body2" color="text.secondary">Некритичные уведомления не приходят в тихие часы пользователя.</Typography>
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setSend(null)}>Отмена</Button><Button variant="contained" onClick={() => doSend()}>Подтвердить</Button></DialogActions></Dialog>
      <Dialog open={!!test} onClose={() => setTest(null)} fullWidth maxWidth="xs"><DialogTitle>Тестовая отправка</DialogTitle>
        <DialogContent><TextField sx={{ mt: 1 }} label="Email тестового пользователя" value={test?.email ?? ''} onChange={(e) => setTest({ ...test, email: e.target.value })} /></DialogContent>
        <DialogActions><Button onClick={() => setTest(null)}>Отмена</Button><Button variant="contained" onClick={async () => { try { await api(`/admin/campaigns/${test.c.id}/test`, { body: { email: test.email } }); setTest(null); setMsg('Тестовое сообщение отправлено'); } catch (e: any) { alert(e.message); } }}>Отправить</Button></DialogActions></Dialog>
    </>
  );
}
