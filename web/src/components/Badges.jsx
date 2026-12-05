import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { classNames } from '../lib/format.js';

export function StatusBadge({ status, className }) {
  const tone = {
    passed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    failed: 'bg-rose-50 text-rose-700 border-rose-200',
    error: 'bg-rose-50 text-rose-700 border-rose-200',
    running: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    queued: 'bg-slate-100 text-slate-600 border-slate-200',
    skipped: 'bg-amber-50 text-amber-700 border-amber-200',
    cancelled: 'bg-amber-50 text-amber-700 border-amber-200',
  }[status] || 'bg-slate-100 text-slate-600 border-slate-200';

  return (
    <span className={classNames('badge border capitalize', tone, className)}>
      <span
        className={classNames(
          'inline-block h-1.5 w-1.5 rounded-full',
          status === 'running'
            ? 'animate-pulse bg-indigo-500'
            : status === 'passed' || status === 'completed'
              ? 'bg-emerald-500'
              : status === 'failed' || status === 'error'
                ? 'bg-rose-500'
                : status === 'queued'
                  ? 'bg-slate-400'
                  : 'bg-amber-500'
        )}
      />
      {status || 'unknown'}
    </span>
  );
}

export function MethodBadge({ method, className }) {
  const tone = {
    GET: 'bg-sky-50 text-sky-700 border-sky-200',
    POST: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    PUT: 'bg-amber-50 text-amber-700 border-amber-200',
    PATCH: 'bg-violet-50 text-violet-700 border-violet-200',
    DELETE: 'bg-rose-50 text-rose-700 border-rose-200',
  }[String(method || '').toUpperCase()] || 'bg-slate-100 text-slate-600 border-slate-200';

  return (
    <span className={classNames('inline-flex min-w-[52px] justify-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold', tone, className)}>
      {String(method || 'GET').toUpperCase()}
    </span>
  );
}

export function CategoryBadge({ category, className }) {
  const tone = {
    negative: 'bg-rose-50 text-rose-700 border-rose-200',
    contract: 'bg-sky-50 text-sky-700 border-sky-200',
    script: 'bg-violet-50 text-violet-700 border-violet-200',
    scenario: 'bg-amber-50 text-amber-700 border-amber-200',
    smoke: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  }[category] || 'bg-slate-100 text-slate-600 border-slate-200';

  return <span className={classNames('badge border capitalize', tone, className)}>{category}</span>;
}

export function Breadcrumbs({ items }) {
  return (
    <nav className="mb-3 flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-500" aria-label="Breadcrumb">
      {items.map((item, index) => (
        <span key={`${item.label}-${index}`} className="flex items-center gap-1.5">
          {item.to && index < items.length - 1 ? (
            <Link to={item.to} className="rounded px-0.5 transition hover:text-indigo-600">
              {item.label}
            </Link>
          ) : (
            <span className={index === items.length - 1 ? 'text-slate-700' : ''}>{item.label}</span>
          )}
          {index < items.length - 1 ? <ChevronRight className="h-3.5 w-3.5 text-slate-300" /> : null}
        </span>
      ))}
    </nav>
  );
}

export function PageHeader({ title, description, actions, children, className }) {
  return (
    <div className={classNames('mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between', className)}>
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[26px]">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-sm text-slate-500">{description}</p> : null}
        {children}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
