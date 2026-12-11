'use client';
import { Alert, Button, Card, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TextField } from '@mui/material';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Confirm, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { api, fmtDate } from '@/lib/api';

/**
 * Универсальная страница справочника (W-09…W-29, W-50/51). Таблица и форма строятся по метаданным
 * бэкенда (backend/src/modules/admin/dictionaries.config.ts) — новый справочник не требует правок фронтенда.
 */
export default function Dictionary() {
  const { name } = useParams<{ name: string }>();
  const qc = useQueryClient();
  const meta = useQuery({ queryKey: ['dicts-meta'], queryFn: () => api<any[]>('/admin/dictionaries') });
  const def = meta.data?.find((d) => d.name === name);
  const [q, setQ] = useState(''); const [s, setS] = useState(''); const [page, setPage] = useState(0);
  const list = useQuery({ queryKey: ['dict', name, s, page], queryFn: () => api(`/admin/dictionaries/${name}?q=${encodeURIComponent(s)}&page=${page + 1}`), enabled: !!def });
  const relNames: string[] = Array.from(new Set<string>((def?.fields ?? []).filter((f: any) => f.type === 'relation').map((f: any) => f.relation.dictionary)));
  const rel = useQuery({ queryKey: ['dict-rel', relNames], enabled: relNames.length > 0, queryFn: async () => Object.fromEntries(await Promise.all(relNames.map(async (n) => [n, await api<any[]>(`/admin/dictionaries/${n}/options`)]))) });
  const [edit, setEdit] = useState<any>(null);
  const [rm, setRm] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  if (meta.isLoading || !def) return <Loading />;
  const idField = def.idField ?? 'id';
  const cols = def.fields.filter((f: any) => f.list);

  const show = (f: any, v: any) => {
    if (v === null || v === undefined || v === '') return '—';
    if (f.type === 'boolean') return v ? '✓' : '—';
    if (f.type === 'select') return f.options.find((o: any) => o.value === v)?.label ?? v;
    if (f.type === 'relation') return rel.data?.[f.relation.dictionary]?.find((o: any) => o.id === v)?.label ?? '…';
    if (f.type === 'stringArray') return (v as string[]).slice(0, 3).map((x) => <Chip key={x} size="small" label={x} sx={{ mr: 0.5 }} />);
    if (f.type === 'json') return <code>{JSON.stringify(v).slice(0, 40)}</code>;
    if (f.type === 'date') return fmtDate(v);
    return String(v).slice(0, 80);
  };
  const toForm = (row: any) => Object.fromEntries(def.fields.map((f: any) => {
    const v = row?.[f.name];
    if (f.type === 'stringArray') return [f.name, (v ?? []).join('\n')];
    if (f.type === 'json') return [f.name, v ? JSON.stringify(v, null, 1) : ''];
    if (f.type === 'boolean') return [f.name, v ?? (row ? false : f.name.startsWith('is'))];
    if (f.type === 'date') return [f.name, v ? String(v).slice(0, 10) : ''];
    return [f.name, v ?? ''];
  }));
  const save = async () => {
    setErr(null);
    try {
      if (edit.__id !== undefined) await api(`/admin/dictionaries/${name}/${encodeURIComponent(edit.__id)}`, { method: 'PATCH', body: edit.values });
      else await api(`/admin/dictionaries/${name}`, { body: edit.values });
      setEdit(null); qc.invalidateQueries({ queryKey: ['dict', name] });
    } catch (e: any) { setErr(e.message); }
  };

  return (
    <>
      <PageHeader title={def.title} subtitle={`Справочник · ${def.group} · редактируют: ${def.roles.join(', ')}`} actions={<Button variant="contained" onClick={() => setEdit({ values: toForm(null) })}>Добавить запись</Button>} />
      <TextField label="Поиск" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (setS(q), setPage(0))} sx={{ mb: 2, maxWidth: 420 }} />
      {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} /> : (
        <Card sx={{ overflowX: 'auto' }}>
          <Table size="small"><TableHead><TableRow>{cols.map((c: any) => <TableCell key={c.name}>{c.label}</TableCell>)}<TableCell /></TableRow></TableHead>
            <TableBody>{list.data.items.map((r: any) => (
              <TableRow key={r[idField]} hover sx={{ cursor: 'pointer' }} onClick={() => setEdit({ __id: r[idField], values: toForm(r) })}>
                {cols.map((c: any) => <TableCell key={c.name}>{show(c, r[c.name])}</TableCell>)}
                <TableCell align="right"><IconButton size="small" aria-label="Удалить" onClick={(e) => { e.stopPropagation(); setRm(r); }}><DeleteIcon fontSize="small" /></IconButton></TableCell>
              </TableRow>
            ))}</TableBody></Table>
          <TablePagination component="div" count={list.data.total} page={page} rowsPerPage={list.data.pageSize} rowsPerPageOptions={[]} onPageChange={(_, p) => setPage(p)} labelDisplayedRows={({ from, to, count }) => `${from}–${to} из ${count}`} />
        </Card>
      )}
      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="md">
        <DialogTitle>{edit?.__id !== undefined ? 'Редактирование' : 'Новая запись'} — {def.title}</DialogTitle>
        <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
          {err && <Alert severity="error">{err}</Alert>}
          {edit && def.fields.map((f: any) => {
            const v = edit.values[f.name];
            const set = (val: any) => setEdit({ ...edit, values: { ...edit.values, [f.name]: val } });
            const label = `${f.label}${f.required ? ' *' : ''}`;
            if (f.type === 'boolean') return <FormControlLabel key={f.name} control={<Checkbox checked={!!v} onChange={(e) => set(e.target.checked)} />} label={f.label} />;
            if (f.type === 'select') return <TextField key={f.name} select label={label} value={v ?? ''} onChange={(e) => set(e.target.value)}><MenuItem value="">—</MenuItem>{f.options.map((o: any) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}</TextField>;
            if (f.type === 'relation') return <TextField key={f.name} select label={label} value={v ?? ''} onChange={(e) => set(e.target.value)}>{(rel.data?.[f.relation.dictionary] ?? []).map((o: any) => <MenuItem key={o.id} value={o.id}>{o.label}</MenuItem>)}</TextField>;
            if (f.type === 'date') return <TextField key={f.name} type="date" label={label} value={v ?? ''} onChange={(e) => set(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />;
            const multi = ['text', 'stringArray', 'json'].includes(f.type);
            return <TextField key={f.name} label={label} value={v ?? ''} onChange={(e) => set(e.target.value)} multiline={multi} minRows={multi ? 3 : undefined} helperText={f.help ?? (f.type === 'stringArray' ? 'Каждое значение с новой строки' : undefined)} />;
          })}
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setEdit(null)}>Отмена</Button><Button variant="contained" onClick={save}>Сохранить</Button></DialogActions>
      </Dialog>
      <Confirm open={!!rm} danger title="Удалить запись?" text="Действие необратимо и будет записано в журнал аудита. Записи, используемые в данных пользователей, удалить нельзя — снимите их с публикации." confirmText="Удалить" onClose={() => setRm(null)}
        onConfirm={async () => { try { await api(`/admin/dictionaries/${name}/${encodeURIComponent(rm[idField])}`, { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['dict', name] }); } catch (e: any) { setErr(e.message); setEdit(null); alert(e.message); } }} />
    </>
  );
}
