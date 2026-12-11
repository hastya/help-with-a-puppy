'use client';
import { Alert, Box, Button, Card, CardContent, Checkbox, Chip, Container, FormControlLabel, LinearProgress, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PetForm, PetFormValue, emptyPet, toPetPayload } from '@/components/PetForm';
import { api, tokens } from '@/lib/api';

/**
 * U-04 Онбординг (ТЗ §2.2): 1/3 Питомец → 2/3 Опыт и цели → 3/3 Владелец (18+) → recovery-коды.
 * Черновик автосохраняется в localStorage каждые 5 с (TTL черновика — 30 дней).
 */
const GOALS = [['basic', 'Базовые команды'], ['obedience', 'Послушание'], ['socialization', 'Социализация'], ['household', 'Бытовые навыки'], ['tricks', 'Трюки'], ['correction', 'Коррекция поведения']];
const DRAFT = 'hwp_onboarding_draft';

export default function Onboarding() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [pet, setPet] = useState<PetFormValue>(emptyPet);
  const [exp, setExp] = useState({ experienceLevel: '', goals: [] as string[] });
  const [owner, setOwner] = useState({ lastName: '', firstName: '', middleName: '', sex: '', birthYear: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!tokens.get('user')) { router.replace('/login'); return; }
    try { const d = JSON.parse(localStorage.getItem(DRAFT) ?? 'null'); if (d && Date.now() - d.at < 30 * 86_400_000) { setPet(d.pet); setExp(d.exp); setOwner(d.owner); } } catch { /* пусто */ }
  }, [router]);
  useEffect(() => { const t = setInterval(() => localStorage.setItem(DRAFT, JSON.stringify({ at: Date.now(), pet, exp, owner })), 5000); return () => clearInterval(t); }, [pet, exp, owner]);

  const canNext = [
    pet.name && pet.breedId && pet.birthDate && pet.currentWeightKg && pet.regionCode,
    exp.experienceLevel,
    owner.lastName && owner.firstName && owner.birthYear && new Date().getFullYear() - Number(owner.birthYear) >= 18,
  ][step];

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api('/me/onboarding', { body: { ...exp, ...owner, birthYear: Number(owner.birthYear), sex: owner.sex || undefined, regionCode: pet.regionCode } });
      await api('/pets', { body: toPetPayload(pet) });
      localStorage.removeItem(DRAFT);
      if (r.recoveryCodes) setCodes(r.recoveryCodes); else router.replace('/dashboard');
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  if (codes) return (
    <Container maxWidth="sm" sx={{ py: 6 }}>
      <Card><CardContent sx={{ p: 4 }}>
        <Typography variant="h5" gutterBottom>Сохраните коды восстановления</Typography>
        <Alert severity="warning" sx={{ mb: 2 }}>Коды показываются один раз. Каждый код можно использовать для входа один раз, если нет доступа к почте.</Alert>
        <Grid container spacing={1} sx={{ fontFamily: 'monospace', mb: 2 }}>
          {codes.map((c) => <Grid key={c} size={6}><Chip label={c} sx={{ fontFamily: 'monospace', width: '100%' }} /></Grid>)}
        </Grid>
        <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
          <Button variant="outlined" onClick={() => navigator.clipboard.writeText(codes.join('\n'))}>Копировать</Button>
          <Button variant="outlined" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([codes.join('\n')], { type: 'text/plain' })); a.download = 'help-with-a-pet-recovery-codes.txt'; a.click(); }}>Скачать .txt</Button>
        </Stack>
        <FormControlLabel control={<Checkbox checked={saved} onChange={(e) => setSaved(e.target.checked)} />} label="Я сохранил(а) коды в надёжном месте" />
        <Button fullWidth variant="contained" size="large" disabled={!saved} onClick={() => router.replace('/dashboard')} sx={{ mt: 2 }}>Перейти в приложение</Button>
      </CardContent></Card>
    </Container>
  );

  return (
    <Container maxWidth="md" sx={{ py: { xs: 3, md: 6 } }}>
      <Typography variant="overline" color="text.secondary">Шаг {step + 1} из 3</Typography>
      <LinearProgress variant="determinate" value={((step + 1) / 3) * 100} sx={{ mb: 3, height: 8, borderRadius: 4 }} />
      <Card><CardContent sx={{ p: { xs: 2.5, md: 4 } }}>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {step === 0 && (<><Typography variant="h5" gutterBottom>Расскажите о питомце</Typography><PetForm value={pet} onChange={setPet} isNew /></>)}
        {step === 1 && (
          <Stack spacing={3}>
            <Typography variant="h5">Ваш опыт и цели</Typography>
            <Box>
              <Typography gutterBottom>Опыт содержания собак *</Typography>
              <ToggleButtonGroup exclusive color="primary" value={exp.experienceLevel} onChange={(_, v) => v && setExp({ ...exp, experienceLevel: v })} sx={{ flexWrap: 'wrap' }}>
                <ToggleButton value="none">Нет опыта</ToggleButton><ToggleButton value="basic">Базовый</ToggleButton><ToggleButton value="experienced">Опытный</ToggleButton><ToggleButton value="pro">Профессионал</ToggleButton>
              </ToggleButtonGroup>
            </Box>
            <Box>
              <Typography gutterBottom>Цели обучения (можно несколько)</Typography>
              <Stack direction="row" flexWrap="wrap" gap={1}>
                {GOALS.map(([k, l]) => <Chip key={k} label={l} color={exp.goals.includes(k) ? 'primary' : 'default'} onClick={() => setExp({ ...exp, goals: exp.goals.includes(k) ? exp.goals.filter((g) => g !== k) : [...exp.goals, k] })} />)}
              </Stack>
            </Box>
          </Stack>
        )}
        {step === 2 && (
          <Stack spacing={2}>
            <Typography variant="h5">О вас</Typography>
            <Typography color="text.secondary" variant="body2">ФИО хранятся в зашифрованном виде и не видны другим участникам. Сервис доступен с 18 лет.</Typography>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 4 }}><TextField label="Фамилия *" value={owner.lastName} onChange={(e) => setOwner({ ...owner, lastName: e.target.value })} /></Grid>
              <Grid size={{ xs: 12, sm: 4 }}><TextField label="Имя *" value={owner.firstName} onChange={(e) => setOwner({ ...owner, firstName: e.target.value })} /></Grid>
              <Grid size={{ xs: 12, sm: 4 }}><TextField label="Отчество" value={owner.middleName} onChange={(e) => setOwner({ ...owner, middleName: e.target.value })} /></Grid>
              <Grid size={{ xs: 12, sm: 6 }}><TextField select label="Пол" value={owner.sex} onChange={(e) => setOwner({ ...owner, sex: e.target.value })}><MenuItem value="">Не указан</MenuItem><MenuItem value="male">Мужской</MenuItem><MenuItem value="female">Женский</MenuItem></TextField></Grid>
              <Grid size={{ xs: 12, sm: 6 }}><TextField label="Год рождения *" inputMode="numeric" value={owner.birthYear} onChange={(e) => setOwner({ ...owner, birthYear: e.target.value.replace(/\D/g, '').slice(0, 4) })} error={!!owner.birthYear && owner.birthYear.length === 4 && new Date().getFullYear() - Number(owner.birthYear) < 18} helperText={owner.birthYear.length === 4 && new Date().getFullYear() - Number(owner.birthYear) < 18 ? 'Регистрация доступна с 18 лет' : ' '} /></Grid>
            </Grid>
          </Stack>
        )}
        <Stack direction="row" justifyContent="space-between" sx={{ mt: 4 }}>
          <Button disabled={step === 0} onClick={() => setStep(step - 1)}>Назад</Button>
          {step < 2 ? <Button variant="contained" disabled={!canNext} onClick={() => setStep(step + 1)}>Далее</Button>
            : <Button variant="contained" disabled={!canNext || busy} onClick={submit}>{busy ? 'Создаём профиль…' : 'Готово'}</Button>}
        </Stack>
      </CardContent></Card>
    </Container>
  );
}
