'use client';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/EditOutlined';
import RestartIcon from '@mui/icons-material/RestartAlt';
import { Alert, Button, Card, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField } from '@mui/material';
import { useState } from 'react';
import { Confirm, StatusChip } from '@/components/ui';
import { api, ApiError, fmtDate } from '@/lib/api';

const d10 = (v?: string | null) => (v ? String(v).slice(0, 10) : '');
const EMPTY = { title: '', status: 'planned', doseNumber: '', plannedDate: '', performedDate: '', nextDueDate: '', productName: '', batchNumber: '', clinicName: '', vetName: '', skipReason: '', note: '' };
const TEXT: [string, string][] = [['productName', 'Препарат'], ['batchNumber', 'Номер серии'], ['clinicName', 'Клиника'], ['vetName', 'Врач']];

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.2b): вкладка «Прививки» в карточке питомца в админке.
 * Маршруты admin-users-v020.controller.ts: POST /admin/pets/:id/vaccinations (добавить), PUT .../:vid (полная правка),
 * POST .../:vid/reset-status (вернуть «запланирована», если отметили случайно), DELETE .../:vid.
 * Правила дат (не в будущем для факта, не раньше рождения, план не дальше 30 лет) проверяет сервер, его сообщения показываются над таблицей.
 * Тип вакцины (vaccineTypeId) в форме не правится — при правке он остаётся прежним.
 */
export function PetVaccinationsPanel({ petId, items, onChanged }: { petId: string; items: any[]; onChanged: () => void }) {
  const [form, setForm] = useState<any>(null);
  const [rm, setRm] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<any>, ok: string) => {
    setErr(null);
    try { await fn(); setMsg(ok); onChanged(); return true; } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); return false; }
  };
  const edit = (v: any) => setForm({ id: v.id, title: v.title ?? '', status: v.status, doseNumber: v.doseNumber ?? '', plannedDate: d10(v.plannedDate), performedDate: d10(v.performedDate), nextDueDate: d10(v.nextDueDate), productName: v.productName ?? '', batchNumber: v.batchNumber ?? '', clinicName: v.clinicName ?? '', vetName: v.vetName ?? '', skipReason: v.skipReason ?? '', note: v.note ?? '' });
  const set = (k: string, v: string) => setForm({ ...form, [k]: v });
  const save = async () => {
    const { id, ...body } = form;
    const ok = await run(() => (id ? api(`/admin/pets/${petId}/vaccinations/${id}`, { method: 'PUT', body }) : api(`/admin/pets/${petId}/vaccinations`, { body })), id ? 'Прививка обновлена' : 'Прививка добавлена');
    if (ok) setForm(null);
  };

  return (
    <Stack spacing={2}>
      {msg && <Alert severity="success" onClose={() => setMsg(null)}>{msg}</Alert>}
      {err && <Alert severity="error" onClose={() => setErr(null)}>{err}</Alert>}
      <Stack direction="row" justifyContent="flex-end"><Button variant="contained" onClick={() => setForm({ ...EMPTY })}>Добавить прививку</Button></Stack>
      <Card sx={{ overflowX: 'auto' }}>
        <Table size="small">
          <TableHead><TableRow><TableCell>Событие</TableCell><TableCell>Доза</TableCell><TableCell>План</TableCell><TableCell>Выполнено</TableCell><TableCell>Препарат</TableCell><TableCell>Статус</TableCell><TableCell /></TableRow></TableHead>
          <TableBody>{items.map((v) => (
            <TableRow key={v.id}>
              <TableCell>{v.title}</TableCell><TableCell>{v.doseNumber ?? '—'}</TableCell><TableCell>{fmtDate(v.plannedDate)}</TableCell><TableCell>{fmtDate(v.performedDate)}</TableCell><TableCell>{v.productName ?? '—'}</TableCell>
              <TableCell><StatusChip status={v.status} /></TableCell>
              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                <IconButton size="small" aria-label="Изменить" onClick={() => edit(v)}><EditIcon fontSize="small" /></IconButton>
                {v.status !== 'planned' && <IconButton size="small" aria-label="Сбросить статус" title="Вернуть «запланировано»" onClick={() => run(() => api(`/admin/pets/${petId}/vaccinations/${v.id}/reset-status`, { body: {} }), 'Статус сброшен')}><RestartIcon fontSize="small" /></IconButton>}
                <IconButton size="small" aria-label="Удалить" onClick={() => setRm(v)}><DeleteIcon fontSize="small" /></IconButton>
              </TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      </Card>

      <Dialog open={!!form} onClose={() => setForm(null)} fullWidth maxWidth="sm">
        <DialogTitle>{form?.id ? 'Изменить прививку' : 'Новая прививка'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          <TextField label="Название" value={form?.title ?? ''} onChange={(e) => set('title', e.target.value)} />
          <Stack direction="row" spacing={2}>
            <TextField select fullWidth label="Статус" value={form?.status ?? 'planned'} onChange={(e) => set('status', e.target.value)}>{[['planned', 'Запланировано'], ['done', 'Выполнено'], ['overdue', 'Просрочено'], ['skipped', 'Пропущено']].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
            <TextField fullWidth label="Номер дозы" type="number" value={form?.doseNumber ?? ''} onChange={(e) => set('doseNumber', e.target.value)} />
          </Stack>
          <Stack direction="row" spacing={2}>
            {([['plannedDate', 'План'], ['performedDate', 'Дата прививки'], ['nextDueDate', 'Следующая']] as [string, string][]).map(([k, l]) => <TextField key={k} fullWidth type="date" label={l} value={form?.[k] ?? ''} onChange={(e) => set(k, e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />)}
          </Stack>
          {TEXT.map(([k, l]) => <TextField key={k} label={l} value={form?.[k] ?? ''} onChange={(e) => set(k, e.target.value)} />)}
          {form?.status === 'skipped' && <TextField label="Причина пропуска" value={form?.skipReason ?? ''} onChange={(e) => set('skipReason', e.target.value)} />}
          <TextField label="Заметка" multiline minRows={2} value={form?.note ?? ''} onChange={(e) => set('note', e.target.value)} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setForm(null)}>Отмена</Button><Button variant="contained" disabled={!form?.title?.trim()} onClick={save}>Сохранить</Button></DialogActions>
      </Dialog>

      <Confirm open={!!rm} title={`Удалить прививку «${rm?.title ?? ''}»?`} danger confirmText="Удалить" onClose={() => setRm(null)} onConfirm={async () => { await run(() => api(`/admin/pets/${petId}/vaccinations/${rm.id}`, { method: 'DELETE' }), 'Прививка удалена'); }} />
    </Stack>
  );
}
