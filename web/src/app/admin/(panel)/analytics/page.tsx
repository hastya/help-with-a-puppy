'use client';
import { Alert, Card, CardContent, MenuItem, TextField, Typography, useTheme } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ErrorBox, Loading, PageHeader } from '@/components/ui';
import { STAGE_RU, api } from '@/lib/api';

/**
 * W-35…W-37 Статистика и аналитика. Группы меньше 5 скрываются (ТЗ §5.3, k-анонимность).
 * TODO prod: продуктовая аналитика AppMetrica (воронки, удержание, crash-free по flavor) + ClickHouse.
 */
export default function Analytics() {
  const t = useTheme();
  const [days, setDays] = useState('30');
  const q = useQuery({ queryKey: ['analytics', days], queryFn: () => api(`/admin/analytics?days=${days}`) });
  if (q.isLoading) return <Loading rows={4} />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  const merge = (...series: [string, any[], string][]) => {
    const m: Record<string, any> = {};
    series.forEach(([key, rows, field]) => rows.forEach((r) => { m[r.d] = { ...(m[r.d] ?? { d: r.d }), [key]: r[field] }; }));
    return Object.values(m).sort((a: any, b: any) => a.d.localeCompare(b.d));
  };
  const activity = merge(['Регистрации', d.registrations, 'c'], ['Новые питомцы', d.petsCreated, 'c'], ['Тренировки', d.trainingSessions, 'c'], ['Взвешивания', d.weightLogs, 'c']);
  const C = [t.palette.primary.main, t.palette.secondary.main, '#E2B33B', '#7A6FD0'];
  return (
    <>
      <PageHeader title="Статистика и аналитика" actions={<TextField select size="small" label="Период" value={days} onChange={(e) => setDays(e.target.value)} sx={{ minWidth: 160 }}>{['7', '30', '90', '365'].map((v) => <MenuItem key={v} value={v}>{v} дней</MenuItem>)}</TextField>} />
      <Grid container spacing={3}>
        <Grid size={12}><Card><CardContent><Typography variant="h6">Активность по дням</Typography>
          <ResponsiveContainer width="100%" height={300}><LineChart data={activity}><CartesianGrid strokeDasharray="3 3" stroke={t.palette.divider} /><XAxis dataKey="d" tickFormatter={(v) => v.slice(5)} /><YAxis allowDecimals={false} /><Tooltip /><Legend />
            {['Регистрации', 'Новые питомцы', 'Тренировки', 'Взвешивания'].map((k, i) => <Line key={k} dataKey={k} stroke={C[i]} strokeWidth={2} connectNulls />)}</LineChart></ResponsiveContainer>
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent><Typography variant="h6">Push: отправлено / доставлено / открыто</Typography>
          <ResponsiveContainer width="100%" height={260}><BarChart data={d.notifications}><XAxis dataKey="d" tickFormatter={(v) => v.slice(5)} /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Bar dataKey="sent" name="Отправлено" fill={C[0]} /><Bar dataKey="delivered" name="Доставлено" fill={C[1]} /><Bar dataKey="opened" name="Открыто" fill={C[2]} /></BarChart></ResponsiveContainer>
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent><Typography variant="h6">Питомцы по стадиям</Typography>
          <ResponsiveContainer width="100%" height={260}><BarChart data={d.petsByStage.map((r: any) => ({ ...r, name: STAGE_RU[r.name] ?? r.name }))}><XAxis dataKey="name" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="c" name="Питомцев" fill={C[1]} radius={[8, 8, 0, 0]} /></BarChart></ResponsiveContainer>
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent><Typography variant="h6">Популярные породы</Typography>
          <Alert severity="info" sx={{ my: 1 }}>Группы менее 5 питомцев скрыты для защиты данных.</Alert>
          <ResponsiveContainer width="100%" height={Math.max(160, d.petsByBreed.length * 32)}><BarChart layout="vertical" data={d.petsByBreed.filter((r: any) => !r.suppressed)}><XAxis type="number" allowDecimals={false} /><YAxis type="category" dataKey="name" width={180} /><Tooltip /><Bar dataKey="c" name="Питомцев" fill={C[0]} radius={[0, 8, 8, 0]} /></BarChart></ResponsiveContainer>
          {d.petsByBreed.filter((r: any) => r.suppressed).length > 0 && <Typography variant="caption" color="text.secondary">Скрыто пород: {d.petsByBreed.filter((r: any) => r.suppressed).length}</Typography>}
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent><Typography variant="h6">Пользователи по регионам</Typography>
          {d.usersByRegion.map((r: any) => <Typography key={r.name}>{({ tyumen: 'Тюменская обл.', sverdlovsk: 'Свердловская обл.', other: 'Другой регион' } as any)[r.name] ?? r.name}: <b>{r.suppressed ? '< 5' : r.c}</b></Typography>)}
        </CardContent></Card></Grid>
      </Grid>
    </>
  );
}
