/** Display dates follow the browser's locale and local calendar (including DST changes). */
export function openDates(now: Date, locales?: string | readonly string[]) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const week = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
  const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const time = new Intl.DateTimeFormat(locales, { hour: 'numeric', minute: '2-digit' });
  const date = new Intl.DateTimeFormat(locales, { month: 'short', day: 'numeric' });
  const full = new Intl.DateTimeFormat(locales, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  function group(opened: number) {
    if (opened >= +today && opened < +nextDay) return 'Today';
    if (opened >= +week && opened < +today) return 'Previous 7 days';
    return 'Earlier';
  }
  function format(opened: number) {
    if (group(opened) === 'Today') return time.format(opened);
    return (new Date(opened).getFullYear() === now.getFullYear() ? date : full).format(opened);
  }
  return { group, format };
}

export function fileSize(content: string): string {
  const bytes = new Blob([content]).size;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}
