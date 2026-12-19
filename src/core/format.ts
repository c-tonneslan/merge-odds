const DAY_MS = 86_400_000;

export function formatPercent(rate: number | null): string {
  return rate === null ? '–' : `${Math.round(rate * 100)}%`;
}

/** "5 hours", "2.5 days", "41 days". */
export function formatDuration(days: number | null): string {
  if (days === null || !Number.isFinite(days)) return '–';
  if (days < 1) {
    const hours = Math.max(1, Math.round(days * 24));
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  if (days < 10) {
    const d = Math.round(days * 10) / 10;
    return `${d} day${d === 1 ? '' : 's'}`;
  }
  return `${Math.round(days)} days`;
}

/** "today", "yesterday", "12 days ago", "3 months ago", "2 years ago". */
export function formatAgo(iso: string | null, now: number): string {
  if (!iso) return 'never';
  const days = Math.floor((now - Date.parse(iso)) / DAY_MS);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 45) return `${days} days ago`;
  const months = Math.round(days / 30.44);
  if (months < 18) return `${months} month${months === 1 ? '' : 's'} ago`;
  const years = Math.round((days / 365.25) * 10) / 10;
  return `${years} years ago`;
}

export function formatDate(iso: string | null): string {
  if (!iso) return '–';
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** "14:05" in the user's local time; used for rate-limit reset times. */
export function formatClock(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "just now", "4 min ago", "3 h ago" for cache ages. */
export function formatSince(epochMs: number, now: number): string {
  const min = Math.floor((now - epochMs) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
