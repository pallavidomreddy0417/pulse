export function classNames(...values) {
  return values.filter(Boolean).join(' ');
}

export function formatDate(value, options = {}) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...options,
  });
}

export function timeAgo(value) {
  if (!value) return 'never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'never';
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(value, { year: 'numeric' });
}

export function formatDuration(ms) {
  if (ms === null || ms === undefined) return '—';
  const value = Number(ms);
  if (!Number.isFinite(value)) return '—';
  if (value < 1000) return `${Math.round(value)} ms`;
  if (value < 60_000) return `${(value / 1000).toFixed(value < 10_000 ? 2 : 1)} s`;
  const minutes = Math.floor(value / 60_000);
  const seconds = Math.round((value % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export function formatNumber(value) {
  if (value === null || value === undefined) return '0';
  return new Intl.NumberFormat().format(value);
}

export function methodTone(method) {
  switch (String(method || '').toUpperCase()) {
    case 'GET':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'POST':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'PUT':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'PATCH':
      return 'bg-violet-50 text-violet-700 border-violet-200';
    case 'DELETE':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

export function statusTone(status) {
  switch (status) {
    case 'passed':
    case 'completed':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'failed':
    case 'error':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'running':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'queued':
      return 'bg-slate-100 text-slate-600 border-slate-200';
    case 'skipped':
    case 'cancelled':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

export function categoryTone(category) {
  switch (category) {
    case 'negative':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'contract':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'script':
      return 'bg-violet-50 text-violet-700 border-violet-200';
    case 'scenario':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'smoke':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

export function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

export function prettyJson(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function truncateMiddle(text, max = 90) {
  const value = String(text || '');
  if (value.length <= max) return value;
  const half = Math.floor((max - 1) / 2);
  return `${value.slice(0, half)}…${value.slice(-half)}`;
}

export function toCurl(request) {
  if (!request) return '';
  const lines = [`curl -X ${request.method || 'GET'} '${request.url}'`];
  const headers = Array.isArray(request.headers)
    ? request.headers
    : Object.entries(request.headers || {}).map(([key, value]) => ({ key, value }));
  for (const header of headers) {
    if (!header?.key) continue;
    lines.push(`  -H '${header.key}: ${String(header.value).replace(/'/g, "'\\''")}'`);
  }
  if (request.body) {
    const body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    lines.push(`  --data-raw '${body.replace(/'/g, "'\\''")}'`);
  }
  return lines.join(' \\\n');
}
