import { Link } from 'react-router-dom';
import { Activity } from 'lucide-react';
import { classNames } from '../lib/format.js';

export function Logo({ compact = false, className, dark = false }) {
  return (
    <Link to="/" className={classNames('group inline-flex items-center gap-2.5', className)}>
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-950/30">
        <Activity className="h-5 w-5 text-white" strokeWidth={2.4} />
      </span>
      {!compact ? (
        <span className="flex flex-col leading-none">
          <span className={classNames('text-[15px] font-bold tracking-tight', dark ? 'text-white' : 'text-slate-900')}>Pulse</span>
          <span className={classNames('mt-1 text-[10px] font-semibold uppercase tracking-[0.18em]', dark ? 'text-slate-400' : 'text-slate-400')}>
            API Automation
          </span>
        </span>
      ) : null}
    </Link>
  );
}
