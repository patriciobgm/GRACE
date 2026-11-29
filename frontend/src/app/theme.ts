import { createTheme } from '@mui/material/styles';

export const theme = createTheme({
  palette: {
    primary: { main: '#0B6400', dark: '#084900', light: '#E5F3E2', contrastText: '#FFFFFF' },
    secondary: { main: '#227600', light: '#EFF9EC' },
    background: { default: '#F4F7F4', paper: '#FFFFFF' },
    text: { primary: '#16271E', secondary: '#4E6055' },
    divider: '#DCE5DE',
    success: { main: '#176039', light: '#E8F5EA' },
    info: { main: '#255881', light: '#EAF3FA' },
    warning: { main: '#795200', light: '#FFF3CD', contrastText: '#382800' },
    error: { main: '#A52825', light: '#FBEDEB' },
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: '"Segoe UI", system-ui, -apple-system, sans-serif',
    h1: { fontSize: '2.25rem', fontWeight: 750, lineHeight: 1.2, letterSpacing: '-.035em' },
    h4: { fontSize: 'clamp(1.6rem, 3vw, 2.125rem)', fontWeight: 750, lineHeight: 1.2, letterSpacing: '-.025em' },
    h5: { fontSize: '1.2rem', fontWeight: 700, lineHeight: 1.3 },
    h6: { fontSize: '1rem', fontWeight: 700 },
    body1: { fontSize: '.9375rem', lineHeight: 1.55 },
    body2: { fontSize: '.875rem', lineHeight: 1.5 },
    button: { fontWeight: 700, textTransform: 'none' },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { minHeight: 40, borderRadius: 8 } },
    },
    MuiCard: {
      styleOverrides: { root: { border: '1px solid #DCE5DE', boxShadow: '0 2px 6px #16271E08' } },
    },
    MuiOutlinedInput: { styleOverrides: { root: { backgroundColor: '#FFFFFF' } } },
    MuiTableHead: { styleOverrides: { root: { backgroundColor: '#F0F5F1' } } },
    MuiTableCell: {
      styleOverrides: { head: { fontWeight: 700, color: '#34483B', whiteSpace: 'nowrap' } },
    },
    MuiTooltip: { defaultProps: { arrow: true } },
  },
});
