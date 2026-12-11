'use client';
import { Card, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TextField } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ErrorBox, Loading, PageHeader, StatusChip } from '@/components/ui';
import { api, fmtDate, fmtDateTime } from '@/lib/api';

/** W-04 Пользователи. Email маскирован; поиск — по точному email, имени, кличке питомца или ID. */
export default function Users() {
  const router = useRouter();
  const [q, setQ] = useState(''); const [search, setSearch] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(0);
  const r = useQuery({ queryKey: ['admin-users', search, status, page], queryFn: () => api(`/admin/users?q=${encodeURIComponent(search)}&status=${status}&page=${page + 1}`) });
  return (
    <>
      <PageHeader title="Пользователи" />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2 }}>
        <TextField label="Поиск: email, имя, кличка, ID" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (setSearch(q), setPage(0))} />
        <TextField select label="Статус" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} sx={{ minWidth: 200 }}><MenuItem value="">Все</MenuItem><MenuItem value="active">Активные</MenuItem><MenuItem value="blocked">Заблокированные</MenuItem><MenuItem value="pending_deletion">Удаляются</MenuItem></TextField>
      </Stack>
      {r.isLoading ? <Loading /> : r.error ? <ErrorBox error={r.error} /> : (
        <Card sx={{ overflowX: 'auto' }}>
          <Table><TableHead><TableRow><TableCell>Пользователь</TableCell><TableCell>Email</TableCell><TableCell>Регион</TableCell><TableCell>Питомцев</TableCell><TableCell>Статус</TableCell><TableCell>Регистрация</TableCell><TableCell>Активность</TableCell></TableRow></TableHead>
            <TableBody>{r.data.items.map((u: any) => (
              <TableRow key={u.id} hover sx={{ cursor: 'pointer' }} onClick={() => router.push(`/admin/users/${u.id}`)}>
                <TableCell>{u.displayName ?? '—'}{!u.onboardingCompleted && <StatusChip status="draft" />}</TableCell><TableCell>{u.emailMasked}</TableCell><TableCell>{u.regionCode ?? '—'}</TableCell><TableCell>{u.petsCount}</TableCell><TableCell><StatusChip status={u.status} /></TableCell><TableCell>{fmtDate(u.createdAt)}</TableCell><TableCell>{fmtDateTime(u.lastActiveAt)}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
          <TablePagination component="div" count={r.data.total} page={page} rowsPerPage={r.data.pageSize} rowsPerPageOptions={[]} onPageChange={(_, p) => setPage(p)} labelDisplayedRows={({ from, to, count }) => `${from}–${to} из ${count}`} />
        </Card>
      )}
    </>
  );
}
