'use client';
import { Autocomplete, Checkbox, FormControlLabel, MenuItem, TextField, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Форма карточки питомца (ТЗ §2.4.1). Используется в онбординге, добавлении и редактировании. */
export interface PetFormValue {
  name: string; breedId: string; sex: 'male' | 'female'; birthDate: string; birthDateApprox?: boolean; currentWeightKg: string;
  expectedAdultWeightKg?: string; isNeutered?: boolean; activityLevel?: string; regionCode?: string; chipNumber?: string; pastVaccinationsDone?: boolean;
}
export const emptyPet: PetFormValue = { name: '', breedId: '', sex: 'male', birthDate: '', currentWeightKg: '', activityLevel: 'normal', regionCode: 'sverdlovsk', isNeutered: false };

export function toPetPayload(v: PetFormValue) {
  return {
    ...v, currentWeightKg: Number(String(v.currentWeightKg).replace(',', '.')),
    expectedAdultWeightKg: v.expectedAdultWeightKg ? Number(String(v.expectedAdultWeightKg).replace(',', '.')) : null,
    chipNumber: v.chipNumber || null,
  };
}

export function PetForm({ value, onChange, isNew }: { value: PetFormValue; onChange: (v: PetFormValue) => void; isNew?: boolean }) {
  const breeds = useQuery({ queryKey: ['breeds'], queryFn: () => api<any[]>('/catalog/breeds', { realm: 'none' }) });
  const regions = useQuery({ queryKey: ['regions'], queryFn: () => api<any[]>('/catalog/regions', { realm: 'none' }) });
  const breed = breeds.data?.find((b) => b.id === value.breedId) ?? null;
  const set = (k: keyof PetFormValue) => (e: any) => onChange({ ...value, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const needExpected = breed?.isMixed;

  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, sm: 6 }}><TextField label="Кличка *" value={value.name} onChange={set('name')} slotProps={{ htmlInput: { maxLength: 40 } }} /></Grid>
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField select label="Пол *" value={value.sex} onChange={set('sex')}><MenuItem value="male">Мальчик</MenuItem><MenuItem value="female">Девочка</MenuItem></TextField>
      </Grid>
      <Grid size={12}>
        <Autocomplete
          options={breeds.data ?? []} loading={breeds.isLoading} value={breed}
          getOptionLabel={(b: any) => `${b.nameRu}${b.isMixed ? '' : ` · ${b.nameEn}`}`}
          groupBy={(b: any) => (b.isMixed ? 'Без породы' : b.isHunting && value.regionCode !== 'other' ? 'Охотничьи и ездовые (популярны на Урале)' : 'Все породы')}
          onChange={(_, b: any) => onChange({ ...value, breedId: b?.id ?? '' })}
          renderInput={(p) => <TextField {...p} label="Порода * (поиск по-русски или по-английски)" />}
          noOptionsText="Не нашли? Выберите «Метис / Дворняжка»"
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 6 }}><TextField type="date" label="Дата рождения *" value={value.birthDate} onChange={set('birthDate')} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: new Date().toISOString().slice(0, 10) } }} /></Grid>
      <Grid size={{ xs: 12, sm: 6 }}><FormControlLabel control={<Checkbox checked={!!value.birthDateApprox} onChange={set('birthDateApprox')} />} label="Дата приблизительная" /></Grid>
      <Grid size={{ xs: 12, sm: 6 }}><TextField label="Текущий вес, кг *" inputMode="decimal" value={value.currentWeightKg} onChange={set('currentWeightKg')} helperText="От 0.2 до 120 кг" /></Grid>
      {needExpected && <Grid size={{ xs: 12, sm: 6 }}><TextField label="Ожидаемый взрослый вес, кг *" value={value.expectedAdultWeightKg ?? ''} onChange={set('expectedAdultWeightKg')} helperText="Для метиса заменяет породные нормы" /></Grid>}
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField select label="Активность" value={value.activityLevel ?? 'normal'} onChange={set('activityLevel')}>
          <MenuItem value="low">Низкая</MenuItem><MenuItem value="normal">Обычная</MenuItem><MenuItem value="high">Высокая</MenuItem><MenuItem value="working">Рабочая / спортивная</MenuItem>
        </TextField>
      </Grid>
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField select label="Регион проживания *" value={value.regionCode ?? ''} onChange={set('regionCode')} helperText="Влияет на сезон обработок от клещей">
          {(regions.data ?? []).map((r) => <MenuItem key={r.code} value={r.code}>{r.nameRu}</MenuItem>)}
        </TextField>
      </Grid>
      <Grid size={{ xs: 12, sm: 6 }}><FormControlLabel control={<Checkbox checked={!!value.isNeutered} onChange={set('isNeutered')} />} label="Стерилизован(а)" /></Grid>
      <Grid size={{ xs: 12, sm: 6 }}><TextField label="Номер чипа (15 цифр)" value={value.chipNumber ?? ''} onChange={set('chipNumber')} /></Grid>
      {isNew && (
        <Grid size={12}>
          <FormControlLabel control={<Checkbox checked={!!value.pastVaccinationsDone} onChange={set('pastVaccinationsDone')} />} label="Прививки уже сделаны по графику (прошедшие отметим выполненными)" />
          <Typography variant="caption" color="text.secondary" display="block">График прививок строится по базовому протоколу РФ — его можно скорректировать позже.</Typography>
        </Grid>
      )}
    </Grid>
  );
}
