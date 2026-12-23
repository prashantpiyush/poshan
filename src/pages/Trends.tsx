import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { entriesBetween, getSettings } from '../db/repo';
import { addDays, fmtDate, range, today } from '../lib/date';
import { fmt, fmtU } from '../lib/format';
import { sumNutrients } from '../lib/nutrition';
import { NUTRIENTS, type NutrientKey } from '../lib/types';
import { openDay } from './Diary';
import { Button, cx, Empty, PageHead, Segmented, useLive } from '../components/ui';

const METRICS: NutrientKey[] = ['calories', 'protein', 'carbs', 'fat', 'sugar', 'fibre', 'sodium'];
interface Point { date: string; value: number | null; logged: boolean; partial: boolean }

export default function Trends() {
  const [metric, setMetric] = useState<NutrientKey>('calories'), [span, setSpan] = useState<'7' | '30'>('7'), [table, setTable] = useState(false);
  const end = today(), start = addDays(end, 1 - Number(span));
  const goal = useLive(getSettings, [])?.goals[metric];
  const points = useLive(async (): Promise<Point[]> => {
    const all = await entriesBetween(start, end);
    return range(start, Number(span)).map((date) => { const day = all.filter((e) => e.date === date), s = sumNutrients(day); return { date, value: s.totals[metric] ?? null, logged: day.length > 0, partial: day.length > 0 && s.incomplete.includes(metric) }; });
  }, [start, end, metric, span]);
  const known = (points ?? []).filter((p): p is Point & { value: number } => p.value !== null), n = NUTRIENTS[metric];
  const pick = (f: (a: number, b: number) => boolean) => known.reduce<(typeof known)[0] | undefined>((a, b) => (!a || f(b.value, a.value) ? b : a), undefined);
  const lo = pick((a, b) => a < b), hi = pick((a, b) => a > b), avg = known.length ? known.reduce((s, p) => s + p.value, 0) / known.length : undefined;
  const logged = points?.filter((p) => p.logged).length ?? 0, partial = known.some((p) => p.partial);
  return (
    <div className="mx-auto max-w-6xl">
      <PageHead title="Trends" />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Nutrient" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {METRICS.map((m) => <button key={m} type="button" aria-pressed={m === metric} onClick={() => setMetric(m)} className={cx('min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium', m === metric ? 'border-leaf bg-leaf text-white' : 'border-[#cfd6d0] bg-white hover:bg-leaf-soft')}>{NUTRIENTS[m].short}</button>)}
        </div>
        <div className="w-full sm:ml-auto sm:w-60"><Segmented label="Date range" value={span} onChange={setSpan} options={[{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }]} /></div>
      </div>
      <dl className="mb-4 grid grid-cols-3 gap-3">
        {([['Average', avg, `${known.length} day${known.length === 1 ? '' : 's'} with data`], ['Minimum', lo?.value, lo && fmtDate(lo.date, { day: 'numeric', month: 'short' })], ['Maximum', hi?.value, hi && fmtDate(hi.date, { day: 'numeric', month: 'short' })]] as const).map(([l, v, s]) => (
          <div key={l} className="card p-3 sm:p-4"><dt className="text-[13px] text-muted">{l}</dt><dd><span className="num text-lg font-semibold sm:text-2xl" data-testid={`stat-${l}`}>{fmt(v, metric)}</span><span className="ml-1 text-[13px] text-muted">{n.unit}</span><span className="block text-xs text-muted">{s ?? '–'}</span></dd></div>
        ))}
      </dl>
      <section className="card p-4" aria-label={`${n.label} by day`}>
        <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="font-semibold">{n.label} per day</h2><p className="text-[13px] text-muted">{n.unit}{goal !== undefined && ` · dashed line: ${n.limit ? 'limit' : 'goal'} ${fmtU(goal, metric)}`}</p></div><Button variant="ghost" className="shrink-0 whitespace-nowrap" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</Button></div>
        {!points ? <div className="h-72" /> : !known.length ? <Empty title="Nothing to show for these days">{logged ? `Your entries have no ${n.label.toLowerCase()} values.` : 'Log some food and it will appear here.'}</Empty> : table ? (
          <table className="num w-full text-sm"><thead><tr className="border-b border-line text-left text-muted"><th className="py-2 font-normal">Day</th><th className="py-2 text-right font-normal">{n.label}</th></tr></thead>
            <tbody>{[...points].reverse().map((p) => <tr key={p.date} className="border-b border-line last:border-0"><td><button type="button" className="min-h-11 text-left text-leaf-dark hover:underline" onClick={() => openDay(p.date)}>{fmtDate(p.date, { weekday: 'short', day: 'numeric', month: 'short' })}</button></td><td className={cx('text-right', p.value === null && 'text-muted')}>{p.value !== null ? fmtU(p.value, metric) + (p.partial ? '*' : '') : p.logged ? 'No value' : 'Not logged'}</td></tr>)}</tbody></table>
        ) : (
          <div className="h-72 lg:h-96" data-testid="chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={{ top: 12, right: 14, bottom: 0, left: -8 }} onClick={(s) => { if (s.activeLabel) openDay(String(s.activeLabel)); }} style={{ cursor: 'pointer' }}>
                <CartesianGrid vertical={false} stroke="#e3e7e3" />
                <XAxis dataKey="date" tickFormatter={(d: string) => fmtDate(d, span === '7' ? { weekday: 'short' } : { day: 'numeric', month: 'short' })} tick={{ fontSize: 12, fill: '#5d6963' }} tickLine={false} axisLine={{ stroke: '#cfd6d0' }} minTickGap={24} />
                <YAxis width={52} tick={{ fontSize: 12, fill: '#5d6963' }} tickLine={false} axisLine={false} tickFormatter={(v: number) => fmt(v, metric)} domain={[0, 'auto']} />
                <Tooltip cursor={{ stroke: '#9aa69f' }} isAnimationActive={false} content={({ active, payload }) => { const p = active && (payload?.[0]?.payload as Point | undefined); return p ? <div className="card num px-3 py-2 text-sm shadow-md"><p className="text-muted">{fmtDate(p.date, { weekday: 'short', day: 'numeric', month: 'short' })}</p><p className="font-semibold">{fmtU(p.value ?? undefined, metric)}{p.partial && '*'}</p></div> : null; }} />
                {goal !== undefined && <ReferenceLine y={goal} ifOverflow="extendDomain" stroke="#5d6963" strokeDasharray="5 4" />}
                <Line dataKey="value" stroke="#1f8a4c" strokeWidth={2} connectNulls={false} isAnimationActive={false} dot={{ r: 5, fill: '#1f8a4c', stroke: '#fff', strokeWidth: 2 }} activeDot={{ r: 7, stroke: '#fff', strokeWidth: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        <p className="mt-3 text-[13px] text-muted">{points && `${logged} of ${span} days logged. `}Days without entries are left as gaps, not counted as zero. {!table && 'Select a day to open its diary.'}{partial && ' * Some entries that day have no value for this nutrient.'}</p>
      </section>
    </div>
  );
}
