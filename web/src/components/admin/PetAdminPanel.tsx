'use client';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/EditOutlined';
import { Alert, Autocomplete, Button, Card, CardActions, CardContent, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AvatarUploader } from '@/components/AvatarUploader';
import { Confirm } from '@/components/ui';
import { api, ApiError, fmtDate, uploadFile } from '@/lib/api';

const MB = 1024 * 1024;
const PHOTO = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO = ['video/mp4', 'video/webm', 'video/quicktime'];
const SCOPES: [string, string][] = [
  ['vaccinations', 'Прививки: все статусы станут «запланировано», даты прививок очистятся'],
  ['nutrition', 'Питание: планы деактивируются, журнал кормлений удалится'],
  ['training', 'Дрессировка: удалятся занятия и прогресс по навыкам (план останется)'],
];

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.2b): вкладка «Управление» в карточке питомца в админке.
 * Маршруты admin-files.controller.ts и admin-users-v020.controller.ts:
 *  - аватар: POST/DELETE /admin/pets/:id/avatar;
 *  - владелец: PATCH /admin/pets/:id/owner { ownerUserId | null, reason } — привязка, перепривязка, отвязка (питомец без владельца виден только админу);
 *    поиск пользователя — GET /admin/users?q= (по точному email, имени, кличке питомца или id);
 *  - галерея: GET/POST /admin/pets/:id/media, PATCH/DELETE .../:mid — фото ≤15 МБ и видео MP4/MOV/WebM ≤100 МБ, подпись до 300 символов,
 *    дата съёмки (не в будущем и не раньше рождения), лимит 200 файлов; галерея может быть пустой (приюты);
 *  - сброс данных: POST /admin/pets/:id/reset { scope, confirm: true, reason };
 *  - удаление: DELETE /admin/pets/:id { confirm: 'DELETE', reason } — необратимо, только роль manager.
 * Длительность видео сервер не проверяет. Ссылки на файлы подписаны и ограничены по времени (фото 10 мин, видео 1 ч) — при просрочке обновите страницу.
 *
 * [v0.2.0, правка текста] ИЗМЕНЕНО: в диалоге удаления питомца убрана фраза «файлы пока не очищаются»: файлы (аватар, галерея,
 * файлы занятий) удаляет ночная задача storage-sweeper в 03:30, примерно через сутки после удаления записи.
 */
export function PetAdminPanel({ id, name, avatarUrl, owner, onChanged }: {
  id: string; name: string; avatarUrl?: string | null; owner: { id: string; displayName?: string | null; emailMasked?: string | null } | null; onChanged: () => void;
}) {
  const router = useRouter();
  const me = useQuery({ queryKey: ['admin-me'], queryFn: () => api('/admin/auth/me') });
  const roles: string[] = me.data?.roles ?? [];
  const isManager = roles.includes('superadmin') || roles.includes('manager');
  const media = useQuery({ queryKey: ['admin-pet-media', id], queryFn: () => api<any>(`/admin/pets/${id}/media`) });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ownerDlg, setOwnerDlg] = useState<{ mode: 'bind' | 'unbind'; user: any; q: string; reason: string } | null>(null);
  const [up, setUp] = useState<{ file: File | null; caption: string; takenOn: string } | null>(null);
  const [upBusy, setUpBusy] = useState(false);
  const [mEdit, setMEdit] = useState<any>(null);
  const [mDel, setMDel] = useState<any>(null);
  const [reset, setReset] = useState<{ scope: string; reason: string; confirm: boolean } | null>(null);
  const [del, setDel] = useState<{ reason: string; confirm: string } | null>(null);

  const found = useQuery({
    queryKey: ['admin-user-search', ownerDlg?.q], enabled: (ownerDlg?.q.length ?? 0) >= 2,
    queryFn: () => api<any>(`/admin/users?q=${encodeURIComponent(ownerDlg!.q)}&pageSize=10`),
  });

  const run = async (fn: () => Promise<any>, ok: string) => {
    setErr(null);
    try { await fn(); setMsg(ok); onChanged(); return true; } catch (e) { setErr((e as ApiError).message ?? 'Ошибка'); return false; }
  };
  const refreshMedia = () => media.refetch();

  const pickFile = (f?: File) => {
    if (!f) return;
    const isPhoto = PHOTO.includes(f.type);
    const isVideo = VIDEO.includes(f.type);
    if (!isPhoto && !isVideo) { setErr('Допустимы фото JPEG/PNG/WebP и видео MP4/MOV/WebM'); return; }
    if (isPhoto && f.size > 15 * MB) { setErr('Фото: не более 15 МБ'); return; }
    if (isVideo && f.size > 100 * MB) { setErr('Видео: не более 100 МБ'); return; }
    setErr(null); setUp({ file: f, caption: '', takenOn: '' });
  };
  const upload = async () => {
    if (!up?.file) return;
    setUpBusy(true); setErr(null);
    try {
      const extra: Record<string, string> = {};
      if (up.caption.trim()) extra.caption = up.caption.trim();
      if (up.takenOn) extra.takenOn = up.takenOn;
      await uploadFile(`/admin/pets/${id}/media`, up.file, { realm: 'admin', extra });
      setUp(null); setMsg('Файл добавлен в галерею'); refreshMedia();
    } catch (e) { setErr((e as ApiError).message ?? 'Не удалось загрузить файл'); } finally { setUpBusy(false); }
  };

  return (
    <Stack spacing={3}>
      {msg && <Alert severity="success" onClose={() => setMsg(null)}>{msg}</Alert>}
      {err && <Alert severity="error" onClose={() => setErr(null)}>{err}</Alert>}

      <Card><CardContent>
        <Typography variant="h6" gutterBottom>Аватар питомца</Typography>
        <AvatarUploader name={name} src={avatarUrl} uploadPath={`/admin/pets/${id}/avatar`} realm="admin" onChange={onChanged} />
      </CardContent></Card>

      <Card><CardContent>
        <Typography variant="h6" gutterBottom>Владелец</Typography>
        <Stack spacing={2} alignItems="flex-start">
          <Typography>{owner ? <>Текущий владелец: <Link href={`/admin/users/${owner.id}`}>{owner.displayName ?? owner.emailMasked}</Link></> : 'У питомца нет владельца — он виден только администратору'}</Typography>
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" onClick={() => setOwnerDlg({ mode: 'bind', user: null, q: '', reason: '' })}>{owner ? 'Перепривязать' : 'Привязать к пользователю'}</Button>
            {owner && <Button variant="outlined" color="warning" onClick={() => setOwnerDlg({ mode: 'unbind', user: null, q: '', reason: '' })}>Отвязать</Button>}
          </Stack>
        </Stack>
      </CardContent></Card>

      <Card><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h6">Галерея {media.data ? `(${media.data.total} из ${media.data.limit})` : ''}</Typography>
          <Button variant="contained" component="label">Добавить фото или видео<input hidden type="file" accept={[...PHOTO, ...VIDEO].join(',')} onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} /></Button>
        </Stack>
        {media.isLoading ? <CircularProgress size={24} /> : media.data?.items.length === 0 ? <Typography color="text.secondary">Галерея пуста — для питомцев из приютов это нормально</Typography> : (
          <Stack direction="row" flexWrap="wrap" gap={2}>
            {media.data?.items.map((m: any) => (
              <Card key={m.id} variant="outlined" sx={{ width: 220 }}>
                {m.kind === 'video'
                  ? <video src={m.url} controls preload="metadata" style={{ width: '100%', height: 140, objectFit: 'cover', background: '#000' }} />
                  : <img src={m.url} alt={m.caption ?? m.fileName} loading="lazy" style={{ width: '100%', height: 140, objectFit: 'cover' }} />}
                <CardContent sx={{ py: 1 }}>
                  <Typography variant="body2" noWrap>{m.caption ?? m.fileName}</Typography>
                  <Typography variant="caption" color="text.secondary">{m.takenOn ? fmtDate(m.takenOn) : 'без даты'} · {(m.sizeBytes / MB).toFixed(1)} МБ</Typography>
                </CardContent>
                <CardActions sx={{ justifyContent: 'flex-end', pt: 0 }}>
                  <IconButton size="small" aria-label="Изменить" onClick={() => setMEdit({ id: m.id, caption: m.caption ?? '', takenOn: m.takenOn ?? '' })}><EditIcon fontSize="small" /></IconButton>
                  <IconButton size="small" aria-label="Удалить" onClick={() => setMDel(m)}><DeleteIcon fontSize="small" /></IconButton>
                </CardActions>
              </Card>
            ))}
          </Stack>
        )}
      </CardContent></Card>

      <Card><CardContent>
        <Typography variant="h6" gutterBottom>Опасная зона</Typography>
        <Stack spacing={2} alignItems="flex-start">
          <Button variant="outlined" color="warning" onClick={() => setReset({ scope: 'vaccinations', reason: '', confirm: false })}>Сбросить данные раздела…</Button>
          {isManager && <Button variant="outlined" color="error" onClick={() => setDel({ reason: '', confirm: '' })}>Удалить питомца из базы</Button>}
        </Stack>
      </CardContent></Card>

      <Dialog open={!!ownerDlg} onClose={() => setOwnerDlg(null)} fullWidth maxWidth="sm">
        <DialogTitle>{ownerDlg?.mode === 'unbind' ? 'Отвязать питомца от владельца' : 'Новый владелец'}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {ownerDlg?.mode === 'bind' && (
            <Autocomplete
              options={found.data?.items ?? []} loading={found.isFetching} filterOptions={(x) => x}
              getOptionLabel={(u: any) => `${u.displayName ?? '—'} · ${u.emailMasked} · ${String(u.id).slice(0, 8)}`}
              isOptionEqualToValue={(a: any, b: any) => a.id === b.id}
              onInputChange={(_, v) => setOwnerDlg((d) => (d ? { ...d, q: v } : d))}
              onChange={(_, u: any) => setOwnerDlg((d) => (d ? { ...d, user: u } : d))}
              noOptionsText="Начните вводить (от 2 символов)"
              renderInput={(pp) => <TextField {...pp} label="Пользователь" helperText="Поиск: точный email, имя, кличка питомца или id" />}
            />
          )}
          <TextField label="Причина (необязательно, попадёт в аудит)" multiline minRows={2} value={ownerDlg?.reason ?? ''} onChange={(e) => setOwnerDlg((d) => (d ? { ...d, reason: e.target.value } : d))} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setOwnerDlg(null)}>Отмена</Button>
          <Button variant="contained" disabled={ownerDlg?.mode === 'bind' && !ownerDlg.user}
            onClick={async () => { if (await run(() => api(`/admin/pets/${id}/owner`, { method: 'PATCH', body: { ownerUserId: ownerDlg!.mode === 'bind' ? ownerDlg!.user.id : null, reason: ownerDlg!.reason || undefined } }), ownerDlg!.mode === 'bind' ? 'Владелец изменён' : 'Питомец отвязан от владельца')) setOwnerDlg(null); }}>{ownerDlg?.mode === 'bind' ? 'Привязать' : 'Отвязать'}</Button></DialogActions>
      </Dialog>

      <Dialog open={!!up} onClose={() => !upBusy && setUp(null)} fullWidth maxWidth="xs">
        <DialogTitle>Новый файл галереи</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2">{up?.file?.name} · {up?.file ? (up.file.size / MB).toFixed(1) : 0} МБ</Typography>
          <TextField label="Подпись (до 300 символов)" value={up?.caption ?? ''} onChange={(e) => setUp({ ...up!, caption: e.target.value })} slotProps={{ htmlInput: { maxLength: 300 } }} />
          <TextField type="date" label="Дата съёмки" value={up?.takenOn ?? ''} onChange={(e) => setUp({ ...up!, takenOn: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
        </Stack></DialogContent>
        <DialogActions><Button disabled={upBusy} onClick={() => setUp(null)}>Отмена</Button><Button variant="contained" disabled={upBusy} onClick={upload}>{upBusy ? <CircularProgress size={18} /> : 'Загрузить'}</Button></DialogActions>
      </Dialog>

      <Dialog open={!!mEdit} onClose={() => setMEdit(null)} fullWidth maxWidth="xs">
        <DialogTitle>Подпись и дата</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          <TextField label="Подпись" value={mEdit?.caption ?? ''} onChange={(e) => setMEdit({ ...mEdit, caption: e.target.value })} slotProps={{ htmlInput: { maxLength: 300 } }} />
          <TextField type="date" label="Дата съёмки" value={mEdit?.takenOn ?? ''} onChange={(e) => setMEdit({ ...mEdit, takenOn: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setMEdit(null)}>Отмена</Button>
          <Button variant="contained" onClick={async () => { if (await run(() => api(`/admin/pets/${id}/media/${mEdit.id}`, { method: 'PATCH', body: { caption: mEdit.caption || null, takenOn: mEdit.takenOn || null } }), 'Сохранено')) { setMEdit(null); refreshMedia(); } }}>Сохранить</Button></DialogActions>
      </Dialog>

      <Dialog open={!!reset} onClose={() => setReset(null)} fullWidth maxWidth="sm">
        <DialogTitle>Сброс данных питомца</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          <TextField select label="Раздел" value={reset?.scope ?? 'vaccinations'} onChange={(e) => setReset({ ...reset!, scope: e.target.value })}>{SCOPES.map(([v, l]) => <MenuItem key={v} value={v} sx={{ whiteSpace: 'normal' }}>{l}</MenuItem>)}</TextField>
          <TextField label="Причина (обязательно)" multiline minRows={2} value={reset?.reason ?? ''} onChange={(e) => setReset({ ...reset!, reason: e.target.value })} />
          <FormControlLabel control={<Checkbox checked={!!reset?.confirm} onChange={(e) => setReset({ ...reset!, confirm: e.target.checked })} />} label="Я понимаю, что это действие необратимо" />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setReset(null)}>Отмена</Button>
          <Button variant="contained" color="warning" disabled={!reset?.confirm || (reset?.reason.trim().length ?? 0) < 5}
            onClick={async () => { if (await run(() => api(`/admin/pets/${id}/reset`, { body: { scope: reset!.scope, confirm: true, reason: reset!.reason } }), 'Данные сброшены')) setReset(null); }}>Сбросить</Button></DialogActions>
      </Dialog>

      <Dialog open={!!del} onClose={() => setDel(null)} fullWidth maxWidth="sm">
        <DialogTitle>Удаление питомца</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          <Alert severity="error">Питомец будет удалён из базы вместе со всей историей: вес, прививки, лекарства, питание, галерея. Файлы питомца (аватар, галерея, файлы занятий) удалит ночная очистка в 03:30 — примерно через сутки после удаления записи; до этого файлы остаются в хранилище. Действие необратимо.</Alert>
          <TextField label="Причина (обязательно)" multiline minRows={2} value={del?.reason ?? ''} onChange={(e) => setDel({ ...del!, reason: e.target.value })} />
          <TextField label="Для подтверждения введите DELETE" value={del?.confirm ?? ''} onChange={(e) => setDel({ ...del!, confirm: e.target.value })} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setDel(null)}>Отмена</Button>
          <Button variant="contained" color="error" disabled={del?.confirm !== 'DELETE' || (del?.reason.trim().length ?? 0) < 5}
            onClick={async () => { if (await run(() => api(`/admin/pets/${id}`, { method: 'DELETE', body: { confirm: 'DELETE', reason: del!.reason } }), 'Питомец удалён')) router.replace('/admin/pets'); }}>Удалить</Button></DialogActions>
      </Dialog>

      <Confirm open={!!mDel} title="Удалить файл из галереи?" text={mDel?.caption ?? mDel?.fileName} danger confirmText="Удалить" onClose={() => setMDel(null)}
        onConfirm={async () => { if (await run(() => api(`/admin/pets/${id}/media/${mDel.id}`, { method: 'DELETE' }), 'Файл удалён')) refreshMedia(); }} />
    </Stack>
  );
}
