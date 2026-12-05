import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronRight,
  CirclePlay,
  Code2,
  FileJson,
  FolderOpen,
  GitBranch,
  Globe2,
  ListChecks,
  Pencil,
  Play,
  RefreshCw,
  Settings2,
  TestTube2,
  Trash2,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../state/ToastContext.jsx';
import { CategoryBadge, MethodBadge, PageHeader } from '../components/Badges.jsx';
import { TrendChart } from '../components/TrendChart.jsx';
import { RunTable } from '../components/RunTable.jsx';
import {
  Button,
  CodeBlock,
  ConfirmDialog,
  EmptyState,
  Modal,
  PageLoader,
  Select,
  StatCard,
  Tabs,
  Toggle,
} from '../components/ui.jsx';
import { formatDate, formatNumber, prettyJson, timeAgo } from '../lib/format.js';

function RequestDetailModal({ open, onClose, collectionId, requestId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !requestId) return;
    let active = true;
    setLoading(true);
    setError('');
    api(`/collections/${collectionId}/requests/${requestId}`)
      .then((result) => {
        if (active) setData(result.request);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, collectionId, requestId]);

  const meta = data?.meta || {};

  return (
    <Modal open={open} onClose={onClose} title={data?.name || 'Request'} description={data ? `${data.method} ${data.url}` : ''} size="xl">
      {loading ? (
        <PageLoader label="Loading request…" />
      ) : error ? (
        <p className="text-sm text-rose-600">{error}</p>
      ) : data ? (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-1.5">
            {data.folder ? <span className="chip">folder: {data.folder}</span> : null}
            {meta.destructive ? <span className="chip border-amber-200 bg-amber-50 text-amber-700">destructive</span> : null}
            {meta.consumes?.map((variable) => (
              <span key={`c-${variable}`} className="chip border-sky-200 bg-sky-50 text-sky-700">
                needs {variable}
              </span>
            ))}
            {meta.produces?.map((entry) => (
              <span key={`p-${entry.name}`} className="chip border-emerald-200 bg-emerald-50 text-emerald-700">
                sets {entry.name}
              </span>
            ))}
          </div>

          <div>
            <p className="label">Headers</p>
            {data.headers?.length ? (
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="table-base">
                  <tbody>
                    {data.headers.map((header, index) => (
                      <tr key={index}>
                        <td className="w-1/3 font-mono text-xs text-slate-600">{header.key}</td>
                        <td className="break-all font-mono text-xs text-slate-800">{header.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-400">No headers</p>
            )}
          </div>

          {data.auth ? (
            <div>
              <p className="label">Auth</p>
              <CodeBlock value={data.auth} title={String(data.auth.type || 'auth')} maxHeight="max-h-40" />
            </div>
          ) : null}

          {data.body ? (
            <div>
              <p className="label">Body · {data.body.mode || 'raw'}</p>
              <CodeBlock
                value={typeof data.body.raw === 'string' ? data.body.raw : prettyJson(data.body)}
                title={data.body.mode === 'raw' ? 'raw' : data.body.mode || 'body'}
                maxHeight="max-h-64"
              />
            </div>
          ) : null}

          {data.scripts?.test ? (
            <div>
              <p className="label">Postman test script</p>
              <CodeBlock value={data.scripts.test} title="script" maxHeight="max-h-64" />
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}

function ScenarioCard({ scenario, onRun, onToggle, onDelete, running }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="card p-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-100">
          <GitBranch className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-sm font-semibold text-slate-900">{scenario.name}</h3>
            {!scenario.enabled ? <span className="badge border border-slate-200 bg-slate-50 text-slate-400">disabled</span> : null}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">{scenario.description || `${scenario.steps.length} chained requests`}</p>
        </div>
        <Toggle checked={scenario.enabled} onChange={(value) => onToggle(scenario, value)} label={`Enable ${scenario.name}`} />
      </div>

      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        className="mt-3 flex w-full items-center justify-between rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 transition hover:bg-slate-100"
      >
        <span>{scenario.steps.length} steps</span>
        {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>

      {expanded ? (
        <ol className="mt-2.5 space-y-1.5">
          {scenario.steps.map((step, index) => (
            <li key={`${step.requestId}-${index}`} className="flex items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs ring-1 ring-inset ring-slate-100">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-500">
                {index + 1}
              </span>
              <MethodBadge method={step.method} className="min-w-[44px] text-[9px]" />
              <span className="min-w-0 flex-1 truncate text-slate-700">{step.name}</span>
              {step.destructive ? <span className="text-[9px] font-bold uppercase tracking-wide text-amber-600">destructive</span> : null}
            </li>
          ))}
        </ol>
      ) : null}

      <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-slate-100 pt-3">
        <Button variant="ghost" size="xs" onClick={() => onDelete(scenario)} icon={Trash2} className="text-slate-400 hover:text-rose-600">
          Delete
        </Button>
        <Button size="xs" onClick={() => onRun(scenario)} loading={running === scenario.id} disabled={!scenario.enabled} icon={running === scenario.id ? undefined : Play}>
          Run scenario
        </Button>
      </div>
    </div>
  );
}

export default function CollectionDetail() {
  const { collectionId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('tests');
  const [environmentId, setEnvironmentId] = useState('');
  const [running, setRunning] = useState('');
  const [regenerating, setRegenerating] = useState(false);
  const [deleteCollectionOpen, setDeleteCollectionOpen] = useState(false);
  const [deletingCollection, setDeletingCollection] = useState(false);
  const [selected, setSelected] = useState([]);
  const [requestModal, setRequestModal] = useState(null);
  const [confirmTest, setConfirmTest] = useState(null);
  const [deletingTest, setDeletingTest] = useState(false);
  const [confirmScenario, setConfirmScenario] = useState(null);
  const [deletingScenario, setDeletingScenario] = useState(false);
  const [filter, setFilter] = useState('all');

  const load = useCallback(async () => {
    try {
      const result = await api(`/collections/${collectionId}`);
      setData(result);
      setError('');
      setEnvironmentId((current) => current || result.environments.find((env) => env.is_default)?.id || result.environments[0]?.id || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [collectionId]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const tests = data?.tests || [];
  const filteredTests = useMemo(() => {
    if (filter === 'all') return tests;
    return tests.filter((test) => test.category === filter);
  }, [tests, filter]);

  const grouped = useMemo(() => {
    const map = new Map();
    for (const test of filteredTests) {
      const key = test.category || 'contract';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(test);
    }
    return [...map.entries()];
  }, [filteredTests]);

  const startRun = async (body, key) => {
    setRunning(key);
    try {
      const result = await api('/runs', {
        method: 'POST',
        body: { collectionId, environmentId: environmentId || undefined, stopOnFailure: false, ...body },
      });
      navigate(`/runs/${result.run.id}`);
    } catch (err) {
      toast.error(err.message);
      setRunning('');
    }
  };

  const runSuite = () => startRun({ mode: 'suite' }, 'suite');
  const runScenario = (scenario) => startRun({ mode: 'scenario', scenarioId: scenario.id }, scenario.id);
  const runSelected = () => startRun({ mode: 'tests', testIds: selected }, 'selected');
  const runSingle = (test) => startRun({ mode: 'tests', testIds: [test.id] }, test.id);

  const toggleTest = async (test, enabled) => {
    setData((current) => ({ ...current, tests: current.tests.map((entry) => (entry.id === test.id ? { ...entry, enabled } : entry)) }));
    try {
      await api(`/tests/${test.id}`, { method: 'PATCH', body: { enabled } });
    } catch (err) {
      toast.error(err.message);
      load();
    }
  };

  const bulkToggle = async (enabled) => {
    const ids = selected.length ? selected : filteredTests.map((test) => test.id);
    if (!ids.length) return;
    try {
      await api('/tests/bulk', { method: 'PATCH', body: { ids, enabled } });
      toast.success(`${enabled ? 'Enabled' : 'Disabled'} ${ids.length} tests`);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const toggleScenario = async (scenario, enabled) => {
    setData((current) => ({
      ...current,
      scenarios: current.scenarios.map((entry) => (entry.id === scenario.id ? { ...entry, enabled } : entry)),
    }));
    try {
      await api(`/scenarios/${scenario.id}`, { method: 'PATCH', body: { enabled } });
    } catch (err) {
      toast.error(err.message);
      load();
    }
  };

  const regenerate = async () => {
    setRegenerating(true);
    try {
      const result = await api(`/collections/${collectionId}/generate`, { method: 'POST', body: {} });
      toast.success(`Regenerated ${result.testCount} tests and ${result.scenarioCount} scenarios`);
      setSelected([]);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRegenerating(false);
    }
  };

  const deleteTest = async () => {
    setDeletingTest(true);
    try {
      await api(`/tests/${confirmTest.id}`, { method: 'DELETE' });
      toast.success('Test deleted');
      setConfirmTest(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeletingTest(false);
    }
  };

  const deleteScenario = async () => {
    setDeletingScenario(true);
    try {
      await api(`/scenarios/${confirmScenario.id}`, { method: 'DELETE' });
      toast.success('Scenario deleted');
      setConfirmScenario(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeletingScenario(false);
    }
  };

  const deleteCollection = async () => {
    setDeletingCollection(true);
    try {
      await api(`/collections/${collectionId}`, { method: 'DELETE' });
      toast.success('Collection deleted');
      navigate(`/projects/${data.project.id}`);
    } catch (err) {
      toast.error(err.message);
      setDeletingCollection(false);
    }
  };

  if (loading) return <PageLoader label="Loading collection…" />;
  if (error || !data) {
    return (
      <EmptyState
        icon={FolderOpen}
        title="Collection not available"
        description={error || 'It may have been deleted.'}
        action={
          <Link to="/projects" className="btn-secondary">
            Back to projects
          </Link>
        }
      />
    );
  }

  const { collection, project, requests, scenarios, environments, runs, stats } = data;
  const activeCollectionName = collection.name;
  const allSelected = filteredTests.length > 0 && filteredTests.every((test) => selected.includes(test.id));

  return (
    <div>
      <Link to={`/projects/${project.id}`} className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-indigo-600">
        <ArrowLeft className="h-3.5 w-3.5" /> {project.name}
      </Link>

      <PageHeader
        title={activeCollectionName}
        description={collection.description || 'Postman collection imported into this project.'}
        actions={
          <>
            {environments.length ? (
              <div className="flex items-center gap-1.5">
                <Globe2 className="h-3.5 w-3.5 text-slate-400" />
                <Select className="input-sm w-auto min-w-[130px]" value={environmentId} onChange={(event) => setEnvironmentId(event.target.value)}>
                  <option value="">No environment</option>
                  {environments.map((environment) => (
                    <option key={environment.id} value={environment.id}>
                      {environment.name}
                      {environment.is_default ? ' (default)' : ''}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
            <Button variant="secondary" size="sm" onClick={regenerate} loading={regenerating} icon={regenerating ? undefined : RefreshCw}>
              Regenerate
            </Button>
            <Button size="sm" onClick={runSuite} loading={running === 'suite'} icon={running === 'suite' ? undefined : Play}>
              Run suite
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Pass rate" value={stats.passRate === null ? '—' : `${stats.passRate}%`} hint={`${formatNumber(stats.runCount)} recent runs`} icon={CirclePlay} tone={stats.passRate >= 90 ? 'text-emerald-600' : stats.passRate !== null && stats.passRate < 70 ? 'text-rose-600' : undefined} />
        <StatCard label="Tests" value={formatNumber(tests.length)} hint={`${tests.filter((test) => test.enabled).length} enabled`} icon={TestTube2} />
        <StatCard label="Scenarios" value={formatNumber(scenarios.length)} hint={`${formatNumber(requests.length)} requests parsed`} icon={GitBranch} />
        <StatCard label="Last run" value={runs[0] ? timeAgo(runs[0].finished_at || runs[0].created_at) : 'never'} hint={runs[0] ? `${runs[0].summary?.passRate ?? 0}% pass rate` : 'run the suite to start'} icon={Zap} />
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'tests', label: 'Tests', icon: TestTube2, count: tests.length },
            { value: 'scenarios', label: 'Scenarios', icon: GitBranch, count: scenarios.length },
            { value: 'requests', label: 'Requests', icon: BookOpen, count: requests.length },
            { value: 'runs', label: 'Runs', icon: CirclePlay, count: runs.length },
          ]}
        />
        <div className="flex items-center gap-1.5">
          <span className="hidden text-xs text-slate-400 sm:inline">Environment</span>
          <span className="chip">{environments.find((env) => env.id === environmentId)?.name || 'none'}</span>
        </div>
      </div>

      {tab === 'tests' ? (
        <section className="mt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {['all', 'contract', 'script', 'negative'].map((value) => {
                const count = value === 'all' ? tests.length : tests.filter((test) => test.category === value).length;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setFilter(value)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize transition ${
                      filter === value ? 'bg-slate-900 text-white' : 'bg-white text-slate-500 ring-1 ring-inset ring-slate-200 hover:text-slate-800'
                    }`}
                  >
                    {value} · {count}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5">
              {selected.length ? (
                <>
                  <span className="text-xs font-semibold text-slate-500">{selected.length} selected</span>
                  <Button variant="secondary" size="xs" onClick={() => bulkToggle(false)}>
                    Disable
                  </Button>
                  <Button variant="secondary" size="xs" onClick={() => bulkToggle(true)}>
                    Enable
                  </Button>
                  <Button size="xs" onClick={runSelected} loading={running === 'selected'} icon={running === 'selected' ? undefined : Play}>
                    Run selected
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" size="xs" onClick={() => bulkToggle(true)}>
                    Enable all
                  </Button>
                  <Button variant="ghost" size="xs" onClick={() => bulkToggle(false)}>
                    Disable all
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="flex items-center gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                checked={allSelected}
                onChange={(event) => setSelected(event.target.checked ? filteredTests.map((test) => test.id) : [])}
                aria-label="Select all tests"
              />
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{filteredTests.length} tests</span>
            </div>
            <div className="divide-y divide-slate-100">
              {grouped.map(([category, entries]) => (
                <div key={category}>
                  <div className="flex items-center gap-2 bg-white px-4 pt-3 pb-1">
                    <CategoryBadge category={category} />
                    <span className="text-[11px] text-slate-400">{entries.length}</span>
                  </div>
                  {entries.map((test) => {
                    const request = requests.find((entry) => entry.id === test.request_id);
                    const spec = test.spec || {};
                    return (
                      <div key={test.id} className="flex items-start gap-3 px-4 py-3 transition hover:bg-slate-50/70">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600"
                          checked={selected.includes(test.id)}
                          onChange={(event) =>
                            setSelected((current) => (event.target.checked ? [...current, test.id] : current.filter((id) => id !== test.id)))
                          }
                          aria-label={`Select ${test.name}`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-medium ${test.enabled ? 'text-slate-800' : 'text-slate-400 line-through'}`}>{test.name}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                            {request ? (
                              <>
                                <MethodBadge method={request.method} className="min-w-[44px] text-[9px]" />
                                <code className="max-w-[280px] truncate font-mono">{request.url}</code>
                              </>
                            ) : null}
                            {spec.expectedStatus?.length ? <span className="chip py-0">expects {spec.expectedStatus.join(', ')}</span> : null}
                            {spec.maxResponseTimeMs ? <span className="chip py-0">≤ {spec.maxResponseTimeMs} ms</span> : null}
                            {test.auto ? <span className="text-slate-300">auto</span> : null}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Toggle checked={test.enabled} onChange={(value) => toggleTest(test, value)} label={`Enable ${test.name}`} />
                          <button
                            type="button"
                            onClick={() => runSingle(test)}
                            disabled={running === test.id || !test.enabled}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-40"
                            aria-label={`Run ${test.name}`}
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmTest(test)}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                            aria-label={`Delete ${test.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
              {!filteredTests.length ? <p className="px-4 py-10 text-center text-sm text-slate-400">No tests in this category.</p> : null}
            </div>
          </div>
        </section>
      ) : null}

      {tab === 'scenarios' ? (
        <section className="mt-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-xs text-slate-500">
              Scenarios chain requests in dependency order and share extracted variables between steps.
            </p>
          </div>
          {scenarios.length ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {scenarios.map((scenario) => (
                <ScenarioCard
                  key={scenario.id}
                  scenario={scenario}
                  running={running}
                  onRun={runScenario}
                  onToggle={toggleScenario}
                  onDelete={setConfirmScenario}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={GitBranch}
              title="No scenarios generated"
              description="Scenarios appear automatically when requests share variables through Postman scripts or response fields."
              action={
                <Button variant="secondary" onClick={regenerate} loading={regenerating} icon={RefreshCw}>
                  Regenerate suite
                </Button>
              }
            />
          )}
        </section>
      ) : null}

      {tab === 'requests' ? (
        <section className="mt-4 card overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="section-title">Parsed requests</h2>
            <p className="mt-0.5 text-xs text-slate-500">Click a request to inspect headers, body, auth and the original test script.</p>
          </div>
          <ul className="divide-y divide-slate-100">
            {requests.map((request) => (
              <li key={request.id}>
                <button
                  type="button"
                  onClick={() => setRequestModal(request.id)}
                  className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-slate-50"
                >
                  <MethodBadge method={request.method} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate text-sm font-medium text-slate-800">
                      {request.name}
                      {request.has_script ? (
                        <span className="chip border-violet-200 bg-violet-50 py-0 text-violet-600">
                          <Code2 className="h-2.5 w-2.5" /> script
                        </span>
                      ) : null}
                    </p>
                    <p className="truncate font-mono text-[11px] text-slate-400">{request.url}</p>
                  </div>
                  {request.folder ? <span className="hidden text-[11px] text-slate-400 sm:inline">{request.folder}</span> : null}
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {tab === 'runs' ? (
        <section className="mt-4 card overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="section-title">Run history</h2>
            <p className="mt-0.5 text-xs text-slate-500">Latest executions of this collection and its scenarios.</p>
          </div>
          <RunTable runs={runs} emptyMessage="Nothing has been run yet." />
        </section>
      ) : null}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <section className="card w-full p-5 xl:max-w-xl">
          <h2 className="section-title">Quality trend</h2>
          <TrendChart data={stats.trend} height={180} />
        </section>
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/projects/${project.id}`} className="btn-secondary btn-sm">
            <Settings2 className="h-4 w-4" /> Project settings
          </Link>
          <Button variant="ghost" size="sm" onClick={() => setDeleteCollectionOpen(true)} icon={Trash2} className="text-rose-600 hover:bg-rose-50">
            Delete collection
          </Button>
        </div>
      </div>

      <RequestDetailModal
        open={Boolean(requestModal)}
        onClose={() => setRequestModal(null)}
        collectionId={collection.id}
        requestId={requestModal}
      />

      <ConfirmDialog
        open={Boolean(confirmTest)}
        onClose={() => setConfirmTest(null)}
        onConfirm={deleteTest}
        loading={deletingTest}
        title="Delete test"
        description={`"${confirmTest?.name}" will be removed. Regenerating the suite brings it back.`}
      />

      <ConfirmDialog
        open={Boolean(confirmScenario)}
        onClose={() => setConfirmScenario(null)}
        onConfirm={deleteScenario}
        loading={deletingScenario}
        title="Delete scenario"
        description={`"${confirmScenario?.name}" will be removed from this collection.`}
      />

      <ConfirmDialog
        open={deleteCollectionOpen}
        onClose={() => setDeleteCollectionOpen(false)}
        onConfirm={deleteCollection}
        loading={deletingCollection}
        title="Delete collection"
        description={`"${collection.name}" and all of its generated tests, scenarios and runs will be deleted.`}
      />
    </div>
  );
}
