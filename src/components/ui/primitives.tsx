import React from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost';
type ButtonSize = 'sm' | 'md';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'btn-royal',
  secondary: 'bg-white text-royal-800 border border-royal-700/15 hover:border-royal-700/30 hover:bg-thistle-50',
  ghost: 'bg-transparent text-royal-700 hover:bg-royal-700/[0.06]',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs',
  md: 'h-10 px-4 text-sm',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export function Button({ variant = 'primary', size = 'md', loading = false, disabled, className = '', children, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
}

function Spinner() {
  return <span aria-hidden="true" className="inline-block h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />;
}

type PillTone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info';

const PILL_TONES: Record<PillTone, string> = {
  neutral: 'bg-royal-700/[0.06] text-royal-800 border-royal-700/12',
  positive: 'bg-emerald-50 text-emerald-800 border-emerald-600/20',
  warning: 'bg-amber-50 text-amber-800 border-amber-600/20',
  danger: 'bg-rose-50 text-rose-800 border-rose-600/20',
  info: 'bg-royal-700/[0.06] text-royal-700 border-royal-700/15',
};

export function StatusPill({ tone = 'neutral', children, className = '' }: { tone?: PillTone; children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-5 ${PILL_TONES[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-royal-700/15 bg-white/60 px-6 py-12 text-center">
      {icon ? <div className="mb-3 text-royal-700/70">{icon}</div> : null}
      <p className="text-sm font-bold text-royal-950">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-xs text-royal-950/65">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-royal-700/[0.08] ${className}`} />;
}

export function StatTile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl border border-royal-700/10 bg-white px-4 py-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-royal-700/75">{label}</p>
      <p className="mt-1 text-2xl font-black tracking-tight text-royal-950">{value}</p>
      {hint ? <p className="mt-1 text-[11px] text-royal-950/60">{hint}</p> : null}
    </div>
  );
}
