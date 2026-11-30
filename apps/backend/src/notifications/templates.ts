export type Locale = 'ar' | 'en';
const content: Record<string, [string, string]> = {
  MEMBERSHIP: ['Membership update', 'تم تحديث العضوية'],
  BOOKING: ['Booking decision', 'تم اتخاذ قرار بشأن الحجز'],
  INSTALLMENT: ['Installment schedule update', 'تم تحديث جدول الأقساط'],
  ATTENDANCE: ['Attendance verified', 'تم اعتماد الحضور'],
  COACH_SCHEDULE: ['Assigned schedule update', 'تم تحديث الجدول المسند إليك'],
  COACH_RETURN: ['Attendance returned for review', 'تمت إعادة الحضور للمراجعة'],
};
export function notificationText(category: string, locale: Locale) {
  const pair = content[category];
  if (!pair) throw new Error('Unknown notification template');
  return {
    title: pair[locale === 'ar' ? 1 : 0],
    text:
      locale === 'ar'
        ? 'راجع التفاصيل بأمان داخل حسابك في Strength Studio.'
        : 'Review the details securely in your Strength Studio account.',
    templateVersion: 1,
  };
}
