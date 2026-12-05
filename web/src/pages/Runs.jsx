import { useCallback, useEffect, useMemo, useState } from 'react';
import { Filter, History, RefreshCw, Search } from 'lucide-react';
import { api } from '../lib/api.js';
import { PageHeader } from '../components/Badges.jsx';
import { RunTable } from '../components/RunTable.jsx';
import { Button, EmptyState, Input, PageLoader, Select } from '../components/ui.jsx';
import { formatNumber } from '../lib/format.js';

export default function Runs() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState('all');
  const [mode, setMode] = useState('all');
  const [query, setQuery] = useState('');

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await api('/runs?limit=150');
      setData(result);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const runs = data?.runs || [];
  const hasActive = runs.some((run) => ['queued', 'running'].includes(run.status));

  useEffect(() => {
    if (!hasActive) return undefined;
    const timer = window.setInterval(() => load({ silent: true }), 3000);
    return () => window.clearInterval(timer);
  }, [hasActive, load]);

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    return runs.filter((run) => {
      if (status !== 'all') {
        if (status === 'active' && !['queued', 'running'].includes(run.status)) return false;
        if (status !== 'active' && run.status !== status) return false;
      }
      if (mode !== 'all' && run.mode !== mode) return false;
      if (!search) return true;
      return [run.id, run.project_name, run.collection_name, run.scenario_name, run.environment_name]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(search));
    });
  }, [runs, status, mode, query]);

  if (loading) return <PageLoader label="Loading run history…" />;

  return (
    <div>
      <PageHeader
        title="Runs & reports"
        description="Every execution with its assertions, payloads and exportable reports."
        actions={
          <Button variant="secondary" size="sm" onClick={() => load({ silent: true })} loading={refreshing} icon={refreshing ? undefined : RefreshCw}>
            Refresh
          </Button>
        }
      />

      <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_170px_150px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="input-sm pl-9" placeholder="Search by project, collection or run id…" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <Select className="input-sm" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="all">All statuses</option>
          <option value="active">Queued or running</option>
          <option value="completed">Completed</option>
          <option value="failed">Failed</option>
          <option value="error">Error</option>
          <option value="cancelled">Cancelled</option>
        </Select>
        <Select className="input-sm" value={mode} onChange={(event) => setMode(event.target.value)}>
          <option value="all">All modes</option>
          <option value="suite">Suite</option>
          <option value="tests">Tests</option>
          <option value="scenario">Scenario</option>
        </Select>
        <span className="flex items-center justify-end gap-1.5 text-xs text-slate-500">
          <Filter className="h-3.5 w-3.5" />
          {formatNumber(filtered.length)} of {formatNumber(runs.length)}
        </span>
      </div>

      {error ? (
        <EmptyState icon={History} title="Could not load runs" description={error} action={<Button onClick={() => load()}>Try again</Button>} />
      ) : (
        <section className="card overflow-hidden">
          <RunTable runs={filtered} showProject emptyMessage={runs.length ? 'No runs match these filters.' : 'Run a suite from a collection to get started.'} />
        </section>
      )}
    </div>
  );
}
