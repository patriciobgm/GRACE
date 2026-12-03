import { useState, type FormEvent } from 'react';
import { Alert, Box, Button, Card, CardContent, IconButton, InputAdornment, Stack, TextField, Typography } from '@mui/material';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import { isAxiosError } from 'axios';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { LpcLogo } from '../components/LpcLogo';
import { Loading } from '../components/States';

export default function LoginPage() {
  const { login, user, loading } = useAuth();
  const [params] = useSearchParams();
  const requested = params.get('next');
  const next = requested?.startsWith('/') && !requested.startsWith('//') && !requested.startsWith('/\\')
    && new URL(requested, window.location.origin).origin === window.location.origin
    && !/^\/login\/?$/i.test(new URL(requested, window.location.origin).pathname) ? requested : '/dashboard';
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  if (loading) return <Loading/>;
  if (user) return <Navigate to={next} replace/>;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await login(String(values.get('username')).trim(), String(values.get('password')));
    } catch (cause) {
      const status = isAxiosError(cause) ? cause.response?.status : undefined;
      setError(status === 400 || status === 401 ? 'Check your username and password.' : 'Sign-in is currently unavailable. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  return <Box component="main" sx={{
    minHeight: '100dvh', display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
    bgcolor: 'background.default',
  }}>
    <Box sx={{ display: { xs: 'none', md: 'grid' }, placeItems: 'center', p: { md: 4, lg: 6 },
      color: 'white', bgcolor: '#173629', backgroundImage: 'linear-gradient(145deg, #173629, #0b6400)' }}>
      <Stack direction="row" alignItems="center" spacing={2.5}>
        <LpcLogo size={96}/>
        <Box>
          <Typography variant="h2" component="div" sx={{ fontSize: 'clamp(2.75rem, 4.25vw, 4rem)', fontWeight: 850, lineHeight: 1.05 }}>
            GRACE
          </Typography>
          <Typography sx={{ mt: .5, fontWeight: 650 }}>Limay Polytechnic College</Typography>
          <Typography variant="body2" sx={{ mt: .25, color: '#d9f2dc' }}>Governance, Risk, and Compliance</Typography>
        </Box>
      </Stack>
    </Box>
    <Box sx={{ display: 'grid', placeItems: 'center', p: { xs: 2, sm: 4 } }}>
      <Card sx={{ width: '100%', maxWidth: 460 }}>
        <CardContent sx={{ p: { xs: 3, sm: 4 }, '&:last-child': { pb: { xs: 3, sm: 4 } } }}>
          <Stack spacing={2.5} component="form" onSubmit={submit}>
            <Stack direction="row" alignItems="center" gap={1.5}>
              <LpcLogo size={54} sx={{ display: { xs: 'block', md: 'none' } }}/>
              <Typography component="h1" variant="h4">Sign In</Typography>
            </Stack>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField id="username" name="username" label="Username" autoComplete="username" required fullWidth/>
            <TextField id="password" name="password" label="Password" autoComplete="current-password"
              type={show ? 'text' : 'password'} required fullWidth slotProps={{ input: { endAdornment:
                <InputAdornment position="end"><IconButton edge="end" aria-label={show ? 'Hide password' : 'Show password'}
                  onClick={() => setShow(value => !value)}>{show ? <VisibilityOff/> : <Visibility/>}</IconButton></InputAdornment>,
              } }}/>
            <Button type="submit" variant="contained" size="large" disabled={busy}>{busy ? 'Signing In…' : 'Sign In'}</Button>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  </Box>;
}
