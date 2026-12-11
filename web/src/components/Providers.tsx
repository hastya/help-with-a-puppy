'use client';
import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter';
import { CssBaseline, ThemeProvider, createTheme } from '@mui/material';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactNode, createContext, useContext, useEffect, useMemo, useState } from 'react';

/**
 * Тема Material 3 в тёплой пастельной палитре (ТЗ §10 UI/UX): скругления 16+, крупные элементы,
 * светлая / тёмная / системная тема (переключатель в шапке, выбор сохраняется в localStorage).
 */
type Mode = 'light' | 'dark' | 'system';
const ModeCtx = createContext<{ mode: Mode; setMode: (m: Mode) => void }>({ mode: 'system', setMode: () => undefined });
export const useColorMode = () => useContext(ModeCtx);

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } } }));
  const [mode, setModeState] = useState<Mode>('system');
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    setModeState((localStorage.getItem('hwp_theme') as Mode) ?? 'system');
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemDark(mq.matches);
    const h = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  const setMode = (m: Mode) => { localStorage.setItem('hwp_theme', m); setModeState(m); };
  const dark = mode === 'dark' || (mode === 'system' && systemDark);

  const theme = useMemo(() => createTheme({
    palette: dark
      ? { mode: 'dark', primary: { main: '#F0A27A' }, secondary: { main: '#8CC5AE' }, background: { default: '#1C1714', paper: '#26201C' } }
      : { mode: 'light', primary: { main: '#C8643B', contrastText: '#fff' }, secondary: { main: '#4E8A73' }, background: { default: '#FFF8F3', paper: '#FFFFFF' }, text: { primary: '#2B211C', secondary: '#6B5A50' } },
    shape: { borderRadius: 16 },
    typography: { fontFamily: 'Inter, Roboto, "Segoe UI", Arial, sans-serif', h4: { fontWeight: 700 }, h5: { fontWeight: 700 }, h6: { fontWeight: 600 }, button: { textTransform: 'none', fontWeight: 600 } },
    components: {
      MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: { borderRadius: 20, minHeight: 40 } } },
      MuiCard: { defaultProps: { elevation: 0 }, styleOverrides: { root: { borderRadius: 20, border: `1px solid ${dark ? '#3a302a' : '#F0E2D8'}` } } },
      MuiPaper: { styleOverrides: { rounded: { borderRadius: 20 } } },
      MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
      MuiChip: { styleOverrides: { root: { fontWeight: 500 } } },
    },
  }), [dark]);

  return (
    <AppRouterCacheProvider>
      <ModeCtx.Provider value={{ mode, setMode }}>
        <ThemeProvider theme={theme}>
          <CssBaseline />
          <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        </ThemeProvider>
      </ModeCtx.Provider>
    </AppRouterCacheProvider>
  );
}
