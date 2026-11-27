const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Formats an ISO date string ("2026-11-12") as "12 Nov 2026".
 */
export function formatDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) {
    return isoDate;
  }

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month, day));

  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }

  return dateFormatter.format(parsed);
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}
