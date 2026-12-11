'use client';
import { Card, Stack, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TextField } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Loading, PageHeader } from '@/components/ui';
import { api, fmtDateTime } from '@/lib/api';

/** W-49 Журнал аудита (хранение 3 года). Все изменения из админки, раскрытие ПДн, рассылки. */
export default function Audit() {
  const [action, setAction] = useState(''); const [s, setS] = useState(''); const [page, setPage] = useState(0);
  const q = useQuery({ queryKey: ['audit', s, page], queryFn: () => api(`/admin/audit?action=${encodeURIComponent(s)}&page=${page + 1}`) });
  return (
    <>
      <PageHeader title="Журнал аудита" />
      <Stack direction="row" sx={{ mb: 2 }}><TextField label="Действие (например, pii.unmask)" value={action} onChange={(e) => setAction(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (setS(action), setPage(0))} sx={{ maxWidth: 400 }} /></Stack>
      {q.isLoading ? <Loading /> : (
        <Card sx={{ overflowX: 'auto' }}><Table size="small"><TableHead><TableRow><TableCell>Время</TableCell><TableCell>Кто</TableCell><TableCell>Действие</TableCell><TableCell>Объект</TableCell><TableCell>Причина / детали</TableCell><TableCell>IP</TableCell></TableRow></TableHead>
          <TableBody>{q.data.items.map((a: any) => <TableRow key={a.id}><TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDateTime(a.createdAt)}</TableCell><TableCell>{a.actorEmail ?? `${a.actorType} ${a.actorId?.slice(0, 8) ?? ''}`}</TableCell><TableCell><code>{a.action}</code></TableCell><TableCell>{a.entityType} {a.entityId?.slice(0, 8)}</TableCell><TableCell sx={{ maxWidth: 360 }}>{a.reason ?? (a.diff ? <code style={{ fontSize: 11 }}>{JSON.stringify(a.diff).slice(0, 140)}</code> : '')}</TableCell><TableCell>{a.ip}</TableCell></TableRow>)}</TableBody></Table>
          <TablePagination component="div" count={q.data.total} page={page} rowsPerPage={q.data.pageSize} rowsPerPageOptions={[]} onPageChange={(_, p) => setPage(p)} labelDisplayedRows={({ from, to, count }) => `${from}–${to} из ${count}`} />
        </Card>
      )}
    </>
  );
}
