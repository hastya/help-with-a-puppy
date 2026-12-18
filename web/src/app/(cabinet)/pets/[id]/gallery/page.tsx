'use client';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/EditOutlined';
import { Alert, Box, Button, Card, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Confirm, Empty, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { api, ApiError, fmtDate } from '@/lib/api';

const MB = 1024 * 1024;
const PHOTO = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO = ['video/mp4', 'video/webm', 'video/quicktime'];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4b-2): «Галерея» питомца (маршруты pet-media.controller.ts).
 *  - GET /pets/:id/media — { total, limit, canEdit, items[] }; POST (multipart: file, caption, takenOn); PATCH /pets/:id/media/:mid { caption, takenOn }; DELETE.
 *  - Фото JPEG/PNG/WebP до 15 МБ, видео MP4/MOV/WebM до 100 МБ; до 200 файлов на питомца. Дата съёмки — не в будущем и не раньше рождения (проверяет сервер).
 *  - Менять галерею могут владелец и совладелец (флаг canEdit); файлы, загруженные администратором, помечены «от поддержки».
 *  - Ссылки url действуют около 2 часов; при истечении обновите страницу.
 */
export default function GalleryPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['pet-media', id], queryFn: () => api<any>(`/pets/${id}/media`) });
  const [up, setUp] = useState<{ file: File | null; caption: string; takenOn: string } | null>(null);
  const [upErr, setUpErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<any>(null);
  const [edit, setEdit] = useState<{ id: string; caption: string; takenOn: string } | null>(null);
  const [editErr, setEditErr] = useState<string | null>(null);
  const [rm, setRm] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} onRetry={q.refetch} />;

  const items: any[] = q.data.items ?? [];
  const canEdit: boolean = !!q.data.canEdit;
  const refresh = () => qc.invalidateQueries({ queryKey: ['pet-media', id] });

  const pick = (file?: File) => {
    setUpErr(null);
    if (!file || !up) return;
    const isPhoto = PHOTO.includes(file.type);
    const isVideo = VIDEO.includes(file.type);
    if (!isPhoto && !isVideo) { setUpErr('Допустимы фото JPEG/PNG/WebP и видео MP4/MOV/WebM'); return; }
    if (isPhoto && file.size > 15 * MB) { setUpErr('Фото не больше 15 МБ'); return; }
    if (isVideo && file.size > 100 * MB) { setUpErr('Видео не больше 100 МБ'); return; }
    setUp({ ...up, file });
  };

  const upload = async () => {
    if (!up?.file) return;
    if (items.length >= (q.data.limit ?? 200)) { setUpErr('Достигнут лимит галереи'); return; }
    setBusy(true); setUpErr(null);
    try {
      const fd = new FormData();
      fd.append('file', up.file);
      if (up.caption.trim()) fd.append('caption', up.caption.trim());
      if (up.takenOn) fd.append('takenOn', up.takenOn);
      await api(`/pets/${id}/media`, { form: fd });
      setUp(null); await refresh(); setMsg('Файл добавлен в галерею');
    } catch (e) { setUpErr((e as ApiError).message ?? 'Не удалось загрузить'); } finally { setBusy(false); }
  };

  const saveEdit = async () => {
    if (!edit) return;
    setEditErr(null);
    try {
      await api(`/pets/${id}/media/${edit.id}`, { method: 'PATCH', body: { caption: edit.caption.trim() || null, takenOn: edit.takenOn || null } });
      setEdit(null); await refresh();
    } catch (e) { setEditErr((e as ApiError).message ?? 'Ошибка'); }
  };

  return (
    <>
      <PageHeader title="Галерея" subtitle={`${items.length} из ${q.data.limit} файлов`} actions={canEdit ? <Button variant="contained" onClick={() => { setUpErr(null); setUp({ file: null, caption: '', takenOn: '' }); }}>Добавить файл</Button> : undefined} />
      {msg && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg}</Alert>}
      {err && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>{err}</Alert>}
      {!canEdit && <Alert severity="info" sx={{ mb: 2 }}>Помощник может только просматривать галерею.</Alert>}

      {!items.length ? <Empty title="В галерее пока пусто" text={canEdit ? 'Добавьте фото или видео питомца.' : undefined} /> : (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 2 }}>
          {items.map((m) => (
            <Card key={m.id} variant="outlined">
              <Box sx={{ position: 'relative', cursor: 'pointer', bgcolor: 'action.hover' }} onClick={() => setView(m)}>
                {m.kind === 'photo'
                  ? <img src={m.url} alt={m.caption ?? m.fileName} style={{ width: '100%', aspectRatio: '1 / 1', objectFit: 'cover', display: 'block' }} />
                  : <video src={m.url} muted preload="metadata" style={{ width: '100%', aspectRatio: '1 / 1', objectFit: 'cover', display: 'block' }} />}
                {m.kind === 'video' && <Chip size="small" label="видео" sx={{ position: 'absolute', left: 6, bottom: 6, bgcolor: 'background.paper' }} />}
              </Box>
              <Box sx={{ p: 1 }}>
                <Typography variant="body2" noWrap title={m.caption ?? ''}>{m.caption ?? 'Без подписи'}</Typography>
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Typography variant="caption" color="text.secondary">{m.takenOn ? fmtDate(m.takenOn) : 'дата не указана'}{m.byAdmin ? ' · от поддержки' : ''}</Typography>
                  {canEdit && (
                    <Box sx={{ whiteSpace: 'nowrap' }}>
                      <IconButton size="small" aria-label="Править" onClick={() => { setEditErr(null); setEdit({ id: m.id, caption: m.caption ?? '', takenOn: m.takenOn ?? '' }); }}><EditIcon fontSize="small" /></IconButton>
                      <IconButton size="small" aria-label="Удалить" onClick={() => setRm(m)}><DeleteIcon fontSize="small" /></IconButton>
                    </Box>
                  )}
                </Stack>
              </Box>
            </Card>
          ))}
        </Box>
      )}

      <Dialog open={!!view} onClose={() => setView(null)} fullWidth maxWidth="lg">
        <DialogContent sx={{ p: 1, textAlign: 'center' }}>
          {view?.kind === 'photo' && <img src={view.url} alt={view.caption ?? view.fileName} style={{ maxWidth: '100%', maxHeight: '80vh' }} />}
          {view?.kind === 'video' && <video src={view.url} controls autoPlay style={{ maxWidth: '100%', maxHeight: '80vh' }} />}
          {view && <Typography sx={{ mt: 1 }}>{view.caption ?? ''}{view.takenOn ? `${view.caption ? ' · ' : ''}${fmtDate(view.takenOn)}` : ''}</Typography>}
        </DialogContent>
        <DialogActions><Button onClick={() => setView(null)}>Закрыть</Button></DialogActions>
      </Dialog>

      <Dialog open={!!up} onClose={() => !busy && setUp(null)} fullWidth maxWidth="xs">
        <DialogTitle>Новый файл галереи</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {upErr && <Alert severity="error">{upErr}</Alert>}
          <Button variant="outlined" component="label" disabled={busy}>{up?.file ? up.file.name : 'Выбрать фото или видео'}<input hidden type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} /></Button>
          <Typography variant="caption" color="text.secondary">Фото JPEG/PNG/WebP до 15 МБ. Видео MP4/MOV/WebM до 100 МБ.</Typography>
          <TextField label="Подпись" value={up?.caption ?? ''} onChange={(e) => setUp({ ...up!, caption: e.target.value })} slotProps={{ htmlInput: { maxLength: 300 } }} />
          <TextField type="date" label="Дата съёмки" value={up?.takenOn ?? ''} onChange={(e) => setUp({ ...up!, takenOn: e.target.value })} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today() } }} />
        </Stack></DialogContent>
        <DialogActions><Button disabled={busy} onClick={() => setUp(null)}>Отмена</Button><Button variant="contained" disabled={busy || !up?.file} onClick={upload}>{busy ? <CircularProgress size={20} /> : 'Загрузить'}</Button></DialogActions>
      </Dialog>

      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="xs">
        <DialogTitle>Правка файла</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {editErr && <Alert severity="error">{editErr}</Alert>}
          <TextField label="Подпись" value={edit?.caption ?? ''} onChange={(e) => setEdit({ ...edit!, caption: e.target.value })} slotProps={{ htmlInput: { maxLength: 300 } }} />
          <TextField type="date" label="Дата съёмки" value={edit?.takenOn ?? ''} onChange={(e) => setEdit({ ...edit!, takenOn: e.target.value })} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today() } }} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setEdit(null)}>Отмена</Button><Button variant="contained" onClick={saveEdit}>Сохранить</Button></DialogActions>
      </Dialog>

      <Confirm open={!!rm} danger title="Удалить файл из галереи?" text="Файл будет удалён без возможности восстановления, место в хранилище освободится." confirmText="Удалить" onClose={() => setRm(null)}
        onConfirm={async () => { try { await api(`/pets/${id}/media/${rm.id}`, { method: 'DELETE' }); await refresh(); setMsg('Файл удалён'); } catch (e) { setErr((e as ApiError).message ?? 'Не удалось удалить'); } }} />
    </>
  );
}
