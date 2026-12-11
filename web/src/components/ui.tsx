'use client';
import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Skeleton, Stack, Typography } from '@mui/material';
import { ReactNode, useState } from 'react';
import { ApiError } from '@/lib/api';

/** Общие UI-компоненты: состояния Loading / Empty / Error (ТЗ §7: на каждом экране) */

export function Loading({ rows = 3 }: { rows?: number }) {
  return <Stack spacing={1.5}>{Array.from({ length: rows }).map((_, i) => <Skeleton key={i} variant="rounded" height={56} />)}</Stack>;
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error as ApiError;
  return (
    <Alert severity="error" action={onRetry && <Button color="inherit" onClick={onRetry}>Повторить</Button>}>
      {e?.message ?? 'Ошибка'} {e?.requestId && <Typography variant="caption" component="div">request_id: {e.requestId}</Typography>}
    </Alert>
  );
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <Box sx={{ textAlign: 'center', py: 6, px: 2 }}>
      <Typography fontSize={48} aria-hidden>🐾</Typography>
      <Typography variant="h6">{title}</Typography>
      {text && <Typography color="text.secondary" sx={{ mt: 1, mb: 2 }}>{text}</Typography>}
      {action}
    </Box>
  );
}

export function StatCard({ label, value, hint, color }: { label: string; value: ReactNode; hint?: ReactNode; color?: string }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Typography variant="body2" color="text.secondary">{label}</Typography>
        <Typography variant="h4" sx={{ my: 0.5, color }}>{value}</Typography>
        {hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}
      </CardContent>
    </Card>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={2} sx={{ mb: 3 }}>
      <Box>
        <Typography variant="h5" component="h1">{title}</Typography>
        {subtitle && <Typography color="text.secondary">{subtitle}</Typography>}
      </Box>
      {actions && <Stack direction="row" spacing={1} flexWrap="wrap">{actions}</Stack>}
    </Stack>
  );
}

const STATUS_COLOR: Record<string, 'default' | 'success' | 'warning' | 'error' | 'info' | 'primary'> = {
  done: 'success', planned: 'info', overdue: 'error', skipped: 'default', pending: 'warning', missed: 'error', snoozed: 'warning',
  active: 'success', blocked: 'error', pending_deletion: 'warning', draft: 'default', scheduled: 'info', sending: 'warning', finished: 'success', cancelled: 'default',
  learned: 'success', mastered: 'primary', in_progress: 'warning', not_started: 'default', red: 'error', orange: 'warning', yellow: 'info', green: 'success',
  verified: 'success', stale: 'warning', open: 'warning', closed: 'success', sent: 'success', inbox_only: 'info', failed: 'error',
};
const STATUS_RU: Record<string, string> = {
  done: 'Выполнено', planned: 'Запланировано', overdue: 'Просрочено', skipped: 'Пропущено', pending: 'Ожидает', missed: 'Пропущено', snoozed: 'Отложено',
  active: 'Активен', blocked: 'Заблокирован', pending_deletion: 'Удаляется', draft: 'Черновик', scheduled: 'Запланирована', sending: 'Отправляется', finished: 'Отправлена', cancelled: 'Отменена',
  learned: 'Освоен', mastered: 'Закреплён', in_progress: 'В процессе', not_started: 'Не начат', red: 'Экстренно', orange: 'В течение 24 ч', yellow: 'Наблюдение', green: 'Домашний уход',
  verified: 'Проверена', stale: 'Устарела', open: 'Открыто', closed: 'Закрыто', sent: 'Отправлено', inbox_only: 'Только в приложении', failed: 'Ошибка',
};
export function StatusChip({ status }: { status: string }) {
  return <Chip size="small" color={STATUS_COLOR[status] ?? 'default'} label={STATUS_RU[status] ?? status} />;
}

export function Confirm({ open, title, text, onClose, onConfirm, confirmText = 'Подтвердить', danger }: { open: boolean; title: string; text?: ReactNode; onClose: () => void; onConfirm: () => Promise<any> | void; confirmText?: string; danger?: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      {text && <DialogContent>{text}</DialogContent>}
      <DialogActions>
        <Button onClick={onClose}>Отмена</Button>
        <Button variant="contained" color={danger ? 'error' : 'primary'} disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } finally { setBusy(false); } }}>
          {busy ? <CircularProgress size={18} /> : confirmText}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export const MED_DISCLAIMER = 'Сервис не оказывает ветеринарные услуги и не заменяет очный осмотр.';
