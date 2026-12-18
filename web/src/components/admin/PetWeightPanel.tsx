'use client';
import { Alert, Card, CardContent, Chip, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { ErrorBox, Loading } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';

const SEVERITY = { green: 'success', amber: 'warning', red: 'error' } as const;
const SOURCE_RU: Record<string, string> = { breed_norms: 'ветеринарные нормы породы (BreedNorm)', growth_curve_seed: 'таблица роста размерного класса' };
const CORRIDOR: [string, string][] = [['p3', 'p3 — нижняя граница'], ['p25', 'p25'], ['p50', 'p50 — ожидаемый вес'], ['p75', 'p75'], ['p97', 'p97 — верхняя граница']];

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.3b-2): вкладка «Вес» в карточке питомца в админке.
 * Данные — GET /admin/pets/:id/weight-analysis (admin-weight.controller.ts): вердикт (норма / избыточный вес / ожирение / недобор / критический недобор),
 * ожидаемый вес p50 с источником, коридор нормы, формула по шагам с подставленными числами и история веса (до 30 записей).
 * Если у питомца не указан текущий вес, вердикта нет — показываются только ожидаемый вес и коридор. Параметры расчёта правятся в разделе «Расчёт веса».
 */
export function PetWeightPanel({ petId }: { petId: string }) {
  const q = useQuery({ queryKey: ['admin-pet-weight', petId], queryFn: () => api<any>(`/admin/pets/${petId}/weight-analysis`) });
  if (q.isLoading) return <Loading rows={4} />;
  if (q.error) return <ErrorBox error={q.error} />;
  const a = q.data;
  const v = a.verdict;
  const w = a.currentWeightKg;

  return (
    <Stack spacing={3}>
      {v ? (
        <Alert severity={SEVERITY[v.color as keyof typeof SEVERITY] ?? 'info'}>
          <b>{v.label}</b> · отклонение от ожидаемого веса: {v.deviationPct > 0 ? '+' : ''}{v.deviationPct}% · текущий вес {w} кг, ожидается {a.expectedWeightKg} кг
        </Alert>
      ) : <Alert severity="info">У питомца не указан текущий вес — вердикт недоступен. Ожидаемый вес: {a.expectedWeightKg} кг.</Alert>}

      <Card><CardContent>
        <Typography variant="h6" gutterBottom>Коридор нормы для возраста {a.ageMonths} мес.</Typography>
        <Typography variant="body2" color="text.secondary" gutterBottom>Источник ожидаемого веса: {SOURCE_RU[a.normSource] ?? a.normSource}</Typography>
        <Stack direction="row" flexWrap="wrap" gap={1}>
          {CORRIDOR.map(([k, l]) => <Chip key={k} label={`${l}: ${a.corridor[k]} кг`} color={k === 'p50' ? 'primary' : 'default'} variant={k === 'p50' ? 'filled' : 'outlined'} />)}
        </Stack>
      </CardContent></Card>

      <Card sx={{ overflowX: 'auto' }}><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
          <Typography variant="h6">Как посчитано</Typography>
          <Typography variant="body2"><Link href="/admin/calc/weight">Параметры расчёта</Link></Typography>
        </Stack>
        <Table size="small">
          <TableHead><TableRow><TableCell>Шаг</TableCell><TableCell>Формула с числами</TableCell><TableCell>Результат</TableCell></TableRow></TableHead>
          <TableBody>{(a.formula as any[]).map((s, i) => <TableRow key={i}><TableCell>{i + 1}. {s.title}</TableCell><TableCell sx={{ maxWidth: 420 }}>{s.formula}</TableCell><TableCell><b>{s.value}</b></TableCell></TableRow>)}</TableBody>
        </Table>
      </CardContent></Card>

      <Card sx={{ overflowX: 'auto' }}><CardContent>
        <Typography variant="h6" gutterBottom>История веса</Typography>
        <Table size="small">
          <TableHead><TableRow><TableCell>Дата</TableCell><TableCell>Вес</TableCell><TableCell>Заметка</TableCell></TableRow></TableHead>
          <TableBody>{(a.history as any[]).map((h) => <TableRow key={h.id}><TableCell>{fmtDate(h.measuredAt)}</TableCell><TableCell>{h.weightKg} кг</TableCell><TableCell>{h.note ?? '—'}</TableCell></TableRow>)}</TableBody>
        </Table>
      </CardContent></Card>
    </Stack>
  );
}
