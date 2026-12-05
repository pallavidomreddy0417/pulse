import { Activity, TrendingDown, TrendingUp } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDate } from '../lib/format.js';

function ChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-slate-900">{point.passRate}% pass rate</p>
      <p className="mt-0.5 text-slate-500">
        {point.passed ?? 0} passed · {point.failed ?? 0} failed
      </p>
      <p className="mt-0.5 text-[10px] text-slate-400">{formatDate(point.at)}</p>
    </div>
  );
}

export function TrendChart({ data = [], height = 220 }) {
  const prepared = data.map((point, index) => ({
    ...point,
    label: point.at ? new Date(point.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : `#${index + 1}`,
  }));

  if (!prepared.length) {
    return (
      <div className="flex h-[220px] flex-col items-center justify-center gap-2 text-slate-400">
        <Activity className="h-7 w-7" />
        <p className="text-sm">Pass-rate trend appears after your first run</p>
      </div>
    );
  }

  const last = prepared[prepared.length - 1];
  const first = prepared[0];
  const delta = prepared.length > 1 ? last.passRate - first.passRate : 0;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between px-1">
        <p className="text-xs font-medium text-slate-500">Pass rate across recent runs</p>
        <span
          className={`inline-flex items-center gap-1 text-xs font-semibold ${delta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}
        >
          {delta >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
          {Math.abs(delta).toFixed(1)}%
        </span>
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={prepared} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
          <defs>
            <linearGradient id="passRateFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4f46e5" stopOpacity={0.28} />
              <stop offset="100%" stopColor="#4f46e5" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: '#94a3b8' }}
            axisLine={false}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis
            domain={[0, 100]}
            tick={{ fontSize: 11, fill: '#94a3b8' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(value) => `${value}%`}
          />
          <Tooltip content={<ChartTooltip />} />
          <Area
            type="monotone"
            dataKey="passRate"
            stroke="#4f46e5"
            strokeWidth={2.5}
            fill="url(#passRateFill)"
            activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
