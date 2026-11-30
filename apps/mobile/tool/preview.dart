// Isolated visual-review entry point. No real transport, storage or server writes.
// Never imported by lib/main.dart or selected by the production build command.
import 'dart:convert';

import 'package:flutter/semantics.dart' show SemanticsBinding;

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:strength_studio/api.dart';
import 'package:strength_studio/design_system.dart';
import 'package:strength_studio/main.dart' show StudioApp;
import 'package:strength_studio/strings.dart';

class _PreviewCredentials implements Credentials {
  String? value;
  @override
  Future<String?> read() async => value;
  @override
  Future<void> write(String value) async => this.value = value;
  @override
  Future<void> delete() async => value = null;
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SemanticsBinding.instance.ensureSemantics();
  final scene = Uri.base.queryParameters['scene'] ?? 'login';
  final ar = Uri.base.queryParameters['lang'] == 'ar';
  final role = scene == 'coach' ? 'COACH' : 'CLIENT';
  http.Response json(Object value) => http.Response(
    jsonEncode(value),
    200,
    headers: {'content-type': 'application/json; charset=utf-8'},
  );
  final api = StudioApi(
    base: Uri.parse('https://preview.example.invalid/api/v1/'),
    credentials: _PreviewCredentials(),
    client: MockClient((r) async {
      if (r.url.path.endsWith('auth/login')) {
        return json({
          'accessToken': 'synthetic',
          'refreshToken': 'synthetic',
          'expiresIn': 300,
        });
      }
      if (r.url.path.endsWith('/me')) {
        return json({
          'id': 'synthetic-$role',
          'role': role,
          'email': 'preview@example.invalid',
        });
      }
      if (r.method != 'GET') return http.Response('{}', 409);
      if (r.url.path.endsWith('entitlements/memberships')) {
        return json({
          'items': [
            {
              'id': 'synthetic-membership',
              'packageName': ar ? 'باقة القوة' : 'Strength sessions',
              'kind': 'SESSION',
              'status': 'ACTIVE',
              'validFrom': '2026-11-01',
              'validThrough': '2026-12-30',
              'balance': 8,
              'usedSessions': 4,
              'allowance': 12,
              'usableSessions': 8,
            },
            {
              'id': 'synthetic-time-membership',
              'packageName': ar ? 'عضوية الاستوديو' : 'Studio access',
              'kind': 'TIME',
              'status': 'ACTIVE',
              'validFrom': '2026-11-01',
              'validThrough': '2026-12-30',
            },
          ],
          'nextCursor': null,
        });
      }
      if (r.url.path.endsWith(
        'entitlements/memberships/synthetic-membership',
      )) {
        return json({
          'id': 'synthetic-membership',
          'packageName': ar ? 'باقة القوة' : 'Strength sessions',
          'kind': 'SESSION',
          'status': 'ACTIVE',
          'validFrom': '2026-11-01',
          'validThrough': '2026-12-30',
          'balance': 8,
          'usedSessions': 4,
          'allowance': 12,
          'usableSessions': 8,
          'entries': [
            {
              'id': 'synthetic-entry',
              'kind': 'CONSUMPTION',
              'delta': -1,
              'createdAt': '2026-11-28T09:00:00Z',
            },
          ],
          'nextCursor': null,
        });
      }
      if (r.url.path.endsWith('client-workflows/bookings')) {
        return json({
          'items': [
            {
              'id': 'synthetic-booking',
              'sessionTypeName': ar ? 'تدريب القوة' : 'Strength training',
              'startsAt': '2026-12-01T09:00:00Z',
              'coachName': ar ? 'المدرب التجريبي' : 'Preview Coach',
              'status': 'CONFIRMED',
              'attendanceStatus': 'NOT_VERIFIED',
            },
          ],
          'nextCursor': null,
        });
      }
      if (r.url.path.endsWith('me/client-profile')) {
        return json({
          'id': 'synthetic-CLIENT',
          'displayName': ar ? 'سارة التجريبية' : 'Sara Preview',
          'email': 'preview@example.invalid',
        });
      }
      if (r.url.path.endsWith('notifications/preferences')) {
        return json({'locale': ar ? 'ar' : 'en', 'emailEnabled': false});
      }
      if (r.url.path.endsWith('notifications')) {
        return json({
          'items': [
            {
              'id': 'synthetic-note',
              'category': role == 'COACH' ? 'COACH_RETURN' : 'BOOKING',
              'resourceId': 'synthetic-booking',
              'title': role == 'COACH'
                  ? (ar
                        ? 'تمت إعادة الحضور للمراجعة'
                        : 'Attendance returned for review')
                  : (ar ? 'تم اتخاذ قرار بشأن الحجز' : 'Booking decision'),
              'text': ar
                  ? 'راجع التفاصيل بأمان داخل حسابك.'
                  : 'Review the details securely in your account.',
              'readAt': null,
              'createdAt': '2026-11-30T09:00:00Z',
            },
          ],
          'unreadCount': 1,
          'nextCursor': null,
        });
      }
      if (r.url.path.endsWith('client-workflows/sessions')) {
        return json({
          'items': [
            {
              'id': 'synthetic-session',
              'sessionTypeName': ar ? 'تدريب القوة' : 'Strength training',
              'startsAt': '2026-12-01T09:00:00Z',
              'coachName': ar ? 'المدرب التجريبي' : 'Preview Coach',
              'availableSeats': 2,
            },
          ],
          'nextCursor': null,
        });
      }
      if (r.url.path.endsWith('sessions/synthetic-session/memberships')) {
        return json({
          'items': [
            {
              'membershipId': 'synthetic-membership',
              'packageLabel': ar ? 'باقة القوة' : 'Strength sessions',
              'validFrom': '2026-11-01',
              'validThrough': '2026-12-30',
              'eligible': true,
            },
          ],
        });
      }
      if (r.url.path.endsWith('client-workflows/changes')) {
        return json({
          'items': [
            {
              'kind': 'RESCHEDULE',
              'status': 'PENDING',
              'reason': ar ? 'طلب موعد جديد' : 'A new time requested',
              'sourceStartsAt': '2026-12-01T09:00:00Z',
              'targetStartsAt': '2026-12-02T09:00:00Z',
            },
          ],
          'nextCursor': null,
        });
      }
      if (r.url.path.endsWith('finance/purchases') ||
          r.url.path.endsWith('finance/purchases/synthetic-purchase')) {
        return json(
          r.url.path.endsWith('finance/purchases')
              ? {
                  'items': [
                    {
                      'id': 'synthetic-purchase',
                      'packageName': ar ? 'باقة القوة' : 'Strength sessions',
                      'outstandingAmount': '180.00',
                      'settledAmount': '20.00',
                      'overdueAmount': '0.00',
                    },
                  ],
                  'nextCursor': null,
                }
              : {
                  'packageName': ar ? 'باقة القوة' : 'Strength sessions',
                  'originalAmount': '200.00',
                  'obligationAmount': '200.00',
                  'outstandingAmount': '180.00',
                  'settledAmount': '20.00',
                  'overdueAmount': '0.00',
                  'installments': [
                    {
                      'sequence': 1,
                      'originalDueOn': '2026-12-15',
                      'effectiveDueOn': '2026-12-15',
                      'scheduledAmount': '100.00',
                      'outstandingAmount': '80.00',
                      'paidAmount': '20.00',
                      'status': 'PARTIALLY_PAID',
                    },
                  ],
                  'allocations': [],
                  'nextCursor': null,
                },
        );
      }
      if (r.url.path.endsWith('coach-assignments')) {
        return json({
          'items': [
            {
              'client': {
                'displayName': ar ? 'عميلة تجريبية' : 'Preview Client',
              },
              'assignedAt': '2026-11-01T09:00:00Z',
            },
          ],
          'nextCursor': null,
        });
      }
      if (r.url.path.endsWith('attendance/sessions/synthetic-session')) {
        return json({
          'session': {
            'id': 'synthetic-session',
            'sessionTypeName': ar ? 'تدريب القوة' : 'Strength training',
            'startsAt': '2026-12-01T09:00:00Z',
            'revision': 3,
            'cancelledAt': null,
            'served': null,
          },
          'serverTime': '2026-12-02T12:00:00Z',
          'submissionEnabled': true,
          'items': [
            {
              'bookingId': 'synthetic-unsubmitted',
              'clientDisplayName': ar
                  ? 'عميلة تجريبية ١'
                  : 'Preview participant 1',
              'bookingStatus': 'CONFIRMED',
              'reviewStatus': 'UNSUBMITTED',
              'revision': 0,
            },
            {
              'bookingId': 'synthetic-returned',
              'clientDisplayName': ar
                  ? 'عميلة تجريبية ٢'
                  : 'Preview participant 2',
              'bookingStatus': 'CONFIRMED',
              'reviewStatus': 'RETURNED',
              'revision': 2,
            },
            {
              'bookingId': 'synthetic-verified',
              'clientDisplayName': ar
                  ? 'عميلة تجريبية ٣'
                  : 'Preview participant 3',
              'bookingStatus': 'CONFIRMED',
              'reviewStatus': 'VERIFIED',
              'revision': 1,
            },
          ],
          'nextCursor': null,
        });
      }
      if (r.url.path.endsWith('participants/synthetic-returned')) {
        return json({
          'items': [
            {
              'id': 'synthetic-revision',
              'revision': 2,
              'outcome': 'ATTENDED',
              'submittedAt': '2026-12-01T10:00:00Z',
              'reviewDecision': {
                'id': 'synthetic-return',
                'reason': ar ? 'راجع إسناد الجلسة المقدمة قبل تأكيد الحضور.' : 'Review the served session attribution before reaffirming attendance.',
              },
              'verification': null,
            },
          ],
          'nextCursor': null,
        });
      }
      if (r.url.path.endsWith('scheduling/my-sessions')) {
        return json({
          'items': [
            {
              'id': 'synthetic-session',
              'sessionTypeName': ar ? 'تدريب القوة' : 'Strength training',
              'startsAt': '2026-12-01T09:00:00Z',
              'status': 'SCHEDULED',
            },
            {
              'id': 'synthetic-session-2',
              'sessionTypeName': ar ? 'تمارين الحركة' : 'Mobility session',
              'startsAt': '2026-12-02T13:00:00Z',
              'status': 'SCHEDULED',
            },
          ],
          'nextCursor': null,
        });
      }
      return json({'items': [], 'nextCursor': null});
    }),
  );
  if (scene == 'client' || scene == 'coach') {
    await api.login('synthetic', 'synthetic');
  }
  final copy = Copy(ar);
  final child = scene == 'components'
      ? MaterialApp(
          theme: studioTheme(),
          locale: Locale(ar ? 'ar' : 'en'),
          supportedLocales: const [Locale('en'), Locale('ar')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: Scaffold(
            appBar: AppBar(
              title: Text(copy.t('Foundation states', 'حالات الواجهة')),
            ),
            body: SingleChildScrollView(
              padding: StudioTokens.pagePadding,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: StudioLogo(),
                  ),
                  const SizedBox(height: StudioTokens.xl),
                  StudioSection(
                    copy.t('Clear at every step', 'وضوح في كل خطوة'),
                  ),
                  StudioSummary(
                    title: copy.t('Strength sessions', 'باقة القوة'),
                    copy: copy,
                    status: 'ACTIVE',
                    children: [
                      StudioDate('2026-12-01', copy: copy),
                      StudioAmount('180.00', copy: copy),
                    ],
                  ),
                  StudioNotice(
                    message: copy.t(
                      'Your request is awaiting studio review.',
                      'طلبك بانتظار مراجعة الاستوديو.',
                    ),
                    tone: StudioTone.warning,
                  ),
                  StudioNotice(
                    message: copy.t(
                      'Could not load records. Please try again.',
                      'تعذر تحميل السجلات. حاول مجدداً.',
                    ),
                    tone: StudioTone.error,
                    action: StudioButton(
                      label: copy.t('Try again', 'حاول مجدداً'),
                      secondary: true,
                      onPressed: () {},
                    ),
                  ),
                  StudioLoading(
                    label: copy.t('Loading records…', 'جارٍ تحميل السجلات…'),
                    skeleton: true,
                  ),
                  StudioEmpty(
                    message: copy.t(
                      'No records to show.',
                      'لا توجد سجلات للعرض.',
                    ),
                  ),
                ],
              ),
            ),
          ),
        )
      : StudioApp(api: api, initialLocale: Locale(ar ? 'ar' : 'en'));
  runApp(
    Directionality(
      textDirection: ar ? TextDirection.rtl : TextDirection.ltr,
      child: Column(
        children: [
          const ColoredBox(
            color: StudioTokens.ink,
            child: SizedBox(
              width: double.infinity,
              child: Padding(
                padding: EdgeInsets.all(4),
                child: Text(
                  'SYNTHETIC PREVIEW · SAMPLE DATA',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 11,
                    fontFamily: 'sans-serif',
                  ),
                ),
              ),
            ),
          ),
          Expanded(child: child),
        ],
      ),
    ),
  );
}
