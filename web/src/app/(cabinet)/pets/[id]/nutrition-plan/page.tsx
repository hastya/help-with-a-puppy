'use client';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { Alert, Box, Button, Card, CardContent, Chip, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableRow, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Confirm, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { api, ApiError, fmtDateTime } from '@/lib/api';

interface Row { kind: string; name: string; foodProductId: string | null; grams: string; kcal: string; times: string; note: string }
interface Form { dietType: string; goal: string; meals: string; treats: string; note: string; items: Row[] }

const GOALS: [string, string][] = [['maintain', 'Поддержание веса'], ['lose', 'Снижение веса'], ['gain', 'Набор веса']];
const NEW_ROW: Row = { kind: 'food', name: '', foodProductId: null, grams: '', kcal: '', times: '1', note: '' };
const EMPTY_FORM: Form = { dietType: 'kibble', goal: 'maintain', meals: '', treats: '', note: '', items: [{ ...NEW_ROW }] };
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const toForm = (plan: any): Form => plan ? {
  dietType: plan.dietType ?? 'kibble', goal: plan.goal ?? 'maintain', meals: plan.mealsPerDay ? String(plan.mealsPerDay) : '', treats: plan.treatsKcalPerDay == null ? '' : String(plan.treatsKcalPerDay), note: plan.note ?? '',
  items: (plan.items?.length ? plan.items : [null]).map((i: any) => i ? { kind: i.kind, name: i.name, foodProductId: i.foodProductId, grams: i.gramsPerDay == null ? '' : String(i.gramsPerDay), kcal: i.kcalPer100g == null ? '' : String(i.kcalPer100g), times: String(i.timesPerDay ?? 1), note: i.note ?? '' } : { ...NEW_ROW }),
} : EMPTY_FORM;

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4b): «План питания и кормления» (маршруты nutrition.controller.ts и pets.controller.ts).
 *  - Ручной план: GET /nutrition/dictionaries (типы питания и виды пунктов из справочника, если пуст — запасные значения сервера),
 *    GET /pets/:id/nutrition/plan (план, итоги калорийности, предупреждения), PUT — сохранить (новая версия, прежний план перестаёт быть активным), DELETE — снять план.
 *    До 20 пунктов; поля пункта: вид, название, граммов в день (0–5000), ккал на 100 г (0–1000), раз в день (1–10), примечание.
 *    Связь пункта с кормом из каталога (foodProductId) при правке сохраняется; новые пункты задаются вручную (подбор из каталога — на вкладке «Питание» карточки).
 *    Помощнику (caretaker) сервер запрещает менять план — кнопки для него скрыты.
 *  - Журнал кормлений: GET /pets/:id/feedings?from&to (за день, отменённые помечены), POST /pets/:id/feedings { grams, note }, POST /pets/:id/feedings/:fid/cancel.
 *    Добавлять кормление можно только за сегодня (сервер записывает текущее время). Калорийность рациона — ориентир, не диагноз; рацион согласуется с ветеринаром.
 * Проверки чисел на клиенте — для удобства, окончательное решение за сервером.
 */
export default function NutritionPlanPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const pet = useQuery({ queryKey: ['pet', id], queryFn: () => api<any>(`/pets/${id}`) });
  const dict = useQuery({ queryKey: ['nutrition-dict'], queryFn: () => api<any>('/nutrition/dictionaries') });
  const plan = useQuery({ queryKey: ['nutrition-plan', id], queryFn: () => api<any>(`/pets/${id}/nutrition/plan`) });
  const [form, setForm] = useState<Form | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rm, setRm] = useState(false);
  useEffect(() => { if (plan.data) setForm(toForm(plan.data.plan)); }, [plan.data]);
  if (pet.isLoading || dict.isLoading || plan.isLoading || !form) return <Loading />;
  if (plan.error) return <ErrorBox error={plan.error} onRetry={plan.refetch} />;
  if (dict.error) return <ErrorBox error={dict.error} onRetry={dict.refetch} />;

  const canEdit = pet.data?.role !== 'caretaker';
  const dietTypes: { code: string; nameRu: string }[] = dict.data?.dietTypes ?? [];
  const itemKinds: { code: string; nameRu: string }[] = dict.data?.itemKinds ?? [];
  const p = plan.data?.plan;
  const s = plan.data?.summary;
  const setRow = (i: number, patch: Partial<Row>) => setForm({ ...form, items: form.items.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  const save = async () => {
    setErr(null); setMsg(null);
    const check = (v: string, min: number, max: number, label: string) => { const n = num(v); if (n !== null && (!Number.isFinite(n) || n < min || n > max)) throw new Error(`${label}: от ${min} до ${max}`); return n; };
    try {
      if (form.items.length < 1 || form.items.length > 20) throw new Error('В плане должно быть от 1 до 20 пунктов');
      const items = form.items.map((r, i) => {
        if (!r.name.trim()) throw new Error(`Пункт ${i + 1}: укажите название`);
        return { kind: r.kind, name: r.name.trim(), foodProductId: r.foodProductId ?? undefined, gramsPerDay: check(r.grams, 0, 5000, `Пункт ${i + 1}, граммов в день`), kcalPer100g: check(r.kcal, 0, 1000, `Пункт ${i + 1}, ккал на 100 г`), timesPerDay: check(r.times, 1, 10, `Пункт ${i + 1}, раз в день`) ?? 1, note: r.note.trim() || null };
      });
      const body = { dietType: form.dietType, goal: form.goal, mealsPerDay: check(form.meals, 1, 8, 'Кормлений в день') ?? undefined, treatsKcalPerDay: check(form.treats, 0, 2000, 'Лакомства, ккал в день'), note: form.note.trim() || null, items };
      await api(`/pets/${id}/nutrition/plan`, { method: 'PUT', body });
      await Promise.all([plan.refetch(), qc.invalidateQueries({ queryKey: ['nutrition', id] })]);
      setMsg('План питания сохранён');
    } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); }
  };

  return (
    <>
      <PageHeader title="План питания и кормления" subtitle="Ручной план из нескольких пунктов и журнал кормлений" />
      {msg && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg}</Alert>}
      {err && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>{err}</Alert>}
      {!canEdit && <Alert severity="info" sx={{ mb: 2 }}>Помощник не может менять план питания — только вести журнал кормлений.</Alert>}

      <Card sx={{ mb: 3 }}><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
          <Typography variant="h6">Рацион</Typography>
          {p && <Chip size="small" label={p.manualOverride ? 'ручной план' : 'авторасчёт'} />}
        </Stack>
        {s && (
          <Box sx={{ mb: 2 }}>
            <Table size="small"><TableBody>
              <TableRow><TableCell sx={{ color: 'text.secondary', border: 0 }}>Калорийность рациона</TableCell><TableCell sx={{ border: 0 }}>{s.kcalTotal} ккал/сут ({s.gramsTotal} г)</TableCell></TableRow>
              <TableRow><TableCell sx={{ color: 'text.secondary', border: 0 }}>Расчётная норма (MER)</TableCell><TableCell sx={{ border: 0 }}>{s.merKcal ?? '—'} ккал/сут{s.deviationPct != null ? ` · отклонение ${s.deviationPct > 0 ? '+' : ''}${s.deviationPct}%` : ''}</TableCell></TableRow>
            </TableBody></Table>
            {(s.warnings ?? []).map((w: any) => <Alert key={w.code} severity="warning" sx={{ mt: 1 }}>{w.text}</Alert>)}
            {plan.data?.calc?.disclaimer && <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>{plan.data.calc.disclaimer}</Typography>}
          </Box>
        )}
        {!p && <Alert severity="info" sx={{ mb: 2 }}>Активного плана нет. Заполните пункты ниже и сохраните.</Alert>}

        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 2 }}>
          <TextField select size="small" label="Тип питания" value={form.dietType} disabled={!canEdit} onChange={(e) => setForm({ ...form, dietType: e.target.value })} sx={{ minWidth: 220 }}>{dietTypes.map((d) => <MenuItem key={d.code} value={d.code}>{d.nameRu}</MenuItem>)}</TextField>
          <TextField select size="small" label="Цель" value={form.goal} disabled={!canEdit} onChange={(e) => setForm({ ...form, goal: e.target.value })} sx={{ minWidth: 200 }}>{GOALS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
          <TextField size="small" label="Кормлений в день" value={form.meals} disabled={!canEdit} onChange={(e) => setForm({ ...form, meals: e.target.value })} helperText="Пусто — по расчёту" sx={{ width: 170 }} />
          <TextField size="small" label="Лакомства, ккал/день" value={form.treats} disabled={!canEdit} onChange={(e) => setForm({ ...form, treats: e.target.value })} sx={{ width: 190 }} />
        </Stack>

        {form.items.map((r, i) => (
          <Stack key={i} direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ mb: 1.5 }} alignItems={{ md: 'flex-start' }}>
            <TextField select size="small" label="Вид" value={r.kind} disabled={!canEdit} onChange={(e) => setRow(i, { kind: e.target.value })} sx={{ minWidth: 140 }}>{itemKinds.map((k) => <MenuItem key={k.code} value={k.code}>{k.nameRu}</MenuItem>)}</TextField>
            <TextField size="small" label="Название" value={r.name} disabled={!canEdit} onChange={(e) => setRow(i, { name: e.target.value })} sx={{ flex: 1, minWidth: 200 }} slotProps={{ htmlInput: { maxLength: 80 } }} />
            <TextField size="small" label="Грамм/день" value={r.grams} disabled={!canEdit} onChange={(e) => setRow(i, { grams: e.target.value })} sx={{ width: 120 }} />
            <TextField size="small" label="ккал/100 г" value={r.kcal} disabled={!canEdit} onChange={(e) => setRow(i, { kcal: e.target.value })} sx={{ width: 120 }} />
            <TextField size="small" label="Раз в день" value={r.times} disabled={!canEdit} onChange={(e) => setRow(i, { times: e.target.value })} sx={{ width: 110 }} />
            <TextField size="small" label="Примечание" value={r.note} disabled={!canEdit} onChange={(e) => setRow(i, { note: e.target.value })} sx={{ minWidth: 160 }} slotProps={{ htmlInput: { maxLength: 300 } }} />
            {canEdit && <IconButton aria-label="Убрать пункт" disabled={form.items.length <= 1} onClick={() => setForm({ ...form, items: form.items.filter((_, j) => j !== i) })}><DeleteIcon /></IconButton>}
          </Stack>
        ))}
        {canEdit && (
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <Button size="small" disabled={form.items.length >= 20} onClick={() => setForm({ ...form, items: [...form.items, { ...NEW_ROW }] })}>Добавить пункт</Button>
            <Button variant="contained" onClick={save}>Сохранить план</Button>
            {p && <Button color="error" onClick={() => setRm(true)}>Снять план</Button>}
          </Stack>
        )}
        <TextField fullWidth size="small" label="Комментарий к плану" value={form.note} disabled={!canEdit} onChange={(e) => setForm({ ...form, note: e.target.value })} sx={{ mt: 2 }} slotProps={{ htmlInput: { maxLength: 500 } }} />
      </CardContent></Card>

      <Feedings petId={id} />

      <Confirm open={rm} danger title="Снять план питания?" text="План станет неактивным (история сохранится). После этого снова можно сохранить автоматический расчёт на карточке питомца." confirmText="Снять" onClose={() => setRm(false)}
        onConfirm={async () => { try { await api(`/pets/${id}/nutrition/plan`, { method: 'DELETE' }); await Promise.all([plan.refetch(), qc.invalidateQueries({ queryKey: ['nutrition', id] })]); setMsg('План снят'); } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); } }} />
    </>
  );
}

function Feedings({ petId }: { petId: string }) {
  const qc = useQueryClient();
  const [day, setDay] = useState(today());
  const [grams, setGrams] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [rm, setRm] = useState<any>(null);
  const from = new Date(`${day}T00:00:00`);
  const to = new Date(from.getTime() + 86_400_000);
  const q = useQuery({ queryKey: ['feedings', petId, day], queryFn: () => api<any[]>(`/pets/${petId}/feedings?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`) });
  const isToday = day === today();
  const refresh = () => Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ['nutrition', petId] })]);
  const add = async () => {
    setErr(null);
    const g = grams.trim() === '' ? undefined : Number(grams.replace(',', '.'));
    if (g !== undefined && (!Number.isFinite(g) || g < 0 || g > 5000)) { setErr('Граммы: от 0 до 5000'); return; }
    try { await api(`/pets/${petId}/feedings`, { body: { grams: g, note: note.trim() || undefined } }); setGrams(''); setNote(''); await refresh(); } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); }
  };
  const time = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

  return (
    <Card><CardContent>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
        <Typography variant="h6">Журнал кормлений</Typography>
        <TextField type="date" size="small" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} slotProps={{ htmlInput: { max: today() } }} />
      </Stack>
      {err && <Alert severity="error" sx={{ mb: 1 }} onClose={() => setErr(null)}>{err}</Alert>}
      {isToday && (
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ mb: 2 }}>
          <TextField size="small" label="Граммы" value={grams} onChange={(e) => setGrams(e.target.value)} sx={{ width: 120 }} />
          <TextField size="small" label="Заметка" value={note} onChange={(e) => setNote(e.target.value)} sx={{ flex: 1 }} />
          <Button variant="contained" onClick={add}>Добавить кормление</Button>
        </Stack>
      )}
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} onRetry={q.refetch} /> : !q.data?.length ? <Typography color="text.secondary">За этот день кормлений нет.</Typography> : (
        q.data.map((f) => (
          <Stack key={f.id} direction="row" justifyContent="space-between" alignItems="center" sx={{ py: 1, borderBottom: 1, borderColor: 'divider', opacity: f.cancelled ? 0.55 : 1 }}>
            <Typography sx={{ textDecoration: f.cancelled ? 'line-through' : 'none' }}>{time(f.fedAt)}{f.grams != null ? ` · ${f.grams} г` : ''}{f.note ? ` · ${f.note}` : ''}</Typography>
            {f.cancelled ? <Chip size="small" label="Отменено" /> : <Button size="small" color="error" onClick={() => setRm(f)}>Отменить</Button>}
          </Stack>
        ))
      )}
      <Confirm open={!!rm} danger title="Отменить кормление?" text={rm ? `Кормление в ${fmtDateTime(rm.fedAt)} будет помечено как отменённое и не будет считаться в статистике.` : ''} confirmText="Отменить" onClose={() => setRm(null)}
        onConfirm={async () => { try { await api(`/pets/${petId}/feedings/${rm.id}/cancel`, { body: {} }); await refresh(); } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); } }} />
    </CardContent></Card>
  );
}
