'use client';
import { Alert, Autocomplete, Box, Button, Card, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TextField, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { OrgFaviconsPanel } from '@/components/admin/OrgFaviconsPanel';
import { VideoAccountDialog } from '@/components/admin/VideoAccountDialog';
import { Confirm, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { hasPerm } from '@/lib/admin-access';
import { api, fmtDate } from '@/lib/api';
import { parseVideoUrl, safeEmbed } from '@/lib/video';

const PERMS = ['*', 'users.read', 'users.edit', 'users.pii', 'users.delete', 'users.*', 'pets.read', 'pets.edit', 'pets.delete', 'pets.*', 'training.edit', 'nutrition.edit', 'calc.read', 'calc.edit', 'calc.*', 'support.read', 'support.edit', 'support.*', 'video.read', 'video.edit', 'video.*', 'mail.read', 'org.edit', 'audit.read', 'dict.*'];
const MONTH_DAY = (v: any) => (/^\d{2}-\d{2}$/.test(String(v)) ? `${String(v).slice(3)}.${String(v).slice(0, 2)}` : String(v));

/**
 * Универсальная страница справочника (W-09…W-29, W-50/51). Таблица и форма строятся по метаданным
 * бэкенда (backend/src/modules/admin/dictionaries.config.ts) — новый справочник не требует правок фронтенда.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что добавлено в этом файле (этап 3.3a), без изменения прежнего поведения для остальных полей:
 *  - поле с optionsSource (dictionaries.v020.ts) — мультивыбор из записей справочника «Значения списков» (например, спектр препарата); старые значения,
 *    которых нет в списке, не теряются — они показываются дополнительными вариантами;
 *  - поле с input = 'monthDay' (сезон клещей в «Регионах») — выбор даты из календаря; хранится MM-DD (год фиксирован, 2000, важен только день и месяц);
 *  - в «Видео (Rutube / VK)» поле «Ссылка» распознаёт ресурс и ID, заполняет «Ресурс», «ID на ресурсе» и «Адрес для встроенного плеера», показывает
 *    превью плеера (только домены из lib/video.ts) и не даёт сохранить нераспознанную ссылку;
 *  - под полями формы показываются инструкции из справочника «Инструкции по полям»: запись с section = имя справочника (или его название)
 *    и fieldKey = имя поля; запись без fieldKey — справка по разделу вверху формы. Записи с requiredPermission показываются только
 *    суперадминистратору или сотруднику, у которого поле perms из /admin/auth/me содержит это право (с учётом масок «*» и «раздел.*», см. hasPerm в lib/admin-access.ts);
 *    maxLength передаётся в поле;
 *  - в «Ролях сотрудников» поле «Права» — список с подсказками (включая маски «раздел.*» и dict.<справочник>.edit) с возможностью ввести своё значение.
 *
 * [3.3c-2] ИСПРАВЛЕНО: права сотрудника читаются из поля perms (раньше по ошибке из permissions, из-за чего инструкции с requiredPermission были скрыты у всех, кроме суперадмина).
 *
 * [3.3d-1] ДОБАВЛЕНО: в справочнике «Организация и контакты» (org-profile) над таблицей показывается панель загрузки фавикона и иконки приложения
 *  (components/admin/OrgFaviconsPanel.tsx), а текстовые поля faviconWebUrl / faviconAppUrl скрыты из формы: в них хранится ключ загруженного файла,
 *  и сохранение формы не должно его затирать.
 *
 * [3.3d-2] ДОБАВЛЕНО: в справочнике «Аккаунты Rutube / VK» (video-accounts) в каждой строке — кнопка «Подключение и видео»
 *  (components/admin/VideoAccountDialog.tsx: подключение, список видео аккаунта, добавление выбранных в «Видео»). Поле «Статус» скрыто из формы:
 *  оно меняется только подключением и отключением, иначе аккаунт можно было бы «подключить» вручную без токена.
 */
export default function Dictionary() {
  const { name } = useParams<{ name: string }>();
  const qc = useQueryClient();
  const meta = useQuery({ queryKey: ['dicts-meta'], queryFn: () => api<any[]>('/admin/dictionaries') });
  const me = useQuery({ queryKey: ['admin-me'], queryFn: () => api('/admin/auth/me') });
  const def = meta.data?.find((d) => d.name === name);
  const [q, setQ] = useState(''); const [s, setS] = useState(''); const [page, setPage] = useState(0);
  const list = useQuery({ queryKey: ['dict', name, s, page], queryFn: () => api(`/admin/dictionaries/${name}?q=${encodeURIComponent(s)}&page=${page + 1}`), enabled: !!def });
  const relNames: string[] = Array.from(new Set<string>((def?.fields ?? []).filter((f: any) => f.type === 'relation').map((f: any) => f.relation.dictionary)));
  const rel = useQuery({ queryKey: ['dict-rel', relNames], enabled: relNames.length > 0, queryFn: async () => Object.fromEntries(await Promise.all(relNames.map(async (n) => [n, await api<any[]>(`/admin/dictionaries/${n}/options`)]))) });
  const srcKeys: string[] = Array.from(new Set<string>((def?.fields ?? []).filter((f: any) => f.optionsSource).map((f: any) => `${f.optionsSource.dictionary}|${f.optionsSource.group}`)));
  const srcs = useQuery({
    queryKey: ['dict-src', srcKeys], enabled: srcKeys.length > 0,
    queryFn: async () => Object.fromEntries(await Promise.all(srcKeys.map(async (k) => {
      const [d, g] = k.split('|');
      const r = await api<any>(`/admin/dictionaries/${d}?pageSize=200`);
      return [k, (r.items as any[]).filter((i) => i.group === g && i.isActive !== false).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))];
    }))),
  });
  const guides = useQuery({ queryKey: ['field-guides'], staleTime: 300_000, queryFn: () => api<any>('/admin/dictionaries/field-guides?pageSize=200').then((r) => r.items as any[]).catch(() => [] as any[]) });
  const [edit, setEdit] = useState<any>(null);
  const [rm, setRm] = useState<any>(null);
  const [acc, setAcc] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  if (meta.isLoading || !def) return <Loading />;
  const idField = def.idField ?? 'id';
  const cols = def.fields.filter((f: any) => f.list);
  const isAccounts = def.name === 'video-accounts';
  const hidden: string[] = def.name === 'org-profile' ? ['faviconWebUrl', 'faviconAppUrl'] : isAccounts ? ['status'] : [];
  const formFields = def.fields.filter((f: any) => !hidden.includes(f.name));
  const roles: string[] = me.data?.roles ?? [];
  const myPerms: string[] = me.data?.perms ?? [];
  const canSeeGuide = (g: any) => !g.requiredPermission || roles.includes('superadmin') || hasPerm(myPerms, g.requiredPermission);
  const sectionOf = (g: any) => g.section === def.name || g.section === def.title;
  const fieldGuide = (fname: string) => (guides.data ?? []).find((g) => sectionOf(g) && g.fieldKey === fname && canSeeGuide(g));
  const sectionGuide = (guides.data ?? []).find((g) => sectionOf(g) && !g.fieldKey && canSeeGuide(g));
  const permOptions = Array.from(new Set([...PERMS, ...(meta.data ?? []).map((d) => `dict.${d.name}.edit`)]));
  const isPerms = (f: any) => def.name === 'admin-roles' && f.name === 'permissions';
  const isVideoUrl = (f: any) => def.name === 'video-links' && f.name === 'url';
  const keepArray = (f: any) => f.type === 'stringArray' && (f.optionsSource || isPerms(f));

  const show = (f: any, v: any) => {
    if (v === null || v === undefined || v === '') return '—';
    if (f.type === 'boolean') return v ? '✓' : '—';
    if (f.type === 'select') return f.options.find((o: any) => o.value === v)?.label ?? v;
    if (f.type === 'relation') return rel.data?.[f.relation.dictionary]?.find((o: any) => o.id === v)?.label ?? '…';
    if (f.type === 'stringArray') return (v as string[]).slice(0, 3).map((x) => <Chip key={x} size="small" label={x} sx={{ mr: 0.5 }} />);
    if (f.type === 'json') return <code>{JSON.stringify(v).slice(0, 40)}</code>;
    if (f.type === 'date') return fmtDate(v);
    if (f.input === 'monthDay') return MONTH_DAY(v);
    return String(v).slice(0, 80);
  };
  const toForm = (row: any) => Object.fromEntries(formFields.map((f: any) => {
    const v = row?.[f.name];
    if (f.type === 'stringArray') return [f.name, keepArray(f) ? (v ?? []) : (v ?? []).join('\n')];
    if (f.type === 'json') return [f.name, v ? JSON.stringify(v, null, 1) : ''];
    if (f.type === 'boolean') return [f.name, v ?? (row ? false : f.name.startsWith('is'))];
    if (f.type === 'date') return [f.name, v ? String(v).slice(0, 10) : ''];
    return [f.name, v ?? ''];
  }));
  const parsedVideo = def.name === 'video-links' && edit ? parseVideoUrl(String(edit.values.url ?? '')) : null;
  const videoInvalid = def.name === 'video-links' && !!edit && !!String(edit.values.url ?? '').trim() && !parsedVideo;
  const save = async () => {
    setErr(null);
    try {
      if (edit.__id !== undefined) await api(`/admin/dictionaries/${name}/${encodeURIComponent(edit.__id)}`, { method: 'PATCH', body: edit.values });
      else await api(`/admin/dictionaries/${name}`, { body: edit.values });
      setEdit(null); qc.invalidateQueries({ queryKey: ['dict', name] }); qc.invalidateQueries({ queryKey: ['dict-src'] });
    } catch (e: any) { setErr(e.message); }
  };

  return (
    <>
      <PageHeader title={def.title} subtitle={`Справочник · ${def.group} · редактируют: ${def.roles.join(', ')}`} actions={<Button variant="contained" onClick={() => setEdit({ values: toForm(null) })}>Добавить запись</Button>} />
      {sectionGuide && <Alert severity="info" sx={{ mb: 2 }}><b>{sectionGuide.titleRu}</b><br />{sectionGuide.helpRu}</Alert>}
      {def.name === 'org-profile' && <OrgFaviconsPanel />}
      <TextField label="Поиск" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (setS(q), setPage(0))} sx={{ mb: 2, maxWidth: 420 }} />
      {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} /> : (
        <Card sx={{ overflowX: 'auto' }}>
          <Table size="small"><TableHead><TableRow>{cols.map((c: any) => <TableCell key={c.name}>{c.label}</TableCell>)}{isAccounts && <TableCell />}<TableCell /></TableRow></TableHead>
            <TableBody>{list.data.items.map((r: any) => (
              <TableRow key={r[idField]} hover sx={{ cursor: 'pointer' }} onClick={() => setEdit({ __id: r[idField], values: toForm(r) })}>
                {cols.map((c: any) => <TableCell key={c.name}>{show(c, r[c.name])}</TableCell>)}
                {isAccounts && <TableCell align="right"><Button size="small" onClick={(e) => { e.stopPropagation(); setAcc(r); }}>Подключение и видео</Button></TableCell>}
                <TableCell align="right"><IconButton size="small" aria-label="Удалить" onClick={(e) => { e.stopPropagation(); setRm(r); }}><DeleteIcon fontSize="small" /></IconButton></TableCell>
              </TableRow>
            ))}</TableBody></Table>
          <TablePagination component="div" count={list.data.total} page={page} rowsPerPage={list.data.pageSize} rowsPerPageOptions={[]} onPageChange={(_, p) => setPage(p)} labelDisplayedRows={({ from, to, count }) => `${from}–${to} из ${count}`} />
        </Card>
      )}
      {acc && <VideoAccountDialog key={acc[idField]} account={acc} onClose={() => setAcc(null)} onChanged={() => qc.invalidateQueries({ queryKey: ['dict', name] })} />}
      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="md">
        <DialogTitle>{edit?.__id !== undefined ? 'Редактирование' : 'Новая запись'} — {def.title}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {err && <Alert severity="error">{err}</Alert>}
          {edit && formFields.map((f: any) => {
            const v = edit.values[f.name];
            const set = (val: any) => setEdit({ ...edit, values: { ...edit.values, [f.name]: val } });
            const label = `${f.label}${f.required ? ' *' : ''}`;
            const g = fieldGuide(f.name);
            const help = (extra?: string) => {
              const parts = [g?.helpRu, g?.format ? `Формат: ${g.format}` : null, g?.maxLength ? `Макс. длина: ${g.maxLength}` : null, f.help, extra].filter(Boolean);
              return parts.length ? <>{parts.map((p, i) => <span key={i} style={{ display: 'block' }}>{p}</span>)}</> : undefined;
            };
            const maxLen = g?.maxLength ? { htmlInput: { maxLength: g.maxLength } } : undefined;
            if (f.type === 'boolean') return <FormControlLabel key={f.name} control={<Checkbox checked={!!v} onChange={(e) => set(e.target.checked)} />} label={f.label} />;
            if (f.type === 'select') return <TextField key={f.name} select label={label} value={v ?? ''} onChange={(e) => set(e.target.value)} helperText={help()}><MenuItem value="">—</MenuItem>{f.options.map((o: any) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}</TextField>;
            if (f.type === 'relation') return <TextField key={f.name} select label={label} value={v ?? ''} onChange={(e) => set(e.target.value)} helperText={help()}>{(rel.data?.[f.relation.dictionary] ?? []).map((o: any) => <MenuItem key={o.id} value={o.id}>{o.label}</MenuItem>)}</TextField>;
            if (f.type === 'date') return <TextField key={f.name} type="date" label={label} value={v ?? ''} onChange={(e) => set(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} helperText={help()} />;
            if (f.optionsSource) {
              const opts: any[] = srcs.data?.[`${f.optionsSource.dictionary}|${f.optionsSource.group}`] ?? [];
              const cur: string[] = Array.isArray(v) ? v : [];
              const known = new Set(opts.map((o) => o.code));
              return (
                <TextField key={f.name} select label={label} value={cur} onChange={(e) => set(typeof e.target.value === 'string' ? e.target.value.split(',') : e.target.value)} helperText={help()}
                  slotProps={{ select: { multiple: true, renderValue: (sel: any) => <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>{(sel as string[]).map((c) => <Chip key={c} size="small" label={opts.find((o) => o.code === c)?.nameRu ?? c} />)}</Box> } }}>
                  {opts.map((o) => <MenuItem key={o.code} value={o.code}>{o.nameRu}</MenuItem>)}
                  {cur.filter((c) => !known.has(c)).map((c) => <MenuItem key={c} value={c}>{c} (старое значение)</MenuItem>)}
                </TextField>
              );
            }
            if (isPerms(f)) {
              return (
                <Autocomplete key={f.name} multiple freeSolo options={permOptions} value={Array.isArray(v) ? v : []} onChange={(_, val) => set(val.map((x) => String(x).trim()).filter(Boolean))}
                  renderTags={(vals, getTagProps) => vals.map((o, i) => { const { key, ...rest } = getTagProps({ index: i }); return <Chip key={key} size="small" label={o} {...rest} />; })}
                  renderInput={(pp) => <TextField {...pp} label={label} helperText={help('Выберите из списка или введите своё право и нажмите Enter. «раздел.*» — всё в разделе, «*» — всё.')} />} />
              );
            }
            if (f.input === 'monthDay') {
              return <TextField key={f.name} type="date" label={label} value={/^\d{2}-\d{2}$/.test(String(v ?? '')) ? `2000-${v}` : ''} onChange={(e) => set(e.target.value ? e.target.value.slice(5) : '')} slotProps={{ inputLabel: { shrink: true } }} helperText={help('Год не важен: сохраняются только день и месяц')} />;
            }
            if (isVideoUrl(f)) {
              const embed = safeEmbed(edit.values.embedUrl) ?? safeEmbed(parsedVideo?.embedUrl);
              return (
                <Stack key={f.name} spacing={1}>
                  <TextField label={label} type="url" value={v ?? ''} error={videoInvalid}
                    onChange={(e) => { const p = parseVideoUrl(e.target.value); setEdit({ ...edit, values: { ...edit.values, url: e.target.value, ...(p ? { provider: p.provider, externalId: p.externalId, embedUrl: p.embedUrl } : {}) } }); }}
                    helperText={videoInvalid ? 'Ссылка не распознана. Нужна ссылка на видео Rutube или VK Видео' : help()} />
                  {parsedVideo && <Alert severity="success">Распознано: {parsedVideo.provider === 'rutube' ? 'Rutube' : 'VK Видео'}, ID {parsedVideo.externalId}. Поля «Ресурс», «ID на ресурсе» и «Адрес для встроенного плеера» заполнены автоматически.</Alert>}
                  {embed && <Box sx={{ position: 'relative', pt: '56.25%', borderRadius: 1, overflow: 'hidden', bgcolor: '#000' }}><iframe src={embed} title="Превью видео" allow="fullscreen; encrypted-media" allowFullScreen referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }} /></Box>}
                </Stack>
              );
            }
            const multi = ['text', 'stringArray', 'json'].includes(f.type);
            return <TextField key={f.name} label={label} value={v ?? ''} onChange={(e) => set(e.target.value)} multiline={multi} minRows={multi ? 3 : undefined} slotProps={maxLen} helperText={help(f.type === 'stringArray' ? 'Каждое значение с новой строки' : undefined)} />;
          })}
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setEdit(null)}>Отмена</Button><Button variant="contained" disabled={videoInvalid} onClick={save}>Сохранить</Button></DialogActions>
      </Dialog>
      <Confirm open={!!rm} danger title="Удалить запись?" text="Действие необратимо и будет записано в журнал аудита. Записи, используемые в данных пользователей, удалить нельзя — снимите их с публикации." confirmText="Удалить" onClose={() => setRm(null)}
        onConfirm={async () => { try { await api(`/admin/dictionaries/${name}/${encodeURIComponent(rm[idField])}`, { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['dict', name] }); } catch (e: any) { setErr(e.message); setEdit(null); alert(e.message); } }} />
    </>
  );
}
