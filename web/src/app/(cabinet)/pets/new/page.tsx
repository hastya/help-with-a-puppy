'use client';
import { Alert, Button, Card, CardContent, Stack } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PetForm, emptyPet, toPetPayload } from '@/components/PetForm';
import { PageHeader } from '@/components/ui';
import { api } from '@/lib/api';

/** U-07 Добавление питомца */
export default function NewPet() {
  const router = useRouter();
  const qc = useQueryClient();
  const [v, setV] = useState(emptyPet);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(null);
    try { const p = await api('/pets', { body: toPetPayload(v) }); qc.invalidateQueries(); router.replace(`/pets/${p.id}`); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHeader title="Новый питомец" />
      <Card sx={{ maxWidth: 820 }}><CardContent sx={{ p: 3 }}>
        {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
        <PetForm value={v} onChange={setV} isNew />
        <Stack direction="row" spacing={1} sx={{ mt: 3 }}>
          <Button variant="contained" disabled={busy || !v.name || !v.breedId || !v.birthDate || !v.currentWeightKg} onClick={save}>Сохранить</Button>
          <Button onClick={() => router.back()}>Отмена</Button>
        </Stack>
      </CardContent></Card>
    </>
  );
}
