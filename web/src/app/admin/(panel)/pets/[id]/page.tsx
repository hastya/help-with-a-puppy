'use client';
import { Alert, Autocomplete, Box, Button, Card, CardContent, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Stack, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/EditOutlined';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Confirm, ErrorBox, Loading, PageHeader, StatusChip } from '@/components/ui';
import { SIZE_RU, STAGE_RU, ageRu, api, fmtDate } from '@/lib/api';

/**
 * W-08 Карточка питомца в админке: корректировка данных, прививок, плана дрессировки
 * (добавить/убрать навык, перенести неделю, заметка кинолога) и персональные рекомендации.
 */
export default function AdminPet() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-pet', id], queryFn: () => api(`/admin/pets/${id}`) });
  const skills = useQuery({ queryKey: ['skills'], queryFn: () => api<any[]>('/catalog/skills', { realm: 'none' }) });
  const [tab, setTab] = useState('training');
  const [rec, setRec] = useState<any>(null);
  const [item, setItem] = useState<any>(null);
  const [edit, setEdit] = useState<any>(null);
  const [rm, setRm] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-pet', id] });
  const run = async (fn: () => Promise<any>) => { setErr(null); try { await fn(); refresh(); return true; } catch (e: any) { setErr(e.message); return false; } };
  if (q.isLoading) return <Loading rows={5} />;
  if (q.error) return <ErrorBox error={q.error} />;
  const p = q.data;
  const t = p.training;
  return (
    <>
      <PageHeader title={p.name} subtitle={<>{p.breed.nameRu} · {ageRu(p.ageMonths)} · {STAGE_RU[p.lifeStage]} · {SIZE_RU[p.sizeClass]} · владелец <Link href={`/admin/users/${p.owner.id}`}>{p.owner.displayName ?? p.owner.emailMasked}</Link></>}
        actions={<Button variant="outlined" startIcon={<EditIcon />} onClick={() => setEdit({ name: p.name, birthDate: p.birthDate, currentWeightKg: p.currentWeightKg, activityLevel: p.activityLevel, isNeutered: p.isNeutered, expectedAdultWeightKg: p.expectedAdultWeightKg ?? '' })}>Изменить карточку</Button>} />
      {err && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>{err}</Alert>}
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 3, borderBottom: 1, borderColor: 'divider' }} variant="scrollable">
        <Tab value="training" label="Дрессировка и рекомендации" /><Tab value="health" label="Прививки" /><Tab value="weight" label="Вес" /><Tab value="info" label="Данные" />
      </Tabs>
      {tab === 'training' && (
        <Grid container spacing={3}>
          <Grid size={{ xs: 12, lg: 7 }}><Card><CardContent>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="h6">План обучения {t.plan ? `(${t.plan.generatedBy === 'admin' ? 'скорректирован' : 'авто'}, ${t.plan.dailyMinutes} мин/день)` : ''}</Typography>
              <Stack direction="row" spacing={1}><Button size="small" onClick={() => setItem({ skillId: '', weekNumber: 1, targetReps: 10, adminNote: '' })}>Добавить навык</Button><Button size="small" onClick={() => run(() => api(`/admin/pets/${id}/training/rebuild`, { body: {} }))}>Пересобрать</Button></Stack>
            </Stack>
            <Typography variant="body2" color="text.secondary" gutterBottom>Прогресс: {t.progressPct}% · всего тренировок {t.sessionsCount} ({t.totalMinutes} мин)</Typography>
            <Box sx={{ overflowX: 'auto' }}><Table size="small"><TableHead><TableRow><TableCell>Нед.</TableCell><TableCell>Навык</TableCell><TableCell>Цель</TableCell><TableCell>Статус</TableCell><TableCell>Заметка</TableCell><TableCell /></TableRow></TableHead>
              <TableBody>{(t.plan?.items ?? []).map((i: any) => (
                <TableRow key={i.id}><TableCell>{i.weekNumber}</TableCell><TableCell>{i.skill.nameRu}</TableCell><TableCell>{i.targetReps}</TableCell><TableCell><StatusChip status={i.progress.status} /></TableCell><TableCell sx={{ maxWidth: 200 }}>{i.adminNote}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}><IconButton size="small" aria-label="Изменить" onClick={() => setItem({ ...i, skillId: i.skillId })}><EditIcon fontSize="small" /></IconButton><IconButton size="small" aria-label="Убрать" onClick={() => setRm(i)}><DeleteIcon fontSize="small" /></IconButton></TableCell></TableRow>
              ))}</TableBody></Table></Box>
          </CardContent></Card></Grid>
          <Grid size={{ xs: 12, lg: 5 }}><Card><CardContent>
            <Stack direction="row" justifyContent="space-between" alignItems="center"><Typography variant="h6">Рекомендации владельцу</Typography><Button size="small" variant="contained" onClick={() => setRec({ title: '', body: '', notify: true })}>Добавить</Button></Stack>
            <Typography variant="caption" color="text.secondary">Показываются в разделе «Дрессировка» мобильного приложения и кабинета.</Typography>
            {t.recommendations.map((r: any) => (
              <Alert key={r.id} severity="info" sx={{ mt: 1 }} action={<><IconButton size="small" aria-label="Изменить" onClick={() => setRec(r)}><EditIcon fontSize="small" /></IconButton><IconButton size="small" aria-label="Скрыть" onClick={() => run(() => api(`/admin/pets/${id}/recommendations/${r.id}`, { method: 'PATCH', body: { isActive: false } }))}><DeleteIcon fontSize="small" /></IconButton></>}>
                <b>{r.title}</b><br />{r.body}<Typography variant="caption" display="block">{r.authorName} · {fmtDate(r.createdAt)}</Typography>
              </Alert>
            ))}
          </CardContent></Card></Grid>
        </Grid>
      )}
      {tab === 'health' && (
        <Card sx={{ overflowX: 'auto' }}><Table size="small"><TableHead><TableRow><TableCell>Событие</TableCell><TableCell>План</TableCell><TableCell>Выполнено</TableCell><TableCell>Статус</TableCell><TableCell /></TableRow></TableHead>
          <TableBody>{p.vaccinations.map((v: any) => <TableRow key={v.id}><TableCell>{v.title}</TableCell><TableCell>{fmtDate(v.plannedDate)}</TableCell><TableCell>{fmtDate(v.performedDate)}</TableCell><TableCell><StatusChip status={v.status} /></TableCell>
            <TableCell><TextField select size="small" value="" label="Изменить" sx={{ minWidth: 140 }} onChange={(e) => run(() => api(`/admin/pets/${id}/vaccinations/${v.id}`, { method: 'PATCH', body: { status: e.target.value, performedDate: e.target.value === 'done' ? new Date().toISOString() : undefined } }))}><MenuItem value="planned">Запланировано</MenuItem><MenuItem value="done">Выполнено</MenuItem><MenuItem value="skipped">Пропущено</MenuItem></TextField></TableCell></TableRow>)}</TableBody></Table></Card>
      )}
      {tab === 'weight' && <Card><Table size="small"><TableHead><TableRow><TableCell>Дата</TableCell><TableCell>Вес</TableCell><TableCell>Заметка</TableCell></TableRow></TableHead><TableBody>{p.weights.map((w: any) => <TableRow key={w.id}><TableCell>{fmtDate(w.measuredAt)}</TableCell><TableCell>{w.weightKg} кг</TableCell><TableCell>{w.note}</TableCell></TableRow>)}</TableBody></Table></Card>}
      {tab === 'info' && <Card><CardContent><Table size="small"><TableBody>{[['Дата рождения', fmtDate(p.birthDate)], ['Пол', p.sex === 'male' ? 'Кобель' : 'Сука'], ['Стерилизация', p.isNeutered ? 'Да' : 'Нет'], ['Активность', p.activityLevel], ['Регион', p.regionCode], ['Чип', p.chipNumber ?? '—'], ['План питания', p.nutrition ? `${p.nutrition.merKcal} ккал · ${p.nutrition.dailyGrams} г/сут` : '—'], ['История стадий', p.stageHistory.map((s: any) => `${fmtDate(s.occurredAt)}: ${STAGE_RU[s.toStage]} (${s.reason})`).join('; ')]].map(([k, v]) => <TableRow key={k}><TableCell sx={{ color: 'text.secondary' }}>{k}</TableCell><TableCell>{v}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card>}

      <Dialog open={!!rec} onClose={() => setRec(null)} fullWidth maxWidth="sm"><DialogTitle>{rec?.id ? 'Редактировать рекомендацию' : 'Новая рекомендация'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}><TextField label="Заголовок" value={rec?.title ?? ''} onChange={(e) => setRec({ ...rec, title: e.target.value })} /><TextField label="Текст рекомендации" multiline minRows={4} value={rec?.body ?? ''} onChange={(e) => setRec({ ...rec, body: e.target.value })} />
          {!rec?.id && <FormControlLabel control={<Checkbox checked={!!rec?.notify} onChange={(e) => setRec({ ...rec, notify: e.target.checked })} />} label="Уведомить владельца push-сообщением" />}</Stack></DialogContent>
        <DialogActions><Button onClick={() => setRec(null)}>Отмена</Button><Button variant="contained" disabled={!rec?.title || !rec?.body} onClick={async () => { if (await run(() => rec.id ? api(`/admin/pets/${id}/recommendations/${rec.id}`, { method: 'PATCH', body: { title: rec.title, body: rec.body } }) : api(`/admin/pets/${id}/recommendations`, { body: rec }))) setRec(null); }}>Сохранить</Button></DialogActions></Dialog>
      <Dialog open={!!item} onClose={() => setItem(null)} fullWidth maxWidth="sm"><DialogTitle>{item?.id ? 'Изменить навык в плане' : 'Добавить навык в план'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {!item?.id && <Autocomplete options={skills.data ?? []} getOptionLabel={(s: any) => `${s.nameRu} (${s.category}, сложность ${s.difficulty})`} onChange={(_, s: any) => setItem({ ...item, skillId: s?.id ?? '' })} renderInput={(pp) => <TextField {...pp} label="Навык" />} />}
          <Stack direction="row" spacing={2}><TextField label="Неделя" type="number" value={item?.weekNumber ?? 1} onChange={(e) => setItem({ ...item, weekNumber: Number(e.target.value) })} /><TextField label="Цель, повторений" type="number" value={item?.targetReps ?? 10} onChange={(e) => setItem({ ...item, targetReps: Number(e.target.value) })} /></Stack>
          <TextField label="Заметка кинолога для владельца" multiline minRows={2} value={item?.adminNote ?? ''} onChange={(e) => setItem({ ...item, adminNote: e.target.value })} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setItem(null)}>Отмена</Button><Button variant="contained" disabled={!item?.skillId} onClick={async () => { const body = { weekNumber: item.weekNumber, targetReps: item.targetReps, adminNote: item.adminNote }; if (await run(() => item.id ? api(`/admin/pets/${id}/training/items/${item.id}`, { method: 'PATCH', body }) : api(`/admin/pets/${id}/training/items`, { body: { ...body, skillId: item.skillId } }))) setItem(null); }}>Сохранить</Button></DialogActions></Dialog>
      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="sm"><DialogTitle>Корректировка карточки</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          <TextField label="Кличка" value={edit?.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          <TextField type="date" label="Дата рождения" value={edit?.birthDate ?? ''} onChange={(e) => setEdit({ ...edit, birthDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField label="Текущий вес, кг" value={edit?.currentWeightKg ?? ''} onChange={(e) => setEdit({ ...edit, currentWeightKg: e.target.value })} />
          {p.breed.isMixed && <TextField label="Ожидаемый взрослый вес, кг" value={edit?.expectedAdultWeightKg ?? ''} onChange={(e) => setEdit({ ...edit, expectedAdultWeightKg: e.target.value })} />}
          <TextField select label="Активность" value={edit?.activityLevel ?? 'normal'} onChange={(e) => setEdit({ ...edit, activityLevel: e.target.value })}>{[['low', 'Низкая'], ['normal', 'Обычная'], ['high', 'Высокая'], ['working', 'Рабочая']].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
          <FormControlLabel control={<Checkbox checked={!!edit?.isNeutered} onChange={(e) => setEdit({ ...edit, isNeutered: e.target.checked })} />} label="Стерилизован(а)" />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setEdit(null)}>Отмена</Button><Button variant="contained" onClick={async () => { if (await run(() => api(`/admin/pets/${id}`, { method: 'PATCH', body: { ...edit, currentWeightKg: Number(String(edit.currentWeightKg).replace(',', '.')), expectedAdultWeightKg: edit.expectedAdultWeightKg ? Number(edit.expectedAdultWeightKg) : undefined } }))) setEdit(null); }}>Сохранить</Button></DialogActions></Dialog>
      <Confirm open={!!rm} title={`Убрать «${rm?.skill?.nameRu}» из плана?`} onClose={() => setRm(null)} danger confirmText="Убрать" onConfirm={() => run(() => api(`/admin/pets/${id}/training/items/${rm.id}`, { method: 'DELETE' }))} />
    </>
  );
}
