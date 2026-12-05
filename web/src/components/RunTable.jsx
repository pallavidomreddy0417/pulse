import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Inbox } from 'lucide-react';
import { StatusBadge } from './Badges.jsx';
import { formatDate, formatDuration, formatNumber, timeAgo } from '../lib/format.js';

function PassRate({ value }) {
  if (value === null || value === undefined) return <span className="text-slate-400">—</span>;
  const tone = value >= 90 ? 'text-emerald-600' : value >= 70 ? 'text-amber-600' : 'text-rose-600';
  return <span className={`font-semibold ${tone}`}>{value}%</span>;
}

export function RunTable({ runs = [], showProject = false, emptyMessage = 'No runs yet.' }) {
  const navigate = useNavigate();

  if (!runs.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center text-sm text-slate-400">
        <Inbox className="h-6 w-6" />
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="table-base min-w-[720px]">
        <thead>
          <tr>
            <th className="w-[110px]">Status</th>
            <th>Run</th>
            {showProject ? <th>Project</th> : null}
            <th>Collection / scenario</th>
            <th className="w-[90px] text-right">Pass rate</th>
            <th className="w-[110px] text-right">Tests</th>
            <th className="w-[100px] text-right">Duration</th>
            <th className="w-[130px]">Started</th>
            <th className="w-8" />
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => {
            const summary = run.summary || {};
            return (
              <tr
                key={run.id}
                onClick={() => navigate(`/runs/${run.id}`)}
                className="cursor-pointer"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') navigate(`/runs/${run.id}`);
                }}
              >
                <td>
                  <StatusBadge status={run.status} />
                </td>
                <td>
                  <span className="font-mono text-[11px] font-semibold text-slate-700">{run.id.replace(/^run_/, '')}</span>
                  <span className="ml-2 text-[10px] uppercase tracking-wide text-slate-400">{run.mode}</span>
                </td>
                {showProject ? (
                  <td className="max-w-[180px] truncate">
                    <Link
                      to={`/projects/${run.project_id}`}
                      onClick={(event) => event.stopPropagation()}
                      className="text-sm font-medium text-slate-700 hover:text-indigo-600"
                    >
                      {run.project_name || '—'}
                    </Link>
                  </td>
                ) : null}
                <td className="max-w-[240px]">
                  <p className="truncate text-sm font-medium text-slate-800">{run.scenario_name || run.collection_name || 'Collection'}</p>
                  <p className="truncate text-[11px] text-slate-400">
                    {run.scenario_name ? `${run.collection_name} · scenario` : run.environment_name ? `env: ${run.environment_name}` : 'all tests'}
                  </p>
                </td>
                <td className="text-right">
                  <PassRate value={summary.passRate} />
                </td>
                <td className="text-right text-xs text-slate-500">
                  {summary.completed !== undefined ? (
                    <span>
                      <span className="font-semibold text-slate-700">{formatNumber(summary.passed || 0)}</span> /{' '}
                      {formatNumber(summary.completed || 0)}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="text-right text-xs text-slate-500">{formatDuration(summary.durationMs)}</td>
                <td className="whitespace-nowrap text-xs text-slate-500" title={formatDate(run.created_at)}>
                  {timeAgo(run.finished_at || run.created_at)}
                </td>
                <td>
                  <ChevronRight className="h-4 w-4 text-slate-300" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
