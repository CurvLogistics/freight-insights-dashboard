import { Card, CardContent } from '@/components/ui/card';
import InfoTip from '@/components/InfoTip';
import type { MetricInfo } from '@/lib/metricInfo';
import type { KpiPrev } from '@/context/DataContext';
import type { ComparisonMode } from '@/lib/comparison';
import { formatUSDate } from '@/lib/dates';

/** A metric next to the same metric for the comparison period (prior period / last year). */
export interface KpiChange {
  current: number;
  previous: number;
  kind: 'count' | 'money' | 'pct';
  /** true (default): up is green. false: up is red (e.g. cost per load). null: no color. */
  higherIsBetter?: boolean | null;
  label: string;
  title: string;
}

/** "vs prior 30d" label + hover text with the exact dates, shared by the scorecard pages. */
export function comparisonText(prev: KpiPrev, mode: ComparisonMode): { label: string; title: string } {
  const base = mode === 'yoy' ? 'vs last year' : `vs prior ${prev.totalDays}d`;
  const dates = `${formatUSDate(prev.range.start)} – ${formatUSDate(prev.range.end)}`;
  return prev.coveredDays != null
    ? { label: `${base} (est.)`, title: `Compared with ${dates}. Only ${prev.coveredDays} of those ${prev.totalDays} days are synced, so totals are scaled up to ${prev.totalDays} days (estimate). Averages and % are not scaled.` }
    : { label: base, title: `Compared with ${dates} (${prev.totalDays} days, same filters).` };
}

const compactMoney = (n: number) => {
  const a = Math.abs(n);
  return a >= 1_000_000 ? `$${(a / 1_000_000).toFixed(1)}M` : a >= 1_000 ? `$${Math.round(a / 1_000)}K` : `$${Math.round(a)}`;
};

function ChangeLine({ c }: { c: KpiChange }) {
  if (!(c.previous > 0)) return <p className="text-[11px] text-muted-foreground mt-1" title={c.title}>No data {c.label}</p>;
  const diff = c.current - c.previous;
  const up = diff > 0;
  const better = c.higherIsBetter === undefined ? true : c.higherIsBetter;
  const color = diff === 0 || better === null ? 'text-muted-foreground' : up === better ? 'text-success' : 'text-destructive';
  const abs = c.kind === 'pct' ? `${Math.abs(diff).toFixed(1)}pp` : c.kind === 'money' ? compactMoney(diff) : Math.round(Math.abs(diff)).toLocaleString('en-US');
  const rel = c.kind === 'pct' ? '' : ` / ${up ? '+' : ''}${((diff / c.previous) * 100).toFixed(0)}%`;
  return (
    <p className={`text-[11px] font-medium mt-1 cursor-help ${color}`} title={c.title}>
      {up ? '↑ +' : diff < 0 ? '↓ -' : '– '}{abs}{rel} {c.label}
    </p>
  );
}

interface CardProps {
  label: string;
  value: string;
  good?: boolean;
  emphasis?: boolean;
  /** Shows an "i" icon next to the label explaining the metric and its data source. */
  info?: MetricInfo;
  /** Overrides the value color (e.g. on-time thresholds). */
  valueClassName?: string;
  /** Change vs the comparison period, shown under the value. */
  change?: KpiChange | null;
}

const valueColor = ({ good, emphasis, valueClassName }: CardProps) =>
  valueClassName ?? `${good === true ? 'text-success' : good === false ? 'text-destructive' : ''} ${emphasis ? 'text-primary' : ''}`;

function Label({ label, info }: Pick<CardProps, 'label' | 'info'>) {
  return (
    <span className="inline-flex items-center gap-1">
      {label}
      {info && <InfoTip text={info.text} source={info.source} />}
    </span>
  );
}

/** Big KPI card used in the scorecard summary bar. */
export function KPICard(props: CardProps) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-xs text-muted-foreground"><Label label={props.label} info={props.info} /></div>
        <div className={`text-xl font-bold font-mono mt-1 ${valueColor(props)}`}>{props.value}</div>
        {props.change && <ChangeLine c={props.change} />}
      </CardContent>
    </Card>
  );
}

/** Small card used inside a scorecard row's detail panel. */
export function MiniCard(props: CardProps) {
  return (
    <div className="bg-card border border-border rounded-md px-3 py-2">
      <div className="text-[10px] text-muted-foreground"><Label label={props.label} info={props.info} /></div>
      <div className={`text-sm font-bold font-mono ${valueColor(props)}`}>{props.value}</div>
    </div>
  );
}

/** On-time % color: green ≥ 95, yellow ≥ 90, red below. */
export const otpColor = (v: number | null | undefined) =>
  v == null ? '' : v >= 95 ? 'text-green-600' : v >= 90 ? 'text-yellow-600' : 'text-red-600';
