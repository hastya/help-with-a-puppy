'use client';
import { Card, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TextField } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ErrorBox, Loading, PageHeader } from '@/components/ui';
import { SIZE_RU, STAGE_RU, ageRu, api, fmtDate } from '@/lib/api';

/** W-07 Питомцы (поддержка, ветеринар, менеджер) */
export default function AdminPets() {
  const router = useRouter();
  const [q, setQ] = useState(''); const [s, setS] = useState(''); const [stage, setStage] = useState(''); const [page, setPage] = useState(0);
  const r = useQuery({ queryKey: ['admin-pets', s, stage, page], queryFn: () => api(`/admin/pets?q=${encodeURIComponent(s)}&lifeStage=${stage}&page=${page + 1}`) });
  return (
    <>
      <PageHeader title="Питомцы" />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2 }}>
        <TextField label="Кличка" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (setS(q), setPage(0))} />
        <TextField select label="Стадия" value={stage} onChange={(e) => { setStage(e.target.value); setPage(0); }} sx={{ minWidth: 180 }}><MenuItem value="">Все</MenuItem>{Object.entries(STAGE_RU).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}</TextField>
      </Stack>
      {r.isLoading ? <Loading /> : r.error ? <ErrorBox error={r.error} /> : (
        <Card sx={{ overflowX: 'auto' }}><Table><TableHead><TableRow><TableCell>Кличка</TableCell><TableCell>Порода</TableCell><TableCell>Возраст</TableCell><TableCell>Стадия</TableCell><TableCell>Размер</TableCell><TableCell>Вес</TableCell><TableCell>Владелец</TableCell><TableCell>Создан</TableCell></TableRow></TableHead>
          <TableBody>{r.data.items.map((p: any) => <TableRow key={p.id} hover sx={{ cursor: 'pointer' }} onClick={() => router.push(`/admin/pets/${p.id}`)}><TableCell>{p.name}</TableCell><TableCell>{p.breed.nameRu}</TableCell><TableCell>{ageRu(p.ageMonths)}</TableCell><TableCell>{STAGE_RU[p.lifeStage]}</TableCell><TableCell>{SIZE_RU[p.sizeClass]}</TableCell><TableCell>{p.currentWeightKg} кг</TableCell><TableCell>{p.owner.displayName ?? p.owner.emailMasked}</TableCell><TableCell>{fmtDate(p.createdAt)}</TableCell></TableRow>)}</TableBody></Table>
          <TablePagination component="div" count={r.data.total} page={page} rowsPerPage={r.data.pageSize} rowsPerPageOptions={[]} onPageChange={(_, p) => setPage(p)} labelDisplayedRows={({ from, to, count }) => `${from}–${to} из ${count}`} />
        </Card>
      )}
    </>
  );
}
