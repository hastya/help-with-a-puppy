'use client';
import { Alert, Box, Button, Container, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { ReactNode } from 'react';
import { Loading } from '@/components/ui';
import { api } from '@/lib/api';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.2). ДЛЯ РАЗРАБОТЧИКА: общая оболочка публичных страниц /terms и /privacy.
 * Если в админке («Соглашения») опубликована версия с PDF (GET /legal/current) — показывается она (встроенный просмотр + кнопка
 * «Открыть PDF»). Иначе (заглушка 1.0 без PDF или ошибка запроса) — показывается шаблонный текст страницы (fallback).
 */
export function LegalDocView({ type, title, children }: { type: 'terms' | 'privacy'; title: string; children: ReactNode }) {
  const q = useQuery({ queryKey: ['legal-current'], queryFn: () => api<{ items: any[] }>('/legal/current', { realm: 'none' }), staleTime: 60_000 });
  const doc = q.data?.items.find((d) => d.type === type);

  if (q.isLoading) return <Container maxWidth="md" sx={{ py: 6 }}><Loading rows={2} /></Container>;
  if (!doc?.fileUrl) return <>{children}</>;
  return (
    <Container maxWidth="md" sx={{ py: 6 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={1} sx={{ mb: 2 }}>
        <Box>
          <Typography variant="h4">{title}</Typography>
          <Typography color="text.secondary">Версия {doc.versionLabel}{doc.publishedAt ? ` · опубликована ${new Date(doc.publishedAt).toLocaleDateString('ru-RU')}` : ''}</Typography>
        </Box>
        <Button variant="contained" href={doc.fileUrl} target="_blank" rel="noopener">Открыть PDF</Button>
      </Stack>
      <Box component="iframe" src={doc.fileUrl} title={title} sx={{ width: '100%', height: '75vh', border: 1, borderColor: 'divider', borderRadius: 2 }} />
      <Alert severity="info" sx={{ mt: 2 }}>Если документ не отображается внутри страницы, нажмите «Открыть PDF».</Alert>
    </Container>
  );
}
