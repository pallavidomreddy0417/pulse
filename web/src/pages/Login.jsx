import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Mail, ShieldCheck, User } from 'lucide-react';
import { Logo } from '../components/Brand.jsx';
import { Button, Field, Input } from '../components/ui.jsx';
import { useAuth } from '../state/AuthContext.jsx';
import { useToast } from '../state/ToastContext.jsx';

const FEATURES = [
  'Import Postman collections in one step',
  'Tests, contracts and negative cases generated automatically',
  'Dependency-aware scenarios with variable chaining',
  'Live run reports, exportable as HTML, JUnit or JSON',
];

function LoginForm({ onSwitch }) {
  const { login, verifyTwoFactor } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await login(form.email.trim(), form.password);
      if (result?.twoFactorRequired) {
        setChallenge(result.challenge);
        return;
      }
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  const verify = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      await verifyTwoFactor(challenge, code.trim());
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (challenge) {
    return (
      <form onSubmit={verify} className="space-y-4">
        <div className="flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2.5 text-xs font-medium text-indigo-700">
          <ShieldCheck className="h-4 w-4" /> Two-factor authentication is enabled for this account.
        </div>
        <Field label="Authenticator code" hint="Enter the 6-digit code, or one of your recovery codes.">
          <Input
            autoFocus
            required
            inputMode="text"
            autoComplete="one-time-code"
            className="font-mono tracking-widest"
            placeholder="000000"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </Field>
        {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p> : null}
        <Button type="submit" loading={loading} className="w-full" icon={loading ? undefined : ShieldCheck}>
          {loading ? 'Verifying…' : 'Verify & sign in'}
        </Button>
        <button
          type="button"
          onClick={() => {
            setChallenge('');
            setCode('');
            setError('');
          }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-indigo-600"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Work email">
        <div className="relative">
          <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            type="email"
            autoComplete="email"
            required
            autoFocus
            className="pl-10"
            placeholder="you@company.com"
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />
        </div>
      </Field>
      <Field label="Password">
        <div className="relative">
          <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            type={visible ? 'text' : 'password'}
            autoComplete="current-password"
            required
            className="pl-10 pr-10"
            placeholder="••••••••"
            value={form.password}
            onChange={(event) => setForm({ ...form, password: event.target.value })}
          />
          <button
            type="button"
            onClick={() => setVisible((value) => !value)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-600"
            aria-label={visible ? 'Hide password' : 'Show password'}
          >
            {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </Field>

      {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p> : null}

      <Button type="submit" loading={loading} className="w-full" icon={loading ? undefined : ArrowRight}>
        {loading ? 'Signing in…' : 'Sign in'}
      </Button>

      <p className="pt-1 text-center text-sm text-slate-500">
        New to this workspace?{' '}
        <button type="button" onClick={onSwitch} className="font-semibold text-indigo-600 hover:text-indigo-500">
          Create an account
        </button>
      </p>
    </form>
  );
}

function RegisterForm({ onSwitch }) {
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (form.password.length < 8) {
      setError('Use at least 8 characters for your password');
      return;
    }
    setLoading(true);
    try {
      await register({ name: form.name.trim(), email: form.email.trim(), password: form.password });
      toast.success('Workspace ready. Welcome to Pulse!');
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Full name">
        <div className="relative">
          <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            required
            autoFocus
            className="pl-10"
            placeholder="Ada Lovelace"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        </div>
      </Field>
      <Field label="Work email">
        <div className="relative">
          <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            type="email"
            required
            autoComplete="email"
            className="pl-10"
            placeholder="you@company.com"
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />
        </div>
      </Field>
      <Field label="Password" hint="At least 8 characters.">
        <div className="relative">
          <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            type="password"
            required
            autoComplete="new-password"
            className="pl-10"
            placeholder="Choose a strong password"
            value={form.password}
            onChange={(event) => setForm({ ...form, password: event.target.value })}
          />
        </div>
      </Field>

      {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p> : null}

      <Button type="submit" loading={loading} className="w-full">
        {loading ? 'Creating workspace…' : 'Create account'}
      </Button>

      <p className="pt-1 text-center text-sm text-slate-500">
        Already have an account?{' '}
        <button type="button" onClick={onSwitch} className="font-semibold text-indigo-600 hover:text-indigo-500">
          Sign in
        </button>
      </p>
    </form>
  );
}

export default function Login() {
  const { user } = useAuth();
  const [mode, setMode] = useState('login');

  if (user) return <Navigate to="/" replace />;

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-ink-950 lg:flex lg:flex-col lg:justify-between">
        <div className="absolute inset-0 bg-grid opacity-60" />
        <div className="absolute -left-24 top-1/3 h-96 w-96 rounded-full bg-indigo-600/25 blur-3xl" />
        <div className="absolute -right-20 bottom-0 h-80 w-80 rounded-full bg-violet-600/20 blur-3xl" />

        <div className="relative z-10 p-10">
          <Logo dark />
        </div>

        <div className="relative z-10 px-10 pb-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-indigo-300">API quality, automated</p>
          <h1 className="mt-3 max-w-lg text-4xl font-bold leading-tight tracking-tight text-white">
            Point it at a Postman collection. Get a full test suite.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-400">
            Pulse reads your requests, scripts and variables, then builds contract tests, negative cases and chained
            scenarios — and runs them on demand with rich reports.
          </p>
          <ul className="mt-8 space-y-3">
            {FEATURES.map((feature) => (
              <li key={feature} className="flex items-start gap-2.5 text-sm text-slate-300">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                {feature}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 p-10 text-xs text-slate-500">
          Self-hosted · Docker-ready · SQLite storage · No external services required
        </div>
      </div>

      <div className="flex flex-col justify-center bg-slate-50 px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            {mode === 'login' ? 'Welcome back' : 'Create your workspace'}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {mode === 'login'
              ? 'Sign in to review runs and run your generated suites.'
              : 'The first account becomes the workspace admin.'}
          </p>

          <div className="mt-8">
            {mode === 'login' ? (
              <LoginForm onSwitch={() => setMode('register')} />
            ) : (
              <RegisterForm onSwitch={() => setMode('login')} />
            )}
          </div>

          <p className="mt-10 text-center text-[11px] text-slate-400">
            By continuing you agree to keep your API keys inside environment variables. Nothing leaves your deployment.
          </p>
        </div>
      </div>
    </div>
  );
}
