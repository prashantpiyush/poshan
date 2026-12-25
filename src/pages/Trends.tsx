import { useRef, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { entriesBetween, getSettings } from '../db/repo';
import { addDays, fmtDate, range, today } from '../lib/date';
import { fmt, fmtU } from '../lib/format';
import { deficitDays, sumDeficit } from '../lib/deficit';
import { go } from '../lib/route';
import { sumNutrients } from '../lib/nutrition';
import { NUTRIENTS, type NutrientKey } from '../lib/types';
import { openDay } from './Diary';
import { Button, cx, Empty, PageHead, Segmented, useLive } from '../components/ui';

const METRICS: NutrientKey[] = ['calories', 'protein', 'carbs', 'fat', 'sugar', 'fibre', 'sodium'];
type View = NutrientKey | 'deficit';
const VIEWS: View[] = ['deficit', ...METRICS];
type Span = '7' | '30';
interface Point { date: string; value: number | null; logged: boolean; partial: boolean }

export default function Trends() {
  const [view, setView] = useState<View>('deficit'), [span, setSpan] = useState<Span>('7'), [table, setTable] = useState(false);
  return (
    <div className="mx-auto max-w-6xl">
      <PageHead title="Trends" />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Trend" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {VIEWS.map((m) => <button key={m} type="button" aria-pressed={m === view} onClick={() => setView(m)} className={cx('min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium', m === view ? 'border-leaf bg-leaf text-white' : 'border-[#cfd6d0] bg-white hover:bg-leaf-soft')}>{m === 'deficit' ? 'Deficit' : NUTRIENTS[m].short}</button>)}
        </div>
        <div className="w-full sm:ml-auto sm:w-60"><Segmented label="Date range" value={span} onChange={setSpan} options={[{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }]} /></div>
      </div>
      {view === 'deficit' ? <DeficitTrend span={span} table={table} setTable={setTable} /> : <NutrientTrend metric={view} span={span} table={table} setTable={setTable} />}
    </div>
  );
}
interface TrendProps { span: Span; table: boolean; setTable: (v: boolean) => void }

function NutrientTrend({ metric, span, table, setTable }: TrendProps & { metric: NutrientKey }) {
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
    <>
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
    </>
  );
}

const UNDER = '#1f8a4c', OVER = '#e5484d';
const colour = (v: number) => (v < 0 ? OVER : UNDER);
const signed = (v: number) => { const n = Math.round(v); return `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n), 'calories')}`; };
const verdict = (v: number, base: string) => { const n = Math.round(v); return `${n > 0 ? 'under' : n < 0 ? 'over' : 'at'} ${base}`; };
/** The same distance above and below, so that 0 is always the middle of the chart. */
function zeroCentred(values: (number | null)[]) {
  const max = Math.max(100, ...values.map((v) => Math.abs(v ?? 0))), pow = 10 ** Math.floor(Math.log10(max));
  const top = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * pow).find((t) => t >= max) ?? max;
  return { domain: [-top, top] as [number, number], ticks: [-top, -top / 2, 0, top / 2, top] };
}

function DeficitTrend({ span, table, setTable }: TrendProps) {
  const touch = useRef(false);
  const end = today(), start = addDays(end, 1 - Number(span));
  const data = useLive(async () => {
    const [settings, all] = await Promise.all([getSettings(), entriesBetween(start, end)]), goal = settings.goals.calories, upkeep = settings.maintenanceCalories, zero = upkeep ?? goal;
    const days = range(start, Number(span)).map((date) => { const day = all.filter((e) => e.date === date), s = sumNutrients(day); return { date, eaten: s.totals.calories ?? null, logged: day.length > 0, partial: day.length > 0 && s.incomplete.includes('calories') }; });
    return { zero, base: upkeep === undefined ? 'goal' : 'maintenance', /* the deficit a day that the goal asks for */ plan: upkeep !== undefined && goal !== undefined ? upkeep - goal : undefined, points: zero === undefined ? [] : deficitDays(days, zero, end) };
  }, [start, end, span]);
  if (!data) return <div className="card h-72" />;
  const { zero, base, plan, points } = data;
  if (zero === undefined) return <section className="card p-4"><Empty title="Set a calorie goal first">Your deficit is your maintenance calories, or else your daily calorie goal, minus what you ate.</Empty><Button variant="primary" className="mx-auto mt-3 flex" onClick={() => go('settings')}>Open Settings</Button></section>;
  type P = (typeof points)[number];
  const { total, days, under } = sumDeficit(points), any = points.some((p) => p.deficit !== null), last = points[points.length - 1];
  const totals = points.map((p) => p.total ?? 0), hi = Math.max(...totals), lo = Math.min(...totals), crosses = hi > 0 && lo < 0;
  const short = (d: string) => fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' });
  const axis = { tick: { fontSize: 12, fill: '#5d6963' }, tickLine: false } as const;
  return (
    <>
      <dl className="mb-4 grid grid-cols-3 gap-3">
        {([['Total', days ? signed(total) : '–', 'kcal', days ? verdict(total, base) : '–'], ['Average', days ? signed(total / days) : '–', 'kcal', 'per counted day'], plan !== undefined ? ['Versus plan', days ? signed(total - plan * days) : '–', 'kcal', days ? verdict(total - plan * days, 'plan') : '–'] : [`Under ${base}`, days ? String(under) : '–', under === 1 ? 'day' : 'days', `of ${days} counted`]] as const).map(([l, v, u, s]) => (
          <div key={l} className="card p-3 sm:p-4"><dt className="text-[13px] text-muted">{l}</dt><dd><span className="num text-lg font-semibold sm:text-2xl" data-testid={`stat-${l}`}>{v}</span><span className="ml-1 text-[13px] text-muted">{u}</span><span className="block text-xs text-muted">{s}</span></dd></div>
        ))}
      </dl>
      <section className="card p-4" aria-label="Cumulative deficit per day">
        <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="font-semibold">Cumulative Deficit per day</h2><p className="text-[13px] text-muted">{base === 'goal' ? 'Goal' : 'Maintenance'} {fmtU(zero, 'calories')} minus eaten, added up day by day</p></div><Button variant="ghost" className="shrink-0 whitespace-nowrap" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</Button></div>
        {!any ? <Empty title="Nothing to show for these days">{points.some((p) => p.logged) ? 'Your entries have no calorie values.' : 'Log some food and it will appear here.'}</Empty> : table ? (
          <table className="num w-full text-sm"><thead><tr className="border-b border-line text-left text-muted"><th className="py-2 font-normal">Day</th><th className="py-2 text-right font-normal">Deficit (kcal)</th>{plan !== undefined && <th className="py-2 text-right font-normal">Vs plan</th>}<th className="py-2 text-right font-normal">Cumulative</th></tr></thead>
            <tbody>{[...points].reverse().map((p) => <tr key={p.date} className="border-b border-line last:border-0"><td><button type="button" className="min-h-11 text-left text-leaf-dark hover:underline" onClick={() => openDay(p.date)}>{short(p.date)}</button></td><td className={cx('text-right', p.deficit === null && 'text-muted')}>{p.deficit !== null ? signed(p.deficit) + (p.partial ? '*' : '') : p.logged ? 'No value' : 'Not logged'}</td>{plan !== undefined && <td className="text-right text-muted">{p.deficit === null ? '–' : signed(p.deficit - plan)}</td>}<td className="text-right text-muted">{p.inProgress ? 'In progress' : p.total === null ? '–' : signed(p.total)}</td></tr>)}</tbody></table>
        ) : !days ? <Empty title="Starts tomorrow">Today joins the total once the day is over.</Empty> : (
          <div className="h-72 touch-pan-y select-none lg:h-96" data-testid="chart-total" onPointerDown={(e) => { touch.current = e.pointerType !== 'mouse'; }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={{ top: 12, right: 14, bottom: 0, left: -8 }} onClick={(s) => { if (s.activeLabel && !touch.current) openDay(String(s.activeLabel)); }} style={{ cursor: 'pointer' }}>
                {crosses && <defs><linearGradient id="total-line" x1="0" y1="0" x2="0" y2="1"><stop offset={hi / (hi - lo)} stopColor={UNDER} /><stop offset={hi / (hi - lo)} stopColor={OVER} /></linearGradient></defs>}
                <CartesianGrid vertical={false} stroke="#e3e7e3" />
                <XAxis dataKey="date" {...axis} tickFormatter={(d: string) => fmtDate(d, span === '7' ? { weekday: 'short' } : { day: 'numeric', month: 'short' })} axisLine={{ stroke: '#cfd6d0' }} minTickGap={24} />
                <YAxis width={60} {...axis} axisLine={false} tickFormatter={signed} {...zeroCentred(totals)} />
                <Tooltip cursor={{ stroke: '#9aa69f' }} isAnimationActive={false} content={({ active, payload }) => { const p = active && (payload?.[0]?.payload as P | undefined); return p && p.total !== null ? <div className="card num px-3 py-2 text-sm shadow-md"><p className="text-muted">{short(p.date)}</p><p className="font-semibold">{signed(p.total)} kcal</p></div> : null; }} />
                <ReferenceLine y={0} stroke="#9aa69f" />
                <Line dataKey="total" stroke={crosses ? 'url(#total-line)' : colour(lo)} strokeWidth={2} connectNulls={false} isAnimationActive={false} dot={({ cx: x, cy: y, payload }) => { const p = payload as P; return p.total === null || p.deficit === null ? <g key={p.date} /> : <circle key={p.date} cx={x} cy={y} r={span === '7' ? 5 : 4} fill={colour(p.total)} stroke="#fff" strokeWidth={2} />; }} activeDot={{ r: 7, fill: '#5d6963', stroke: '#fff', strokeWidth: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        <p className="mt-3 text-[13px] text-muted">{days} finished {days === 1 ? 'day' : 'days'} counted. Days without calories logged are skipped.{last?.deficit !== null && ' Today is still in progress and joins the total tomorrow.'} Every day is compared with your current {plan !== undefined ? 'maintenance and goal' : base}.{points.some((p) => p.partial && p.deficit !== null) && ' * Some entries that day have no calorie value, so the real deficit is smaller.'}</p>
        {base === 'goal' && <p className="mt-2 text-[13px] text-muted">0 is your goal here. To see your real deficit too, <button type="button" className="min-h-11 text-leaf-dark underline" onClick={() => go('settings')}>add your maintenance calories</button>.</p>}
      </section>
    </>
  );
}
