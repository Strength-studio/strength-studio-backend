import { RecoveryForm } from '../recover/recovery-form';
export const metadata = {
  title: 'Reset password | Strength Studio',
  referrer: 'no-referrer',
};
export default function Page() {
  return <RecoveryForm resetting />;
}
