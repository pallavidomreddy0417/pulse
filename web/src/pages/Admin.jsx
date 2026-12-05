import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Plus, ShieldCheck, Trash2, UserCog, Users } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../state/AuthContext.jsx';
import { useToast } from '../state/ToastContext.jsx';
import { PageHeader } from '../components/Badges.jsx';
import { Button, ConfirmDialog, EmptyState, Field, Input, Modal, PageLoader, Select, StatCard } from '../components/ui.jsx';
import { formatDate, initials, timeAgo } from '../lib/format.js';

function AddUserModal({ open, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'member' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setForm({ name: '', email: '', password: '', role: 'member' });
      setError('');
    }
  }, [open]);

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    try {
      await api('/users', { method: 'POST', body: form });
      toast.success('User created');
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add workspace user"
      description="New accounts can sign in immediately with the password you set."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading} icon={loading ? undefined : Plus}>
            Create user
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Full name">
          <Input autoFocus required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Grace Hopper" />
        </Field>
        <Field label="Email">
          <Input type="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="grace@example.com" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Temporary password" hint="At least 8 characters.">
            <Input type="text" required value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="ChangeMe123!" />
          </Field>
          <Field label="Role">
            <Select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </Select>
          </Field>
        </div>
        {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p> : null}
      </form>
    </Modal>
  );
}

function PasswordModal({ open, onClose, user, onSaved }) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setPassword('');
      setError('');
    }
  }, [open]);

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    try {
      await api(`/users/${user.id}`, { method: 'PATCH', body: { password } });
      toast.success(`Password updated for ${user.name}`);
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Reset password · ${user?.name || ''}`}
      description="Share the new password with the user through a secure channel."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading} icon={loading ? undefined : KeyRound}>
            Update password
          </Button>
        </>
      }
    >
      <form onSubmit={submit}>
        <Field label="New password" hint="At least 8 characters and not a common password.">
          <Input autoFocus required type="text" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="New strong password" />
        </Field>
        {error ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p> : null}
      </form>
    </Modal>
  );
}

export default function Admin() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [passwordUser, setPasswordUser] = useState(null);
  const [deleteUser, setDeleteUser] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api('/users');
      setUsers(result.users);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateRole = async (user, role) => {
    try {
      await api(`/users/${user.id}`, { method: 'PATCH', body: { role } });
      toast.success(`${user.name} is now ${role === 'admin' ? 'an admin' : 'a member'}`);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await api(`/users/${deleteUser.id}`, { method: 'DELETE' });
      toast.success('User deleted');
      setDeleteUser(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <PageLoader label="Loading users…" />;

  const list = users || [];

  return (
    <div>
      <PageHeader
        title="Users & access"
        description="Manage who can import collections, run suites and review reports."
        actions={
          <Button size="sm" onClick={() => setAddOpen(true)} icon={Plus}>
            Add user
          </Button>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatCard label="Workspace users" value={list.length} icon={Users} />
        <StatCard label="Admins" value={list.filter((user) => user.role === 'admin').length} icon={ShieldCheck} />
        <StatCard label="Active recently" value={list.filter((user) => user.last_login_at && Date.now() - new Date(user.last_login_at).getTime() < 30 * 86400000).length} icon={UserCog} hint="signed in within 30 days" />
      </div>

      {error ? (
        <EmptyState icon={Users} title="Could not load users" description={error} action={<Button onClick={load}>Try again</Button>} />
      ) : (
        <section className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-base min-w-[720px]">
              <thead>
                <tr>
                  <th>User</th>
                  <th className="w-[140px]">Role</th>
                  <th className="w-[130px]">Joined</th>
                  <th className="w-[140px]">Last sign-in</th>
                  <th className="w-[150px] text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-indigo-50 text-xs font-bold text-indigo-600 ring-1 ring-inset ring-indigo-100">
                          {initials(user.name)}
                        </span>
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 truncate text-sm font-semibold text-slate-800">
                            {user.name}
                            {user.id === me?.id ? <span className="badge border border-indigo-200 bg-indigo-50 text-indigo-600">you</span> : null}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">{user.email}</p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <Select
                        className="input-sm"
                        value={user.role}
                        disabled={user.id === me?.id}
                        onChange={(event) => updateRole(user, event.target.value)}
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                      </Select>
                    </td>
                    <td className="text-xs text-slate-500" title={formatDate(user.created_at)}>
                      {timeAgo(user.created_at)}
                    </td>
                    <td className="text-xs text-slate-500" title={formatDate(user.last_login_at)}>
                      {user.last_login_at ? timeAgo(user.last_login_at) : 'never'}
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setPasswordUser(user)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                        >
                          <KeyRound className="h-3 w-3" /> Password
                        </button>
                        <button
                          type="button"
                          disabled={user.id === me?.id}
                          onClick={() => setDeleteUser(user)}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                          aria-label={`Delete ${user.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <AddUserModal open={addOpen} onClose={() => setAddOpen(false)} onSaved={load} />
      <PasswordModal open={Boolean(passwordUser)} onClose={() => setPasswordUser(null)} user={passwordUser} onSaved={load} />
      <ConfirmDialog
        open={Boolean(deleteUser)}
        onClose={() => setDeleteUser(null)}
        onConfirm={remove}
        loading={deleting}
        title="Delete user"
        description={`${deleteUser?.name} will lose access immediately. Runs and projects they created stay in the workspace.`}
      />
    </div>
  );
}
