'use client';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Link as MLink, List, ListItem, ListItemText, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { ReactNode, useState } from 'react';
import { ApiError, api, tokens } from '@/lib/api';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.2). ДЛЯ РАЗРАБОТЧИКА: повторное подтверждение соглашений в кабинете.
 * Пока есть неподтверждённая новая версия оферты или политики (GET /me/consents/required), поверх кабинета показывается
 * диалог, который нельзя закрыть без решения: «Принять» (POST /me/consents/accept) или «Не согласен» → выбор
 * «Выйти» или «Удалить аккаунт» (POST /me/delete, как в настройках). Если запрос required закончился ошибкой — диалог
 * не показывается (кабинет не блокируется из-за сбоя сети); серверная сторона факт согласия всё равно фиксирует.
 */
export function LegalGate({ onLogout, children }: { onLogout: () => Promise<void> | void; children: ReactNode }) {
  const qc = useQueryClient();
  const router = useRouter();
  const q = useQuery({ queryKey: ['legal-required'], queryFn: () => api<{ items: any[] }>('/me/consents/required'), staleTime: 0 });
  const [agree, setAgree] = useState(false);
  const [decline, setDecline] = useState(false);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const items = q.data?.items ?? [];
  const open = items.length > 0;

  const accept = async () => {
    setBusy(true); setErr(null);
    try {
      await api('/me/consents/accept', { body: { types: items.map((d) => d.type), source: 'web' } });
      setAgree(false); setDecline(false);
      await qc.invalidateQueries({ queryKey: ['legal-required'] });
    } catch (e) { setErr((e as ApiError).message); } finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true); setErr(null);
    try { await api('/me/delete', { body: { confirm: word } }); tokens.set('user', null); router.replace('/'); }
    catch (e) { setErr((e as ApiError).message); setBusy(false); }
  };

  return (
    <>
      {children}
      <Dialog open={open} maxWidth="sm" fullWidth disableEscapeKeyDown>
        <DialogTitle>{decline ? 'Без согласия продолжить нельзя' : 'Обновлены документы'}</DialogTitle>
        <DialogContent>
          {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
          {!decline ? (
            <Stack spacing={1}>
              <Typography>Опубликованы новые версии документов. Чтобы продолжить, ознакомьтесь и подтвердите их.</Typography>
              <List dense>
                {items.map((d) => (
                  <ListItem key={d.type} disableGutters>
                    <ListItemText
                      primary={<MLink href={d.fileUrl ?? `/${d.type}`} target="_blank" rel="noopener">{d.titleRu}</MLink>}
                      secondary={`Версия ${d.versionLabel}`} />
                  </ListItem>
                ))}
              </List>
              <FormControlLabel control={<Checkbox checked={agree} onChange={(e) => setAgree(e.target.checked)} />} label={<Typography variant="body2">Я ознакомился с документами и принимаю их</Typography>} />
            </Stack>
          ) : (
            <Stack spacing={2}>
              <Typography>Вы можете выйти из аккаунта и вернуться позже или запросить удаление аккаунта. Удаление выполняется через 30 дней; если войдёте раньше — удаление отменится.</Typography>
              <TextField label="Для удаления введите УДАЛИТЬ" value={word} onChange={(e) => setWord(e.target.value)} />
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          {!decline ? (
            <>
              <Button onClick={() => setDecline(true)} disabled={busy}>Не согласен</Button>
              <Button variant="contained" onClick={accept} disabled={!agree || busy}>Принять</Button>
            </>
          ) : (
            <>
              <Button onClick={() => { setDecline(false); setWord(''); setErr(null); }} disabled={busy}>Назад</Button>
              <Button onClick={() => onLogout()} disabled={busy}>Выйти</Button>
              <Button color="error" variant="contained" onClick={remove} disabled={word !== 'УДАЛИТЬ' || busy}>Удалить аккаунт</Button>
            </>
          )}
        </DialogActions>
      </Dialog>
    </>
  );
}
