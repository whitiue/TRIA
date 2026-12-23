export function formatMetricNumber(
  value: number | null,
  decimals = 1,
  suffix = ''
): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)}${suffix}`;
}

export function formatMetricDuration(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds)) return '—';
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.round(totalSeconds % 60);
  if (mins === 0) return `${secs} s`;
  return `${mins} min ${String(secs).padStart(2, '0')} s`;
}
