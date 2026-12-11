'use client';
import { Button, Card, List, ListItemButton, ListItemText, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Empty, Loading, PageHeader } from '@/components/ui';
import { api, fmtDateTime } from '@/lib/api';

/** Центр уведомлений (A-24): рассылки, напоминания, ответы поддержки */
export default function Notifications() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['inbox-full'], queryFn: () => api('/me/notifications?limit=100') });
  const readAll = async () => { await api('/me/notifications/ack', { body: { ids: q.data.items.map((n: any) => n.id), read: true } }); qc.invalidateQueries(); };
  return (
    <>
      <PageHeader title="Уведомления" actions={q.data?.unread ? <Button onClick={readAll}>Отметить все прочитанными</Button> : undefined} />
      {q.isLoading ? <Loading /> : !q.data.items.length ? <Empty title="Уведомлений нет" /> : (
        <Card><List>{q.data.items.map((n: any) => (
          <ListItemButton key={n.id} onClick={async () => { await api('/me/notifications/ack', { body: { ids: [n.id], read: true } }); qc.invalidateQueries(); }} sx={{ bgcolor: n.readAt ? undefined : 'action.hover' }}>
            <ListItemText primary={<Typography fontWeight={n.readAt ? 400 : 700}>{n.title}</Typography>} secondary={<>{n.body}<br />{fmtDateTime(n.createdAt)}</>} />
          </ListItemButton>
        ))}</List></Card>
      )}
    </>
  );
}
