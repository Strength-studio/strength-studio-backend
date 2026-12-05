import { canOperate } from '../../lib/staff-access';
import { cookies, headers } from 'next/headers';
import { accessCookie, api, forwardedClientIp } from '../../lib/session';
import { BookingWorkflowWorkspace } from './workspace';
export const metadata = { title: 'Booking requests | Strength Studio' };
export default async function Page() {
  const token = (await cookies()).get(accessCookie)?.value,
    response = token
      ? await api('me', 'GET', { token, forwardedFor: forwardedClientIp({ headers: await headers() }) }).catch(() => null)
      : null,
    actor = response?.ok ? await response.json() : null;
  return actor && (actor.role === 'CLIENT' || canOperate(actor, 'booking.approve')) ? (
    <BookingWorkflowWorkspace key={actor.id} actor={actor} />
  ) : (
    <main>
      <p>Sign in with an authorized account to review booking requests.</p>
      <a href="/">Dashboard</a>
    </main>
  );
}
