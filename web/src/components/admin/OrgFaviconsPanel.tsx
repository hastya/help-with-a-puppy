'use client';
import { Alert, Box, Button, Card, CardContent, CircularProgress, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Confirm } from '@/components/ui';
import { api, ApiError, uploadFile } from '@/lib/api';

const MAX = 2 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const KINDS = [
  { kind: 'web', title: 'Фавикон сайта и админки', hint: 'Сервер приведёт изображение к PNG 64×64 без обрезки: свободное место станет прозрачным.', preview: 64 },
  { kind: 'app', title: 'Иконка мобильного приложения', hint: 'PNG 512×512 без обрезки. Значок на рабочем столе Android входит в сборку приложения; эта иконка отдаётся приложению по публичному адресу ниже.', preview: 96 },
] as const;

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.3d-1): загрузка фавикона сайта и иконки приложения в справочнике «Организация и контакты».
 * Маршруты admin-files.controller.ts: GET /admin/org/branding, POST/DELETE /admin/org/favicon/:kind (web | app). Нужны роль manager и право org.edit,
 * поэтому у остальных сотрудников панель не показывается (запрос возвращает 403). Публичный адрес файла не требует подписи: /api/v1/files/branding/<kind>.
 */
export function OrgFaviconsPanel() {
  const q = useQuery({ queryKey: ['org-branding'], queryFn: () => api<any>('/admin/org/branding'), retry: false });
  const input = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rm, setRm] = useState<string | null>(null);

  if (q.isLoading || q.error) return null;

  const pick = async (file?: File) => {
    const kind = target;
    if (input.current) input.current.value = '';
    if (!file || !kind) return;
    if (!TYPES.includes(file.type)) { setErr('Допустимы JPEG, PNG и WebP'); return; }
    if (file.size > MAX) { setErr('Размер файла не более 2 МБ'); return; }
    setBusy(kind); setErr(null);
    try { await uploadFile(`/admin/org/favicon/${kind}`, file, { realm: 'admin' }); await q.refetch(); } catch (e) { setErr((e as ApiError).message ?? 'Не удалось загрузить файл'); } finally { setBusy(null); }
  };
  const remove = async (kind: string) => {
    setBusy(kind); setErr(null);
    try { await api(`/admin/org/favicon/${kind}`, { method: 'DELETE', realm: 'admin' }); await q.refetch(); } catch (e) { setErr((e as ApiError).message ?? 'Не удалось удалить файл'); } finally { setBusy(null); }
  };

  return (
    <Stack spacing={2} sx={{ mb: 3 }}>
      {err && <Alert severity="error" onClose={() => setErr(null)}>{err}</Alert>}
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
        {KINDS.map((k) => {
          const cur = q.data?.[k.kind];
          return (
            <Card key={k.kind} sx={{ flex: 1 }}><CardContent>
              <Typography variant="h6" gutterBottom>{k.title}</Typography>
              <Stack direction="row" spacing={2} alignItems="center">
                <Box sx={{ width: k.preview + 16, height: k.preview + 16, display: 'grid', placeItems: 'center', borderRadius: 1, border: 1, borderColor: 'divider', backgroundImage: 'repeating-conic-gradient(#eee 0% 25%, #fff 0% 50%)', backgroundSize: '12px 12px' }}>
                  {cur ? <img src={cur.previewUrl} alt={k.title} width={k.preview} height={k.preview} /> : <Typography variant="caption" color="text.secondary">нет</Typography>}
                </Box>
                <Stack spacing={1} alignItems="flex-start">
                  <Stack direction="row" spacing={1}>
                    <Button variant="outlined" size="small" disabled={busy === k.kind} onClick={() => { setTarget(k.kind); input.current?.click(); }}>{busy === k.kind ? <CircularProgress size={18} /> : cur ? 'Заменить' : 'Загрузить'}</Button>
                    {cur && <Button size="small" color="error" disabled={busy === k.kind} onClick={() => setRm(k.kind)}>Убрать</Button>}
                  </Stack>
                  <Typography variant="caption" color="text.secondary">JPEG, PNG или WebP до 2 МБ. {k.hint}</Typography>
                  {cur && <Typography variant="caption">Публичный адрес на API: <code>{cur.publicUrl}</code></Typography>}
                </Stack>
              </Stack>
            </CardContent></Card>
          );
        })}
      </Stack>
      <input ref={input} type="file" hidden accept={TYPES.join(',')} onChange={(e) => pick(e.target.files?.[0])} />
      <Confirm open={!!rm} danger title="Убрать иконку?" text="Файл будет удалён с сервера. Публичный адрес перестанет отдавать изображение." confirmText="Убрать" onClose={() => setRm(null)} onConfirm={async () => { if (rm) await remove(rm); }} />
    </Stack>
  );
}
