'use client';
import { Box, Button, Card, CardContent, Container, Stack, Typography, Accordion, AccordionSummary, AccordionDetails, Link as MLink } from '@mui/material';
import Grid from '@mui/material/Grid2';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import Link from 'next/link';

/** U-01 Лендинг: оффер, 4 блока ценности, FAQ, ссылки на магазин приложений, юр. документы */
const VALUES = [
  { icon: '💉', title: 'Здоровье по графику', text: 'Календарь прививок по протоколу РФ, обработки от клещей с учётом сезона Урала, напоминания о лекарствах.' },
  { icon: '🍗', title: 'Питание без догадок', text: 'Расчёт калорий и порций по весу, возрасту и активности. База из 600+ кормов и стоп-лист опасных продуктов.' },
  { icon: '🎓', title: 'Дрессировка по плану', text: 'План на 4–8 недель с учётом породы, возраста и вашего опыта. Пошаговые уроки и дневник тренировок.' },
  { icon: '📊', title: 'Отчёты и SOS', text: 'Динамика веса с нормой породы, расходы, симптом-чекер и круглосуточные клиники Тюмени и Екатеринбурга.' },
];
const FAQ = [
  ['Сколько это стоит?', 'Приложение бесплатное. Платных функций и подписок нет.'],
  ['Для каких пород подходит?', 'В справочнике 150 пород, включая охотничьих и ездовых собак, а также метисов — для них нормы считаются по ожидаемому взрослому весу.'],
  ['Заменяет ли приложение ветеринара?', 'Нет. Сервис не оказывает ветеринарные услуги и не заменяет очный осмотр.'],
  ['Где хранятся данные?', 'На серверах в России, ФИО и email — в зашифрованном виде.'],
];

export default function Landing() {
  return (
    <Box>
      <Box sx={{ bgcolor: 'primary.main', color: 'primary.contrastText', py: { xs: 6, md: 10 } }}>
        <Container maxWidth="lg">
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 6 }}>
            <Typography variant="h6" fontWeight={700}>🐶 Help with a pet</Typography>
            <Button component={Link} href="/login" variant="contained" color="inherit" sx={{ color: 'primary.main' }}>Войти</Button>
          </Stack>
          <Typography variant="h3" fontWeight={800} sx={{ maxWidth: 720, fontSize: { xs: 32, md: 48 } }}>Забота о собаке — по породе и возрасту</Typography>
          <Typography variant="h6" sx={{ mt: 2, maxWidth: 640, opacity: 0.92, fontWeight: 400 }}>Прививки, питание, дрессировка и здоровье щенка и взрослой собаки в одном бесплатном приложении.</Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mt: 4 }}>
            <Button size="large" variant="contained" color="inherit" sx={{ color: 'primary.main' }} href="https://www.rustore.ru/" target="_blank">Скачать в RuStore</Button>
            <Button size="large" variant="outlined" color="inherit" component={Link} href="/login">Открыть веб-версию</Button>
          </Stack>
        </Container>
      </Box>
      <Container maxWidth="lg" sx={{ py: 8 }}>
        <Grid container spacing={3}>
          {VALUES.map((v) => (
            <Grid key={v.title} size={{ xs: 12, sm: 6, md: 3 }}>
              <Card sx={{ height: '100%' }}><CardContent><Typography fontSize={40} aria-hidden>{v.icon}</Typography><Typography variant="h6" sx={{ mt: 1 }}>{v.title}</Typography><Typography color="text.secondary" sx={{ mt: 1 }}>{v.text}</Typography></CardContent></Card>
            </Grid>
          ))}
        </Grid>
        <Typography variant="h5" sx={{ mt: 8, mb: 2 }}>Частые вопросы</Typography>
        {FAQ.map(([q, a]) => (
          <Accordion key={q} disableGutters elevation={0} sx={{ border: 1, borderColor: 'divider', mb: 1, borderRadius: 2, '&:before': { display: 'none' } }}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}><Typography fontWeight={600}>{q}</Typography></AccordionSummary>
            <AccordionDetails><Typography color="text.secondary">{a}</Typography></AccordionDetails>
          </Accordion>
        ))}
      </Container>
      <Box component="footer" sx={{ borderTop: 1, borderColor: 'divider', py: 4 }}>
        <Container maxWidth="lg">
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3} justifyContent="space-between">
            <Typography color="text.secondary" variant="body2">© {new Date().getFullYear()} Help with a pet. Сервис не оказывает ветеринарные услуги.</Typography>
            <Stack direction="row" spacing={3}>
              <MLink component={Link} href="/privacy" variant="body2">Политика конфиденциальности</MLink>
              <MLink component={Link} href="/terms" variant="body2">Пользовательское соглашение</MLink>
              <MLink component={Link} href="/admin/login" variant="body2" color="text.secondary">Для сотрудников</MLink>
            </Stack>
          </Stack>
        </Container>
      </Box>
    </Box>
  );
}
