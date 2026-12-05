import { useCallback, useEffect, useState } from 'react';
import { Activity, CheckCircle2, Cpu, Database, ExternalLink, KeyRound, LogOut, RefreshCw, Server, ShieldCheck, Smartphone, UserRound } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../state/AuthContext.jsx';
import { useToast } from '../state/ToastContext.jsx';
import { PageHeader } from '../components/Badges.jsx';
import { Button, CopyButton, Field, Input, PageLoader } from '../components/ui.jsx';
import { formatDate, initials, timeAgo } from '../lib/format.js';

export default function Settings() {
  const { user, setUser, logout } = useAuth();
  const toast = useToast();
  const [profile, setProfile] = useState({ name: user?.name || '' });
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState('');

  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  const [twoFactorSetup, setTwoFactorSetup] = useState(null);
  const [enableCode, setEnableCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [twoFactorLoading, setTwoFactorLoading] = useState(false);
  const [twoFactorError, setTwoFactorError] = useState('');

  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState('');

  const loadHealth = useCallback(async () => {
    try {
      const result = await api('/health');
      setHealth(result);
      setHealthError('');
    } catch (err) {
      setHealthError(err.message);
    }
  }, []);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    setProfile({ name: user?.name || '' });
  }, [user]);

  if (!user) return <PageLoader />;

  const saveProfile = async (event) => {
    event.preventDefault();
    setProfileError('');
    setProfileLoading(true);
    try {
      const result = await api('/auth/me', { method: 'PATCH', body: { name: profile.name } });
      setUser(result.user);
      toast.success('Profile updated');
    } catch (err) {
      setProfileError(err.message);
    } finally {
      setProfileLoading(false);
    }
  };

  const savePassword = async (event) => {
    event.preventDefault();
    setPasswordError('');
    if (passwords.newPassword !== passwords.confirm) {
      setPasswordError('New passwords do not match');
      return;
    }
    setPasswordLoading(true);
    try {
      await api('/auth/me', {
        method: 'PATCH',
        body: { currentPassword: passwords.currentPassword, newPassword: passwords.newPassword },
      });
      setPasswords({ currentPassword: '', newPassword: '', confirm: '' });
      toast.success('Password changed');
    } catch (err) {
      setPasswordError(err.message);
    } finally {
      setPasswordLoading(false);
    }
  };

  const startTwoFactorSetup = async () => {
    setTwoFactorError('');
    setTwoFactorLoading(true);
    try {
      const result = await api('/auth/2fa/setup', { method: 'POST' });
      setTwoFactorSetup(result.setup);
      setRecoveryCodes([]);
    } catch (err) {
      setTwoFactorError(err.message);
    } finally {
      setTwoFactorLoading(false);
    }
  };

  const enableTwoFactor = async (event) => {
    event.preventDefault();
    setTwoFactorError('');
    setTwoFactorLoading(true);
    try {
      const result = await api('/auth/2fa/enable', { method: 'POST', body: { code: enableCode.trim() } });
      setUser(result.user);
      setTwoFactorSetup(null);
      setEnableCode('');
      setRecoveryCodes(result.recoveryCodes || []);
      toast.success('Two-factor authentication enabled');
    } catch (err) {
      setTwoFactorError(err.message);
    } finally {
      setTwoFactorLoading(false);
    }
  };

  const disableTwoFactor = async (event) => {
    event.preventDefault();
    setTwoFactorError('');
    setTwoFactorLoading(true);
    try {
      const result = await api('/auth/2fa/disable', { method: 'POST', body: { code: disableCode.trim() } });
      setUser(result.user);
      setDisableCode('');
      setRecoveryCodes([]);
      toast.success('Two-factor authentication disabled');
    } catch (err) {
      setTwoFactorError(err.message);
    } finally {
      setTwoFactorLoading(false);
    }
  };

  const regenerateRecoveryCodes = async (event) => {
    event.preventDefault();
    setTwoFactorError('');
    setTwoFactorLoading(true);
    try {
      const result = await api('/auth/2fa/recovery-codes', { method: 'POST', body: { code: recoveryInput.trim() } });
      setRecoveryCodes(result.recoveryCodes || []);
      setRecoveryInput('');
      toast.success('Recovery codes regenerated');
    } catch (err) {
      setTwoFactorError(err.message);
    } finally {
      setTwoFactorLoading(false);
    }
  };

  return (
    <div>
      <PageHeader title="Settings" description="Your profile, credentials and deployment details." />

      <div className="grid gap-6 xl:grid-cols-[1.15fr_1fr]">
        <div className="space-y-6">
          <section className="card p-5">
            <div className="flex items-center gap-4">
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-lg font-bold text-white shadow-lg shadow-indigo-950/20">
                {initials(user.name)}
              </span>
              <div>
                <p className="text-base font-semibold text-slate-900">{user.name}</p>
                <p className="text-xs text-slate-500">{user.email}</p>
                <p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                  <ShieldCheck className="h-3 w-3" /> {user.role === 'admin' ? 'Workspace admin' : 'Member'} · joined {formatDate(user.created_at, { year: 'numeric' })}
                </p>
              </div>
            </div>

            <form onSubmit={saveProfile} className="mt-6 space-y-4 border-t border-slate-100 pt-5">
              <Field label="Display name">
                <Input required maxLength={120} value={profile.name} onChange={(event) => setProfile({ name: event.target.value })} />
              </Field>
              <Field label="Email" hint="Contact an admin if the email on your account needs to change.">
                <Input value={user.email} disabled />
              </Field>
              {profileError ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{profileError}</p> : null}
              <div className="flex justify-end">
                <Button type="submit" size="sm" loading={profileLoading} icon={profileLoading ? undefined : UserRound}>
                  Save profile
                </Button>
              </div>
            </form>
          </section>

          <section className="card p-5">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-slate-400" />
              <h2 className="section-title">Change password</h2>
            </div>
            <form onSubmit={savePassword} className="mt-4 space-y-4">
              <Field label="Current password">
                <Input
                  required
                  type="password"
                  autoComplete="current-password"
                  value={passwords.currentPassword}
                  onChange={(event) => setPasswords({ ...passwords, currentPassword: event.target.value })}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="New password" hint="At least 8 characters.">
                  <Input
                    required
                    type="password"
                    autoComplete="new-password"
                    value={passwords.newPassword}
                    onChange={(event) => setPasswords({ ...passwords, newPassword: event.target.value })}
                  />
                </Field>
                <Field label="Confirm new password">
                  <Input
                    required
                    type="password"
                    autoComplete="new-password"
                    value={passwords.confirm}
                    onChange={(event) => setPasswords({ ...passwords, confirm: event.target.value })}
                  />
                </Field>
              </div>
              {passwordError ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{passwordError}</p> : null}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={logout}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-rose-600"
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign out of this device
                </button>
                <Button type="submit" size="sm" loading={passwordLoading}>
                  Update password
                </Button>
              </div>
            </form>
          </section>

          <section className="card p-5">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-slate-400" />
                <h2 className="section-title">Two-factor authentication</h2>
              </div>
              <span
                className={`badge border ${
                  user.two_factor_enabled
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-slate-50 text-slate-500'
                }`}
              >
                {user.two_factor_enabled ? 'enabled' : 'off'}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              Use an authenticator app (TOTP) and keep recovery codes in a safe place. Recovery codes work if you lose
              your device.
            </p>

            {!user.two_factor_enabled ? (
              <div className="mt-4 space-y-4">
                {!twoFactorSetup ? (
                  <Button size="sm" onClick={startTwoFactorSetup} loading={twoFactorLoading} icon={twoFactorLoading ? undefined : ShieldCheck}>
                    Set up authenticator
                  </Button>
                ) : (
                  <form onSubmit={enableTwoFactor} className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
                      <div className="rounded-xl border border-slate-200 bg-white p-3">
                        <img src={twoFactorSetup.qr} alt="Authenticator QR code" className="h-36 w-36" />
                      </div>
                      <div className="space-y-3">
                        <Field label="Manual setup key" hint="Scan the QR or enter this key in your authenticator app.">
                          <Input readOnly value={twoFactorSetup.secret} className="font-mono text-xs" />
                        </Field>
                        <Field label="6-digit code">
                          <Input
                            required
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            value={enableCode}
                            onChange={(event) => setEnableCode(event.target.value)}
                            placeholder="000000"
                            className="font-mono tracking-widest"
                          />
                        </Field>
                        <Button type="submit" size="sm" loading={twoFactorLoading}>
                          Enable 2FA
                        </Button>
                      </div>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <form onSubmit={disableTwoFactor} className="space-y-3 rounded-xl border border-slate-200 p-4">
                  <p className="text-xs font-semibold text-slate-800">Disable 2FA</p>
                  <Field label="Authenticator code">
                    <Input
                      required
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={disableCode}
                      onChange={(event) => setDisableCode(event.target.value)}
                      className="font-mono tracking-widest"
                    />
                  </Field>
                  <Button type="submit" variant="danger" size="sm" loading={twoFactorLoading}>
                    Disable
                  </Button>
                </form>
                <form onSubmit={regenerateRecoveryCodes} className="space-y-3 rounded-xl border border-slate-200 p-4">
                  <p className="text-xs font-semibold text-slate-800">Regenerate recovery codes</p>
                  <Field label="Authenticator code">
                    <Input
                      required
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={recoveryInput}
                      onChange={(event) => setRecoveryInput(event.target.value)}
                      className="font-mono tracking-widest"
                    />
                  </Field>
                  <Button type="submit" variant="secondary" size="sm" loading={twoFactorLoading} icon={twoFactorLoading ? undefined : RefreshCw}>
                    Regenerate
                  </Button>
                </form>
              </div>
            )}

            {recoveryCodes.length ? (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold text-amber-900">Recovery codes — save these now</p>
                  <CopyButton value={recoveryCodes.join('\n')} label="Copy codes" />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-xs text-amber-900 sm:grid-cols-4">
                  {recoveryCodes.map((code) => (
                    <span key={code} className="rounded bg-white px-2 py-1.5 text-center">
                      {code}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {twoFactorError ? <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{twoFactorError}</p> : null}
          </section>
        </div>

        <div className="space-y-6">
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="section-title">Deployment</h2>
              {health ? (
                <span className="badge border border-emerald-200 bg-emerald-50 text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" /> healthy
                </span>
              ) : (
                <span className="badge border border-rose-200 bg-rose-50 text-rose-700">unreachable</span>
              )}
            </div>
            <dl className="mt-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <dt className="flex items-center gap-1.5 text-slate-500">
                  <Activity className="h-3.5 w-3.5" /> Service
                </dt>
                <dd className="font-mono font-semibold text-slate-800">{health?.service || 'api-automation-portal'}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="flex items-center gap-1.5 text-slate-500">
                  <Cpu className="h-3.5 w-3.5" /> Version
                </dt>
                <dd className="font-mono font-semibold text-slate-800">v{health?.version || '1.0.0'}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="flex items-center gap-1.5 text-slate-500">
                  <Database className="h-3.5 w-3.5" /> Storage
                </dt>
                <dd className="font-semibold text-slate-800">SQLite (embedded)</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="flex items-center gap-1.5 text-slate-500">
                  <Server className="h-3.5 w-3.5" /> Last check
                </dt>
                <dd className="text-slate-600" title={health?.time}>
                  {health?.time ? timeAgo(health.time) : '—'}
                </dd>
              </div>
            </dl>
            {healthError ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{healthError}</p> : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="secondary" size="xs" onClick={loadHealth}>
                Re-check
              </Button>
              <a href="/demo-api/health" target="_blank" rel="noreferrer" className="btn-secondary btn-xs">
                <ExternalLink className="h-3 w-3" /> Demo API health
              </a>
            </div>
          </section>

          <section className="card p-5">
            <h2 className="section-title">About Pulse</h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              A self-hosted portal that turns Postman collections into executable API test suites. Requests, scripts and
              variables are parsed locally; nothing is sent to third parties. Data lives in a single SQLite file inside the
              container volume.
            </p>
            <ul className="mt-4 space-y-2 text-xs text-slate-500">
              {[
                'Contract, negative and script-driven assertions',
                'Dependency-aware scenario generation',
                'JUnit XML, HTML and JSON report exports',
                'First registered account becomes admin',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  {item}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
