import { useEffect, useState } from 'react';
import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../state/ToastContext.jsx';
import { Button, Field, Input, Modal, Toggle } from './ui.jsx';

function emptyRow() {
  return { key: '', value: '', secret: false, enabled: true };
}

export function EnvironmentModal({ open, onClose, projectId, environment, onSaved }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [rows, setRows] = useState([emptyRow()]);
  const [reveal, setReveal] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(environment?.name || '');
    setIsDefault(Boolean(environment?.is_default));
    setRows(
      environment?.values?.length
        ? environment.values.map((entry) => ({
            key: entry.key || '',
            value: entry.value ?? '',
            secret: Boolean(entry.secret),
            enabled: entry.enabled !== false,
          }))
        : [emptyRow()]
    );
    setReveal({});
    setError('');
  }, [open, environment]);

  const update = (index, patch) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!name.trim()) {
      setError('Environment name is required');
      return;
    }
    const values = rows
      .filter((row) => row.key.trim())
      .map((row) => ({ key: row.key.trim(), value: row.value, secret: row.secret, enabled: row.enabled }));
    setLoading(true);
    try {
      if (environment) {
        await api(`/projects/${projectId}/environments/${environment.id}`, {
          method: 'PATCH',
          body: { name: name.trim(), values, is_default: isDefault },
        });
        toast.success('Environment updated');
      } else {
        await api(`/projects/${projectId}/environments`, {
          method: 'POST',
          body: { name: name.trim(), values, is_default: isDefault },
        });
        toast.success('Environment created');
      }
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
      title={environment ? 'Edit environment' : 'New environment'}
      description="Key/value pairs are merged into collection and request variables at run time."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading}>
            {environment ? 'Save changes' : 'Create environment'}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Environment name">
            <Input autoFocus required value={name} onChange={(event) => setName(event.target.value)} placeholder="Staging" maxLength={120} />
          </Field>
          <label className="flex h-11 items-center gap-2.5 rounded-xl border border-slate-200 px-3.5">
            <Toggle checked={isDefault} onChange={setIsDefault} label="Default environment" />
            <span className="text-sm font-medium text-slate-600">Default</span>
          </label>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="label mb-0">Variables</span>
            <span className="text-[11px] text-slate-400">{rows.filter((row) => row.key.trim()).length} defined</span>
          </div>
          <div className="space-y-2">
            {rows.map((row, index) => (
              <div key={index} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/50 p-2">
                <Toggle checked={row.enabled} onChange={(value) => update(index, { enabled: value })} label="Enabled" />
                <Input
                  className="input-sm flex-1 font-mono"
                  placeholder="baseUrl"
                  value={row.key}
                  onChange={(event) => update(index, { key: event.target.value })}
                />
                <div className="relative flex-1">
                  <Input
                    className="input-sm w-full pr-9 font-mono"
                    placeholder="https://api.example.com"
                    type={row.secret && !reveal[index] ? 'password' : 'text'}
                    value={row.value}
                    onChange={(event) => update(index, { value: event.target.value })}
                  />
                  {row.secret ? (
                    <button
                      type="button"
                      onClick={() => setReveal((current) => ({ ...current, [index]: !current[index] }))}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
                      aria-label={reveal[index] ? 'Hide value' : 'Reveal value'}
                    >
                      {reveal[index] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  title="Mark as secret"
                  onClick={() => update(index, { secret: !row.secret })}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                    row.secret
                      ? 'border-amber-200 bg-amber-50 text-amber-700'
                      : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                  }`}
                >
                  secret
                </button>
                <button
                  type="button"
                  onClick={() => setRows((current) => (current.length === 1 ? [emptyRow()] : current.filter((_, i) => i !== index)))}
                  className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                  aria-label="Remove variable"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setRows((current) => [...current, emptyRow()])}
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-500 transition hover:border-indigo-300 hover:text-indigo-600"
          >
            <Plus className="h-3.5 w-3.5" /> Add variable
          </button>
        </div>

        {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p> : null}
      </form>
    </Modal>
  );
}
