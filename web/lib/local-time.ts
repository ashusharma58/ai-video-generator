// Turns "6:30 pm in this timezone" into an instant and back, without trusting the machine's own timezone.
export const DEFAULT_ZONE = 'Asia/Kolkata';
/** Some systems still report India's zone by its old name. */
const tidy = (zone: string) => (zone === 'Asia/Calcutta' ? DEFAULT_ZONE : zone);

export function validZone(zone: string): string | null {
  if (!/^(UTC|[A-Za-z_]+(\/[A-Za-z0-9_+-]+){1,2})$/.test(zone)) return null;
  try { new Intl.DateTimeFormat('en', {timeZone: zone}); return tidy(zone); } catch { return null; }
}
export const allZones = () => [...new Set([DEFAULT_ZONE, 'UTC', ...Intl.supportedValuesOf('timeZone').map(tidy)])].sort();
export const browserZone = () => validZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? DEFAULT_ZONE;

/** The wall clock in a timezone, as a datetime-local field writes it: 2026-12-28T18:30. */
export function wallClock(at: Date, zone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/**
 * Every instant at which clocks in the timezone show this time. Usually one. None when the clocks
 * skip it in spring, and two when they repeat it in autumn.
 */
export function instantsOf(local: string, zone: string): Date[] {
  const match = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) return [];
  const asUtc = Date.parse(`${local}:00Z`);
  if (Number.isNaN(asUtc)) return [];
  // No timezone is more than 14 hours from UTC, so the offsets a day either side cover any change in between.
  const offset = (at: number) => Date.parse(`${wallClock(new Date(at), zone)}:00Z`) - at;
  const offsets = new Set([asUtc - 86_400_000, asUtc, asUtc + 86_400_000].map(offset));
  return [...offsets].map((o) => new Date(asUtc - o)).filter((at) => wallClock(at, zone) === local).sort((a, b) => a.getTime() - b.getTime());
}

export const describeTime = (at: Date, zone: string) =>
  `${new Intl.DateTimeFormat('en-IN', {timeZone: zone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true}).format(at)} (${zone.replaceAll('_', ' ')})`;
/** Tells the two occurrences of a repeated hour apart, such as GMT-4 and GMT-5. */
export const offsetName = (at: Date, zone: string) =>
  new Intl.DateTimeFormat('en', {timeZone: zone, timeZoneName: 'shortOffset'}).formatToParts(at).find((p) => p.type === 'timeZoneName')!.value;
