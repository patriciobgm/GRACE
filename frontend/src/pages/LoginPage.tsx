import { useState, type FormEvent } from 'react';
import { Alert, Box, Button, Card, CardContent, IconButton, InputAdornment, Stack, TextField, Typography } from '@mui/material';
import { AccountBalanceOutlined, Visibility, VisibilityOff } from '@mui/icons-material';
import { isAxiosError } from 'axios';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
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
    <Stack sx={{ display: { xs: 'none', md: 'flex' }, justifyContent: 'center', p: { md: 6, lg: 9 },
      color: 'white', bgcolor: '#173629', backgroundImage: 'linear-gradient(145deg, #173629, #0b6400)' }} spacing={2}>
      <AccountBalanceOutlined sx={{ fontSize: 46 }}/>
      <Typography variant="h2" fontWeight={850}>GRACE</Typography>
      <Typography variant="h5">Governance, Risk, and Compliance</Typography>
      <Typography sx={{ color: '#d9f2dc' }}>Limay Polytechnic College</Typography>
    </Stack>
    <Box sx={{ display: 'grid', placeItems: 'center', p: { xs: 2, sm: 4 } }}>
      <Card sx={{ width: '100%', maxWidth: 460 }}>
        <CardContent sx={{ p: { xs: 3, sm: 4 }, '&:last-child': { pb: { xs: 3, sm: 4 } } }}>
          <Stack spacing={2.5} component="form" onSubmit={submit}>
            <Box>
              <Typography variant="overline" color="primary.dark">Limay Polytechnic College</Typography>
              <Typography component="h1" variant="h4">Sign In to GRACE</Typography>
              <Typography color="text.secondary" sx={{ mt: .75 }}>Use your institutional account to continue.</Typography>
            </Box>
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
