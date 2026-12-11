'use client';
import { Card, CardContent, Chip, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { useQuery } from '@tanstack/react-query';
import { ErrorBox, Loading, PageHeader, StatCard, StatusChip } from '@/components/ui';
import { STAGE_RU, SIZE_RU, api, fmtDateTime } from '@/lib/api';

/** W-03 Дашборд: пользователи, DAU/MAU, питомцы, доставка уведомлений, очередь push, статус сервисов */
export default function AdminDashboard() {
  const q = useQuery({ queryKey: ['admin-dash'], queryFn: () => api('/admin/dashboard'), refetchInterval: 60_000 });
  if (q.isLoading) return <Loading rows={4} />;
  if (q.error) return <ErrorBox error={q.error} onRetry={q.refetch} />;
  const d = q.data;
  return (
    <>
      <PageHeader title="Дашборд" subtitle="Ключевые показатели проекта" />
      <Grid container spacing={2}>
        {[['Пользователи', d.users, `+${d.newUsers7} за 7 дней`], ['DAU', d.dau, 'активны за 24 ч'], ['MAU', d.mau, 'активны за 30 дней'], ['Питомцы', d.pets, 'активные профили'],
          ['Доставка push', d.notifications30.deliveryPct != null ? `${d.notifications30.deliveryPct}%` : '—', `${d.notifications30.delivered} из ${d.notifications30.total} за 30 дн`], ['Открытые обращения', d.openTickets, 'поддержка'], ['Ожидают удаления', d.pendingDeletion, 'аккаунты в grace-периоде'], ['Очередь push', d.pushQueue.waiting + d.pushQueue.active, `ошибок: ${d.pushQueue.failed}`]].map(([l, v, h]) => (
          <Grid key={l as string} size={{ xs: 6, md: 3 }}><StatCard label={l as string} value={v} hint={h} /></Grid>
        ))}
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent>
          <Typography variant="h6" gutterBottom>Питомцы по стадиям и размерам</Typography>
          <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mb: 1 }}>{Object.entries(d.petsByStage).map(([k, v]) => <Chip key={k} color="primary" label={`${STAGE_RU[k] ?? k}: ${v}`} />)}</Stack>
          <Stack direction="row" gap={1} flexWrap="wrap">{Object.entries(d.petsBySize).map(([k, v]) => <Chip key={k} label={`${SIZE_RU[k] ?? k}: ${v}`} />)}</Stack>
          <Typography variant="h6" sx={{ mt: 3 }} gutterBottom>Статус сервисов</Typography>
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Chip color="success" label="PostgreSQL: OK" /><Chip color="success" label="Redis: OK" />
            <Chip color={d.services.rustorePush === 'configured' ? 'success' : 'warning'} label={d.services.rustorePush === 'configured' ? 'RuStore Push: подключён' : 'RuStore Push: не настроен (только центр уведомлений)'} />
          </Stack>
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent>
          <Typography variant="h6" gutterBottom>Последние рассылки</Typography>
          <Table size="small"><TableHead><TableRow><TableCell>Название</TableCell><TableCell>Статус</TableCell><TableCell align="right">Отправлено / доставлено</TableCell></TableRow></TableHead>
            <TableBody>{d.recentCampaigns.map((c: any) => <TableRow key={c.id}><TableCell>{c.name}<Typography variant="caption" display="block" color="text.secondary">{fmtDateTime(c.createdAt)}</Typography></TableCell><TableCell><StatusChip status={c.status} /></TableCell><TableCell align="right">{c.sentCount} / {c.deliveredCount}</TableCell></TableRow>)}</TableBody>
          </Table>
        </CardContent></Card></Grid>
      </Grid>
    </>
  );
}
