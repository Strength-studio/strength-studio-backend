import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:strength_studio/api.dart';
import 'package:strength_studio/main.dart';
import 'package:strength_studio/client_views.dart';

import 'api_test.dart' show MemoryCredentials, actor, pair, jsonResponse;

class ClientFixture {
  final paths = <Uri>[], writes = <Map<String, dynamic>>[];
  bool malformed = false,
      ambiguous = false,
      read = false,
      failProfile = false,
      failMore = false;
  static final membership = {
    'id': 'membership',
    'packageName': 'Exact session package',
    'kind': 'SESSION',
    'status': 'SUSPENDED',
    'validFrom': '2026-11-01',
    'validThrough': '2026-12-30',
    'allowance': 12,
    'usedSessions': 4,
    'balance': 8,
    'usableSessions': 0,
  };
  static final time = {
    'id': 'time',
    'packageName': 'Time access',
    'kind': 'TIME',
    'status': 'ACTIVE',
    'validFrom': '2026-11-01',
    'validThrough': '2026-12-30',
    'balance': 999,
    'allowance': 999,
    'usedSessions': 999,
  };
  Map<String, dynamic> purchase() => {
    'id': 'purchase',
    'packageName': 'Agreed package',
    'requiresReview': malformed,
    'originalAmount': malformed ? null : '200.00',
    'obligationAmount': malformed ? null : '200.00',
    'outstandingAmount': malformed ? null : '180.00',
    'settledAmount': malformed ? null : '20.00',
    'overdueAmount': malformed ? null : '60.00',
    'installments': malformed
        ? []
        : [
            {
              'id': 'installment',
              'sequence': 1,
              'originalDueOn': '2026-12-01',
              'effectiveDueOn': '2026-12-02',
              'scheduledAmount': '100.00',
              'outstandingAmount': '80.00',
              'paidAmount': '20.00',
              'status': 'OVERDUE',
              'dueHistory': [
                {'dueOn': '2026-12-02'},
              ],
            },
          ],
    'privateAdminNote': 'DO NOT SHOW PRIVATE NOTE',
  };
  late final api = StudioApi(
    base: Uri.parse('https://studio.example.invalid/api/v1/'),
    credentials: MemoryCredentials(),
    client: MockClient((r) async {
      paths.add(r.url);
      final p = r.url.path;
      if (p.endsWith('auth/login')) return jsonResponse(pair());
      if (p.endsWith('/me')) return jsonResponse(actor);
      if (p.endsWith('auth/logout')) return http.Response('', 204);
      if (r.method != 'GET') {
        writes.add({
          'path': p,
          'body': jsonDecode(r.body),
          'key': r.headers['Idempotency-Key'],
        });
        if (ambiguous) {
          ambiguous = false;
          return http.Response('{}', 503);
        }
        if (p.endsWith('/read')) read = true;
        return p.endsWith('auth/request-password-reset')
            ? http.Response('{}', 202)
            : jsonResponse({'status': 'PENDING'}, 201);
      }
      if (failProfile && p.endsWith('me/client-profile')) {
        return http.Response('{}', 503);
      }
      if (p.endsWith('me/client-profile')) {
        return jsonResponse({
          'id': actor['id'],
          'displayName': 'Sara Example',
          'email': actor['email'],
        });
      }
      if (p.endsWith('notifications/preferences')) {
        return jsonResponse({'locale': 'en', 'emailEnabled': true});
      }
      if (p.endsWith('notifications')) {
        return jsonResponse({
          'items': r.url.queryParameters['unread'] == 'true' && read
              ? []
              : [
                  {
                    'id': 'note',
                    'category': 'BOOKING',
                    'resourceId': 'never-follow-this-resource',
                    'title': 'Booking decision',
                    'text': 'Review your own bookings.',
                    'readAt': read ? '2026-11-30T09:00:00Z' : null,
                    'createdAt': '2026-11-29T09:00:00Z',
                  },
                ],
          'nextCursor': null,
          'unreadCount': read ? 2 : 3,
        });
      }
      if (p.endsWith('entitlements/memberships')) {
        return jsonResponse({
          'items': [membership, time],
          'nextCursor': null,
        });
      }
      if (p.endsWith('entitlements/memberships/membership')) {
        return jsonResponse({
          ...membership,
          'entries': [
            {
              'id': r.url.queryParameters['after'] == null
                  ? 'ledger1'
                  : 'ledger2',
              'kind': r.url.queryParameters['after'] == null
                  ? 'CONSUMPTION'
                  : 'ADJUSTMENT',
              'units': r.url.queryParameters['after'] == null ? -1 : 3,
              'createdAt': '2026-11-29T09:00:00Z',
            },
          ],
          'nextCursor': r.url.queryParameters['after'] == null
              ? 'ledger2'
              : null,
        });
      }
      if (p.endsWith('client-workflows/bookings')) {
        return jsonResponse({
          'items': [
            {
              'id': 'booking',
              'membershipId': 'membership',
              'scheduledSessionId': 'current',
              'sessionTypeName': 'Confirmed session',
              'startsAt': '2026-12-01T09:00:00Z',
              'coachName': 'Own Coach',
              'status': 'CONFIRMED',
              'attendanceStatus': 'NOT_VERIFIED',
              'sessionCancelled': false,
            },
          ],
          'nextCursor': null,
        });
      }
      if (p.endsWith('client-workflows/changes')) {
        return jsonResponse({
          'items': [
            {
              'kind': 'RESCHEDULE',
              'status': 'PENDING',
              'sourceStartsAt': '2026-12-01T09:00:00Z',
              'targetStartsAt': '2026-12-02T09:00:00Z',
              'reason': 'My own reason',
            },
          ],
          'nextCursor': null,
        });
      }
      if (p.endsWith('client-workflows/sessions')) {
        final offsetInstant = RegExp(
          r'^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$',
        );
        final from = r.url.queryParameters['from'] ?? '';
        final until = r.url.queryParameters['until'] ?? '';
        if (!offsetInstant.hasMatch(from) || !offsetInstant.hasMatch(until)) {
          return jsonResponse({'code': 'INVALID_INPUT'}, 400);
        }
        return jsonResponse({
          'items': [
            {
              'id': r.url.queryParameters['after'] == null
                  ? 'current'
                  : 'target2',
              'sessionTypeName': r.url.queryParameters['after'] == null
                  ? 'Current session'
                  : 'Second-page target',
              'startsAt': '2026-12-02T09:00:00Z',
              'coachName': 'Own Coach',
              'availableSeats': 1,
            },
          ],
          'nextCursor': r.url.queryParameters['after'] == null
              ? 'targets-next'
              : null,
        });
      }
      if (p.endsWith('finance/purchases')) {
        return jsonResponse({
          'items': [purchase()],
          'nextCursor': null,
        });
      }
      if (p.endsWith('finance/purchases/purchase')) {
        if (failMore && r.url.queryParameters['after'] != null) {
          failMore = false;
          return http.Response('{}', 503);
        }
        return jsonResponse({
          ...purchase(),
          'allocations': [
            {
              'id': r.url.queryParameters['after'] == null
                  ? 'allocation1'
                  : 'allocation2',
              'amount': r.url.queryParameters['after'] == null
                  ? '20.00'
                  : '5.00',
              'createdAt': '2026-11-29T09:00:00Z',
            },
          ],
          'nextCursor': r.url.queryParameters['after'] == null
              ? 'allocation2'
              : null,
        });
      }
      if (p.endsWith('finance/payments')) {
        return jsonResponse({
          'items': [
            {
              'id': 'receipt',
              'status': 'AUTHORIZED',
              'authorized': true,
              'amount': '100.00',
              'availableAmount': '50.00',
              'privateAdminNote': 'DO NOT SHOW PRIVATE NOTE',
            },
          ],
          'nextCursor': null,
        });
      }
      if (p.endsWith('finance/credit-lots')) {
        return jsonResponse({
          'items': [
            {
              'kind': 'MANUAL',
              'balanceAmount': '10.00',
              'availableAmount': '8.00',
              'heldAmount': '2.00',
            },
          ],
          'nextCursor': null,
        });
      }
      if (p.endsWith('finance/refunds')) {
        return jsonResponse({
          'items': [
            {
              'id': 'refund',
              'status': 'REQUESTED',
              'requestedAmount': '25.00',
              'approvedAmount': null,
              'actualAmount': '0.00',
            },
          ],
          'nextCursor': null,
        });
      }
      if (p.endsWith('finance/refunds/refund')) {
        return jsonResponse({
          'status': 'REQUESTED',
          'requestedAmount': '25.00',
          'actualAmount': '0.00',
          'entries': [],
        });
      }
      return jsonResponse({'items': [], 'nextCursor': null});
    }),
  );
  Future<void> open(WidgetTester tester, {bool arabic = false}) async {
    await api.login('client', 'password');
    await tester.pumpWidget(
      StudioApp(api: api, initialLocale: Locale(arabic ? 'ar' : 'en')),
    );
    await tester.pumpAndSettle();
  }
}

Future<void> large(WidgetTester tester) async {
  tester.view.physicalSize = const Size(900, 1500);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await Scrollable.ensureVisible(tester.element(finder), alignment: 0.5);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Future<void> finance(WidgetTester tester, String name) async {
  await tap(tester, find.text('Finances'));
  if (name != 'Purchases and installments') {
    await tap(tester, find.byType(DropdownButtonFormField<String>));
    await tap(tester, find.text(name).last);
  }
}

void main() {
  testWidgets(
    'Home uses server unread count and Membership values without deriving balances',
    (tester) async {
      await large(tester);
      final f = ClientFixture();
      await f.open(tester);
      expect(find.text('Unread messages: 3'), findsOneWidget);
      expect(find.text('8'), findsOneWidget);
      expect(find.text('0'), findsOneWidget);
      expect(find.text('999'), findsNothing);
      expect(find.text('Time-based access · no session units'), findsOneWidget);
      expect(find.textContaining('Ordered by request date.'), findsOneWidget);
      expect(find.textContaining('Next booking'), findsNothing);
    },
  );
  testWidgets(
    'Membership detail paginates ledger while preserving server balance and identity privacy',
    (tester) async {
      await large(tester);
      final f = ClientFixture();
      await f.open(tester);
      await tap(tester, find.text('Memberships'));
      await tap(tester, find.text('Membership and ledger history').first);
      expect(find.text('Verified session use'), findsOneWidget);
      await tap(tester, find.text('Load more'));
      expect(find.text('Verified session use'), findsOneWidget);
      expect(find.text('Session adjustment'), findsOneWidget);
      expect(find.text('8'), findsOneWidget);
      expect(
        f.paths.any((p) => p.queryParameters['after'] == 'ledger2'),
        isTrue,
      );
      await f.api.logout();
      await tester.pumpAndSettle();
      expect(find.text('Exact session package'), findsNothing);
      expect(find.text('Session adjustment'), findsNothing);
      expect(find.text('Sign in'), findsOneWidget);
    },
  );
  testWidgets(
    'purchase cursor follows allocations without repeating installment rows or leaking notes',
    (tester) async {
      await large(tester);
      final f = ClientFixture();
      await f.open(tester);
      await finance(tester, 'Purchases and installments');
      await tap(tester, find.text('Installment details'));
      expect(find.text('Installment 1'), findsOneWidget);
      expect(find.text('2026-12-02'), findsNWidgets(2));
      await tap(tester, find.text('Load more'));
      expect(find.text('Installment 1'), findsOneWidget);
      expect(find.text('5.00 SAR'), findsOneWidget);
      expect(find.text('DO NOT SHOW PRIVATE NOTE'), findsNothing);
      expect(
        f.paths.any((p) => p.queryParameters['after'] == 'allocation2'),
        isTrue,
      );
    },
  );
  testWidgets(
    'unknown purchase prices remain unavailable rather than becoming zero',
    (tester) async {
      await large(tester);
      final f = ClientFixture()..malformed = true;
      await f.open(tester);
      await finance(tester, 'Purchases and installments');
      expect(find.textContaining('Amounts are unavailable.'), findsOneWidget);
      expect(find.text('0.00 SAR'), findsNothing);
      await tap(tester, find.text('Installment details'));
      expect(find.text('0.00 SAR'), findsNothing);
      expect(find.text('No installment schedule is recorded.'), findsOneWidget);
    },
  );
  testWidgets(
    'cancellation validates reason and never requires an availability read',
    (tester) async {
      await large(tester);
      final f = ClientFixture();
      await f.open(tester);
      await tap(tester, find.text('Request cancellation or rescheduling'));
      await tap(tester, find.text('Review request'));
      expect(find.text('Enter a reason.'), findsOneWidget);
      expect(f.writes, isEmpty);
      await tester.enterText(
        find.byType(TextFormField),
        '  Please cancel my request  ',
      );
      await tap(tester, find.text('Review request'));
      await tap(tester, find.text('Confirm'));
      expect(f.writes.single['body'], {
        'kind': 'CANCEL',
        'reason': 'Please cancel my request',
      });
      expect(
        f.paths.any((p) => p.path.endsWith('client-workflows/sessions')),
        isFalse,
      );
      expect(find.text('Confirmed'), findsOneWidget);
    },
  );
  testWidgets(
    'rescheduling can select a later page and preserves the exact original command shape',
    (tester) async {
      await large(tester);
      final f = ClientFixture();
      await f.open(tester);
      await tap(tester, find.text('Request cancellation or rescheduling'));
      await tap(tester, find.byType(DropdownButtonFormField<String>));
      await tap(tester, find.text('Reschedule request').last);
      await tap(tester, find.text('Review request'));
      expect(find.text('Choose a new session.'), findsOneWidget);
      await tap(tester, find.text('Load more'));
      expect(find.text('Second-page target'), findsOneWidget);
      await tap(tester, find.text('Choose this session'));
      await tester.enterText(find.byType(TextFormField), 'Different day');
      await tap(tester, find.text('Review request'));
      await tap(tester, find.text('Confirm'));
      expect(
        f.writes.single['path'],
        '/api/v1/client-workflows/bookings/booking/changes',
      );
      expect(f.writes.single['body'], {
        'kind': 'RESCHEDULE',
        'targetSessionId': 'target2',
        'reason': 'Different day',
      });
      expect(
        f.paths.any((p) => p.queryParameters['after'] == 'targets-next'),
        isTrue,
      );
    },
  );
  testWidgets(
    'refund validates canonical SAR and retries an ambiguous result with identical key and body',
    (tester) async {
      await large(tester);
      final f = ClientFixture();
      await f.open(tester);
      await finance(tester, 'Payments');
      await tap(tester, find.text('Request a refund'));
      await tester.enterText(find.byType(TextFormField).first, '-1.25');
      await tester.enterText(
        find.byType(TextFormField).last,
        'Own refund reason',
      );
      await tap(tester, find.text('Review request'));
      expect(find.textContaining('Enter a positive amount'), findsOneWidget);
      expect(f.writes, isEmpty);
      await tester.enterText(find.byType(TextFormField).first, '٢٥٫٠٠');
      await tap(tester, find.text('Review request'));
      f.ambiguous = true;
      await tap(tester, find.text('Confirm'));
      expect(
        find.text('Request recorded. Refresh to check its current status.'),
        findsNothing,
      );
      expect(f.api.pending, isNotNull);
      await tap(tester, find.text('Retry the saved request'));
      expect(f.writes.length, 2);
      expect(f.writes.first, f.writes.last);
      expect(f.writes.last['body'], {
        'paymentId': 'receipt',
        'bucket': 'UNAPPLIED',
        'amount': '25.00',
        'reason': 'Own refund reason',
      });
      expect(f.api.pending, isNull);
      expect(
        find.text('Request recorded. Refresh to check its current status.'),
        findsOneWidget,
      );
    },
  );
  testWidgets(
    'credit remains source scoped and refund requested status does not imply actual payout',
    (tester) async {
      await large(tester);
      final f = ClientFixture();
      await f.open(tester);
      await finance(tester, 'Credit');
      expect(find.text('10.00 SAR'), findsOneWidget);
      expect(find.text('8.00 SAR'), findsOneWidget);
      expect(find.text('2.00 SAR'), findsOneWidget);
      expect(find.text('Request a refund'), findsNothing);
      await tap(tester, find.byType(DropdownButtonFormField<String>));
      await tap(tester, find.text('Refunds').last);
      expect(find.text('Requested'), findsNWidgets(3));
      expect(find.text('25.00 SAR'), findsOneWidget);
      expect(find.text('0.00 SAR'), findsOneWidget);
      await tap(tester, find.text('Refund details'));
      expect(find.text('No history entries yet.'), findsOneWidget);
    },
  );
  testWidgets(
    'inbox trusts unread count, supports filter/read and navigates only to own category lists',
    (tester) async {
      await large(tester);
      final f = ClientFixture();
      await f.open(tester);
      await tap(tester, find.text('Inbox'));
      expect(find.text('Unread messages: 3'), findsOneWidget);
      await tap(tester, find.widgetWithText(ChoiceChip, 'Unread'));
      expect(f.paths.any((p) => p.queryParameters['unread'] == 'true'), isTrue);
      await tap(tester, find.text('Mark read'));
      expect(f.writes.single['body'], {'read': true});
      expect(find.text('Unread messages: 2'), findsOneWidget);
      await tap(tester, find.text('All messages'));
      await tap(tester, find.text('Open related records'));
      expect(
        tester
            .widget<ChoiceChip>(find.widgetWithText(ChoiceChip, 'My bookings'))
            .selected,
        isTrue,
      );
      expect(
        f.paths.any((p) => p.toString().contains('never-follow-this-resource')),
        isFalse,
      );
    },
  );
  testWidgets(
    'profile is read-only, changes language and recovers only the current account',
    (tester) async {
      await large(tester);
      final f = ClientFixture();
      await f.open(tester);
      await tap(tester, find.text('Profile and settings'));
      expect(find.text('Sara Example'), findsOneWidget);
      expect(find.byType(TextField), findsNothing);
      await tap(tester, find.text('العربية'));
      expect(find.text('الملف الشخصي والإعدادات'), findsOneWidget);
      await tap(tester, find.text('طلب استرداد كلمة المرور'));
      await tap(tester, find.text('تأكيد'));
      expect(f.writes.single['body'], {'email': actor['email']});
      expect(find.textContaining('تم تسجيل طلب الاسترداد.'), findsOneWidget);
      await tap(tester, find.text('تسجيل الخروج'));
      expect(find.text('Sara Example'), findsNothing);
      expect(find.text('تسجيل الدخول'), findsOneWidget);
    },
  );
  testWidgets(
    'Client tabs fit narrow Arabic layouts at large text without overflow',
    (tester) async {
      tester.view.physicalSize = const Size(320, 800);
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final f = ClientFixture();
      await f.open(tester, arabic: true);
      expect(tester.takeException(), isNull);
      for (final label in [
        'العضويات',
        'الحجوزات',
        'الإشعارات',
        'الحساب المالي',
      ]) {
        final index =
            [
              'العضويات',
              'الحجوزات',
              'الإشعارات',
              'الحساب المالي',
            ].indexOf(label) +
            1;
        await tester.tap(find.byType(NavigationDestination).at(index));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      }
    },
  );
  testWidgets(
    'failed allocation page retries its original cursor and retains loaded history',
    (tester) async {
      await large(tester);
      final f = ClientFixture()..failMore = true;
      await f.open(tester);
      await finance(tester, 'Purchases and installments');
      await tap(tester, find.text('Installment details'));
      await tap(tester, find.text('Load more'));
      expect(find.text('Payment allocation'), findsOneWidget);
      await tap(tester, find.text('Try again'));
      expect(find.text('Payment allocation'), findsNWidgets(2));
      expect(find.text('Installment 1'), findsOneWidget);
      expect(
        f.paths
            .where((p) => p.queryParameters['after'] == 'allocation2')
            .length,
        2,
      );
    },
  );
  testWidgets(
    'profile read failure exposes safe retry without inventing account details',
    (tester) async {
      await large(tester);
      final f = ClientFixture()..failProfile = true;
      await f.open(tester);
      await tap(tester, find.text('Profile and settings'));
      expect(find.text('Sara Example'), findsNothing);
      expect(find.text('Try again'), findsOneWidget);
      f.failProfile = false;
      await tap(tester, find.text('Try again'));
      expect(find.text('Sara Example'), findsOneWidget);
      expect(f.writes, isEmpty);
    },
  );
  test(
    'Arabic money normalization preserves exact decimal input without rounding',
    () {
      expect(canonicalAmount(' ١٢٣٤٥٦٧٨٩٠٫٠٥ '), '1234567890.05');
      expect(canonicalAmount('۲۵٫۰۰'), '25.00');
      expect(positiveAmount('25.00'), isTrue);
      for (final invalid in [
        '0.00',
        '-1.00',
        '25.5',
        '1,000.00',
        '01.00',
        'Infinity',
      ]) {
        expect(positiveAmount(invalid), isFalse);
      }
    },
  );
}
