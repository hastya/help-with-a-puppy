'use client';
import { Alert, Box, Button, Card, CardContent, Checkbox, Container, FormControlLabel, Link as MLink, Stack, TextField, Typography } from '@mui/material';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, tokens } from '@/lib/api';

const TRUST_KEY = 'hwp_trust';
const INSTALL_KEY = 'hwp_install';

/** Идентификатор этого браузера (32 hex-символа); getRandomValues работает и по http в локальной сети, в отличие от randomUUID */
function installId(): string {
  let v = localStorage.getItem(INSTALL_KEY);
  if (!v) {
    v = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(INSTALL_KEY, v);
  }
  return v;
}

/**
 * U-02/U-03 Вход: email → 6-значный код из письма (TTL 5 мин, повтор через 60 с).
 * Согласия — отдельные НЕ предустановленные чекбоксы (ТЗ §5.4); без обязательных кнопка неактивна.
 * Яндекс ID / VK ID / Google появятся после регистрации OAuth-приложений (feature flag auth.providers_enabled).
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этап 3.4d, маршруты auth-trust.controller.ts):
 *  - ДОБАВЛЕНО: чекбокс «Запомнить это устройство на 30 дней» (не предустановлен) на шаге кода: после успешного входа вызывается POST /auth/trust,
 *    email и trustToken сохраняются в localStorage (ключ hwp_trust), идентификатор браузера — hwp_install. Выход из аккаунта доверие не сбрасывает.
 *  - ДОБАВЛЕНО: на доверенном устройстве на шаге email показывается кнопка «Войти без кода» (POST /auth/trusted/login); при отказе доверие удаляется из браузера.
 *  - Вход по коду из письма, согласия и коды восстановления — без изменений.
 */
export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'code' | 'recovery'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [consents, setConsents] = useState({ terms: false, privacy: false, marketing: false, analytics: false });
  const [remember, setRemember] = useState(false);
  const [trusted, setTrusted] = useState<{ email: string; token: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => { if (tokens.get('user')) router.replace('/dashboard'); }, [router]);
  useEffect(() => {
    try {
      const t = JSON.parse(localStorage.getItem(TRUST_KEY) ?? 'null');
      if (t?.email && t?.token) setTrusted(t);
    } catch { /* повреждённая запись — игнорируем */ }
  }, []);
  useEffect(() => { if (resendIn <= 0) return; const t = setTimeout(() => setResendIn(resendIn - 1), 1000); return () => clearTimeout(t); }, [resendIn]);

  const requestCode = async () => {
    setBusy(true); setError(null);
    try { await api('/auth/otp/request', { body: { email }, realm: 'none' }); setStep('code'); setResendIn(60); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const finish = (r: any) => { tokens.set('user', r); router.replace(r.onboardingCompleted ? '/dashboard' : '/onboarding'); };
  const verify = async () => {
    setBusy(true); setError(null);
    try {
      const list = Object.entries(consents).filter(([, v]) => v).map(([k]) => k);
      const r = await api('/auth/otp/verify', { body: { email, code, consents: list, device: { platform: 'web', appFlavor: 'web' } }, realm: 'none' });
      tokens.set('user', r);
      if (remember) {
        try {
          const t = await api('/auth/trust', { body: { installId: installId() } });
          localStorage.setItem(TRUST_KEY, JSON.stringify({ email: email.trim().toLowerCase(), token: t.trustToken }));
        } catch { /* доверие не оформилось — вход от этого не страдает */ }
      }
      finish(r);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const trustedLogin = async () => {
    if (!trusted) return;
    setBusy(true); setError(null);
    try {
      const { trustToken, ...r } = await api('/auth/trusted/login', { body: { email: trusted.email, trustToken: trusted.token, device: { platform: 'web', appFlavor: 'web' } }, realm: 'none' });
      localStorage.setItem(TRUST_KEY, JSON.stringify({ email: trusted.email, token: trustToken }));
      finish(r);
    } catch (e: any) {
      localStorage.removeItem(TRUST_KEY); setTrusted(null); setError(e.message);
    } finally { setBusy(false); }
  };
  const forgetTrust = () => { localStorage.removeItem(TRUST_KEY); setTrusted(null); };
  const recovery = async () => {
    setBusy(true); setError(null);
    try { finish(await api('/auth/recovery/login', { body: { email, code, device: { platform: 'web' } }, realm: 'none' })); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const c = (k: keyof typeof consents, label: React.ReactNode) => (
    <FormControlLabel control={<Checkbox checked={consents[k]} onChange={(e) => setConsents({ ...consents, [k]: e.target.checked })} />} label={<Typography variant="body2">{label}</Typography>} />
  );

  return (
    <Container maxWidth="sm" sx={{ py: { xs: 4, md: 10 } }}>
      <Typography variant="h5" component={Link} href="/" sx={{ textDecoration: 'none', color: 'inherit', display: 'block', mb: 3, textAlign: 'center' }}>🐶 Help with a pet</Typography>
      <Card>
        <CardContent sx={{ p: { xs: 3, md: 4 } }}>
          <Typography variant="h5" gutterBottom>{step === 'recovery' ? 'Вход по коду восстановления' : 'Вход или регистрация'}</Typography>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          {step === 'email' && (
            <Stack spacing={2}>
              {trusted && (
                <Alert severity="info" action={<Button size="small" onClick={forgetTrust}>Другой аккаунт</Button>}>
                  Это устройство доверено для <b>{trusted.email}</b>.
                  <Box sx={{ mt: 1 }}><Button variant="contained" size="small" disabled={busy} onClick={trustedLogin}>Войти без кода</Button></Box>
                </Alert>
              )}
              <Typography color="text.secondary">Мы отправим 6-значный код на вашу почту.</Typography>
              <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && email && requestCode()} />
              <Button variant="contained" size="large" disabled={!email || busy} onClick={requestCode}>Получить код</Button>
              <Button onClick={() => setStep('recovery')}>Войти с кодом восстановления</Button>
            </Stack>
          )}
          {step === 'code' && (
            <Stack spacing={1.5}>
              <Typography color="text.secondary">Код отправлен на <b>{email}</b>. Он действует 5 минут.</Typography>
              <TextField label="Код из письма" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} slotProps={{ htmlInput: { maxLength: 6, style: { letterSpacing: 8, fontSize: 22, textAlign: 'center' } } }} />
              <Box>
                <Typography variant="caption" color="text.secondary">Для новых пользователей:</Typography>
                {c('terms', <>Принимаю <MLink component={Link} href="/terms" target="_blank">пользовательское соглашение</MLink> *</>)}
                {c('privacy', <>Даю согласие на обработку персональных данных по <MLink component={Link} href="/privacy" target="_blank">политике</MLink> *</>)}
                {c('marketing', 'Хочу получать новости и полезные советы (push)')}
                {c('analytics', 'Разрешаю сбор анонимной статистики использования')}
              </Box>
              <FormControlLabel control={<Checkbox checked={remember} onChange={(e) => setRemember(e.target.checked)} />} label={<Typography variant="body2">Запомнить это устройство на 30 дней (вход без кода). Не включайте на чужом компьютере.</Typography>} />
              <Button variant="contained" size="large" disabled={code.length !== 6 || busy} onClick={verify}>Войти</Button>
              <Button disabled={resendIn > 0 || busy} onClick={requestCode}>{resendIn > 0 ? `Отправить код повторно через ${resendIn} с` : 'Отправить код повторно'}</Button>
              <Button onClick={() => { setStep('email'); setCode(''); }}>Изменить email</Button>
            </Stack>
          )}
          {step === 'recovery' && (
            <Stack spacing={2}>
              <TextField label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <TextField label="Код восстановления (XXXXX-XXXXX)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
              <Button variant="contained" disabled={!email || !code || busy} onClick={recovery}>Войти</Button>
              <Button onClick={() => setStep('email')}>Назад</Button>
            </Stack>
          )}
        </CardContent>
      </Card>
    </Container>
  );
}
