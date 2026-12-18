'use client';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/EditOutlined';
import { Alert, Box, Button, Card, CardContent, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Confirm, Empty, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { parseVideoUrl } from '@/lib/video';

const EMPTY = { id: '', nameRu: '', descriptionRu: '', steps: '', videoUrl: '' };

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4b): «Навыки и план» питомца (маршруты training.controller.ts).
 *  - Свои навыки пользователя: GET/POST /training/skills/custom, PATCH/DELETE /training/skills/custom/:skillId. Название 2–60 символов, описание до 1000,
 *    не более 10 шагов по 300 символов, ссылка на видео — только Rutube или VK; до 50 навыков. Навык, уже используемый в плане или занятиях, удалить нельзя.
 *  - План питомца: GET /pets/:id/training; POST /pets/:id/training/plan/items { skillId, weekNumber, targetReps } — добавить свой навык;
 *    DELETE /pets/:id/training/plan/items/:itemId — убрать пункт. Добавлять можно только свои навыки (каталожные входят в автоплан). Если активного плана нет —
 *    сервер предложит пересобрать план (кнопка «Пересобрать план» на карточке питомца, вкладка «Дрессировка»).
 * Проверка ссылки на клиенте (lib/video.ts) уже серверной; окончательное решение за сервером.
 */
export default function TrainingPlanPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const plan = useQuery({ queryKey: ['training', id], queryFn: () => api<any>(`/pets/${id}/training`) });
  const custom = useQuery({ queryKey: ['custom-skills'], queryFn: () => api<any[]>('/training/skills/custom') });
  const [f, setF] = useState<typeof EMPTY | null>(null);
  const [rm, setRm] = useState<any>(null);
  const [rmItem, setRmItem] = useState<any>(null);
  const [add, setAdd] = useState({ skillId: '', week: '1', reps: '10' });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [dlgErr, setDlgErr] = useState<string | null>(null);
  if (plan.isLoading || custom.isLoading) return <Loading />;
  if (plan.error) return <ErrorBox error={plan.error} onRetry={plan.refetch} />;
  if (custom.error) return <ErrorBox error={custom.error} onRetry={custom.refetch} />;

  const skills: any[] = custom.data ?? [];
  const items: any[] = [...(plan.data?.plan?.items ?? [])].sort((a, b) => a.weekNumber - b.weekNumber || (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
  const inPlan = new Set(items.map((i) => i.skill.id));
  const available = skills.filter((s) => !inPlan.has(s.id));
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['training', id] }), qc.invalidateQueries({ queryKey: ['custom-skills'] })]);
  const fail = (e: unknown) => setErr((e as ApiError).message ?? 'Ошибка');

  const open = (s?: any) => { setDlgErr(null); setF(s ? { id: s.id, nameRu: s.nameRu, descriptionRu: s.descriptionRu ?? '', steps: (s.stepsRu ?? []).join('\n'), videoUrl: s.videoUrl ?? '' } : { ...EMPTY }); };

  const saveSkill = async () => {
    if (!f) return;
    setDlgErr(null);
    const name = f.nameRu.trim();
    const steps = f.steps.split('\n').map((x) => x.trim()).filter(Boolean);
    if (name.length < 2 || name.length > 60) { setDlgErr('Название навыка: от 2 до 60 символов'); return; }
    if (steps.length > 10 || steps.some((x) => x.length > 300)) { setDlgErr('Шаги: не более 10, каждый до 300 символов (каждый шаг — с новой строки)'); return; }
    if (f.videoUrl.trim() && !parseVideoUrl(f.videoUrl)) { setDlgErr('Ссылка на видео не распознана: нужна ссылка Rutube или VK Видео, например https://rutube.ru/video/<id>/'); return; }
    const body = { nameRu: name, descriptionRu: f.descriptionRu, stepsRu: steps, videoUrl: f.videoUrl.trim() || null };
    try {
      if (f.id) await api(`/training/skills/custom/${f.id}`, { method: 'PATCH', body });
      else await api('/training/skills/custom', { body });
      setF(null); await refresh(); setMsg('Навык сохранён');
    } catch (e) { setDlgErr((e as ApiError).message ?? 'Ошибка'); }
  };

  const addToPlan = async () => {
    setErr(null); setMsg(null);
    try {
      await api(`/pets/${id}/training/plan/items`, { body: { skillId: add.skillId, weekNumber: Number(add.week), targetReps: Number(add.reps) } });
      setAdd({ ...add, skillId: '' }); await refresh(); setMsg('Навык добавлен в план');
    } catch (e) { fail(e); }
  };

  return (
    <>
      <PageHeader title="Навыки и план" subtitle="Свои навыки видны только вам и не попадают в общий каталог" />
      {msg && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg}</Alert>}
      {err && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>{err}</Alert>}

      <Card sx={{ mb: 3 }}><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
          <Typography variant="h6">Мои навыки ({skills.length}/50)</Typography>
          <Button variant="contained" size="small" onClick={() => open()}>Добавить навык</Button>
        </Stack>
        {!skills.length ? <Typography color="text.secondary">Своих навыков пока нет.</Typography> : skills.map((s) => (
          <Stack key={s.id} direction="row" justifyContent="space-between" alignItems="center" sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }}>
            <Box>
              <Typography fontWeight={600}>{s.nameRu}</Typography>
              {s.descriptionRu && <Typography variant="body2" color="text.secondary">{s.descriptionRu}</Typography>}
              {s.videoUrl && <Typography variant="caption" color="text.secondary">Видео: {s.videoUrl}</Typography>}
            </Box>
            <Box sx={{ whiteSpace: 'nowrap' }}>
              <IconButton size="small" aria-label="Править" onClick={() => open(s)}><EditIcon fontSize="small" /></IconButton>
              <IconButton size="small" aria-label="Удалить" onClick={() => setRm(s)}><DeleteIcon fontSize="small" /></IconButton>
            </Box>
          </Stack>
        ))}
      </CardContent></Card>

      <Card><CardContent>
        <Typography variant="h6" gutterBottom>План питомца</Typography>
        {!plan.data?.plan ? <Empty title="Активного плана нет" text="Пересоберите план на карточке питомца, вкладка «Дрессировка»." /> : (
          <>
            {items.map((i) => (
              <Stack key={i.id} direction="row" justifyContent="space-between" alignItems="center" sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }}>
                <Typography>Неделя {i.weekNumber} · <b>{i.skill.nameRu}</b> · {i.targetReps} повторений</Typography>
                <IconButton size="small" aria-label="Убрать из плана" onClick={() => setRmItem(i)}><DeleteIcon fontSize="small" /></IconButton>
              </Stack>
            ))}
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ mt: 2 }} alignItems={{ md: 'center' }}>
              <TextField select size="small" label="Свой навык" value={add.skillId} onChange={(e) => setAdd({ ...add, skillId: e.target.value })} sx={{ minWidth: 240 }} helperText={available.length ? undefined : 'Нет свободных своих навыков'}>{available.map((s) => <MenuItem key={s.id} value={s.id}>{s.nameRu}</MenuItem>)}</TextField>
              <TextField size="small" label="Неделя (1–52)" value={add.week} onChange={(e) => setAdd({ ...add, week: e.target.value })} sx={{ width: 140 }} />
              <TextField size="small" label="Повторений (1–200)" value={add.reps} onChange={(e) => setAdd({ ...add, reps: e.target.value })} sx={{ width: 170 }} />
              <Button variant="contained" disabled={!add.skillId} onClick={addToPlan}>Добавить в план</Button>
            </Stack>
          </>
        )}
      </CardContent></Card>

      <Dialog open={!!f} onClose={() => setF(null)} fullWidth maxWidth="sm">
        <DialogTitle>{f?.id ? 'Правка навыка' : 'Новый навык'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {dlgErr && <Alert severity="error">{dlgErr}</Alert>}
          <TextField label="Название *" value={f?.nameRu ?? ''} onChange={(e) => setF({ ...f!, nameRu: e.target.value })} slotProps={{ htmlInput: { maxLength: 60 } }} />
          <TextField label="Описание" multiline minRows={2} value={f?.descriptionRu ?? ''} onChange={(e) => setF({ ...f!, descriptionRu: e.target.value })} slotProps={{ htmlInput: { maxLength: 1000 } }} />
          <TextField label="Шаги урока" multiline minRows={3} value={f?.steps ?? ''} onChange={(e) => setF({ ...f!, steps: e.target.value })} helperText="Каждый шаг — с новой строки, не более 10" />
          <TextField label="Ссылка на видео" value={f?.videoUrl ?? ''} onChange={(e) => setF({ ...f!, videoUrl: e.target.value })} helperText="Только Rutube или VK Видео, например https://rutube.ru/video/0123456789abcdef0123456789abcdef/" />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setF(null)}>Отмена</Button><Button variant="contained" onClick={saveSkill}>Сохранить</Button></DialogActions>
      </Dialog>
      <Confirm open={!!rm} danger title={`Удалить навык «${rm?.nameRu ?? ''}»?`} text="Навык, который уже есть в плане или занятиях, удалить нельзя." confirmText="Удалить" onClose={() => setRm(null)}
        onConfirm={async () => { try { await api(`/training/skills/custom/${rm.id}`, { method: 'DELETE' }); await refresh(); setMsg('Навык удалён'); } catch (e) { fail(e); } }} />
      <Confirm open={!!rmItem} danger title="Убрать навык из плана?" text="Занятия по этому навыку и прогресс останутся, пропадёт только пункт плана." confirmText="Убрать" onClose={() => setRmItem(null)}
        onConfirm={async () => { try { await api(`/pets/${id}/training/plan/items/${rmItem.id}`, { method: 'DELETE' }); await refresh(); setMsg('Пункт убран из плана'); } catch (e) { fail(e); } }} />
    </>
  );
}
