'use client';
import { Alert, Button, Card, CardContent, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/EditOutlined';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Confirm, Empty, Loading, PageHeader } from '@/components/ui';
import { api, ApiError, fmtDate } from '@/lib/api';

/**
 * U-15 Расходы (A-88/A-90): учёт по категориям и питомцам, видимость «только я / участникам».
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этап 3.4c-1):
 *  - ДОБАВЛЕНО: правка расхода (кнопка-карандаш в строке, окно с полями сумма / категория / питомец / описание / дата) — PATCH /me/expenses/:eid (me-expenses.controller.ts).
 *  - ДОБАВЛЕНО: подтверждение перед удалением расхода (раньше удалялось сразу).
 *  - Остальное без изменений.
 */
export default function Expenses() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['expenses'], queryFn: () => api('/me/expenses') });
  const cats = useQuery({ queryKey: ['exp-cats'], queryFn: () => api<any[]>('/catalog/expense-categories', { realm: 'none' }) });
  const pets = useQuery({ queryKey: ['pets'], queryFn: () => api<any[]>('/pets') });
  const [f, setF] = useState({ amount: '', categoryId: '', petId: '', title: '', spentOn: new Date().toISOString().slice(0, 10) });
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ id: string; amount: string; categoryId: string; petId: string; title: string; spentOn: string } | null>(null);
  const [editErr, setEditErr] = useState<string | null>(null);
  const [rm, setRm] = useState<any>(null);
  const add = async () => {
    setErr(null);
    try { await api('/me/expenses', { body: { ...f, amount: Number(f.amount.replace(',', '.')), petId: f.petId || undefined } }); setF({ ...f, amount: '', title: '' }); qc.invalidateQueries({ queryKey: ['expenses'] }); } catch (e: any) { setErr(e.message); }
  };
  const openEdit = (e: any) => { setEditErr(null); setEdit({ id: e.id, amount: String(e.amount), categoryId: e.categoryId ?? e.category?.id ?? '', petId: e.petId ?? '', title: e.title ?? '', spentOn: String(e.spentOn).slice(0, 10) }); };
  const saveEdit = async () => {
    if (!edit) return;
    setEditErr(null);
    const amount = Number(edit.amount.replace(',', '.'));
    if (!(amount > 0) || amount > 10_000_000) { setEditErr('Сумма должна быть больше 0 и не более 10 000 000'); return; }
    if (!edit.categoryId) { setEditErr('Выберите категорию'); return; }
    try {
      await api(`/me/expenses/${edit.id}`, { method: 'PATCH', body: { amount, categoryId: edit.categoryId, petId: edit.petId || null, title: edit.title, spentOn: edit.spentOn } });
      setEdit(null); qc.invalidateQueries({ queryKey: ['expenses'] });
    } catch (e) { setEditErr((e as ApiError).message ?? 'Ошибка'); }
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
              <TableBody>{q.data.items.map((e: any) => <TableRow key={e.id}><TableCell>{fmtDate(e.spentOn)}</TableCell><TableCell>{e.category.nameRu}</TableCell><TableCell>{e.pet?.name ?? '—'}</TableCell><TableCell>{e.title}</TableCell><TableCell align="right">{e.amount.toLocaleString('ru-RU')} ₽</TableCell><TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                <IconButton size="small" aria-label="Править" onClick={() => openEdit(e)}><EditIcon fontSize="small" /></IconButton>
                <IconButton size="small" aria-label="Удалить" onClick={() => setRm(e)}><DeleteIcon fontSize="small" /></IconButton>
              </TableCell></TableRow>)}</TableBody>
            </Table>)}
        </CardContent></Card></Grid>
      </Grid>

      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="xs">
        <DialogTitle>Правка расхода</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {editErr && <Alert severity="error">{editErr}</Alert>}
          <TextField label="Сумма, ₽" value={edit?.amount ?? ''} onChange={(e) => setEdit({ ...edit!, amount: e.target.value })} />
          <TextField select label="Категория" value={edit?.categoryId ?? ''} onChange={(e) => setEdit({ ...edit!, categoryId: e.target.value })}>{(cats.data ?? []).map((c) => <MenuItem key={c.id} value={c.id}>{c.nameRu}</MenuItem>)}</TextField>
          <TextField select label="Питомец" value={edit?.petId ?? ''} onChange={(e) => setEdit({ ...edit!, petId: e.target.value })}><MenuItem value="">Общий</MenuItem>{(pets.data ?? []).map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}</TextField>
          <TextField label="Описание" value={edit?.title ?? ''} onChange={(e) => setEdit({ ...edit!, title: e.target.value })} slotProps={{ htmlInput: { maxLength: 200 } }} />
          <TextField type="date" label="Дата" value={edit?.spentOn ?? ''} onChange={(e) => setEdit({ ...edit!, spentOn: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setEdit(null)}>Отмена</Button><Button variant="contained" onClick={saveEdit}>Сохранить</Button></DialogActions>
      </Dialog>
      <Confirm open={!!rm} danger title="Удалить расход?" text={rm ? `${rm.category?.nameRu ?? 'Расход'} на ${Number(rm.amount).toLocaleString('ru-RU')} ₽ будет удалён без возможности восстановления.` : ''} confirmText="Удалить" onClose={() => setRm(null)}
        onConfirm={async () => { await api(`/me/expenses/${rm.id}`, { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['expenses'] }); }} />
    </>
  );
}
