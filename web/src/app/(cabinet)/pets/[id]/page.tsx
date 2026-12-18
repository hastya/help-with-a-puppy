'use client';
import { Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, LinearProgress, List, ListItem, ListItemText, MenuItem, Stack, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Typography, Autocomplete } from '@mui/material';
import Grid from '@mui/material/Grid2';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { PetForm, PetFormValue, toPetPayload } from '@/components/PetForm';
import { Confirm, Empty, ErrorBox, Loading, MED_DISCLAIMER, PageHeader, StatusChip } from '@/components/ui';
import { WeightChart } from '@/components/WeightChart';
import { SIZE_RU, STAGE_RU, ageRu, api, download, fmtDate, fmtDateTime } from '@/lib/api';
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import GalleryPage from './gallery/page';
import NutritionPlanPage from './nutrition-plan/page';
import TrainingPlanPage from './training-plan/page';
import TrainingSessionsPage from './training-sessions/page';

/**
 * U-08…U-12 Карточка питомца с вкладками: Обзор / Вес / Прививки / Лекарства / Питание / Дрессировка / Документы / Отчёт.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этап 3.4b, объединение вкладок):
 *  - ДОБАВЛЕНЫ вкладки: «Журнал занятий» (sessions), «Навыки и план» (skills), «Кормления» (feeding), «Галерея» (gallery).
 *    Содержимое — страницы из папок gallery, training-sessions, training-plan, nutrition-plan этого маршрута: они импортируются как компоненты
 *    (они берут id из useParams, поэтому работают внутри вкладки без изменений). Пути этих страниц перенаправляются на
 *    /pets/:id?tab=… в next.config.mjs, а layout.tsx маршрута больше не рисует отдельную полосу.
 *  - Вкладка «Дрессировка» (TrainingTab) и новые разделы по занятиям частично пересекаются — объединить их можно отдельным шагом.
 *  - Остальное без изменений.
 */
const TABS = [['overview', 'Обзор'], ['weight', 'Вес'], ['vaccinations', 'Прививки'], ['meds', 'Лекарства'], ['nutrition', 'Питание'], ['training', 'Дрессировка'], ['sessions', 'Журнал занятий'], ['skills', 'Навыки и план'], ['feeding', 'Кормления'], ['gallery', 'Галерея'], ['documents', 'Документы'], ['report', 'Отчёт']];

export default function PetPage() {
  return <Suspense fallback={<Loading />}><PetPageInner /></Suspense>;
}

function PetPageInner() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const [tab, setTab] = useState(sp.get('tab') ?? 'overview');
  const [edit, setEdit] = useState<PetFormValue | null>(null);
  const [del, setDel] = useState(false);
  const [confirmWord, setConfirmWord] = useState('');
  const pet = useQuery({ queryKey: ['pet', id], queryFn: () => api(`/pets/${id}`) });

  if (pet.isLoading) return <Loading rows={5} />;
  if (pet.error) return <ErrorBox error={pet.error} onRetry={pet.refetch} />;
  const p = pet.data;
  const saveEdit = async () => { await api(`/pets/${id}`, { method: 'PATCH', body: toPetPayload(edit!) }); setEdit(null); qc.invalidateQueries(); };

  return (
    <>
      <PageHeader
        title={p.name}
        subtitle={<>{p.breed.nameRu} · {ageRu(p.ageMonths)} · {p.sex === 'male' ? 'мальчик' : 'девочка'}</>}
        actions={<>
          <Chip color="primary" label={STAGE_RU[p.lifeStage]} /><Chip label={SIZE_RU[p.sizeClass]} />
          <Button variant="outlined" onClick={() => setEdit({ name: p.name, breedId: p.breedId, sex: p.sex, birthDate: p.birthDate, birthDateApprox: p.birthDateApprox, currentWeightKg: String(p.currentWeightKg ?? ''), expectedAdultWeightKg: p.expectedAdultWeightKg ? String(p.expectedAdultWeightKg) : '', isNeutered: p.isNeutered, activityLevel: p.activityLevel, regionCode: p.regionCode, chipNumber: p.chipNumber ?? '' })}>Редактировать</Button>
          <Button variant="outlined" onClick={() => download(`/pets/${id}/export.csv`, `${p.name}.csv`)}>Экспорт CSV</Button>
          {p.role === 'owner' && <Button color="error" onClick={() => setDel(true)}>Удалить</Button>}
        </>}
      />
      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 3, borderBottom: 1, borderColor: 'divider' }}>
        {TABS.map(([k, l]) => <Tab key={k} value={k} label={l} />)}
      </Tabs>
      {tab === 'overview' && <Overview p={p} />}
      {tab === 'weight' && <WeightTab id={id} />}
      {tab === 'vaccinations' && <VaccTab id={id} />}
      {tab === 'meds' && <MedsTab id={id} />}
      {tab === 'nutrition' && <NutritionTab id={id} p={p} />}
      {tab === 'training' && <TrainingTab id={id} />}
      {tab === 'sessions' && <TrainingSessionsPage />}
      {tab === 'skills' && <TrainingPlanPage />}
      {tab === 'feeding' && <NutritionPlanPage />}
      {tab === 'gallery' && <GalleryPage />}
      {tab === 'documents' && <DocsTab id={id} />}
      {tab === 'report' && <ReportTab id={id} />}

      <Dialog open={!!edit} onClose={() => setEdit(null)} maxWidth="md" fullWidth>
        <DialogTitle>Редактирование карточки</DialogTitle>
        <DialogContent sx={{ pt: '8px !important' }}>{edit && <PetForm value={edit} onChange={setEdit} />}</DialogContent>
        <DialogActions><Button onClick={() => setEdit(null)}>Отмена</Button><Button variant="contained" onClick={saveEdit}>Сохранить</Button></DialogActions>
      </Dialog>
      <Dialog open={del} onClose={() => setDel(false)}>
        <DialogTitle>Удалить профиль «{p.name}»?</DialogTitle>
        <DialogContent>
          <Typography gutterBottom>Профиль будет перемещён в корзину и окончательно удалён через 30 дней вместе с историей здоровья, веса и дрессировки. Рекомендуем сначала скачать экспорт.</Typography>
          <TextField label="Введите слово УДАЛИТЬ" value={confirmWord} onChange={(e) => setConfirmWord(e.target.value)} sx={{ mt: 1 }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={async () => { await api(`/pets/${id}/archive`, { body: { archived: true } }); router.replace('/pets'); }}>В архив</Button>
          <Button color="error" variant="contained" disabled={confirmWord !== 'УДАЛИТЬ'} onClick={async () => { await api(`/pets/${id}?confirm=${encodeURIComponent(confirmWord)}`, { method: 'DELETE' }); qc.invalidateQueries(); router.replace('/pets'); }}>Удалить</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

function Overview({ p }: { p: any }) {
  const ws = p.weightStatus;
  const ZONE: Record<string, string> = { ok: 'В норме', over: 'Выше нормы', obese: 'Значительно выше нормы', under: 'Ниже нормы', critical_under: 'Значительно ниже нормы' };
  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, md: 6 }}>
        <Card><CardContent>
          <Typography variant="h6" gutterBottom>Основное</Typography>
          <Table size="small"><TableBody>
            {[['Дата рождения', `${fmtDate(p.birthDate)}${p.birthDateApprox ? ' (≈)' : ''}`], ['Текущий вес', `${p.currentWeightKg ?? '—'} кг`], ['Норма для возраста (медиана)', `${Math.round(p.norm.p50 * 10) / 10} кг`],
              ['Статус веса', ws ? `${ZONE[ws.zone]} (${ws.deviationPct > 0 ? '+' : ''}${Math.round(ws.deviationPct)}%)` : '—'], ['Стерилизация', p.isNeutered ? 'Да' : 'Нет'], ['Активность', p.activityLevel], ['Чип', p.chipNumber ?? '—']].map(([k, v]) => (
              <TableRow key={k}><TableCell sx={{ color: 'text.secondary', border: 0 }}>{k}</TableCell><TableCell sx={{ border: 0 }}>{v}</TableCell></TableRow>
            ))}
          </TableBody></Table>
          {p.norm.source === 'growth_curve_seed' && <Typography variant="caption" color="text.secondary">Норма рассчитана по ориентировочной кривой роста породы.</Typography>}
        </CardContent></Card>
      </Grid>
      <Grid size={{ xs: 12, md: 6 }}>
        <Card><CardContent>
          <Typography variant="h6" gutterBottom>Особенности породы</Typography>
          {!p.breed.healthRisks?.length ? <Typography color="text.secondary">Информация готовится ветеринаром.</Typography> : p.breed.healthRisks.slice(0, 4).map((r: any) => (
            <Box key={r.id} sx={{ mb: 2 }}>
              <Typography fontWeight={600}>{r.title}</Typography>
              <Typography variant="body2">{r.problemsRu}</Typography>
              {r.adviceRu && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>💡 {r.adviceRu}</Typography>}
            </Box>
          ))}
          <Alert severity="info" sx={{ mt: 1 }}>{MED_DISCLAIMER}</Alert>
        </CardContent></Card>
      </Grid>
    </Grid>
  );
}

function WeightTab({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['weights', id], queryFn: () => api(`/pets/${id}/weights`) });
  const [w, setW] = useState(''); const [d, setD] = useState(new Date().toISOString().slice(0, 10)); const [err, setErr] = useState<string | null>(null);
  const add = async () => { setErr(null); try { await api(`/pets/${id}/weights`, { body: { weightKg: Number(w.replace(',', '.')), measuredAt: d } }); setW(''); qc.invalidateQueries({ queryKey: ['weights', id] }); qc.invalidateQueries({ queryKey: ['pet', id] }); } catch (e: any) { setErr(e.message); } };
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const s = q.data.status;
  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, lg: 8 }}><Card><CardContent>
        <Typography variant="h6">Динамика веса и норма породы</Typography>
        {s && <Alert sx={{ my: 1 }} severity={s.color === 'green' ? 'success' : s.color === 'amber' ? 'warning' : 'error'}>Отклонение от медианы: {s.deviationPct > 0 ? '+' : ''}{Math.round(s.deviationPct)}%{s.rapidLoss ? ' · потеря более 5% за 14 дней — обратитесь к ветеринару' : ''}</Alert>}
        <WeightChart data={q.data} />
      </CardContent></Card></Grid>
      <Grid size={{ xs: 12, lg: 4 }}><Card><CardContent>
        <Typography variant="h6" gutterBottom>Новое взвешивание</Typography>
        {err && <Alert severity="error" sx={{ mb: 1 }}>{err}</Alert>}
        <Stack spacing={1.5}><TextField label="Вес, кг" value={w} onChange={(e) => setW(e.target.value)} /><TextField type="date" label="Дата" value={d} onChange={(e) => setD(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} /><Button variant="contained" disabled={!w} onClick={add}>Сохранить</Button></Stack>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>Рекомендуем взвешивать каждые {q.data.reminderEveryDays} дн.</Typography>
        <List dense>{[...q.data.logs].reverse().slice(0, 10).map((l: any) => <ListItem key={l.id} disableGutters secondaryAction={<IconButton size="small" aria-label="Удалить" onClick={async () => { await api(`/pets/${id}/weights/${l.id}`, { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['weights', id] }); }}><DeleteIcon fontSize="small" /></IconButton>}><ListItemText primary={`${l.weightKg} кг`} secondary={fmtDate(l.date)} /></ListItem>)}</List>
      </CardContent></Card></Grid>
    </Grid>
  );
}

function VaccTab({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['vacc', id], queryFn: () => api<any[]>(`/pets/${id}/vaccinations`) });
  const [doneDlg, setDoneDlg] = useState<any>(null);
  const [form, setForm] = useState({ performedDate: new Date().toISOString().slice(0, 10), productName: '', clinicName: '' });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <Card><CardContent>
      <Typography variant="h6" gutterBottom>Календарь прививок</Typography>
      <Typography variant="body2" color="text.secondary" gutterBottom>Построен по базовому протоколу РФ. Напоминания приходят за 7, 3, 1 день и в день прививки.</Typography>
      <Box sx={{ overflowX: 'auto' }}><Table size="small">
        <TableHead><TableRow><TableCell>Дата</TableCell><TableCell>Событие</TableCell><TableCell>Статус</TableCell><TableCell>Препарат</TableCell><TableCell /></TableRow></TableHead>
        <TableBody>{q.data!.map((v) => (
          <TableRow key={v.id}>
            <TableCell>{fmtDate(v.performedDate ?? v.plannedDate)}</TableCell><TableCell>{v.title}</TableCell><TableCell><StatusChip status={v.status} /></TableCell><TableCell>{v.productName ?? '—'}</TableCell>
            <TableCell align="right">{v.status !== 'done' && <Button size="small" onClick={() => setDoneDlg(v)}>Отметить выполненной</Button>}</TableCell>
          </TableRow>
        ))}</TableBody>
      </Table></Box>
      <Dialog open={!!doneDlg} onClose={() => setDoneDlg(null)}>
        <DialogTitle>{doneDlg?.title}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          <TextField type="date" label="Дата" value={form.performedDate} onChange={(e) => setForm({ ...form, performedDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField label="Препарат" value={form.productName} onChange={(e) => setForm({ ...form, productName: e.target.value })} />
          <TextField label="Клиника" value={form.clinicName} onChange={(e) => setForm({ ...form, clinicName: e.target.value })} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setDoneDlg(null)}>Отмена</Button><Button variant="contained" onClick={async () => { await api(`/pets/${id}/vaccinations/${doneDlg.id}`, { method: 'PATCH', body: { status: 'done', ...form } }); setDoneDlg(null); qc.invalidateQueries({ queryKey: ['vacc', id] }); }}>Сохранить</Button></DialogActions>
      </Dialog>
    </CardContent></Card>
  );
}

function MedsTab({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['meds', id], queryFn: () => api<any[]>(`/pets/${id}/medications`) });
  const meds = useQuery({ queryKey: ['catalog-meds'], queryFn: () => api<any[]>('/catalog/medications', { realm: 'none' }) });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<any>({ medicationId: '', customName: '', doseValue: '1', doseUnit: 'tab', times: '09:00', durationDays: '7', isCritical: false });
  const [err, setErr] = useState<string | null>(null);
  const create = async () => {
    setErr(null);
    try {
      await api(`/pets/${id}/medications`, { body: { medicationId: f.medicationId || undefined, customName: f.customName || undefined, doseValue: Number(f.doseValue), doseUnit: f.doseUnit, timesLocal: f.times.split(/[ ,;]+/).filter(Boolean), durationDays: f.durationDays ? Number(f.durationDays) : undefined, isCritical: f.isCritical } });
      setOpen(false); qc.invalidateQueries({ queryKey: ['meds', id] });
    } catch (e: any) { setErr(e.message); }
  };
  if (q.isLoading) return <Loading />;
  return (
    <>
      <Stack direction="row" justifyContent="space-between" sx={{ mb: 2 }}><Typography variant="h6">Курсы лекарств</Typography><Button variant="contained" onClick={() => setOpen(true)}>Новый курс</Button></Stack>
      {!q.data?.length ? <Empty title="Курсов нет" text="Добавьте курс — мы напомним о каждом приёме." /> : (
        <Grid container spacing={2}>{q.data.map((c) => (
          <Grid key={c.id} size={{ xs: 12, md: 6 }}><Card><CardContent>
            <Stack direction="row" justifyContent="space-between"><Typography variant="h6">{c.medication?.name ?? c.customName}</Typography><StatusChip status={c.status === 'active' ? 'active' : c.status === 'completed' ? 'done' : 'cancelled'} /></Stack>
            <Typography color="text.secondary">{c.doseValue} {c.doseUnit} · {c.timesLocal.join(', ')} · {fmtDate(c.startDate)} — {c.endDate ? fmtDate(c.endDate) : 'бессрочно'}</Typography>
            <Typography variant="body2" sx={{ mt: 1 }}>Соблюдение: {c.stats.adherencePct ?? '—'}% (дано {c.stats.done}, пропущено {c.stats.missed})</Typography>
            <LinearProgress variant="determinate" value={c.stats.adherencePct ?? 0} sx={{ mt: 1, height: 8, borderRadius: 4 }} />
            {c.status === 'active' && <Button size="small" sx={{ mt: 1 }} onClick={async () => { await api(`/pets/${id}/medications/${c.id}`, { method: 'PATCH', body: { status: 'completed' } }); qc.invalidateQueries({ queryKey: ['meds', id] }); }}>Завершить курс</Button>}
          </CardContent></Card></Grid>
        ))}</Grid>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Новый курс</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {err && <Alert severity="error">{err}</Alert>}
          <Autocomplete options={meds.data ?? []} getOptionLabel={(m: any) => m.name} onChange={(_, m: any) => setF({ ...f, medicationId: m?.id ?? '' })} renderInput={(p) => <TextField {...p} label="Препарат из справочника" />} />
          <TextField label="…или своё название" value={f.customName} onChange={(e) => setF({ ...f, customName: e.target.value })} />
          <Stack direction="row" spacing={1}><TextField label="Доза" value={f.doseValue} onChange={(e) => setF({ ...f, doseValue: e.target.value })} />
            <TextField select label="Единица" value={f.doseUnit} onChange={(e) => setF({ ...f, doseUnit: e.target.value })}>{['tab', 'cap', 'mg', 'ml', 'IU'].map((u) => <MenuItem key={u} value={u}>{({ tab: 'табл.', cap: 'капс.', mg: 'мг', ml: 'мл', IU: 'ЕД' } as any)[u]}</MenuItem>)}</TextField></Stack>
          <TextField label="Время приёмов (через запятую)" value={f.times} onChange={(e) => setF({ ...f, times: e.target.value })} helperText="Например: 08:00, 20:00 (до 6 раз в день)" />
          <TextField label="Длительность, дней (пусто — бессрочно)" value={f.durationDays} onChange={(e) => setF({ ...f, durationDays: e.target.value })} />
          <TextField select label="Критичность" value={f.isCritical ? 'y' : 'n'} onChange={(e) => setF({ ...f, isCritical: e.target.value === 'y' })}><MenuItem value="n">Обычное напоминание</MenuItem><MenuItem value="y">Критическое — приходит даже в тихие часы</MenuItem></TextField>
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setOpen(false)}>Отмена</Button><Button variant="contained" onClick={create}>Создать</Button></DialogActions>
      </Dialog>
    </>
  );
}

function NutritionTab({ id, p }: { id: string; p: any }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['nutrition', id], queryFn: () => api(`/pets/${id}/nutrition`) });
  const [food, setFood] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [goal, setGoal] = useState('maintain');
  const foods = useQuery({ queryKey: ['foods', search, p.lifeStage, p.sizeClass], queryFn: () => api<any[]>(`/catalog/foods?lifeStage=${p.lifeStage}&breedSize=${p.sizeClass}${search ? `&q=${encodeURIComponent(search)}` : ''}`, { realm: 'none' }) });
  const calc = useMutation({ mutationFn: (save: boolean) => api(`/pets/${id}/nutrition/calc`, { body: { foodProductId: food?.id, goal, save } }), onSuccess: (_, save) => save && qc.invalidateQueries({ queryKey: ['nutrition', id] }) });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const r = calc.data ?? q.data.calc;
  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, md: 6 }}><Card><CardContent>
        <Typography variant="h6" gutterBottom>Калькулятор рациона</Typography>
        <Stack spacing={2}>
          <Autocomplete options={foods.data ?? []} value={food} onChange={(_, v) => setFood(v)} onInputChange={(_, v) => setSearch(v)} filterOptions={(x) => x}
            getOptionLabel={(f: any) => `${f.brand} ${f.name}${f.flavor ? ` (${f.flavor})` : ''} — ${Number(f.kcalPer100g)} ккал/100 г`} renderInput={(pp) => <TextField {...pp} label="Корм (подобраны по возрасту и размеру)" />} />
          <TextField select label="Цель" value={goal} onChange={(e) => setGoal(e.target.value)}><MenuItem value="maintain">Поддержание веса</MenuItem><MenuItem value="lose">Снижение веса</MenuItem><MenuItem value="gain">Набор веса</MenuItem></TextField>
          <Stack direction="row" spacing={1}><Button variant="outlined" onClick={() => calc.mutate(false)}>Рассчитать</Button><Button variant="contained" disabled={!food} onClick={() => calc.mutate(true)}>Сохранить как план</Button></Stack>
          {calc.error && <ErrorBox error={calc.error} />}
        </Stack>
      </CardContent></Card></Grid>
      <Grid size={{ xs: 12, md: 6 }}><Card><CardContent>
        <Typography variant="h6" gutterBottom>Результат</Typography>
        {r.needsVetConsult && <Alert severity="warning" sx={{ mb: 1 }}>Результат вне безопасного диапазона — требуется консультация ветеринара.</Alert>}
        <Table size="small"><TableBody>
          {[['RER (энергия покоя)', `${r.rerKcal} ккал/сут`], ['MER (суточная потребность)', `${r.merKcal} ккал/сут`], ['Коэффициент', `${r.coefficient} — ${r.coefficientReason}`], ['Кормлений в день', r.mealsPerDay], ['Суточная порция', r.dailyGrams ? `${r.dailyGrams} г` : 'выберите корм'], ['Разовая порция', r.gramsPerMeal ? `${r.gramsPerMeal} г` : '—'], ['Текущий план', q.data.plan ? `${q.data.plan.foodProduct?.brand ?? ''} ${q.data.plan.foodProduct?.name ?? ''} · ${q.data.plan.dailyGrams} г/сут` : 'не сохранён']].map(([k, v]) => (
            <TableRow key={k as string}><TableCell sx={{ color: 'text.secondary' }}>{k}</TableCell><TableCell>{v}</TableCell></TableRow>
          ))}
        </TableBody></Table>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>{r.disclaimer}</Typography>
      </CardContent></Card></Grid>
    </Grid>
  );
}

function TrainingTab({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['training', id], queryFn: () => api(`/pets/${id}/training`) });
  const [log, setLog] = useState<any>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  const weeks = Array.from(new Set((d.plan?.items ?? []).map((i: any) => i.weekNumber))) as number[];
  return (
    <>
      {d.recommendations?.length > 0 && (
        <Card sx={{ mb: 3, borderColor: 'secondary.main' }}><CardContent>
          <Typography variant="h6" gutterBottom>Рекомендации кинолога</Typography>
          {d.recommendations.map((r: any) => <Alert key={r.id} severity="info" sx={{ mb: 1 }}><b>{r.title}</b><br />{r.body}<Typography variant="caption" display="block" sx={{ mt: 0.5 }}>{r.authorName} · {fmtDate(r.createdAt)}</Typography></Alert>)}
        </CardContent></Card>
      )}
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, sm: 4 }}><Card><CardContent><Typography color="text.secondary">Прогресс плана</Typography><Typography variant="h4">{d.progressPct}%</Typography><LinearProgress variant="determinate" value={d.progressPct} sx={{ height: 8, borderRadius: 4, mt: 1 }} /></CardContent></Card></Grid>
        <Grid size={{ xs: 12, sm: 4 }}><Card><CardContent><Typography color="text.secondary">Время тренировок</Typography><Typography variant="h4">{d.totalMinutes} мин</Typography><Typography variant="caption">{d.sessionsCount} занятий</Typography></CardContent></Card></Grid>
        <Grid size={{ xs: 12, sm: 4 }}><Card><CardContent><Typography color="text.secondary">Рекомендуемо в день</Typography><Typography variant="h4">{d.plan?.dailyMinutes ?? '—'} мин</Typography><Button size="small" onClick={async () => { await api(`/pets/${id}/training/rebuild`, { body: {} }); qc.invalidateQueries({ queryKey: ['training', id] }); }}>Пересобрать план</Button></CardContent></Card></Grid>
      </Grid>
      {weeks.map((w) => (
        <Card key={w} sx={{ mb: 2 }}><CardContent>
          <Typography variant="h6" gutterBottom>Неделя {w}</Typography>
          {d.plan.items.filter((i: any) => i.weekNumber === w).map((i: any) => (
            <Stack key={i.id} direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }} spacing={1}>
              <Box>
                <Typography fontWeight={600}>{i.skill.nameRu}</Typography>
                <Typography variant="body2" color="text.secondary">Цель: {i.targetReps} повторений · успешных сессий: {i.progress.successCount ?? 0}</Typography>
                {i.adminNote && <Typography variant="body2" color="secondary.main">📝 {i.adminNote}</Typography>}
              </Box>
              <Stack direction="row" spacing={1} alignItems="center"><StatusChip status={i.progress.status} /><Button size="small" variant="outlined" onClick={() => setLog({ skill: i.skill, durationMin: '10', successLevel: '4', locationTag: 'home' })}>Записать тренировку</Button></Stack>
            </Stack>
          ))}
        </CardContent></Card>
      ))}
      <Dialog open={!!log} onClose={() => setLog(null)} maxWidth="sm" fullWidth>
        <DialogTitle>{log?.skill.nameRu}</DialogTitle>
        <DialogContent>
          {log?.skill.stepsRu?.length > 0 && <><Typography variant="subtitle2">Шаги урока</Typography><ol style={{ marginTop: 4 }}>{log.skill.stepsRu.map((s: string) => <li key={s}><Typography variant="body2">{s}</Typography></li>)}</ol></>}
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField label="Длительность, мин" value={log?.durationMin ?? ''} onChange={(e) => setLog({ ...log, durationMin: e.target.value })} />
            <TextField select label="Успешность" value={log?.successLevel ?? '4'} onChange={(e) => setLog({ ...log, successLevel: e.target.value })}>{[['5', 'Отлично'], ['4', 'Хорошо'], ['3', 'Средне'], ['2', 'Плохо'], ['1', 'Не получилось']].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
            <TextField select label="Место" value={log?.locationTag ?? 'home'} onChange={(e) => setLog({ ...log, locationTag: e.target.value })}>{[['home', 'Дом'], ['yard', 'Двор'], ['park', 'Парк'], ['street', 'Улица']].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={() => setLog(null)}>Отмена</Button><Button variant="contained" onClick={async () => { await api(`/pets/${id}/training/sessions`, { body: { skillId: log.skill.id, durationMin: Number(log.durationMin), successLevel: Number(log.successLevel), locationTag: log.locationTag, clientUuid: crypto.randomUUID() } }); setLog(null); qc.invalidateQueries({ queryKey: ['training', id] }); }}>Сохранить</Button></DialogActions>
      </Dialog>
    </>
  );
}

function DocsTab({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['docs', id], queryFn: () => api<any[]>(`/pets/${id}/documents`) });
  const [err, setErr] = useState<string | null>(null);
  const [rm, setRm] = useState<any>(null);
  const upload = async (file: File) => {
    setErr(null);
    const fd = new FormData(); fd.append('file', file); fd.append('docType', 'other');
    try { await api(`/pets/${id}/documents`, { form: fd }); qc.invalidateQueries({ queryKey: ['docs', id] }); } catch (e: any) { setErr(e.message); }
  };
  return (
    <Card><CardContent>
      <Stack direction="row" justifyContent="space-between" sx={{ mb: 2 }}><Typography variant="h6">Ветпаспорт и документы</Typography><Button variant="contained" component="label">Загрузить<input hidden type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></Button></Stack>
      <Typography variant="body2" color="text.secondary" gutterBottom>JPEG, PNG, WebP, HEIC или PDF до 25 МБ.</Typography>
      {err && <Alert severity="error">{err}</Alert>}
      {q.isLoading ? <Loading /> : !q.data?.length ? <Empty title="Документов пока нет" text="Загрузите фото паспорта, справки или анализы." /> : (
        <List>{q.data.map((d) => <ListItem key={d.id} secondaryAction={<IconButton aria-label="Удалить" onClick={() => setRm(d)}><DeleteIcon /></IconButton>}><ListItemText primary={<Button onClick={() => download(`/pets/${id}/documents/${d.id}/file`, d.fileName)}>{d.fileName}</Button>} secondary={`${fmtDateTime(d.createdAt)} · ${(d.sizeBytes / 1024).toFixed(0)} КБ`} /></ListItem>)}</List>
      )}
      <Confirm open={!!rm} title="Удалить документ?" onClose={() => setRm(null)} danger confirmText="Удалить" onConfirm={async () => { await api(`/pets/${id}/documents/${rm.id}`, { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['docs', id] }); }} />
    </CardContent></Card>
  );
}

function ReportTab({ id }: { id: string }) {
  const [period, setPeriod] = useState('month');
  const q = useQuery({ queryKey: ['report', id, period], queryFn: () => api(`/pets/${id}/report?period=${period}`) });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const r = q.data;
  return (
    <>
      <TextField select label="Период" value={period} onChange={(e) => setPeriod(e.target.value)} sx={{ maxWidth: 220, mb: 2 }}>{[['week', 'Неделя'], ['month', 'Месяц'], ['quarter', 'Квартал'], ['year', 'Год'], ['all', 'Всё время']].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
      <Grid container spacing={2}>
        {[['Соблюдение лекарств', r.medicationAdherence.pct != null ? `${r.medicationAdherence.pct}%` : '—'], ['Покрытие вакцинации', r.vaccinationCoverage.pct != null ? `${r.vaccinationCoverage.pct}%` : '—'], ['Прогресс дрессировки', `${r.training.progressPct}%`], ['Время обучения', `${r.training.totalMinutes} мин`]].map(([k, v]) => (
          <Grid key={k} size={{ xs: 6, md: 3 }}><Card><CardContent><Typography color="text.secondary" variant="body2">{k}</Typography><Typography variant="h5">{v}</Typography></CardContent></Card></Grid>
        ))}
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent><Typography variant="h6">Инсайты</Typography>
          {!r.insights.length ? <Typography color="text.secondary">Всё в порядке — рекомендаций нет.</Typography> : r.insights.map((i: any) => <Alert key={i.code} severity={i.severity === 'critical' ? 'error' : i.severity === 'warning' ? 'warning' : 'success'} sx={{ mt: 1 }}>{i.text}</Alert>)}
          {r.insights.some((i: any) => i.medical) && <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>{MED_DISCLAIMER}</Typography>}
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent><Typography variant="h6">Расходы за период</Typography>
          {!r.expenses.length ? <Typography color="text.secondary">Расходов нет</Typography> : (
            <ResponsiveContainer width="100%" height={220}><PieChart><Pie data={r.expenses} dataKey="total" nameKey="nameRu" innerRadius={50} outerRadius={90} label={(e: any) => `${e.nameRu}: ${e.total} ₽`}>{r.expenses.map((e: any) => <Cell key={e.categoryId} fill={e.colorHex ?? '#ccc'} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
          )}
        </CardContent></Card></Grid>
        <Grid size={12}><Card><CardContent><Typography variant="h6">Активность по дням</Typography>
          {!r.heatmap.length ? <Typography color="text.secondary">Нет данных</Typography> : <ResponsiveContainer width="100%" height={200}><BarChart data={r.heatmap}><XAxis dataKey="date" tickFormatter={(d) => d.slice(5)} /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="score" name="Баллы активности" fill="#C8643B" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer>}
        </CardContent></Card></Grid>
      </Grid>
    </>
  );
}
