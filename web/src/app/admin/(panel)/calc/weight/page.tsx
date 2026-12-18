'use client';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { Alert, Button, Card, CardContent, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ErrorBox, Loading, PageHeader } from '@/components/ui';
import { hasPerm } from '@/lib/admin-access';
import { api, ApiError } from '@/lib/api';

type Row = { m: string; f: string };
type Form = { zones: Record<string, string>; corridor: Record<string, string>; growth: Record<string, Row[]> };

const SIZES: [string, string][] = [['small', 'Мелкая (до 10 кг)'], ['medium', 'Средняя (10–25 кг)'], ['large', 'Крупная (25–40 кг)'], ['giant', 'Гигантская (более 40 кг)']];
const ZONES: [string, string][] = [['obesePct', 'Ожирение: отклонение выше, %'], ['overPct', 'Избыточный вес: отклонение выше, %'], ['underPct', 'Недобор: отклонение ниже, %'], ['criticalUnderPct', 'Критический недобор: отклонение ниже, %']];
const CORR: [string, string][] = [['p3', 'p3 (доля от p50)'], ['p25', 'p25'], ['p75', 'p75'], ['p97', 'p97']];
const ZONE_RU: Record<string, string> = { ok: 'Норма', over: 'Избыточный вес', obese: 'Ожирение', under: 'Недобор веса', critical_under: 'Критический недобор веса' };

const num = (s: string) => (String(s).trim() === '' ? NaN : Number(String(s).replace(',', '.').trim()));
const r2 = (n: number) => Math.round(n * 100) / 100;

const toForm = (p: any): Form => ({
  zones: Object.fromEntries(ZONES.map(([k]) => [k, String(p.zones[k])])),
  corridor: Object.fromEntries(CORR.map(([k]) => [k, String(p.corridor[k])])),
  growth: Object.fromEntries(SIZES.map(([s]) => [s, (p.growth[s] as [number, number][]).map(([m, f]) => ({ m: String(m), f: String(f) }))])),
});

/** Проверка на клиенте зеркалит validateWeightParams() бэкенда (domain/weight-params.ts); окончательное решение за сервером. */
function toParams(f: Form): { params?: any; error?: string } {
  const z: any = Object.fromEntries(ZONES.map(([k]) => [k, num(f.zones[k])]));
  if (![z.obesePct, z.overPct, z.underPct, z.criticalUnderPct].every(Number.isFinite)) return { error: 'Пороги отклонения: заполните все четыре числа' };
  if (!(z.overPct > 0 && z.obesePct > z.overPct && z.obesePct <= 200)) return { error: 'Пороги избытка: 0 < «избыточный вес» < «ожирение» ≤ 200 (%)' };
  if (!(z.underPct < 0 && z.criticalUnderPct < z.underPct && z.criticalUnderPct >= -90)) return { error: 'Пороги недобора: −90 ≤ «критический недобор» < «недобор» < 0 (%)' };
  const c: any = Object.fromEntries(CORR.map(([k]) => [k, num(f.corridor[k])]));
  if (![c.p3, c.p25, c.p75, c.p97].every(Number.isFinite)) return { error: 'Коридор нормы: заполните p3, p25, p75, p97' };
  if (!(c.p3 > 0 && c.p3 < c.p25 && c.p25 < 1 && c.p75 > 1 && c.p75 < c.p97 && c.p97 <= 2)) return { error: 'Коридор нормы: 0 < p3 < p25 < 1 < p75 < p97 ≤ 2' };
  const growth: any = {};
  for (const [s, label] of SIZES) {
    const rows = f.growth[s];
    if (rows.length < 2 || rows.length > 40) return { error: `Таблица роста «${label}»: от 2 до 40 точек` };
    const t = rows.map((r) => [num(r.m), num(r.f)]);
    for (let i = 0; i < t.length; i++) {
      const [m, fr] = t[i];
      if (!Number.isFinite(m) || !Number.isFinite(fr)) return { error: `Таблица «${label}», точка ${i + 1}: нужны числа` };
      if (i === 0 && m !== 0) return { error: `Таблица «${label}»: первая точка должна быть на 0 месяцев` };
      if (!(fr > 0 && fr <= 1)) return { error: `Таблица «${label}», точка ${i + 1}: доля в диапазоне (0; 1]` };
      if (i > 0 && !(m > t[i - 1][0] && fr >= t[i - 1][1])) return { error: `Таблица «${label}», точка ${i + 1}: месяцы должны расти, доля — не убывать` };
    }
    if (Math.abs(t[t.length - 1][1] - 1) > 1e-9) return { error: `Таблица «${label}»: последняя доля должна быть равна 1` };
    growth[s] = t;
  }
  return { params: { zones: z, corridor: c, growth } };
}

function fraction(t: [number, number][], ageM: number) {
  if (ageM >= t[t.length - 1][0]) return 1;
  for (let i = 1; i < t.length; i++) {
    const [m1, f1] = t[i]; const [m0, f0] = t[i - 1];
    if (ageM <= m1) return f0 + ((f1 - f0) * (ageM - m0)) / (m1 - m0);
  }
  return 1;
}

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.3b): раздел админки «Расчёт веса» (/admin/calc/weight).
 * Работает с admin-weight.controller.ts: GET /admin/calc/weight (параметры, значения по умолчанию, описание формулы),
 * PUT /admin/calc/weight { zones, corridor, growth, reason }, POST /admin/calc/weight/reset { reason }. Причина обязательна (≥5 символов), изменение пишется в аудит.
 * Права на правку — роли veterinarian/manager (и superadmin) либо право calc.edit в perms (3.3c-2: так работают роли, созданные в админке); для остальных страница только для чтения; настоящую проверку делает бэкенд.
 * «Проверка на примере» считает на клиенте по текущим (ещё не сохранённым) значениям формы теми же формулами, что и domain/weight-params.ts
 * (доля роста по таблице → p50 → коридор → отклонение → зона); ветеринарные нормы породы (BreedNorm) здесь не учитываются.
 * ВАЖНО: мобильное приложение считает вес локально (PetCalc.kt) со своими константами — подключение к этим параметрам в этапе 4.
 */
export default function WeightCalcPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['calc-weight'], queryFn: () => api<any>('/admin/calc/weight') });
  const me = useQuery({ queryKey: ['admin-me'], queryFn: () => api('/admin/auth/me') });
  const [form, setForm] = useState<Form | null>(null);
  const [saveDlg, setSaveDlg] = useState<string | null>(null);
  const [resetDlg, setResetDlg] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ex, setEx] = useState({ adult: '30', age: '6', size: 'medium', weight: '15' });
  useEffect(() => { if (q.data) setForm(toForm(q.data.params)); }, [q.data]);
  if (q.isLoading || !form) return <Loading rows={5} />;
  if (q.error) return <ErrorBox error={q.error} />;

  const roles: string[] = me.data?.roles ?? [];
  const perms: string[] = me.data?.perms ?? [];
  const canEdit = roles.some((r) => ['superadmin', 'manager', 'veterinarian'].includes(r)) || hasPerm(perms, 'calc.edit');
  const check = toParams(form);
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(q.data.params));
  const setZ = (k: string, v: string) => setForm({ ...form, zones: { ...form.zones, [k]: v } });
  const setC = (k: string, v: string) => setForm({ ...form, corridor: { ...form.corridor, [k]: v } });
  const setRow = (s: string, i: number, k: 'm' | 'f', v: string) => setForm({ ...form, growth: { ...form.growth, [s]: form.growth[s].map((r, j) => (j === i ? { ...r, [k]: v } : r)) } });
  const addRow = (s: string) => setForm({ ...form, growth: { ...form.growth, [s]: [...form.growth[s], { m: '', f: '' }] } });
  const delRow = (s: string, i: number) => setForm({ ...form, growth: { ...form.growth, [s]: form.growth[s].filter((_, j) => j !== i) } });

  const done = async (fn: () => Promise<any>, ok: string) => {
    setErr(null);
    try { await fn(); setMsg(ok); await qc.invalidateQueries({ queryKey: ['calc-weight'] }); return true; } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); return false; }
  };

  const adult = num(ex.adult); const age = num(ex.age); const w = num(ex.weight);
  let preview: any = null;
  if (check.params && adult > 0 && age >= 0) {
    const t = check.params.growth[ex.size] as [number, number][];
    const fr = fraction(t, age);
    const p50 = age >= t[t.length - 1][0] ? adult : Math.max(0.1, adult * fr);
    const c = check.params.corridor; const z = check.params.zones;
    const dev = Number.isFinite(w) && w > 0 ? ((w - p50) / p50) * 100 : null;
    const zone = dev == null ? null : dev > z.obesePct ? 'obese' : dev > z.overPct ? 'over' : dev < z.criticalUnderPct ? 'critical_under' : dev < z.underPct ? 'under' : 'ok';
    preview = { fr, p50, corridor: { p3: p50 * c.p3, p25: p50 * c.p25, p75: p50 * c.p75, p97: p50 * c.p97 }, dev, zone };
  }

  return (
    <>
      <PageHeader title="Расчёт веса питомца" subtitle="Пороги отклонения, коридор нормы и таблицы роста. Изменения сразу влияют на расчёт в web и админке"
        actions={canEdit && <><Button variant="outlined" onClick={() => setForm(toForm(q.data.defaults))}>Подставить значения по умолчанию</Button><Button variant="outlined" color="warning" onClick={() => setResetDlg('')}>Сбросить в базе</Button><Button variant="contained" disabled={!dirty || !!check.error} onClick={() => setSaveDlg('')}>Сохранить</Button></>} />
      {msg && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg}</Alert>}
      {err && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>{err}</Alert>}
      {!canEdit && <Alert severity="info" sx={{ mb: 2 }}>Ваша роль может только просматривать параметры. Править их могут ветеринар и менеджер.</Alert>}
      <Alert severity="warning" sx={{ mb: 2 }}>Мобильное приложение пока считает вес локально со своими константами: правки здесь его не меняют (подключение — этап 4).</Alert>
      <Card sx={{ mb: 3 }}><CardContent>
        <Typography variant="h6" gutterBottom>Как считается</Typography>
        {(q.data.description as string[]).map((d, i) => <Typography key={i} variant="body2" paragraph sx={{ mb: 1 }}>{i + 1}. {d}</Typography>)}
      </CardContent></Card>
      {check.error && <Alert severity="error" sx={{ mb: 2 }}>{check.error}</Alert>}

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent>
          <Typography variant="h6" gutterBottom>Пороги отклонения от p50</Typography>
          <Stack spacing={2}>{ZONES.map(([k, l]) => <TextField key={k} label={l} value={form.zones[k]} disabled={!canEdit} onChange={(e) => setZ(k, e.target.value)} helperText={`По умолчанию: ${q.data.defaults.zones[k]}`} />)}</Stack>
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 6 }}><Card><CardContent>
          <Typography variant="h6" gutterBottom>Коридор нормы (коэффициенты к p50)</Typography>
          <Stack spacing={2}>{CORR.map(([k, l]) => <TextField key={k} label={l} value={form.corridor[k]} disabled={!canEdit} onChange={(e) => setC(k, e.target.value)} helperText={`По умолчанию: ${q.data.defaults.corridor[k]}`} />)}</Stack>
        </CardContent></Card></Grid>

        {SIZES.map(([s, label]) => (
          <Grid key={s} size={{ xs: 12, md: 6 }}><Card><CardContent>
            <Stack direction="row" justifyContent="space-between" alignItems="center"><Typography variant="h6">Рост: {label}</Typography>{canEdit && <Button size="small" onClick={() => addRow(s)}>Добавить точку</Button>}</Stack>
            <Table size="small"><TableHead><TableRow><TableCell>Возраст, мес</TableCell><TableCell>Доля взрослого веса</TableCell><TableCell /></TableRow></TableHead>
              <TableBody>{form.growth[s].map((r, i) => (
                <TableRow key={i}>
                  <TableCell><TextField size="small" sx={{ width: 90 }} value={r.m} disabled={!canEdit} onChange={(e) => setRow(s, i, 'm', e.target.value)} /></TableCell>
                  <TableCell><TextField size="small" sx={{ width: 110 }} value={r.f} disabled={!canEdit} onChange={(e) => setRow(s, i, 'f', e.target.value)} /></TableCell>
                  <TableCell align="right">{canEdit && <IconButton size="small" aria-label="Убрать точку" onClick={() => delRow(s, i)}><DeleteIcon fontSize="small" /></IconButton>}</TableCell>
                </TableRow>
              ))}</TableBody></Table>
            <Typography variant="caption" color="text.secondary">Первая точка — 0 месяцев, последняя доля — 1. Между точками значение интерполируется.</Typography>
          </CardContent></Card></Grid>
        ))}

        <Grid size={12}><Card><CardContent>
          <Typography variant="h6" gutterBottom>Проверка на примере (по текущим значениям формы, до сохранения)</Typography>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 2 }}>
            <TextField label="Взрослый вес породы, кг" value={ex.adult} onChange={(e) => setEx({ ...ex, adult: e.target.value })} />
            <TextField label="Возраст, мес" value={ex.age} onChange={(e) => setEx({ ...ex, age: e.target.value })} />
            <TextField select label="Размерный класс" value={ex.size} onChange={(e) => setEx({ ...ex, size: e.target.value })} sx={{ minWidth: 220 }}>{SIZES.map(([s, l]) => <MenuItem key={s} value={s}>{l}</MenuItem>)}</TextField>
            <TextField label="Текущий вес, кг" value={ex.weight} onChange={(e) => setEx({ ...ex, weight: e.target.value })} />
          </Stack>
          {preview ? (
            <Stack spacing={0.5}>
              <Typography>Доля взрослого веса: <b>{r2(preview.fr)}</b> → ожидаемый вес p50: <b>{r2(preview.p50)} кг</b></Typography>
              <Typography>Коридор: p3 {r2(preview.corridor.p3)} / p25 {r2(preview.corridor.p25)} / p50 {r2(preview.p50)} / p75 {r2(preview.corridor.p75)} / p97 {r2(preview.corridor.p97)} кг</Typography>
              {preview.dev != null && <Typography>Отклонение: <b>{r2(preview.dev)}%</b> → <b>{ZONE_RU[preview.zone]}</b></Typography>}
            </Stack>
          ) : <Typography color="text.secondary">Исправьте ошибки в форме или заполните взрослый вес и возраст.</Typography>}
          <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>Ветеринарные нормы породы (BreedNorm) в этот пример не входят: если они загружены, для этой породы p50 берётся из них.</Typography>
        </CardContent></Card></Grid>
      </Grid>

      <Dialog open={saveDlg !== null} onClose={() => setSaveDlg(null)} fullWidth maxWidth="xs">
        <DialogTitle>Сохранить параметры расчёта</DialogTitle>
        <DialogContent><TextField sx={{ mt: 1 }} fullWidth multiline minRows={2} label="Причина изменения (обязательно)" value={saveDlg ?? ''} onChange={(e) => setSaveDlg(e.target.value)} helperText="Попадёт в журнал аудита вместе со старыми и новыми значениями" /></DialogContent>
        <DialogActions><Button onClick={() => setSaveDlg(null)}>Отмена</Button>
          <Button variant="contained" disabled={(saveDlg ?? '').trim().length < 5 || !check.params} onClick={async () => { if (await done(() => api('/admin/calc/weight', { method: 'PUT', body: { ...check.params, reason: saveDlg } }), 'Параметры сохранены')) setSaveDlg(null); }}>Сохранить</Button></DialogActions>
      </Dialog>

      <Dialog open={resetDlg !== null} onClose={() => setResetDlg(null)} fullWidth maxWidth="xs">
        <DialogTitle>Сброс к значениям по умолчанию</DialogTitle>
        <DialogContent><Alert severity="warning" sx={{ mb: 2 }}>Все сохранённые изменения будут заменены заводскими параметрами в базе.</Alert>
          <TextField fullWidth multiline minRows={2} label="Причина (обязательно)" value={resetDlg ?? ''} onChange={(e) => setResetDlg(e.target.value)} /></DialogContent>
        <DialogActions><Button onClick={() => setResetDlg(null)}>Отмена</Button>
          <Button variant="contained" color="warning" disabled={(resetDlg ?? '').trim().length < 5} onClick={async () => { if (await done(() => api('/admin/calc/weight/reset', { body: { reason: resetDlg } }), 'Параметры сброшены')) setResetDlg(null); }}>Сбросить</Button></DialogActions>
      </Dialog>
    </>
  );
}
