'use client';
import { Alert, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Link, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Confirm, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { hasPerm, isSuperadmin } from '@/lib/admin-access';
import { ApiError, api, fmtDateTime, uploadFile } from '@/lib/api';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.2). ДЛЯ РАЗРАБОТЧИКА: раздел админки «Соглашения» — PDF оферты (terms) и политики/ПДн (privacy) с версиями.
 * API: GET /admin/legal, POST /admin/legal/:type/versions (multipart: file, versionLabel, changeNote),
 * POST /admin/legal/versions/:id/publish, DELETE /admin/legal/versions/:id (backend: admin-legal.controller.ts).
 * Кнопки записи видны роли manager/superadmin или праву legal.edit (только удобство — права проверяет бэкенд).
 * После публикации новой версии все пользователи должны подтвердить её при следующем входе.
 */
const PDF_MAX = 20 * 1024 * 1024;
const LABEL_RE = /^[0-9]{1,3}(\.[0-9]{1,3}){0,2}$/;
const STATUS: Record<string, { label: string; color: 'default' | 'success' | 'warning' }> = {
  draft: { label: 'Черновик', color: 'warning' },
  published: { label: 'Действует', color: 'success' },
  archived: { label: 'Архив', color: 'default' },
};
const fmtSize = (b?: number | null) => (b ? (b >= 1048576 ? `${(b / 1048576).toFixed(1)} МБ` : `${Math.ceil(b / 1024)} КБ`) : '—');

export default function LegalPage() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['admin-me'], queryFn: () => api('/admin/auth/me') });
  const q = useQuery({ queryKey: ['admin-legal'], queryFn: () => api('/admin/legal') });
  const roles: string[] = me.data?.roles ?? [];
  const perms: string[] = me.data?.perms ?? [];
  const canEdit = isSuperadmin(roles) || roles.includes('manager') || hasPerm(perms, 'legal.edit');

  const [up, setUp] = useState<{ type: string; title: string } | null>(null);
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pub, setPub] = useState<any>(null);
  const [del, setDel] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-legal'] });
  const closeUp = () => { setUp(null); setLabel(''); setNote(''); setFile(null); setErr(null); };

  const submit = async () => {
    if (!up) return;
    if (!file) return setErr('Выберите PDF-файл');
    if (file.type !== 'application/pdf') return setErr('Допустим только PDF');
    if (file.size > PDF_MAX) return setErr('Файл больше 20 МБ');
    if (!LABEL_RE.test(label.trim())) return setErr('Номер версии: цифры через точку, например 1.1 или 2.0');
    setBusy(true); setErr(null);
    try {
      await uploadFile(`/admin/legal/${up.type}/versions`, file, { extra: { versionLabel: label.trim(), changeNote: note.trim() } });
      closeUp(); setMsg('Черновик создан. Проверьте PDF и опубликуйте версию.'); refresh();
    } catch (e) { setErr((e as ApiError).message); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title="Соглашения" subtitle="PDF оферты и политики обработки ПДн. Версии хранятся вечно, на них ссылаются согласия пользователей." />
      {msg && <Alert severity="success" onClose={() => setMsg(null)} sx={{ mb: 2 }}>{msg}</Alert>}
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : (
        <Stack spacing={3}>
          {q.data.items.map((d: any) => {
            const current = d.versions.find((v: any) => v.status === 'published');
            return (
              <Card key={d.id}>
                <CardContent>
                  <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={1} sx={{ mb: 2 }}>
                    <div>
                      <Typography variant="h6">{d.titleRu}</Typography>
                      <Typography variant="body2" color="text.secondary">Текущая версия: {current ? current.versionLabel : 'не опубликована'}{current && !current.previewUrl ? ' (без PDF)' : ''}</Typography>
                    </div>
                    {canEdit && <Button variant="contained" onClick={() => setUp({ type: d.type, title: d.titleRu })}>Загрузить новую версию</Button>}
                  </Stack>
                  <div style={{ overflowX: 'auto' }}>
                    <Table size="small">
                      <TableHead><TableRow><TableCell>Версия</TableCell><TableCell>Статус</TableCell><TableCell>PDF</TableCell><TableCell>Дата</TableCell><TableCell>Кто</TableCell><TableCell>Примечание</TableCell><TableCell /></TableRow></TableHead>
                      <TableBody>
                        {d.versions.map((v: any) => (
                          <TableRow key={v.id}>
                            <TableCell><b>{v.versionLabel}</b></TableCell>
                            <TableCell><Chip size="small" color={STATUS[v.status]?.color ?? 'default'} label={STATUS[v.status]?.label ?? v.status} /></TableCell>
                            <TableCell>{v.previewUrl ? <Link href={v.previewUrl} target="_blank" rel="noopener">Открыть ({fmtSize(v.sizeBytes)})</Link> : 'заглушка без PDF'}</TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDateTime(v.publishedAt ?? v.createdAt)}</TableCell>
                            <TableCell>{v.publishedByEmail ?? v.createdByEmail ?? '—'}</TableCell>
                            <TableCell sx={{ maxWidth: 280 }}>{v.changeNote ?? ''}</TableCell>
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                              {canEdit && v.status === 'draft' && <>
                                <Button size="small" onClick={() => setPub({ ...v, titleRu: d.titleRu, current })}>Опубликовать</Button>
                                <Button size="small" color="error" onClick={() => setDel(v)}>Удалить</Button>
                              </>}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </Stack>
      )}

      <Dialog open={!!up} onClose={busy ? undefined : closeUp} maxWidth="sm" fullWidth>
        <DialogTitle>{up?.title}: новая версия</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {err && <Alert severity="error">{err}</Alert>}
            <TextField label="Номер версии (например, 1.1)" value={label} onChange={(e) => setLabel(e.target.value)} />
            <TextField label="Что изменилось (необязательно)" value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={2} inputProps={{ maxLength: 1000 }} />
            <Button variant="outlined" component="label">
              {file ? `${file.name} (${fmtSize(file.size)})` : 'Выбрать PDF (до 20 МБ)'}
              <input hidden type="file" accept="application/pdf" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setErr(null); }} />
            </Button>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeUp} disabled={busy}>Отмена</Button>
          <Button variant="contained" onClick={submit} disabled={busy}>{busy ? 'Загрузка…' : 'Создать черновик'}</Button>
        </DialogActions>
      </Dialog>

      <Confirm open={!!pub} title={`Опубликовать версию ${pub?.versionLabel ?? ''}?`} confirmText="Опубликовать"
        text={<Typography>«{pub?.titleRu}»: {pub?.current ? `версия ${pub.current.versionLabel} уйдёт в архив. ` : ''}Все пользователи должны будут подтвердить новую версию при следующем входе. Отменить публикацию нельзя.</Typography>}
        onClose={() => setPub(null)}
        onConfirm={async () => { try { await api(`/admin/legal/versions/${pub.id}/publish`, { method: 'POST' }); setMsg(`Версия ${pub.versionLabel} опубликована`); refresh(); } catch (e) { setMsg(null); setErr(null); alert((e as ApiError).message); } }} />

      <Confirm open={!!del} danger title={`Удалить черновик ${del?.versionLabel ?? ''}?`} confirmText="Удалить"
        text={<Typography>Черновик и его PDF будут удалены. Опубликованные и архивные версии удалить нельзя.</Typography>}
        onClose={() => setDel(null)}
        onConfirm={async () => { try { await api(`/admin/legal/versions/${del.id}`, { method: 'DELETE' }); refresh(); } catch (e) { alert((e as ApiError).message); } }} />
    </>
  );
}
