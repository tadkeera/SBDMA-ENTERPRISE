const numberFmt = new Intl.NumberFormat('ar-u-nu-latn');
const quantityFmt = new Intl.NumberFormat('ar-u-nu-latn', {
  maximumFractionDigits: 3,
});
const dateFmt = new Intl.DateTimeFormat('ar', { dateStyle: 'medium' });
const dateTimeFmt = new Intl.DateTimeFormat('ar', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function formatNumber(
  value: number | string | null | undefined,
): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isFinite(n) ? numberFmt.format(n) : String(value);
}

export function formatQuantity(
  value: number | string | null | undefined,
): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isFinite(n) ? quantityFmt.format(n) : String(value);
}

export function formatDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : dateFmt.format(d);
}

export function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : dateTimeFmt.format(d);
}
