'use client';
import { Alert, Box, Button, Card, CardContent, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, List, ListItem, ListItemText, MenuItem, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import PhoneIcon from '@mui/icons-material/Phone';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Empty, Loading, MED_DISCLAIMER, PageHeader, StatusChip } from '@/components/ui';
import { api } from '@/lib/api';

/** SOS (A-45/46, A-163), симптом-чекер (A-44) и стоп-лист (A-63) */
export default function Sos() {
  const [tab, setTab] = useState('clinics');
  return (
    <>
      <PageHeader title="SOS и здоровье" subtitle="Экстренная помощь, проверка симптомов и опасные продукты" />
      <Alert severity="error" sx={{ mb: 2 }}>При судорогах, потере сознания, кровотечении, отравлении или затруднённом дыхании — немедленно звоните в круглосуточную клинику.</Alert>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 3 }} variant="scrollable"><Tab value="clinics" label="Клиники" /><Tab value="symptoms" label="Симптом-чекер" /><Tab value="stop" label="Стоп-лист" /></Tabs>
      {tab === 'clinics' && <Clinics />}{tab === 'symptoms' && <Symptoms />}{tab === 'stop' && <StopList />}
    </>
  );
}

function Clinics() {
  const qc = useQueryClient();
  const [city, setCity] = useState('Екатеринбург');
  const q = useQuery({ queryKey: ['clinics', city], queryFn: () => api<any[]>(`/catalog/clinics?city=${encodeURIComponent(city)}`, { realm: 'none' }) });
  const mine = useQuery({ queryKey: ['my-clinics'], queryFn: () => api<any[]>('/me/clinics') });
  const [add, setAdd] = useState<any>(null);
  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, md: 5 }}><Card><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center"><Typography variant="h6">Моя клиника</Typography><Button size="small" onClick={() => setAdd({ name: '', phone: '', address: '', is24h: false })}>Добавить</Button></Stack>
        <Typography variant="caption" color="text.secondary">Приватные контакты — видны только вам (до 5).</Typography>
        {!mine.data?.length ? <Typography color="text.secondary" sx={{ mt: 1 }}>Не добавлено</Typography> : <List>{mine.data.map((c) => <ListItem key={c.id} secondaryAction={<IconButton aria-label="Удалить" onClick={async () => { await api(`/me/clinics/${c.id}`, { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['my-clinics'] }); }}><DeleteIcon /></IconButton>}><ListItemText primary={c.name} secondary={<a href={`tel:${c.phone}`}>{c.phone}</a>} /></ListItem>)}</List>}
      </CardContent></Card></Grid>
      <Grid size={{ xs: 12, md: 7 }}>
        <TextField select label="Город" value={city} onChange={(e) => setCity(e.target.value)} sx={{ maxWidth: 260, mb: 2 }}><MenuItem value="Екатеринбург">Екатеринбург</MenuItem><MenuItem value="Тюмень">Тюмень</MenuItem></TextField>
        {q.isLoading ? <Loading /> : !q.data?.length ? <Empty title="Справочник заполняется" /> : q.data.map((c) => (
          <Card key={c.id} sx={{ mb: 1.5 }}><CardContent>
            <Stack direction="row" justifyContent="space-between" spacing={1}>
              <Box><Typography fontWeight={600}>{c.name}</Typography><Typography variant="body2" color="text.secondary">{c.address}</Typography><Typography variant="body2">{c.is24h ? 'Круглосуточно' : c.workingHours}</Typography></Box>
              <Stack alignItems="flex-end" spacing={1}>{c.is24h && <Chip size="small" color="error" label="24/7" />}<Button size="small" variant="contained" startIcon={<PhoneIcon />} href={`tel:${c.phone}`}>Позвонить</Button>{c.lat && <Button size="small" href={`https://yandex.ru/maps/?rtext=~${c.lat},${c.lng}`} target="_blank">Маршрут</Button>}</Stack>
            </Stack>
          </CardContent></Card>
        ))}
      </Grid>
      <Dialog open={!!add} onClose={() => setAdd(null)}><DialogTitle>Моя клиника</DialogTitle><DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
        <TextField label="Название" value={add?.name ?? ''} onChange={(e) => setAdd({ ...add, name: e.target.value })} /><TextField label="Телефон" value={add?.phone ?? ''} onChange={(e) => setAdd({ ...add, phone: e.target.value })} /><TextField label="Адрес" value={add?.address ?? ''} onChange={(e) => setAdd({ ...add, address: e.target.value })} />
        <FormControlLabel control={<Checkbox checked={!!add?.is24h} onChange={(e) => setAdd({ ...add, is24h: e.target.checked })} />} label="Круглосуточно" />
      </Stack></DialogContent><DialogActions><Button onClick={() => setAdd(null)}>Отмена</Button><Button variant="contained" onClick={async () => { await api('/me/clinics', { body: add }); setAdd(null); qc.invalidateQueries({ queryKey: ['my-clinics'] }); }}>Сохранить</Button></DialogActions></Dialog>
    </Grid>
  );
}

function Symptoms() {
  const s = useQuery({ queryKey: ['symptoms'], queryFn: () => api<any[]>('/catalog/symptoms', { realm: 'none' }) });
  const pets = useQuery({ queryKey: ['pets'], queryFn: () => api<any[]>('/pets') });
  const [sel, setSel] = useState<string[]>([]);
  const [petId, setPetId] = useState('');
  const [days, setDays] = useState('1');
  const [res, setRes] = useState<any>(null);
  if (s.isLoading) return <Loading />;
  const systems = Array.from(new Set(s.data!.map((x) => x.bodySystem)));
  return (
    <>
      <Alert severity="warning" sx={{ mb: 2 }}>{MED_DISCLAIMER}</Alert>
      {res ? (
        <Card><CardContent>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}><Typography variant="h6">Результат:</Typography><StatusChip status={res.urgency} /></Stack>
          {res.redFlags?.length > 0 && <Alert severity="error" sx={{ mb: 1 }}>Тревожные признаки: {res.redFlags.join(', ')}</Alert>}
          {res.adviceRu.split('\n').map((l: string) => <Typography key={l} paragraph>{l}</Typography>)}
          <Alert severity="info">{res.disclaimer}</Alert>
          <Button sx={{ mt: 2 }} onClick={() => { setRes(null); setSel([]); }}>Новая проверка</Button>
        </CardContent></Card>
      ) : (
        <Card><CardContent>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2 }}>
            <TextField select label="Питомец" value={petId} onChange={(e) => setPetId(e.target.value)}>{(pets.data ?? []).map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}</TextField>
            <TextField select label="Длительность" value={days} onChange={(e) => setDays(e.target.value)}><MenuItem value="0">Только что</MenuItem><MenuItem value="1">До суток</MenuItem><MenuItem value="3">2–3 дня</MenuItem><MenuItem value="7">Больше 3 дней</MenuItem></TextField>
          </Stack>
          {systems.map((sys) => (
            <Box key={sys} sx={{ mb: 2 }}><Typography variant="subtitle2" gutterBottom>{sys}</Typography>
              <Stack direction="row" flexWrap="wrap" gap={1}>{s.data!.filter((x) => x.bodySystem === sys).map((x) => <Chip key={x.code} label={x.nameRu} color={sel.includes(x.code) ? (x.isRedFlag ? 'error' : 'primary') : 'default'} onClick={() => setSel(sel.includes(x.code) ? sel.filter((c) => c !== x.code) : [...sel, x.code])} />)}</Stack>
            </Box>
          ))}
          <Button variant="contained" disabled={!sel.length} onClick={async () => setRes(await api('/me/symptom-check', { body: { petId: petId || undefined, symptomCodes: sel, durationDays: Number(days) } }))}>Оценить срочность</Button>
        </CardContent></Card>
      )}
    </>
  );
}

function StopList() {
  const q = useQuery({ queryKey: ['forbidden'], queryFn: () => api<any[]>('/catalog/forbidden-foods', { realm: 'none' }) });
  if (q.isLoading) return <Loading />;
  return (
    <Grid container spacing={2}>{q.data!.map((f) => (
      <Grid key={f.id} size={{ xs: 12, md: 6 }}><Card><CardContent>
        <Stack direction="row" justifyContent="space-between"><Typography fontWeight={600}>{f.nameRu}</Typography><Chip size="small" color={f.dangerLevel === 'high' ? 'error' : 'warning'} label={f.dangerLevel === 'high' ? 'Высокая опасность' : 'Средняя опасность'} /></Stack>
        <Typography variant="body2" color="text.secondary">Токсин: {f.toxicAgent}</Typography><Typography variant="body2" sx={{ mt: 1 }}>Симптомы: {f.symptomsRu}</Typography><Typography variant="body2" sx={{ mt: 1 }}><b>Что делать:</b> {f.actionRu}</Typography>
      </CardContent></Card></Grid>
    ))}</Grid>
  );
}
