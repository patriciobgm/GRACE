import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppBar, Avatar, Badge, Box, Breadcrumbs, Collapse, Drawer, IconButton, List, ListItemButton,
  ListItemIcon, ListItemText, Stack, Toolbar, Tooltip, Typography } from '@mui/material';
import { DashboardOutlined, GavelOutlined, WarningAmberOutlined, FactCheckOutlined,
  PsychologyOutlined, AssessmentOutlined, HistoryOutlined, AdminPanelSettingsOutlined,
  ExpandMore, LogoutOutlined, Menu, NotificationsNoneOutlined, Close } from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { Link, matchPath, useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { toTitleCase } from '../utils/text';

const width = 250;
type NavLink = { label: string; to: string };
type Section = { label: string; icon: ReactNode; links: NavLink[] };
const dashboard: NavLink = { label: 'Executive Dashboard', to: '/dashboard' };
const alerts: NavLink = { label: 'Monitoring Alerts', to: '/monitoring/alerts' };
const reports: NavLink = { label: 'Reports', to: '/reports' };
const audit: NavLink = { label: 'Audit Trail', to: '/audit' };
const sections: Section[] = [
  { label: 'Governance', icon: <GavelOutlined/>, links: [
    { label: 'Strategic Objectives', to: '/governance/objectives' }, { label: 'Decision Register', to: '/governance/decisions' },
  ] },
  { label: 'Risk Management', icon: <WarningAmberOutlined/>, links: [
    { label: 'Risk Register', to: '/risks' }, { label: 'Mitigation Actions', to: '/risks/mitigations' }, { label: 'Risk Heat Map', to: '/risks/heat-map' },
  ] },
  { label: 'Compliance', icon: <FactCheckOutlined/>, links: [
    { label: 'Compliance Obligations', to: '/compliance/obligations' }, { label: 'Compliance Findings', to: '/compliance/findings' },
    { label: 'Corrective Actions', to: '/compliance/corrective-actions' },
  ] },
  { label: 'AI Decision Support', icon: <PsychologyOutlined/>, links: [
    { label: 'Decision Support', to: '/ai/decision-support' }, { label: 'Review History', to: '/ai/history' },
  ] },
];
const administration: Section = { label: 'Administration', icon: <AdminPanelSettingsOutlined/>, links: [
  { label: 'Users', to: '/administration/users' }, { label: 'Offices', to: '/administration/offices' },
  { label: 'Risk Categories', to: '/administration/risk-categories' }, { label: 'Settings', to: '/administration/settings' },
] };
const detailRoutes = [
  ['Risk Assessment', '/risks/:id', '/risks'], ['Register Risk', '/risks/new', '/risks'],
  ['Mitigation Action', '/risks/mitigations/:id', '/risks/mitigations'],
  ['Strategic Objective', '/governance/objectives/:id', '/governance/objectives'],
  ['KPI Measurements', '/governance/kpis/:id', '/governance/objectives'],
  ['Governance Decision', '/governance/decisions/:id', '/governance/decisions'],
  ['Edit Decision', '/governance/decisions/:id/edit', '/governance/decisions'],
  ['Record Decision', '/governance/decisions/new', '/governance/decisions'],
  ['Compliance Obligation', '/compliance/obligations/:id', '/compliance/obligations'],
  ['Compliance Finding', '/compliance/findings/:id', '/compliance/findings'],
  ['Corrective Action', '/compliance/corrective-actions/:id', '/compliance/corrective-actions'],
  ['Alert Detail', '/monitoring/alerts/:id', '/monitoring/alerts'],
  ['Advisory Review', '/ai/reviews/:id', '/ai/history'], ['Report Preview', '/reports/:slug', '/reports'],
];
const itemStyle = {
  color: '#E3F0E7', borderRadius: 1.5, minHeight: 42, mb: 0.25,
  '&:hover': { bgcolor: '#284839' }, '&.Mui-selected, &.Mui-selected:hover': { bgcolor: '#D9F2DC', color: '#113B20' },
  '&.Mui-focusVisible': { outlineColor: '#B5EAB9', outlineOffset: -2 },
};

export function AppShell({ children }: { children: ReactNode }) {
  const [mobile, setMobile] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const { pathname } = useLocation();
  const { user, logout } = useAuth();
  const main = useRef<HTMLElement>(null);
  const groups = user?.role === 'SYSTEM_ADMIN' ? [...sections, administration] : sections;
  const all = [dashboard, alerts, reports, audit, ...groups.flatMap(group => group.links)];
  const exact = all.find(link => link.to === pathname);
  const detail = [...detailRoutes].reverse().find(([, route]) => matchPath(route, pathname));
  const current = exact?.label ?? detail?.[0] ?? 'GRACE';
  const activePath = exact?.to ?? detail?.[2];
  const parent = detail && !exact ? all.find(link => link.to === detail[2]) : undefined;
  const name = user?.full_name || user?.username || '';
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'GR';
  const notice = useQuery({
    queryKey: ['/monitoring/alerts/', 'open-count'],
    queryFn: async () => (await api.get<{ count: number }>('/monitoring/alerts/', { params: { status: 'OPEN' } })).data.count,
    refetchInterval: 60_000, enabled: Boolean(user),
  });
  useEffect(() => {
    document.title = `${current} | GRACE`;
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [current, pathname]);

  const makeLink = (link: NavLink, icon?: ReactNode) => <Box component="li" key={link.to}><ListItemButton component={Link}
    to={link.to} selected={activePath === link.to} aria-current={pathname === link.to ? 'page' : undefined}
    onClick={() => setMobile(false)} sx={{ ...itemStyle, pl: icon ? 1.5 : 5.5, minHeight: icon ? 42 : 39 }}>
    {icon && <ListItemIcon sx={{ minWidth: 34, color: 'inherit' }}>{icon}</ListItemIcon>}
    <ListItemText primary={link.label} slotProps={{ primary: { variant: 'body2', fontWeight: activePath === link.to ? 750 : 500 } }}/>
  </ListItemButton></Box>;
  const sidebar = (isMobile = false) => <Stack sx={{ height: '100%' }}>
    <Stack direction="row" spacing={1.25} alignItems="center" sx={{ px: 2, minHeight: 82 }}>
      <Box sx={{ width: 38, height: 38, flexShrink: 0, borderRadius: 2, display: 'grid', placeItems: 'center',
        bgcolor: '#C8F3CC', color: '#123A1F', fontWeight: 850 }}>G</Box>
      <Box sx={{ flex: 1 }}><Typography fontWeight={800} letterSpacing=".08em">GRACE</Typography>
        <Typography variant="caption" sx={{ color: '#BCD5C4' }}>Limay Polytechnic College</Typography></Box>
      {isMobile && <IconButton aria-label="Close navigation" onClick={() => setMobile(false)} sx={{ color: 'inherit' }}><Close/></IconButton>}
    </Stack>
    <Box component="nav" aria-label="Main navigation" sx={{ flex: 1, overflowY: 'auto', px: 1.5, py: 1 }}>
      <List disablePadding>
        {makeLink(dashboard, <DashboardOutlined/>)}
        {makeLink(alerts, <NotificationsNoneOutlined/>)}
        {groups.map(group => {
          const open = expanded[group.label] ?? group.links.some(link => link.to === activePath);
          return <Box component="li" key={group.label}>
            <ListItemButton component="button" type="button" aria-expanded={open} sx={{ ...itemStyle, width: '100%' }}
              onClick={() => setExpanded(values => ({ ...values, [group.label]: !open }))}>
              <ListItemIcon sx={{ minWidth: 34, color: 'inherit' }}>{group.icon}</ListItemIcon>
              <ListItemText primary={group.label} slotProps={{ primary: { variant: 'body2', fontWeight: 650 } }}/>
              <ExpandMore fontSize="small" sx={{ transform: open ? 'rotate(180deg)' : 'none' }}/>
            </ListItemButton>
            <Collapse in={open} unmountOnExit><List disablePadding>{group.links.map(link => makeLink(link))}</List></Collapse>
          </Box>;
        })}
        {makeLink(reports, <AssessmentOutlined/>)}
        {makeLink(audit, <HistoryOutlined/>)}
      </List>
    </Box>
    <Stack direction="row" spacing={1.25} alignItems="center" sx={{ p: 1.75, borderTop: '1px solid #375446' }}>
      <Avatar sx={{ bgcolor: '#C8F3CC', color: '#133D23', width: 32, height: 32, fontSize: '.8rem' }}>{initials}</Avatar>
      <Box sx={{ flex: 1, minWidth: 0 }}><Typography variant="body2" noWrap fontWeight={700}>{name}</Typography>
        <Typography variant="caption" sx={{ color: '#BCD5C4' }}>{toTitleCase(user?.role ?? '')}</Typography></Box>
      <Tooltip title="Sign Out"><IconButton aria-label="Sign out" onClick={() => void logout()} sx={{ color: 'inherit' }}><LogoutOutlined/></IconButton></Tooltip>
    </Stack>
  </Stack>;
  const drawerPaper = { width, bgcolor: '#173629', color: '#F8FFF8', border: 0 };
  return <Box sx={{ display: 'flex', minHeight: '100vh' }}>
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <AppBar className="no-print" position="fixed" color="inherit" elevation={0} sx={{
      width: { lg: `calc(100% - ${width}px)` }, borderBottom: '1px solid', borderColor: 'divider',
    }}>
      <Toolbar sx={{ minHeight: '64px !important', gap: 1.25 }}>
        <IconButton aria-label="Open navigation" aria-expanded={mobile} sx={{ display: { lg: 'none' } }} onClick={() => setMobile(true)}><Menu/></IconButton>
        <Breadcrumbs aria-label="Breadcrumb" maxItems={2} sx={{ flex: 1, minWidth: 0, display: { xs: 'none', sm: 'block' } }}>
          {pathname !== dashboard.to && <Link className="content-link" to={dashboard.to}>Home</Link>}
          {parent && <Link className="content-link" to={parent.to}>{parent.label}</Link>}
          <Typography variant="body2" fontWeight={700} aria-current="page">{current}</Typography>
        </Breadcrumbs>
        <Typography variant="body2" noWrap fontWeight={700} sx={{ display: { xs: 'block', sm: 'none' }, flex: 1 }}>{current}</Typography>
        <Tooltip title="Open Alerts"><IconButton aria-label={`Open monitoring alerts (${notice.data ?? 0} open)`} component={Link} to="/monitoring/alerts?status=OPEN">
          <Badge badgeContent={notice.data} color="error" max={99}><NotificationsNoneOutlined/></Badge>
        </IconButton></Tooltip>
        <Avatar sx={{ bgcolor: 'primary.light', color: 'primary.dark', width: 34, height: 34, fontSize: '.8rem' }}>{initials}</Avatar>
      </Toolbar>
    </AppBar>
    <Drawer variant="permanent" className="no-print" sx={{ display: { xs: 'none', lg: 'block' }, width, flexShrink: 0,
      '& .MuiDrawer-paper': drawerPaper }}>{sidebar()}</Drawer>
    <Drawer className="no-print" open={mobile} onClose={() => setMobile(false)} sx={{ display: { lg: 'none' }, '& .MuiDrawer-paper': drawerPaper }}>{sidebar(true)}</Drawer>
    <Box component="main" id="main-content" tabIndex={-1} ref={main} sx={{ flex: 1, minWidth: 0, pt: '64px', pb: 5, outline: 'none' }}>
      <Box sx={{ maxWidth: 1700, mx: 'auto' }}>{children}</Box>
    </Box>
  </Box>;
}
