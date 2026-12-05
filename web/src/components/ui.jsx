import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Copy, Loader2, X } from 'lucide-react';
import { classNames, prettyJson } from '../lib/format.js';
import { useToast } from '../state/ToastContext.jsx';

const BUTTON_VARIANTS = {
  primary: 'btn-primary',
  secondary: 'btn-secondary',
  ghost: 'btn-ghost',
  danger: 'btn-danger',
};

export function Button({ variant = 'primary', size, loading, icon: Icon, children, className, ...props }) {
  return (
    <button
      className={classNames(BUTTON_VARIANTS[variant] || variant, size === 'sm' && 'btn-sm', size === 'xs' && 'btn-xs', className)}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : Icon ? <Icon className="h-4 w-4" /> : null}
      {children}
    </button>
  );
}

export function Spinner({ className }) {
  return <Loader2 className={classNames('h-5 w-5 animate-spin text-indigo-500', className)} />;
}

export function PageLoader({ label = 'Loading…' }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-slate-400">
      <Spinner className="h-6 w-6" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function Field({ label, hint, error, children, className }) {
  return (
    <div className={className}>
      {label ? <span className="label">{label}</span> : null}
      {children}
      {error ? <p className="mt-1.5 text-xs font-medium text-rose-600">{error}</p> : null}
      {hint && !error ? <p className="mt-1.5 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function Input({ className, ...props }) {
  return <input className={classNames('input', className)} {...props} />;
}

export function Textarea({ className, ...props }) {
  return <textarea className={classNames('input min-h-28 resize-y', className)} {...props} />;
}

export function Select({ className, children, ...props }) {
  return (
    <select className={classNames('input appearance-none bg-white pr-8', className)} {...props}>
      {children}
    </select>
  );
}

export function Badge({ children, className, tone }) {
  return <span className={classNames('badge border', tone, className)}>{children}</span>;
}

export function Toggle({ checked, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={classNames(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
        checked ? 'bg-indigo-600' : 'bg-slate-300'
      )}
    >
      <span
        className={classNames(
          'inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
        )}
      />
    </button>
  );
}

export function StatCard({ label, value, hint, icon: Icon, tone = 'text-slate-900' }) {
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className={classNames('mt-1.5 text-2xl font-bold tracking-tight', tone)}>{value}</p>
          {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
        </div>
        {Icon ? (
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-500">
            <Icon className="h-5 w-5" />
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action, className }) {
  return (
    <div className={classNames('flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center', className)}>
      {Icon ? (
        <span className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
          <Icon className="h-6 w-6" />
        </span>
      ) : null}
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      {description ? <p className="mt-1.5 max-w-md text-sm text-slate-500">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            onClick={() => onChange(tab.value)}
            className={classNames(
              'flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors',
              active ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            )}
          >
            {tab.icon ? <tab.icon className="h-4 w-4" /> : null}
            {tab.label}
            {tab.count !== undefined ? (
              <span
                className={classNames(
                  'rounded-md px-1.5 py-0.5 text-[10px] font-bold',
                  active ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-500'
                )}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

const MODAL_SIZES = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
};

export function Modal({ open, onClose, title, description, children, footer, size = 'md' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div className="absolute inset-0 animate-fade bg-slate-950/45 backdrop-blur-[2px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className={classNames(
          'relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl animate-in sm:rounded-2xl',
          MODAL_SIZES[size]
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {description ? <p className="mt-0.5 text-sm text-slate-500">{description}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">{footer}</div> : null}
      </div>
    </div>,
    document.body
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, description, confirmLabel = 'Delete', loading }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-rose-50 text-rose-600">
          <AlertTriangle className="h-4.5 w-4.5" />
        </span>
        <p className="text-sm leading-relaxed text-slate-600">{description}</p>
      </div>
    </Modal>
  );
}

export function CopyButton({ value, label = 'Copy', className, size = 'xs' }) {
  const toast = useToast();
  return (
    <button
      type="button"
      className={classNames(
        'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:border-slate-300 hover:text-slate-700',
        className
      )}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value || '');
          toast.success('Copied to clipboard');
        } catch {
          toast.error('Could not access the clipboard');
        }
      }}
    >
      <Copy className="h-3 w-3" />
      {label}
    </button>
  );
}

export function CodeBlock({ value, title, maxHeight = 'max-h-80', className }) {
  return (
    <div className={classNames('overflow-hidden rounded-xl border border-slate-800 bg-ink-950', className)}>
      <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-3.5 py-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{title || 'JSON'}</span>
        <CopyButton value={typeof value === 'string' ? value : prettyJson(value)} />
      </div>
      <pre className={classNames('overflow-auto p-3.5 font-mono text-[12px] leading-relaxed text-slate-200', maxHeight)}>
        {typeof value === 'string' ? value : prettyJson(value)}
      </pre>
    </div>
  );
}

export function Skeleton({ className }) {
  return <div className={classNames('animate-pulse rounded-lg bg-slate-200/70', className)} />;
}

export function Checkmark({ className }) {
  return <Check className={className} />;
}
