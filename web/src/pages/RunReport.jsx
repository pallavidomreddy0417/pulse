import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileCode2,
  FileJson,
  FileText,
  Gauge,
  ListChecks,
  Loader2,
  MinusCircle,
  Play,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { api, exportUrl } from '../lib/api.js';
import { useToast } from '../state/ToastContext.jsx';
import { CategoryBadge, MethodBadge, StatusBadge } from '../components/Badges.jsx';
import { Button, CodeBlock, ConfirmDialog, EmptyState, PageLoader, StatCard } from '../components/ui.jsx';
import { formatDate, formatDuration, formatNumber, prettyJson, toCurl } from '../lib/format.js';

function AssertionRow({ assertion }) {
  const Icon = assertion.passed ? CheckCircle2 : assertion.soft ? AlertTriangle : XCircle;
  const tone = assertion.passed
    ? 'text-emerald-600 bg-emerald-50'
    : assertion.soft
      ? 'text-amber-600 bg-amber-50'
      : 'text-rose-600 bg-rose-50';
  return (
    <div className="flex items-start gap-2.5 border-b border-slate-100 px-3 py-2 last:border-b-0">
      <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${tone}`}>
        <Icon className="h-3 w-3" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-slate-700">{assertion.name || 'Assertion'}</p>
        {assertion.error ? <p className="mt-0.5 break-words text-[11px] text-rose-600">{assertion.error}</p> : null}
        {assertion.expected !== undefined && assertion.actual !== undefined ? (
          <p className="mt-0.5 text-[11px] text-slate-500">
            expected <code className="rounded bg-slate-100 px-1">{String(assertion.expected)}</code> · actual{' '}
            <code className="rounded bg-slate-100 px-1">{String(assertion.actual)}</code>
          </p>
        ) : null}
      </div>
      <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${tone}`}>
        {assertion.passed ? 'pass' : assertion.soft ? 'warn' : 'fail'}
      </span>
    </div>
  );
}

function ResultCard({ result, index }) {
  const [open, setOpen] = useState(result.status === 'failed');
  const assertions = result.assertions || [];
  const failed = assertions.filter((assertion) => !assertion.passed && !assertion.soft).length;
  const passed = assertions.filter((assertion) => assertion.passed).length;
  const warnings = assertions.filter((assertion) => !assertion.passed && assertion.soft).length;
  const response = result.response;

  const statusIcon =
    result.status === 'passed' ? (
      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
    ) : result.status === 'failed' ? (
      <XCircle className="h-4 w-4 text-rose-500" />
    ) : result.status === 'skipped' ? (
      <MinusCircle className="h-4 w-4 text-amber-500" />
    ) : (
      <AlertTriangle className="h-4 w-4 text-slate-400" />
    );

  return (
    <div className={`card overflow-hidden ${result.status === 'failed' ? 'border-rose-200' : ''}`}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50/70"
      >
        <span className="mt-0.5 shrink-0">{statusIcon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold text-slate-300">#{index + 1}</span>
            <span className="text-sm font-semibold text-slate-800">{result.name}</span>
            <CategoryBadge category={result.category} />
            {result.error && result.status !== 'failed' ? (
              <span className="badge border border-amber-200 bg-amber-50 text-amber-700">{result.error}</span>
            ) : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
            {result.request ? (
              <span className="inline-flex items-center gap-1.5 font-mono">
                <MethodBadge method={result.request.method} className="min-w-[42px] text-[9px]" />
                {result.request.url}
              </span>
            ) : null}
            {response ? (
              <span className={`font-semibold ${response.status >= 400 ? 'text-rose-500' : 'text-emerald-600'}`}>HTTP {response.status}</span>
            ) : null}
            {response ? <span>{formatDuration(response.durationMs)}</span> : null}
            <span>
              {passed}/{assertions.length} checks
              {failed ? <span className="ml-1 font-semibold text-rose-500">· {failed} failed</span> : null}
              {warnings ? <span className="ml-1 font-semibold text-amber-500">· {warnings} warning</span> : null}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="text-xs text-slate-400">{formatDuration(result.duration_ms)}</span>
          {open ? <ChevronDown className="h-4 w-4 text-slate-300" /> : <ChevronRight className="h-4 w-4 text-slate-300" />}
        </div>
      </button>

      {open ? (
        <div className="space-y-4 border-t border-slate-200 bg-slate-50/40 px-4 py-4">
          {assertions.length ? (
            <div>
              <p className="label">Assertions</p>
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                {assertions.map((assertion, assertionIndex) => (
                  <AssertionRow key={`${assertion.name}-${assertionIndex}`} assertion={assertion} />
                ))}
              </div>
            </div>
          ) : null}

          {result.logs?.length ? (
            <div>
              <p className="label">Console output</p>
              <pre className="max-h-48 overflow-auto rounded-xl bg-ink-950 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                {result.logs.join('\n')}
              </pre>
            </div>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <p className="label">Request</p>
              {result.request ? (
                <div className="space-y-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <code className="break-all font-mono text-[11px] text-slate-700">
                      {result.request.method} {result.request.url}
                    </code>
                    {result.request.unresolved?.length ? (
                      <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1 text-[11px] text-amber-700">
                        Unresolved variables: {result.request.unresolved.join(', ')}
                      </p>
                    ) : null}
                  </div>
                  {result.request.headers?.length ? (
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <table className="w-full text-[11px]">
                        <tbody>
                          {result.request.headers.map((header, headerIndex) => (
                            <tr key={headerIndex} className="border-b border-slate-50 last:border-b-0">
                              <td className="w-1/3 px-2.5 py-1.5 font-mono text-slate-500">{header.key}</td>
                              <td className="break-all px-2.5 py-1.5 font-mono text-slate-700">{header.value}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                  {result.request.body ? (
                    <CodeBlock value={typeof result.request.body === 'string' ? result.request.body : prettyJson(result.request.body)} title="request body" maxHeight="max-h-52" />
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-slate-400">No request captured</p>
              )}
            </div>

            <div>
              <p className="label">Response</p>
              {response ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px]">
                    <span className={`font-bold ${response.status >= 400 ? 'text-rose-600' : 'text-emerald-600'}`}>
                      HTTP {response.status} {response.statusText || ''}
                    </span>
                    <span className="text-slate-400">{formatNumber(response.size)} bytes</span>
                    <span className="text-slate-400">{formatDuration(response.durationMs)}</span>
                  </div>
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <table className="w-full text-[11px]">
                      <tbody>
                        {Object.entries(response.headers || {}).map(([key, value]) => (
                          <tr key={key} className="border-b border-slate-50 last:border-b-0">
                            <td className="w-1/3 px-2.5 py-1.5 font-mono text-slate-500">{key}</td>
                            <td className="break-all px-2.5 py-1.5 font-mono text-slate-700">{String(value)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {response.body ? (
                    <CodeBlock
                      value={prettyJson(response.body)}
                      title={response.bodyTruncated ? 'response body (truncated)' : 'response body'}
                      maxHeight="max-h-64"
                    />
                  ) : null}
                  <CopyCurl request={result.request} />
                </div>
              ) : (
                <p className="text-xs text-slate-400">No response captured</p>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CopyCurl({ request }) {
  const toast = useToast();
  if (!request) return null;
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(toCurl(request));
          toast.success('cURL command copied');
        } catch {
          toast.error('Could not access the clipboard');
        }
      }}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 transition hover:border-slate-300 hover:text-slate-800"
    >
      <FileCode2 className="h-3 w-3" /> Copy as cURL
    </button>
  );
}

export default function RunReport() {
  const { runId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const result = await api(`/runs/${runId}`);
        setData(result);
        setError('');
      } catch (err) {
        setError(err.message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [runId]
  );

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const active = data?.run && ['queued', 'running'].includes(data.run.status);

  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setInterval(() => load({ silent: true }), 900);
    return () => window.clearInterval(timer);
  }, [active, load]);

  const results = data?.results || [];
  const filtered = useMemo(() => {
    if (filter === 'all') return results;
    if (filter === 'issues') return results.filter((result) => result.status !== 'passed' || result.assertions?.some((assertion) => !assertion.passed && !assertion.soft));
    return results.filter((result) => result.status === filter);
  }, [results, filter]);

  const cancel = async () => {
    setCancelling(true);
    try {
      await api(`/runs/${runId}/cancel`, { method: 'POST' });
      toast.info('Cancelling run…');
      load({ silent: true });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCancelling(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await api(`/runs/${runId}`, { method: 'DELETE' });
      toast.success('Run deleted');
      navigate('/runs');
    } catch (err) {
      toast.error(err.message);
      setDeleting(false);
    }
  };

  if (loading) return <PageLoader label="Loading run report…" />;
  if (error || !data) {
    return (
      <EmptyState
        icon={FileText}
        title="Run not available"
        description={error || 'This run may have been deleted.'}
        action={
          <Link to="/runs" className="btn-secondary">
            Back to runs
          </Link>
        }
      />
    );
  }

  const { run } = data;
  const summary = run.summary || {};
  const total = summary.completed || results.length;
  const progress = summary.total ? Math.round((summary.completed / summary.total) * 100) : active ? 5 : 100;
  const failedResults = results.filter((result) => result.status === 'failed').length;

  return (
    <div>
      <Link
        to={run.collection_id ? `/collections/${run.collection_id}` : '/runs'}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-indigo-600"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> {run.collection_name || 'All runs'}
      </Link>

      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{run.scenario_name || run.collection_name || 'Test run'}</h1>
            <StatusBadge status={run.status} />
            {active ? <Loader2 className="h-4 w-4 animate-spin text-indigo-500" /> : null}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span>{run.project_name}</span>
            <span className="text-slate-300">/</span>
            <span>{run.collection_name}</span>
            {run.scenario_name ? (
              <>
                <span className="text-slate-300">/</span>
                <span>{run.scenario_name}</span>
              </>
            ) : null}
            <span className="chip py-0">{run.mode}</span>
            {run.environment_name ? <span className="chip py-0">env: {run.environment_name}</span> : null}
          </p>
          <p className="mt-1.5 font-mono text-[11px] text-slate-400">
            {run.id} · started {formatDate(run.created_at)} {run.created_by_name ? `by ${run.created_by_name}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {active ? (
            <Button variant="secondary" size="sm" onClick={cancel} loading={cancelling} icon={cancelling ? undefined : Ban}>
              Cancel run
            </Button>
          ) : null}
          <Button variant="secondary" size="sm" onClick={() => load({ silent: true })} icon={RefreshCw}>
            Refresh
          </Button>
          <div className="relative">
            <Button variant="secondary" size="sm" onClick={() => setExportOpen((value) => !value)} icon={Download}>
              Export
            </Button>
            {exportOpen ? (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setExportOpen(false)} />
                <div className="absolute right-0 z-20 mt-1.5 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl animate-in">
                  {[
                    ['html', 'HTML report', FileText],
                    ['junit', 'JUnit XML', FileCode2],
                    ['json', 'Raw JSON', FileJson],
                  ].map(([format, label, Icon]) => (
                    <a
                      key={format}
                      href={exportUrl(run.id, format)}
                      onClick={() => setExportOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                    >
                      <Icon className="h-3.5 w-3.5" /> {label}
                    </a>
                  ))}
                </div>
              </>
            ) : null}
          </div>
          <Button variant="ghost" size="sm" onClick={() => setDeleteOpen(true)} icon={Trash2} className="text-rose-600 hover:bg-rose-50">
            Delete
          </Button>
        </div>
      </div>

      {run.error ? (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{run.error}</p>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Pass rate" value={summary.passRate === undefined ? '—' : `${summary.passRate}%`} hint={`${formatNumber(summary.passed)} passed`} icon={Gauge} tone={(summary.passRate ?? 0) >= 90 ? 'text-emerald-600' : failedResults ? 'text-rose-600' : undefined} />
        <StatCard label="Passed" value={formatNumber(summary.passed)} hint={`of ${formatNumber(total)} executed`} icon={CheckCircle2} tone="text-emerald-600" />
        <StatCard label="Failed" value={formatNumber(summary.failed)} hint={`${formatNumber(summary.skipped)} skipped`} icon={XCircle} tone={(summary.failed || 0) > 0 ? 'text-rose-600' : undefined} />
        <StatCard label="Assertions" value={`${formatNumber(summary.assertions?.passed)}/${formatNumber(summary.assertions?.total)}`} hint={`${formatNumber(summary.assertions?.failed)} failed`} icon={ListChecks} />
        <StatCard label="Duration" value={formatDuration(summary.durationMs)} hint={active ? 'running now' : `${formatNumber(summary.completed)} results`} icon={Clock} />
      </div>

      {active ? (
        <div className="mt-4 card p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Play className="h-3.5 w-3.5 text-indigo-500" /> {run.status === 'queued' ? 'Queued — waiting for a worker…' : 'Executing requests…'}
            </span>
            <span>
              {summary.completed || 0}/{summary.total || '?'}
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-500" style={{ width: `${Math.max(progress, 4)}%` }} />
          </div>
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            ['all', 'All', results.length],
            ['issues', 'Issues', results.filter((r) => r.status !== 'passed' || r.assertions?.some((a) => !a.passed && !a.soft)).length],
            ['passed', 'Passed', summary.passed || 0],
            ['failed', 'Failed', failedResults],
            ['skipped', 'Skipped', summary.skipped || 0],
          ].map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                filter === value ? 'bg-slate-900 text-white' : 'bg-white text-slate-500 ring-1 ring-inset ring-slate-200 hover:text-slate-800'
              }`}
            >
              {label} · {count}
            </button>
          ))}
        </div>
        {run.finished_at ? (
          <span className="text-[11px] text-slate-400">
            finished {formatDate(run.finished_at)} · {formatDuration(summary.durationMs)}
          </span>
        ) : null}
      </div>

      <div className="mt-3 space-y-2.5">
        {filtered.map((result, index) => (
          <ResultCard key={result.id} result={result} index={index} />
        ))}
        {!filtered.length ? (
          <EmptyState
            icon={active ? Clock : CheckCircle2}
            title={active ? 'Waiting for the first result…' : filtered.length === 0 && results.length ? 'No results in this filter' : 'No results'}
            description={active ? 'Results stream in as each test finishes.' : results.length ? 'Try a different filter.' : 'This run did not record any results.'}
          />
        ) : null}
      </div>

      {!active && results.length ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <ExternalLink className="h-3.5 w-3.5" /> Reports are generated on demand from this run.
          </span>
          <div className="flex gap-2">
            <a href={exportUrl(run.id, 'html')} className="btn-secondary btn-xs">
              <FileText className="h-3 w-3" /> HTML
            </a>
            <a href={exportUrl(run.id, 'junit')} className="btn-secondary btn-xs">
              <FileCode2 className="h-3 w-3" /> JUnit
            </a>
            <a href={exportUrl(run.id, 'json')} className="btn-secondary btn-xs">
              <FileJson className="h-3 w-3" /> JSON
            </a>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={remove}
        loading={deleting}
        title="Delete run"
        description="This removes the run and all of its recorded results. Reports exported already are unaffected."
      />
    </div>
  );
}

