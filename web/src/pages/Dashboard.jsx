import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Beaker,
  CirclePlay,
  FolderKanban,
  Layers,
  Plus,
  RefreshCw,
  Rocket,
  TestTube2,
  TrendingUp,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../state/ToastContext.jsx';
import { PageHeader } from '../components/Badges.jsx';
import { TrendChart } from '../components/TrendChart.jsx';
import { RunTable } from '../components/RunTable.jsx';
import { Button, EmptyState, PageLoader, Spinner, StatCard } from '../components/ui.jsx';
import { formatNumber, timeAgo } from '../lib/format.js';

export default function Dashboard() {
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [demoLoading, setDemoLoading] = useState(false);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const result = await api('/dashboard');
        setData(result);
        setError('');
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    load();
  }, [load]);

  const loadDemo = async () => {
    setDemoLoading(true);
    try {
      const result = await api('/projects/demo/load', { method: 'POST', body: {} });
      toast.success('Demo project loaded with a ready-to-run suite');
      navigate(`/projects/${result.projectId}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDemoLoading(false);
    }
  };

  if (loading) return <PageLoader label="Loading your workspace…" />;
  if (error) {
    return (
      <EmptyState
        icon={RefreshCw}
        title="Could not load the dashboard"
        description={error}
        action={<Button onClick={() => load()}>Try again</Button>}
      />
    );
  }

  const totals = data?.totals || {};
  const projects = data?.projects || [];
  const runs = data?.recentRuns || [];
  const isEmpty = !totals.projects;

  return (
    <div>
      <PageHeader
        title="Overview"
        description="Your API quality at a glance — generated suites, recent runs and pass-rate trends."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => load({ silent: true })} loading={refreshing} icon={refreshing ? undefined : RefreshCw}>
              Refresh
            </Button>
            <Link to="/projects" className="btn-primary btn-sm">
              <Plus className="h-4 w-4" />
              New project
            </Link>
          </>
        }
      />

      {isEmpty ? (
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <EmptyState
            icon={Rocket}
            title="Start with your own API — or the built-in demo"
            description="Create a project, import a Postman collection, and Pulse will build a test suite and scenarios for you. The demo project works offline against a sandbox API."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button onClick={loadDemo} loading={demoLoading} icon={demoLoading ? undefined : Beaker}>
                  {demoLoading ? 'Preparing demo…' : 'Load demo project'}
                </Button>
                <Link to="/projects" className="btn-secondary">
                  Import a collection
                </Link>
              </div>
            }
            className="lg:col-span-1"
          />
          <div className="card p-6">
            <h3 className="section-title">How it works</h3>
            <ol className="mt-4 space-y-4">
              {[
                ['Import', 'Drop in a Postman v2.1 collection. Folders, auth, variables and scripts are parsed.'],
                ['Generate', 'Contract checks, negative cases and dependency-aware scenarios are created automatically.'],
                ['Run', 'Execute the whole suite or one scenario, then review assertions, timings and payloads.'],
                ['Share', 'Export a styled HTML report or JUnit XML for your CI pipeline.'],
              ].map(([title, text], index) => (
                <li key={title} className="flex gap-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-indigo-50 text-xs font-bold text-indigo-600">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Pass rate" value={totals.passRate === null ? '—' : `${totals.passRate}%`} hint={`${formatNumber(totals.passed)} passed · ${formatNumber(totals.failed)} failed`} icon={TrendingUp} tone={totals.passRate >= 90 ? 'text-emerald-600' : totals.passRate !== null && totals.passRate < 70 ? 'text-rose-600' : undefined} />
            <StatCard label="Generated tests" value={formatNumber(totals.tests)} hint={`${formatNumber(totals.scenarios)} scenarios`} icon={TestTube2} />
            <StatCard label="Collections" value={formatNumber(totals.collections)} hint={`${formatNumber(totals.projects)} projects`} icon={Layers} />
            <StatCard label="Total runs" value={formatNumber(totals.runs)} hint={runs[0] ? `last ${timeAgo(runs[0].finished_at || runs[0].created_at)}` : 'no runs yet'} icon={CirclePlay} />
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.35fr_1fr]">
            <section className="card p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="section-title">Quality trend</h2>
                <Link to="/runs" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-500">
                  All runs <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <TrendChart data={data.trend} />
            </section>

            <section className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <h2 className="section-title">Projects</h2>
                <Link to="/projects" className="text-xs font-semibold text-indigo-600 hover:text-indigo-500">
                  View all
                </Link>
              </div>
              <ul className="divide-y divide-slate-100">
                {projects.map((project) => (
                  <li key={project.id}>
                    <Link to={`/projects/${project.id}`} className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-slate-50">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500">
                        <FolderKanban className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-800">{project.name}</p>
                        <p className="truncate text-[11px] text-slate-500">
                          {project.collection_count} collections · {formatNumber(project.test_count)} tests
                        </p>
                      </div>
                      {project.last_run ? (
                        <span
                          className={`badge border ${
                            project.last_run.summary?.passRate >= 90
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : project.last_run.summary?.passRate >= 70
                                ? 'border-amber-200 bg-amber-50 text-amber-700'
                                : 'border-rose-200 bg-rose-50 text-rose-700'
                          }`}
                        >
                          {project.last_run.summary?.passRate ?? 0}%
                        </span>
                      ) : (
                        <span className="badge border border-slate-200 bg-slate-50 text-slate-400">no runs</span>
                      )}
                    </Link>
                  </li>
                ))}
                {!projects.length ? (
                  <li className="px-5 py-8 text-center text-sm text-slate-400">No projects yet</li>
                ) : null}
              </ul>
            </section>
          </div>

          <section className="card mt-6 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="section-title">Recent runs</h2>
                <p className="mt-0.5 text-xs text-slate-500">The latest executions across every project.</p>
              </div>
              {refreshing ? <Spinner className="h-4 w-4" /> : null}
            </div>
            <RunTable runs={runs} showProject emptyMessage="Run a suite to see results here." />
          </section>
        </>
      )}
    </div>
  );
}
