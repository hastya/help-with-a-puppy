'use client';
import { Avatar, Button, Card, CardActionArea, CardContent, Chip, Stack, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Empty, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { SIZE_RU, STAGE_RU, ageRu, api } from '@/lib/api';

/** U-06 Список питомцев */
export default function Pets() {
  const q = useQuery({ queryKey: ['pets'], queryFn: () => api<any[]>('/pets') });
  return (
    <>
      <PageHeader title="Питомцы" actions={<Button variant="contained" component={Link} href="/pets/new">Добавить питомца</Button>} />
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} onRetry={q.refetch} /> : !q.data!.length ? <Empty title="Пока нет питомцев" action={<Button variant="contained" component={Link} href="/pets/new">Добавить</Button>} /> : (
        <Grid container spacing={2}>
          {q.data!.map((p) => (
            <Grid key={p.id} size={{ xs: 12, sm: 6, lg: 4 }}>
              <Card><CardActionArea component={Link} href={`/pets/${p.id}`}><CardContent>
                <Stack direction="row" spacing={2} alignItems="center">
                  <Avatar sx={{ width: 56, height: 56, bgcolor: 'secondary.light', fontSize: 28 }}>🐕</Avatar>
                  <div><Typography variant="h6">{p.name}</Typography><Typography variant="body2" color="text.secondary">{p.breed.nameRu}</Typography></div>
                </Stack>
                <Stack direction="row" spacing={1} sx={{ mt: 2 }} flexWrap="wrap" useFlexGap>
                  <Chip size="small" label={STAGE_RU[p.lifeStage]} color="primary" /><Chip size="small" label={ageRu(p.ageMonths)} /><Chip size="small" label={SIZE_RU[p.sizeClass]} /><Chip size="small" label={`${p.currentWeightKg ?? '—'} кг`} />
                </Stack>
              </CardContent></CardActionArea></Card>
            </Grid>
          ))}
        </Grid>
      )}
    </>
  );
}
