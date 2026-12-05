import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CirclePlay,
  FolderOpen,
  Globe2,
  Layers,
  Pencil,
  Play,
  Plus,
  Settings2,
  TestTube2,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../state/ToastContext.jsx';
import { CategoryBadge, PageHeader, StatusBadge } from '../components/Badges.jsx';
import { TrendChart } from '../components/TrendChart.jsx';
import { EnvironmentModal } from '../components/EnvironmentModal.jsx';
import { ImportModal } from '../components/ImportModal.jsx';
import { RunTable } from '../components/RunTable.jsx';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Modal,
  PageLoader,
  StatCard,
  Toggle,
} from '../components/ui.jsx';
import { formatDate, formatNumber, timeAgo } from '../lib/format.js';

function SettingsModal({ open, onClose, project, onSaved }) {
  const toast = useToast();
  const [settings, setSettings] = useState(project.settings || {});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setSettings(project.settings || {});
      setError('');
    }
  }, [open, project]);

  const submit = async () => {
    setLoading(true);
    try {
      await api(`/projects/${project.id}`, { method: 'PATCH', body: { settings } });
      toast.success('Project settings saved');
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleKeys = [
    ['autoNegative', 'Generate negative tests', 'Adds invalid-input cases on top of the happy path.'],
    ['negativeMissingField', 'Missing body field', 'Sends a JSON body with one required field removed.'],
    ['negativeInvalidJson', 'Malformed JSON', 'Sends a broken JSON body to check error handling.'],
    ['negativeNoAuth', 'Missing authentication', 'Calls an authenticated endpoint without credentials.'],
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Generation settings"
      description="Applied when a collection is imported or regenerated."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading}>
            Save settings
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Response time SLA (ms)" hint="Requests slower than this fail the latency assertion.">
          <Input
            type="number"
            min={100}
            max={120000}
            step={100}
            value={settings.slaMs ?? 5000}
            onChange={(event) => setSettings({ ...settings, slaMs: Number(event.target.value) })}
          />
        </Field>
        <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-3.5 py-3">
          <div>
            <p className="text-sm font-medium text-slate-800">Duplicate / already exists</p>
            <p className="mt-0.5 text-xs text-slate-500">
              Treat a 400/409/422 "already exists" reply to a create or update request as a pass.
            </p>
          </div>
          <Toggle
            checked={settings.duplicateAsPass ?? true}
            onChange={(value) => setSettings({ ...settings, duplicateAsPass: value })}
            label="Duplicate / already exists"
          />
        </div>
        <div className="space-y-1">
          {toggleKeys.map(([key, label, hint]) => (
            <div key={key} className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-3.5 py-3">
              <div>
                <p className="text-sm font-medium text-slate-800">{label}</p>
                <p className="mt-0.5 text-xs text-slate-500">{hint}</p>
              </div>
              <Toggle
                checked={Boolean(settings[key])}
                onChange={(value) => setSettings({ ...settings, [key]: value })}
                disabled={!settings.autoNegative && key !== 'autoNegative'}
                label={label}
              />
            </div>
          ))}
        </div>
        {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p> : null}
      </div>
    </Modal>
  );
}

export default function ProjectDetail() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [envModal, setEnvModal] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [running, setRunning] = useState('');
  const envFileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const result = await api(`/projects/${projectId}`);
      setData(result);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const runCollection = async (collectionId) => {
    setRunning(collectionId);
    try {
      const result = await api('/runs', {
        method: 'POST',
        body: {
          collectionId,
          environmentId: data?.environments?.find((env) => env.is_default)?.id,
          mode: 'suite',
          stopOnFailure: false,
        },
      });
      navigate(`/runs/${result.run.id}`);
    } catch (err) {
      toast.error(err.message);
      setRunning('');
    }
  };

  const deleteEnvironment = async (environment) => {
    if (!window.confirm(`Delete the environment "${environment.name}"?`)) return;
    try {
      await api(`/projects/${projectId}/environments/${environment.id}`, { method: 'DELETE' });
      toast.success('Environment deleted');
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const importEnvironmentFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    let payload;
    try {
      payload = JSON.parse(await file.text());
    } catch {
      toast.error('That file is not valid JSON');
      return;
    }
    try {
      const result = await api(`/projects/${projectId}/environments/import`, {
        method: 'POST',
        body: { environment: payload },
      });
      toast.success(
        `${result.created ? 'Imported' : 'Updated'} environment "${result.environment.name}" · ${result.environment.values.length} variables`
      );
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const deleteProject = async () => {
    setDeleting(true);
    try {
      await api(`/projects/${projectId}`, { method: 'DELETE' });
      toast.success('Project deleted');
      navigate('/projects');
    } catch (err) {
      toast.error(err.message);
      setDeleting(false);
    }
  };

  if (loading) return <PageLoader label="Loading project…" />;
  if (error || !data) {
    return (
      <EmptyState
        icon={FolderOpen}
        title="Project not available"
        description={error || 'This project may have been deleted.'}
        action={
          <Link to="/projects" className="btn-secondary">
            Back to projects
          </Link>
        }
      />
    );
  }

  const { project, collections, environments, runs, stats } = data;

  return (
    <div>
      <Link to="/projects" className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-indigo-600">
        <ArrowLeft className="h-3.5 w-3.5" /> All projects
      </Link>

      <PageHeader
        title={project.name}
        description={project.description || 'No description yet.'}
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)} icon={Settings2}>
              Settings
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDeleteOpen(true)} icon={Trash2} className="text-rose-600 hover:bg-rose-50">
              Delete
            </Button>
            <Button size="sm" onClick={() => setImportOpen(true)} icon={UploadCloud}>
              Add endpoints
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Pass rate" value={stats.passRate === null ? '—' : `${stats.passRate}%`} hint={`${formatNumber(stats.passed)} passed / ${formatNumber(stats.executed)} executed`} icon={CirclePlay} tone={stats.passRate >= 90 ? 'text-emerald-600' : stats.passRate !== null && stats.passRate < 70 ? 'text-rose-600' : undefined} />
        <StatCard label="Generated tests" value={formatNumber(stats.testCount)} hint={`${collections.length} collections`} icon={TestTube2} />
        <StatCard label="Recent runs" value={formatNumber(stats.totalRuns)} hint={stats.lastRunAt ? `last ${timeAgo(stats.lastRunAt)}` : 'never run'} icon={Layers} />
        <StatCard label="Environments" value={environments.length} hint={environments.find((env) => env.is_default)?.name ? `default: ${environments.find((env) => env.is_default).name}` : 'no default'} icon={Globe2} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="section-title">Collections</h2>
            <Button variant="ghost" size="xs" onClick={() => setImportOpen(true)} icon={Plus}>
              Add
            </Button>
          </div>

          {collections.length === 0 ? (
            <EmptyState
              icon={UploadCloud}
              title="No collections imported"
              description="Import a Postman collection or enter an endpoint by hand — Pulse will generate tests, negative cases and scenarios automatically."
              action={
                <Button onClick={() => setImportOpen(true)} icon={UploadCloud}>
                  Add endpoints
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {collections.map((collection) => (
                <div key={collection.id} className="card card-hover p-5">
                  <div className="flex items-start justify-between gap-3">
                    <Link to={`/collections/${collection.id}`} className="min-w-0 flex-1">
                      <h3 className="truncate text-base font-semibold text-slate-900 hover:text-indigo-700">{collection.name}</h3>
                      <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{collection.description || 'No description'}</p>
                    </Link>
                    {collection.last_run ? <StatusBadge status={collection.last_run.status} /> : <span className="badge border border-slate-200 bg-slate-50 text-slate-400">not run</span>}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    <span className="chip">{collection.request_count} requests</span>
                    <span className="chip">
                      <TestTube2 className="h-3 w-3" /> {collection.test_count} tests
                    </span>
                    <span className="chip">{collection.scenario_count} scenarios</span>
                    {collection.last_run ? (
                      <span
                        className={`badge border ${
                          (collection.last_run.summary?.passRate ?? 0) >= 90
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : (collection.last_run.summary?.passRate ?? 0) >= 70
                              ? 'border-amber-200 bg-amber-50 text-amber-700'
                              : 'border-rose-200 bg-rose-50 text-rose-700'
                        }`}
                      >
                        {collection.last_run.summary?.passRate ?? 0}% last run
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                    <span className="text-[11px] text-slate-400">
                      {collection.last_run ? `last run ${timeAgo(collection.last_run.finished_at || collection.last_run.created_at)}` : 'never run'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Link to={`/collections/${collection.id}`} className="btn-ghost btn-xs">
                        Open
                      </Link>
                      <Button
                        size="xs"
                        onClick={() => runCollection(collection.id)}
                        loading={running === collection.id}
                        icon={running === collection.id ? undefined : Play}
                      >
                        Run suite
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {runs.length ? (
            <div className="card mt-6 overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <h2 className="section-title">Recent runs</h2>
                <Link to="/runs" className="text-xs font-semibold text-indigo-600 hover:text-indigo-500">
                  View all
                </Link>
              </div>
              <RunTable runs={runs.slice(0, 6)} />
            </div>
          ) : null}
        </section>

        <aside className="space-y-6">
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="section-title">Quality trend</h2>
            </div>
            <TrendChart data={stats.trend} height={190} />
          </section>

          <section className="card">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="section-title">Environments</h2>
                <p className="mt-0.5 text-xs text-slate-500">Variables injected at run time.</p>
              </div>
              <div className="flex items-center gap-1">
                <input
                  ref={envFileRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={importEnvironmentFile}
                />
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => envFileRef.current?.click()}
                  icon={UploadCloud}
                  title="Import a Postman environment export"
                >
                  Import
                </Button>
                <Button variant="ghost" size="xs" onClick={() => setEnvModal({ mode: 'create' })} icon={Plus}>
                  Add
                </Button>
              </div>
            </div>
            <ul className="divide-y divide-slate-100">
              {environments.map((environment) => (
                <li key={environment.id} className="flex items-center gap-2 px-5 py-3">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-slate-500">
                    <Globe2 className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-sm font-medium text-slate-800">
                      {environment.name}
                      {environment.is_default ? (
                        <span className="badge border border-indigo-200 bg-indigo-50 text-indigo-600">default</span>
                      ) : null}
                    </p>
                    <p className="text-[11px] text-slate-400">{environment.values.length} variables</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEnvModal({ mode: 'edit', environment })}
                    className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    aria-label={`Edit ${environment.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteEnvironment(environment)}
                    className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    aria-label={`Delete ${environment.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
              {!environments.length ? (
                <li className="px-5 py-8 text-center text-xs text-slate-400">
                  No environments yet. Add one to override collection variables.
                </li>
              ) : null}
            </ul>
          </section>

          <section className="card p-5">
            <h2 className="section-title">Generation settings</h2>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Latency SLA</dt>
                <dd className="font-semibold text-slate-800">{project.settings?.slaMs ?? 5000} ms</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Negative tests</dt>
                <dd className="font-semibold text-slate-800">{project.settings?.autoNegative ? 'enabled' : 'disabled'}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Duplicate responses</dt>
                <dd className="font-semibold text-slate-800">
                  {project.settings?.duplicateAsPass === false ? 'fail' : 'pass'}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Test cases</dt>
                <dd className="font-semibold text-slate-800">{formatNumber(stats.testCount)}</dd>
              </div>
            </dl>
            <Button variant="secondary" size="sm" className="mt-4 w-full" onClick={() => setSettingsOpen(true)} icon={Settings2}>
              Edit settings
            </Button>
          </section>
        </aside>
      </div>

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        projectId={project.id}
        environments={environments}
        onImported={load}
      />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} project={{ ...project, settings: project.settings }} onSaved={load} />
      <EnvironmentModal
        open={Boolean(envModal)}
        onClose={() => setEnvModal(null)}
        projectId={project.id}
        environment={envModal?.environment || null}
        onSaved={load}
      />
      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={deleteProject}
        loading={deleting}
        title="Delete project"
        description={`This permanently removes "${project.name}", including its collections, generated tests and run history.`}
      />
    </div>
  );
}
