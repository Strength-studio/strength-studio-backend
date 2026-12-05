import 'package:flutter/widgets.dart';

class Copy {
  const Copy(this.ar);
  static Copy of(BuildContext context) =>
      Copy(Localizations.localeOf(context).languageCode == 'ar');
  final bool ar;
  String t(String en, String arabic) => ar ? arabic : en;
  String error(Object error) {
    final code = error.toString();
    const messages = {
      'REQUEST_BUSY': [
        'This request is still sending. Wait for its result.',
        'لا يزال الطلب قيد الإرسال. انتظر نتيجته.',
      ],
      'SERVER_UNAVAILABLE': [
        'The server is unavailable. Retry when connectivity returns.',
        'الخادم غير متاح. أعد المحاولة عند عودة الاتصال.',
      ],
      'FORBIDDEN': [
        'This record is no longer available to your account. Refresh your list.',
        'لم يعد هذا السجل متاحاً لحسابك. حدّث القائمة.',
      ],
      'SESSION_EXPIRED': [
        'Your session ended. Sign in again.',
        'انتهت الجلسة. سجّل الدخول مجدداً.',
      ],
      'SIGN_IN_DENIED': [
        'Sign-in was not accepted. Check your credentials and account setup.',
        'تعذر تسجيل الدخول. تحقق من بياناتك وإعداد الحساب.',
      ],
      'RATE_LIMITED': [
        'Too many attempts. Wait a moment and retry.',
        'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.',
      ],
      'SLOT_FULL': [
        'The session is full. Choose another session.',
        'الجلسة مكتملة. اختر جلسة أخرى.',
      ],
      'MEMBERSHIP_NOT_ELIGIBLE': [
        'This exact Membership is not eligible for the selected session.',
        'هذه العضوية غير مؤهلة للجلسة المحددة.',
      ],
      'BOOKING_ALREADY_EXISTS': [
        'An active booking already exists for this session. Refresh your bookings.',
        'يوجد حجز نشط لهذه الجلسة. حدّث حجوزاتك.',
      ],
      'BOOKING_CHANGE_PENDING': [
        'A change request is already awaiting Admin review.',
        'يوجد طلب تعديل بانتظار مراجعة الإدارة.',
      ],
      'BOOKING_CHANGE_CONFLICT': [
        'The booking changed or can no longer be changed. Refresh its status.',
        'تغير الحجز أو لم يعد تعديله متاحاً. حدّث حالته.',
      ],
      'CONNECTION_INTERRUPTED': [
        'Connection interrupted. Retry the saved request to confirm its result.',
        'انقطع الاتصال. أعد الطلب المحفوظ للتأكد من نتيجته.',
      ],
      'PENDING_COMMAND': [
        'Resolve the saved request before starting another action.',
        'أكمل الطلب المحفوظ قبل بدء إجراء آخر.',
      ],
      'SERVER_NOT_CONFIGURED': [
        'This build needs a configured studio server.',
        'يحتاج هذا الإصدار إلى إعداد خادم الاستوديو.',
      ],
      'SECURE_STORAGE_UNAVAILABLE': [
        'Secure session storage is unavailable. Sign in again after checking device security.',
        'التخزين الآمن غير متاح. تحقق من أمان الجهاز ثم سجل الدخول.',
      ],
      'MOBILE_ROLE_UNSUPPORTED': [
        'Use a Client or Coach account in this app.',
        'استخدم حساب عميل أو مدرب في هذا التطبيق.',
      ],
      'INVALID_EMAIL': [
        'Enter a valid email address.',
        'أدخل بريداً إلكترونياً صحيحاً.',
      ],
      'PASSWORD_REQUIRED': ['Enter your password.', 'أدخل كلمة المرور.'],
      'CLIENT_NOT_ACTIVE': [
        'Your account is not active for booking actions. Contact the studio.',
        'حسابك غير نشط لإجراءات الحجز. تواصل مع الاستوديو.',
      ],
      'SESSION_CANCELLED': [
        'This session was cancelled. Choose another session.',
        'تم إلغاء هذه الجلسة. اختر جلسة أخرى.',
      ],
      'SCHEDULE_START_IN_PAST': [
        'This session has already started or passed. Choose an upcoming session.',
        'هذه الجلسة بدأت بالفعل أو انتهت. اختر جلسة مقبلة.',
      ],
      'BOOKING_ATTENDANCE_VERIFIED': [
        'Attendance is already verified for this booking, so it cannot be changed.',
        'تم اعتماد الحضور لهذا الحجز ولا يمكن تعديله.',
      ],
      'BOOKING_NOT_FOUND': [
        'This booking could not be found. Refresh your list.',
        'تعذر العثور على هذا الحجز. حدّث القائمة.',
      ],
      'SESSION_NOT_FOUND': [
        'This session could not be found. Refresh your schedule.',
        'تعذر العثور على هذه الجلسة. حدّث الجدول.',
      ],
      'MEMBERSHIP_EXPIRED': [
        'This Membership has expired.',
        'انتهت صلاحية هذه العضوية.',
      ],
      'MEMBERSHIP_SUSPENDED': [
        'This Membership is suspended for the selected session date.',
        'هذه العضوية موقوفة في تاريخ الجلسة المحدد.',
      ],
      'MEMBERSHIP_TERMINATED': [
        'This Membership has been terminated.',
        'تم إنهاء هذه العضوية.',
      ],
      'INSUFFICIENT_ENTITLEMENT': [
        'No remaining session balance is available on this Membership.',
        'لا يوجد رصيد جلسات متبقٍ في هذه العضوية.',
      ],
      'ATTENDANCE_ALREADY_VERIFIED': [
        'Attendance for this booking is already verified.',
        'تم اعتماد الحضور لهذا الحجز مسبقاً.',
      ],
      'ATTENDANCE_LOCKED': [
        'Attendance is locked for review. Refresh the roster.',
        'سجل الحضور مقفل للمراجعة. حدّث القائمة.',
      ],
      'REFUND_SOURCE_UNAVAILABLE': [
        'The selected payment does not have enough available unapplied funds.',
        'الدفعة المحددة لا تحتوي على رصيد غير مخصص كافٍ.',
      ],
      'REFUND_AMOUNT_EXCEEDS_AVAILABLE': [
        'The requested refund exceeds the available unapplied amount.',
        'المبلغ المطلوب يتجاوز الرصيد غير المخصص المتاح.',
      ],
      'INVALID_INPUT': [
        'Check the entered details and try again.',
        'تحقق من البيانات المدخلة وأعد المحاولة.',
      ],
      'VALIDATION_ERROR': [
        'Check the entered details and try again.',
        'تحقق من البيانات المدخلة وأعد المحاولة.',
      ],
      'CONFLICT': [
        'This record was updated elsewhere. Refresh and try again.',
        'تم تحديث هذا السجل. حدّث الصفحة وأعد المحاولة.',
      ],
      'NOT_FOUND': [
        'The requested record was not found. Refresh your list.',
        'لم يتم العثور على السجل المطلوب. حدّث القائمة.',
      ],
    };
    final values = messages[code];
    return values == null
        ? t(
            'Could not complete this request. Check your connection and refresh.',
            'تعذر إتمام الطلب. تحقق من الاتصال وحدّث الصفحة.',
          )
        : values[ar ? 1 : 0];
  }

  String status(Object? value) {
    const labels = {
      'CANCEL': ['Cancel request', 'طلب إلغاء'],
      'RESCHEDULE': ['Reschedule request', 'طلب تغيير الموعد'],
      'ATTENDED': ['Attended', 'حاضر'],
      'NO_SHOW': ['No show', 'لم يحضر'],
      'RETRACTED': ['Retracted', 'تم التراجع'],
      'COMPLETED': ['Completed', 'مكتملة'],
      'COACH_ABSENT': ['Coach absent', 'غياب المدرب'],
      'UNSUBMITTED': ['Not submitted', 'لم يسجل'],
      'PENDING_REVIEW': ['Pending review', 'بانتظار المراجعة'],
      'RETURNED': ['Returned for review', 'معاد للمراجعة'],
      'REQUESTED': ['Requested', 'تم الطلب'],
      'RECORDED': ['Recorded', 'مسجلة'],
      'AUTHORIZED': ['Authorized', 'مصرح بها'],
      'UNVERIFIED': ['Awaiting review', 'بانتظار المراجعة'],
      'EXECUTION_CLAIMED': ['Payout in progress', 'الاسترداد قيد التنفيذ'],
      'UNCERTAIN': ['Under reconciliation', 'قيد المطابقة'],
      'PARTIAL': ['Partially refunded', 'مسترد جزئياً'],
      'PAID': ['Paid', 'مدفوع'],
      'COMMISSION_PENDING': ['Pending payment', 'بانتظار الدفع'],
      'UNPAID': ['Unpaid', 'غير مدفوع'],
      'VOIDED': ['Voided', 'تم إبطال الطلب'],
      'INITIAL_GRANT': ['Initial session grant', 'منح الجلسات الأصلية'],
      'CONSUMPTION': ['Verified session use', 'استخدام جلسة معتمد'],
      'ADJUSTMENT': ['Session adjustment', 'تعديل الجلسات'],
      'CORRECTION': ['Correction', 'تصحيح'],
      'REVERSAL': ['Reversal', 'عكس القيد'],
      'PURCHASE_CHARGE': ['Purchase obligation', 'التزام الشراء'],
      'PAYMENT_ORIGIN': ['Authorized payment', 'دفعة مصرح بها'],
      'ALLOCATION': ['Payment allocation', 'تخصيص دفعة'],
      'UNALLOCATION': ['Released allocation', 'عكس تخصيص دفعة'],
      'CREDIT_GRANT': ['Credit granted', 'منح رصيد'],
      'CREDIT_CONVERT': ['Payment converted to credit', 'تحويل دفعة إلى رصيد'],
      'CREDIT_APPLY': ['Credit applied', 'استخدام الرصيد'],
      'CREDIT_DECREASE': ['Credit adjustment', 'تخفيض الرصيد'],
      'RECEIVABLE_ADJUSTMENT': ['Receivable adjustment', 'تعديل المستحق'],
      'PAYMENT_ADJUSTMENT': ['Payment correction', 'تصحيح الدفعة'],
      'PAYMENT_REVERSAL': ['Payment reversed', 'عكس الدفعة'],
      'REFUND_PAID': ['Refund paid', 'استرداد مدفوع'],
      'REFUND_RETURNED': ['Returned refund funds', 'إعادة أموال الاسترداد'],
      'PENDING': ['Pending Admin review', 'بانتظار مراجعة الإدارة'],
      'CONFIRMED': ['Confirmed', 'مؤكد'],
      'REJECTED': ['Rejected', 'مرفوض'],
      'CANCELLED': ['Cancelled', 'ملغى'],
      'ACTIVE': ['Active', 'نشطة'],
      'EXPIRED': ['Expired', 'منتهية'],
      'SUSPENDED': ['Suspended', 'موقوفة'],
      'TERMINATED': ['Terminated', 'منهية'],
      'SCHEDULED': ['Scheduled', 'مجدولة'],
      'PENDING_ACTIVATION': ['Pending activation', 'بانتظار التفعيل'],
      'VERIFIED': ['Verified', 'معتمد'],
      'NOT_VERIFIED': ['Not yet verified', 'لم يعتمد بعد'],
      'SETTLED': ['Settled', 'مسدد'],
      'OVERDUE': ['Overdue', 'متأخر'],
      'DUE': ['Due', 'مستحق'],
      'PARTIALLY_PAID': ['Partially paid', 'مسدد جزئياً'],
      'MANUAL': ['Noncash credit', 'رصيد غير نقدي'],
      'CASH': ['Cash-backed credit', 'رصيد من دفعة نقدية'],
      'APPROVED': ['Approved', 'مقبول'],
    };
    final v = labels[value];
    return v == null
        ? (value?.toString().replaceAll('_', ' ').toLowerCase() ?? '—')
        : v[ar ? 1 : 0];
  }
}

String studioTime(Object? value) {
  if (value == null) return '—';
  try {
    final d = DateTime.parse(value.toString())
        .toUtc()
        .add(const Duration(hours: 3));
    String two(int n) => n.toString().padLeft(2, '0');
    return '${d.year}-${two(d.month)}-${two(d.day)} ${two(d.hour)}:${two(d.minute)} +03';
  } catch (_) {
    return value.toString();
  }
}
