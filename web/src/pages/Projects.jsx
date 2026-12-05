import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Beaker, FolderKanban, Layers, Plus, TestTube2, Timer } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../state/ToastContext.jsx';
import { PageHeader } from '../components/Badges.jsx';
import { Button, EmptyState, Field, Input, Modal, PageLoader, StatCard, Textarea } from '../components/ui.jsx';
import { formatDate, formatNumber, timeAgo } from '../lib/format.js';

function CreateProjectModal({ open, onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', description: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setForm({ name: '', description: '' });
      setError('');
    }
  }, [open]);

  const submit = async (event) => {
    event.preventDefault();
    if (!form.name.trim()) {
      setError('Give the project a name');
      return;
    }
    setLoading(true);
    try {
      const result = await api('/projects', { method: 'POST', body: form });
      toast.success('Project created');
      onCreated?.(result.project);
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
      title="New project"
      description="A project groups collections, environments and runs."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading}>
            Create project
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Project name">
          <Input
            autoFocus
            required
            maxLength={160}
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            placeholder="Payments API"
          />
        </Field>
        <Field label="Description" hint="Optional — what does this API do?">
          <Textarea
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            placeholder="Core payment and refund endpoints used by checkout."
            maxLength={2000}
          />
        </Field>
        {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p> : null}
      </form>
    </Modal>
  );
}

export default function Projects() {
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api('/projects');
      setData(result);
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

  const loadDemo = async () => {
    setDemoLoading(true);
    try {
      const result = await api('/projects/demo/load', { method: 'POST', body: {} });
      toast.success('Demo project loaded');
      navigate(`/projects/${result.projectId}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDemoLoading(false);
    }
  };

  if (loading) return <PageLoader label="Loading projects…" />;

  const projects = data?.projects || [];

  return (
    <div>
      <PageHeader
        title="Projects"
        description="Workspaces for your collections, generated suites and environments."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={loadDemo} loading={demoLoading} icon={demoLoading ? undefined : Beaker}>
              Demo project
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)} icon={Plus}>
              New project
            </Button>
          </>
        }
      />

      {error ? (
        <EmptyState icon={FolderKanban} title="Could not load projects" description={error} action={<Button onClick={load}>Try again</Button>} />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No projects yet"
          description="Create a project to import your first Postman collection. Or load the demo to explore a fully working example."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => setCreateOpen(true)} icon={Plus}>
                New project
              </Button>
              <Button variant="secondary" onClick={loadDemo} loading={demoLoading} icon={Beaker}>
                Load demo
              </Button>
            </div>
          }
        />
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-3">
            <StatCard label="Projects" value={projects.length} icon={FolderKanban} />
            <StatCard label="Generated tests" value={formatNumber(projects.reduce((sum, p) => sum + (p.test_count || 0), 0))} icon={TestTube2} />
            <StatCard label="Scenarios" value={formatNumber(projects.reduce((sum, p) => sum + (p.scenario_count || 0), 0))} icon={Layers} />
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {projects.map((project) => (
              <Link key={project.id} to={`/projects/${project.id}`} className="card card-hover group flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-indigo-500/10 to-violet-500/10 text-indigo-600 ring-1 ring-inset ring-indigo-100">
                    <FolderKanban className="h-5 w-5" />
                  </span>
                  {project.last_run ? (
                    <span
                      className={`badge border ${
                        (project.last_run.summary?.passRate ?? 0) >= 90
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : (project.last_run.summary?.passRate ?? 0) >= 70
                            ? 'border-amber-200 bg-amber-50 text-amber-700'
                            : 'border-rose-200 bg-rose-50 text-rose-700'
                      }`}
                    >
                      {project.last_run.summary?.passRate ?? 0}% pass
                    </span>
                  ) : (
                    <span className="badge border border-slate-200 bg-slate-50 text-slate-400">new</span>
                  )}
                </div>
                <h3 className="mt-3.5 text-base font-semibold text-slate-900 group-hover:text-indigo-700">{project.name}</h3>
                <p className="mt-1 line-clamp-2 min-h-10 text-xs leading-relaxed text-slate-500">
                  {project.description || 'No description yet.'}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-1.5">
                  <span className="chip">
                    <Layers className="h-3 w-3" /> {project.collection_count} collections
                  </span>
                  <span className="chip">
                    <TestTube2 className="h-3 w-3" /> {formatNumber(project.test_count)} tests
                  </span>
                  <span className="chip">{formatNumber(project.scenario_count)} scenarios</span>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Timer className="h-3 w-3" />
                    {project.last_run ? timeAgo(project.last_run.finished_at || project.last_run.created_at) : 'never run'}
                  </span>
                  <span title={formatDate(project.created_at)}>created {timeAgo(project.created_at)}</span>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}

      <CreateProjectModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(project) => navigate(`/projects/${project.id}`)}
      />
    </div>
  );
}
