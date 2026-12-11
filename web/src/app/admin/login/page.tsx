'use client';
import { Alert, Box, Button, Card, CardContent, Container, Stack, TextField, Typography } from '@mui/material';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, tokens } from '@/lib/api';

/**
 * W-01/W-02 Вход сотрудника: email + пароль → код из приложения-аутентификатора (TOTP).
 * При первом входе показывается QR-код для подключения 2FA (Яндекс Ключ, Google Authenticator, 1Password…).
 */
export default function AdminLogin() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<any>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const done = (r: any) => { tokens.set('admin', { accessToken: r.accessToken }); localStorage.setItem('hwp_admin_profile', JSON.stringify(r.admin)); router.replace('/admin'); };

  const login = async () => {
    setBusy(true); setErr(null);
    try { const r = await api('/admin/auth/login', { body: { email, password }, realm: 'none' }); r.step === 'done' ? done(r) : setStep(r); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const verify = async () => {
    setBusy(true); setErr(null);
    try { done(await api('/admin/auth/2fa', { body: { challenge: step.challenge, code }, realm: 'none' })); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: '#2B211C', display: 'flex', alignItems: 'center' }}>
      <Container maxWidth="xs">
        <Card><CardContent sx={{ p: 4 }}>
          <Typography variant="h5" gutterBottom>Help with a pet · Админ-панель</Typography>
          <Typography variant="body2" color="text.secondary" gutterBottom>Вход для администраторов и менеджеров</Typography>
          {err && <Alert severity="error" sx={{ my: 2 }}>{err}</Alert>}
          {!step ? (
            <Stack spacing={2} sx={{ mt: 2 }} component="form" onSubmit={(e) => { e.preventDefault(); login(); }}>
              <TextField label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
              <TextField label="Пароль" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <Button type="submit" variant="contained" size="large" disabled={!email || !password || busy}>Далее</Button>
            </Stack>
          ) : (
            <Stack spacing={2} sx={{ mt: 2 }} component="form" onSubmit={(e) => { e.preventDefault(); verify(); }}>
              {step.step === '2fa_setup' && (
                <>
                  <Alert severity="info">Первый вход: отсканируйте QR-код в приложении-аутентификаторе (Яндекс Ключ, Google Authenticator) и введите 6-значный код.</Alert>
                  <Box sx={{ textAlign: 'center' }}><img src={step.qrDataUrl} alt="QR-код для подключения двухфакторной аутентификации" width={200} height={200} /></Box>
                  <Typography variant="caption" sx={{ wordBreak: 'break-all' }}>Ключ для ручного ввода: <b>{step.secret}</b></Typography>
                </>
              )}
              {step.step === '2fa' && <Typography>Введите код из приложения-аутентификатора.</Typography>}
              <TextField label="Код 2FA" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} slotProps={{ htmlInput: { style: { letterSpacing: 8, fontSize: 22, textAlign: 'center' } } }} />
              <Button type="submit" variant="contained" size="large" disabled={code.length !== 6 || busy}>Войти</Button>
              <Button onClick={() => { setStep(null); setCode(''); }}>Назад</Button>
            </Stack>
          )}
        </CardContent></Card>
      </Container>
    </Box>
  );
}
