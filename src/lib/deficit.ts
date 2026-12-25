export interface DeficitDay {
  /** Baseline (maintenance, or else the goal) minus eaten: above 0 is a deficit, below 0 means more was eaten. null when no calories are known. */
  deficit: number | null;
  /** Sum of the finished days so far. Unchanged on skipped days; null before the first counted day and for today. */
  total: number | null;
  /** Today: shown, but not added up, because more meals may follow. */
  inProgress: boolean;
}
/** `days` must be in date order. */
export function deficitDays<T extends { date: string; eaten: number | null }>(days: T[], baseline: number, today: string): (T & DeficitDay)[] {
  let total: number | null = null;
  return days.map((d) => {
    const deficit = d.eaten === null ? null : baseline - d.eaten, inProgress = d.date >= today;
    if (deficit !== null && !inProgress) total = (total ?? 0) + deficit;
    return { ...d, deficit, total: inProgress ? null : total, inProgress };
  });
}
export function sumDeficit(days: DeficitDay[]) {
  const counted = days.flatMap((d) => (d.deficit !== null && !d.inProgress ? [d.deficit] : []));
  return { total: counted.reduce((a, b) => a + b, 0), days: counted.length, under: counted.filter((v) => Math.round(v) > 0).length };
}
