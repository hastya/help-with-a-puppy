'use client';
import { Alert, Avatar, Box, Button, Card, CardContent, Chip, IconButton, List, ListItem, ListItemText, Stack, Tooltip, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { Empty, ErrorBox, Loading, PageHeader, StatusChip } from '@/components/ui';
import { STAGE_RU, ageRu, api, fmtDate } from '@/lib/api';

/** U-05 «Сегодня»: задачи на день по всем питомцам — лекарства, прививки, кормления, взвешивание */
export default function Dashboard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['today'], queryFn: () => api('/me/today') });
  const mark = useMutation({
    mutationFn: ({ petId, id, status }: any) => api(`/pets/${petId}/administrations/${id}`, { body: { status, skipReason: status === 'skipped' ? 'Отмечено в веб-кабинете' : undefined } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['today'] }),
  });
  const feed = useMutation({ mutationFn: (petId: string) => api(`/pets/${petId}/feedings`, { body: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ['today'] }) });

  if (q.isLoading) return <Loading rows={4} />;
  if (q.error) return <ErrorBox error={q.error} onRetry={q.refetch} />;
  const pets = q.data.pets as any[];
  return (
    <>
      <PageHeader title="Сегодня" subtitle={new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })} actions={<Button variant="contained" component={Link} href="/pets/new">Добавить питомца</Button>} />
      {!pets.length && <Empty title="Добавьте первого питомца" text="Мы построим график прививок, план дрессировки и рассчитаем питание." action={<Button variant="contained" component={Link} href="/pets/new">Добавить</Button>} />}
      <Grid container spacing={3}>
        {pets.map((p) => (
          <Grid key={p.pet.id} size={{ xs: 12, lg: 6 }}>
            <Card>
              <CardContent>
                <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2 }}>
                  <Avatar sx={{ width: 56, height: 56, bgcolor: 'primary.light', fontSize: 28 }}>🐕</Avatar>
                  <Box sx={{ flexGrow: 1 }}>
                    <Typography variant="h6" component={Link} href={`/pets/${p.pet.id}`} sx={{ color: 'inherit', textDecoration: 'none' }}>{p.pet.name}</Typography>
                    <Typography variant="body2" color="text.secondary">{p.pet.breed} · {ageRu(p.pet.ageMonths)} · {p.pet.currentWeightKg ?? '—'} кг</Typography>
                  </Box>
                  <Chip color="secondary" label={STAGE_RU[p.pet.lifeStage]} />
                </Stack>
                {p.weighDue && <Alert severity="info" sx={{ mb: 1 }} action={<Button size="small" component={Link} href={`/pets/${p.pet.id}?tab=weight`}>Внести</Button>}>Пора взвесить питомца</Alert>}
                <Typography variant="subtitle2" sx={{ mt: 1 }}>Кормления: {p.feeding.done} из {p.feeding.planned}{p.feeding.gramsPerMeal ? ` · по ${p.feeding.gramsPerMeal} г` : ''}</Typography>
                <Button size="small" sx={{ mb: 1 }} disabled={feed.isPending} onClick={() => feed.mutate(p.pet.id)}>Отметить кормление</Button>
                <Typography variant="subtitle2">Лекарства</Typography>
                {!p.medications.length ? <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>На сегодня приёмов нет</Typography> : (
                  <List dense disablePadding>
                    {p.medications.map((m: any) => (
                      <ListItem key={m.id} disableGutters secondaryAction={m.status === 'pending' || m.status === 'snoozed' ? (
                        <Stack direction="row"><Tooltip title="Дано"><IconButton color="success" onClick={() => mark.mutate({ petId: p.pet.id, id: m.id, status: 'done' })}><CheckIcon /></IconButton></Tooltip>
                          <Tooltip title="Пропустить"><IconButton onClick={() => mark.mutate({ petId: p.pet.id, id: m.id, status: 'skipped' })}><CloseIcon /></IconButton></Tooltip></Stack>) : <StatusChip status={m.status} />}>
                        <ListItemText primary={`${new Date(m.scheduledAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} · ${m.name}`} secondary={m.dose} />
                      </ListItem>
                    ))}
                  </List>
                )}
                <Typography variant="subtitle2" sx={{ mt: 1 }}>Прививки на неделе</Typography>
                {!p.vaccinations.length ? <Typography variant="body2" color="text.secondary">Ближайших прививок нет</Typography> : p.vaccinations.map((v: any) => (
                  <Stack key={v.id} direction="row" justifyContent="space-between" alignItems="center" sx={{ py: 0.5 }}>
                    <Typography variant="body2">{fmtDate(v.plannedDate)} — {v.title}</Typography><StatusChip status={v.status} />
                  </Stack>
                ))}
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>
    </>
  );
}
