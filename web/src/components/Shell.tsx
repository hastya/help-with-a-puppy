'use client';
import { AppBar, Avatar, Badge, Box, Divider, Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem, Toolbar, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import DarkModeIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeIcon from '@mui/icons-material/LightModeOutlined';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactNode, useState } from 'react';
import { useColorMode } from './Providers';

export interface NavItem { href: string; label: string; icon: ReactNode; group?: string; badge?: number }

/** Каркас страниц: верхняя панель + боковое меню (на мобильных — выдвижное). Общий для кабинета и админки. */
export function Shell({ title, nav, children, user, onLogout, accent }: { title: string; nav: NavItem[]; children: ReactNode; user?: string; onLogout: () => void; accent?: string }) {
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const path = usePathname();
  const { mode, setMode } = useColorMode();
  const W = 260;
  const groups = Array.from(new Set(nav.map((n) => n.group ?? '')));
  const isActive = (href: string) => (href === '/admin' || href === '/dashboard' ? path === href : path.startsWith(href));

  const drawer = (
    <Box sx={{ width: W, pt: 1 }} role="navigation">
      {groups.map((g) => (
        <List key={g} dense subheader={g ? <ListSubheader sx={{ bgcolor: 'transparent', lineHeight: '32px' }}>{g}</ListSubheader> : undefined}>
          {nav.filter((n) => (n.group ?? '') === g).map((n) => (
            <ListItemButton key={n.href} component={Link} href={n.href} selected={isActive(n.href)} onClick={() => setOpen(false)} sx={{ mx: 1, borderRadius: 3, minHeight: 44 }}>
              <ListItemIcon sx={{ minWidth: 38 }}>{n.badge ? <Badge color="error" badgeContent={n.badge}>{n.icon}</Badge> : n.icon}</ListItemIcon>
              <ListItemText primary={n.label} />
            </ListItemButton>
          ))}
        </List>
      ))}
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <AppBar position="fixed" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: 'divider', zIndex: (t) => t.zIndex.drawer + 1, bgcolor: 'background.paper' }}>
        <Toolbar>
          {!desktop && <IconButton edge="start" onClick={() => setOpen(true)} aria-label="Меню" sx={{ mr: 1 }}><MenuIcon /></IconButton>}
          <Typography variant="h6" sx={{ flexGrow: 1, color: accent ?? 'primary.main', fontWeight: 700 }} noWrap>{title}</Typography>
          <Tooltip title="Сменить тему"><IconButton onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')} aria-label="Сменить тему">{theme.palette.mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}</IconButton></Tooltip>
          <IconButton onClick={(e) => setAnchor(e.currentTarget)} aria-label="Профиль"><Avatar sx={{ width: 34, height: 34, bgcolor: 'secondary.main' }}>{(user ?? '?')[0]?.toUpperCase()}</Avatar></IconButton>
          <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
            {user && <MenuItem disabled>{user}</MenuItem>}
            <Divider />
            <MenuItem onClick={onLogout}>Выйти</MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>
      <Drawer variant={desktop ? 'permanent' : 'temporary'} open={desktop || open} onClose={() => setOpen(false)} sx={{ width: W, flexShrink: 0, '& .MuiDrawer-paper': { width: W, boxSizing: 'border-box', borderRight: 1, borderColor: 'divider' } }}>
        <Toolbar />
        {drawer}
      </Drawer>
      <Box component="main" sx={{ flexGrow: 1, p: { xs: 2, md: 4 }, maxWidth: '100%', minWidth: 0 }}>
        <Toolbar />
        {children}
      </Box>
    </Box>
  );
}
