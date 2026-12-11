'use client';
import { Button, Card, CardContent, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Empty, Loading, PageHeader, StatusChip } from '@/components/ui';
import { api, fmtDateTime } from '@/lib/api';

/** W-41/W-42 Обращения пользователей. Ответ отправляется пользователю push-уведомлением. */
export default function Support() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['support'], queryFn: () => api<any[]>('/admin/support') });
  const [t, setT] = useState<any>(null);
  if (q.isLoading) return <Loading />;
  return (
    <>
      <PageHeader title="Обращения" />
      {!q.data!.length ? <Empty title="Обращений нет" /> : q.data!.map((x) => (
        <Card key={x.id} sx={{ mb: 1.5 }}><CardContent>
          <Stack direction="row" justifyContent="space-between"><Typography fontWeight={600}>{x.subject}</Typography><StatusChip status={x.status} /></Stack>
          <Typography variant="caption" color="text.secondary"><Link href={`/admin/users/${x.user.id}`}>{x.user.displayName ?? x.user.emailMasked}</Link> · {fmtDateTime(x.createdAt)}</Typography>
          <Typography sx={{ mt: 1 }}>{x.message}</Typography>
          {x.reply && <Typography color="secondary.main" sx={{ mt: 1 }}>Ответ ({x.repliedBy}): {x.reply}</Typography>}
          {x.status !== 'closed' && <Button size="small" sx={{ mt: 1 }} onClick={() => setT({ ...x, reply: '' })}>Ответить</Button>}
        </CardContent></Card>
      ))}
      <Dialog open={!!t} onClose={() => setT(null)} fullWidth maxWidth="sm"><DialogTitle>Ответ на «{t?.subject}»</DialogTitle>
        <DialogContent><TextField sx={{ mt: 1 }} multiline minRows={4} label="Ответ" value={t?.reply ?? ''} onChange={(e) => setT({ ...t, reply: e.target.value })} /></DialogContent>
        <DialogActions><Button onClick={() => setT(null)}>Отмена</Button><Button variant="contained" disabled={!t?.reply} onClick={async () => { await api(`/admin/support/${t.id}`, { method: 'PATCH', body: { reply: t.reply } }); setT(null); qc.invalidateQueries({ queryKey: ['support'] }); }}>Отправить и закрыть</Button></DialogActions></Dialog>
    </>
  );
}
