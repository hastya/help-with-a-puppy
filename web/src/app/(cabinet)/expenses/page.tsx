'use client';
import { Alert, Button, Card, CardContent, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Empty, Loading, PageHeader } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';

/** U-15 Расходы (A-88/A-90): учёт по категориям и питомцам, видимость «только я / участникам» */
export default function Expenses() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['expenses'], queryFn: () => api('/me/expenses') });
  const cats = useQuery({ queryKey: ['exp-cats'], queryFn: () => api<any[]>('/catalog/expense-categories', { realm: 'none' }) });
  const pets = useQuery({ queryKey: ['pets'], queryFn: () => api<any[]>('/pets') });
  const [f, setF] = useState({ amount: '', categoryId: '', petId: '', title: '', spentOn: new Date().toISOString().slice(0, 10) });
  const [err, setErr] = useState<string | null>(null);
  const add = async () => {
    setErr(null);
    try { await api('/me/expenses', { body: { ...f, amount: Number(f.amount.replace(',', '.')), petId: f.petId || undefined } }); setF({ ...f, amount: '', title: '' }); qc.invalidateQueries({ queryKey: ['expenses'] }); } catch (e: any) { setErr(e.message); }
  };
  return (
    <>
      <PageHeader title="Расходы" subtitle={q.data ? `Всего: ${q.data.total.toLocaleString('ru-RU')} ₽` : undefined} />
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 4 }}><Card><CardContent><Typography variant="h6" gutterBottom>Новый расход</Typography>
          {err && <Alert severity="error" sx={{ mb: 1 }}>{err}</Alert>}
          <Stack spacing={1.5}>
            <TextField label="Сумма, ₽" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
            <TextField select label="Категория" value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{(cats.data ?? []).map((c) => <MenuItem key={c.id} value={c.id}>{c.nameRu}</MenuItem>)}</TextField>
            <TextField select label="Питомец" value={f.petId} onChange={(e) => setF({ ...f, petId: e.target.value })}><MenuItem value="">Общий</MenuItem>{(pets.data ?? []).map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}</TextField>
            <TextField label="Описание" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
            <TextField type="date" label="Дата" value={f.spentOn} onChange={(e) => setF({ ...f, spentOn: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
            <Button variant="contained" disabled={!f.amount || !f.categoryId} onClick={add}>Добавить</Button>
          </Stack>
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 8 }}><Card><CardContent>
          {q.isLoading ? <Loading /> : !q.data.items.length ? <Empty title="Расходов пока нет" /> : (
            <Table size="small"><TableHead><TableRow><TableCell>Дата</TableCell><TableCell>Категория</TableCell><TableCell>Питомец</TableCell><TableCell>Описание</TableCell><TableCell align="right">Сумма</TableCell><TableCell /></TableRow></TableHead>
              <TableBody>{q.data.items.map((e: any) => <TableRow key={e.id}><TableCell>{fmtDate(e.spentOn)}</TableCell><TableCell>{e.category.nameRu}</TableCell><TableCell>{e.pet?.name ?? '—'}</TableCell><TableCell>{e.title}</TableCell><TableCell align="right">{e.amount.toLocaleString('ru-RU')} ₽</TableCell><TableCell><IconButton size="small" aria-label="Удалить" onClick={async () => { await api(`/me/expenses/${e.id}`, { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['expenses'] }); }}><DeleteIcon fontSize="small" /></IconButton></TableCell></TableRow>)}</TableBody>
            </Table>)}
        </CardContent></Card></Grid>
      </Grid>
    </>
  );
}
