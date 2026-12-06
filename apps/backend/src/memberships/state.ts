import { dateOnly, riyadhDate } from '../platform/riyadh-calendar';
export type MembershipProjection = {
  status: string;
  validFrom: Date | null;
  validThrough: Date | null;
  effectiveValidThrough: Date | null;
  suspendedFrom: Date | null;
  resumeOn: Date | null;
  terminatedAt: Date | null;
  suspensions?: { startsOn: Date; resumeOn: Date | null }[];
};
export const projectionFields = {
  status: true,
  validFrom: true,
  validThrough: true,
  effectiveValidThrough: true,
  suspendedFrom: true,
  resumeOn: true,
  terminatedAt: true,
} as const;
export function effectiveThrough(m: MembershipProjection) {
  return m.effectiveValidThrough ?? m.validThrough;
}
export function effectiveStatus(m: MembershipProjection, now: Date) {
  if (m.terminatedAt) return 'TERMINATED';
  if (m.status !== 'ACTIVE' || !m.validFrom || !m.validThrough)
    return 'PENDING_ACTIVATION';
  const today = riyadhDate(now),
    end = effectiveThrough(m)!;
  if (today > dateOnly(end)) return 'EXPIRED';
  if (today < dateOnly(m.validFrom)) return 'SCHEDULED';
  if (
    m.suspendedFrom &&
    today >= dateOnly(m.suspendedFrom) &&
    (!m.resumeOn || today < dateOnly(m.resumeOn))
  )
    return 'SUSPENDED';
  return 'ACTIVE';
}
export function suspensionOverlaps(
  m: Pick<MembershipProjection, 'suspendedFrom' | 'resumeOn'>,
  startsAt: Date,
  endsAt: Date,
) {
  // Riyadh is fixed UTC+03; intervals and resumption dates are half-open.
  if (!m.suspendedFrom) return false;
  const from = new Date(dateOnly(m.suspendedFrom) + 'T00:00:00+03:00');
  const end = m.resumeOn
    ? new Date(dateOnly(m.resumeOn) + 'T00:00:00+03:00')
    : null;
  // RE-E-L01: Cancelled or same-day-resumed suspensions have empty interval [from, from) and never overlap.
  if (end && end <= from) return false;
  return endsAt > from && (!end || startsAt < end);
}
export function lifecycleCovers(
  m: MembershipProjection,
  startsAt: Date,
  endsAt: Date,
) {
  return (
    (!m.terminatedAt || endsAt <= m.terminatedAt) &&
    !suspensionOverlaps(m, startsAt, endsAt) &&
    !(m.suspensions ?? []).some((s) =>
      suspensionOverlaps(
        { suspendedFrom: s.startsOn, resumeOn: s.resumeOn },
        startsAt,
        endsAt,
      ),
    )
  );
}
export function calendarDate(value: string) {
  const parsed = new Date(value + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(parsed.valueOf()) &&
    parsed.getUTCFullYear() >= 1 &&
    dateOnly(parsed) === value
    ? parsed
    : null;
}
