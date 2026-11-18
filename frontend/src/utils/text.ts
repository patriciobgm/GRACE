const minorWords = new Set([
  'a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in', 'nor',
  'of', 'on', 'or', 'per', 'the', 'to', 'via', 'vs', 'with',
]);

const acronyms: Record<string, string> = {
  ai: 'AI', api: 'API', csv: 'CSV', grace: 'GRACE', grc: 'GRC', id: 'ID',
  kpi: 'KPI', kpis: 'KPIs', kri: 'KRI', kris: 'KRIs', lpc: 'LPC',
  pdf: 'PDF', rbac: 'RBAC', ui: 'UI', ux: 'UX', jwt: 'JWT',
};

function formatWord(word: string, index: number, total: number): string {
  const lower = word.toLowerCase();
  if (acronyms[lower]) return acronyms[lower];
  if (minorWords.has(lower) && index > 0 && index < total - 1) return lower;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** Formats UI titles while preserving acronyms and lowercase minor words. */
export function toTitleCase(value: string): string {
  const words = value.replaceAll('_', ' ').replace(/\s+/g, ' ').trim().split(' ');
  return words.map((word, index) =>
    word.split(/([-–—/])/).map(part =>
      /^[-–—/]$/.test(part) ? part : formatWord(part, index, words.length),
    ).join(''),
  ).join(' ');
}
