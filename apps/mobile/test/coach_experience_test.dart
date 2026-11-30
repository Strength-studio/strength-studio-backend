import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:strength_studio/api.dart';
import 'package:strength_studio/main.dart';

import 'api_test.dart' show MemoryCredentials, jsonResponse;
import 'coach_widget_test.dart' show CoachFixture;
import 'client_experience_test.dart' show tap, large;

class CoachScenario {
  final base = CoachFixture(), paths = <Uri>[];
  bool future = false,
      closed = false,
      cancelled = false,
      denied = false,
      historyPages = false,
      failHistory = false,
      rosterPages = false,
      failRoster = false,
      verified = false;
  Completer<http.Response>? delayedHistory;
  late final api = StudioApi(
    base: Uri.parse('https://studio.example.invalid/api/v1/'),
    credentials: MemoryCredentials(),
    client: MockClient((r) async {
      paths.add(r.url);
      final p = r.url.path;
      if (r.method == 'GET' &&
          p.endsWith('attendance/sessions/assigned-session') &&
          denied) {
        return jsonResponse({'code': 'FORBIDDEN'}, 403);
      }
      if (r.method == 'GET' &&
          p.endsWith('/participants/own-booking') &&
          r.url.queryParameters['after'] != null) {
        if (delayedHistory != null) return delayedHistory!.future;
        if (failHistory) {
          failHistory = false;
          return http.Response('{}', 503);
        }
        return jsonResponse({
          'items': [
            {
              'id': 'older',
              'revision': 0,
              'outcome': 'ATTENDED',
              'submittedAt': '2026-11-30T09:00:00Z',
              'reviewDecision': null,
              'verification': null,
            },
          ],
          'nextCursor': null,
        });
      }
      if (r.method == 'GET' &&
          p.endsWith('attendance/sessions/assigned-session') &&
          r.url.queryParameters['after'] != null &&
          failRoster) {
        failRoster = false;
        return http.Response('{}', 503);
      }
      final clone = http.Request(r.method, r.url)
        ..headers.addAll(r.headers)
        ..bodyBytes = r.bodyBytes;
      final response = await http.Response.fromStream(
        await base.api.client.send(clone),
      );
      if (r.method == 'GET' &&
          p.endsWith('attendance/sessions/assigned-session')) {
        final data = Map<String, dynamic>.from(jsonDecode(response.body));
        if (future) data['serverTime'] = '2026-12-01T08:00:00Z';
        if (closed) data['submissionEnabled'] = false;
        if (cancelled) data['session']['cancelledAt'] = '2026-11-30T08:00:00Z';
        if (verified) {
          data['items'][0]['revision'] = 3;
          data['items'][0]['reviewStatus'] = 'VERIFIED';
        }
        if (rosterPages) {
          if (r.url.queryParameters['after'] == null) {
            data['nextCursor'] = 'second-page';
          } else {
            data['items'] = [
              {
                'bookingId': 'second',
                'clientDisplayName': 'Second assigned participant',
                'bookingStatus': 'CONFIRMED',
                'revision': 0,
                'reviewStatus': 'UNSUBMITTED',
              },
            ];
            data['nextCursor'] = null;
          }
        }
        return jsonResponse(data);
      }
      if (r.method == 'GET' &&
          p.endsWith('/participants/own-booking') &&
          verified) {
        final data = Map<String, dynamic>.from(jsonDecode(response.body));
        data['items'][0]['verification'] = {
          'verifiedAt': '2026-12-01T12:00:00Z',
        };
        data['items'][0]['reviewDecision'] = null;
        return jsonResponse(data);
      }
      if (r.method == 'GET' &&
          p.endsWith('/participants/own-booking') &&
          historyPages) {
        final data = Map<String, dynamic>.from(jsonDecode(response.body));
        data['nextCursor'] = 'older-page';
        return jsonResponse(data);
      }
      return response;
    }),
  );
  Future<void> home(WidgetTester tester, {bool arabic = false}) async {
    await api.login('coach', 'password');
    await tester.pumpWidget(
      StudioApp(api: api, initialLocale: Locale(arabic ? 'ar' : 'en')),
    );
    await tester.pumpAndSettle();
  }

  Future<void> open(WidgetTester tester) async {
    await home(tester);
    await tap(tester, find.text('Assigned strength session'));
  }
}

void main() {
  testWidgets(
    'Coach schedule windows use Riyadh days and only own scoped server paths',
    (tester) async {
      await large(tester);
      final f = CoachScenario();
      await f.home(tester);
      await tap(tester, find.widgetWithText(ChoiceChip, 'Today'));
      final today = f.paths.lastWhere(
        (p) => p.path.endsWith('scheduling/my-sessions'),
      );
      final from = DateTime.parse(today.queryParameters['from']!),
          until = DateTime.parse(today.queryParameters['until']!);
      expect(from.hour, 21);
      expect(until.difference(from), const Duration(days: 1));
      expect(today.queryParameters.containsKey('coachId'), isFalse);
      await tap(tester, find.widgetWithText(ChoiceChip, 'History'));
      final history = f.paths.lastWhere(
        (p) => p.path.endsWith('scheduling/my-sessions'),
      );
      expect(
        DateTime.parse(history.queryParameters['until']!)
            .difference(DateTime.parse(history.queryParameters['from']!)),
        const Duration(days: 14),
      );
      expect(find.text('Finances'), findsNothing);
      expect(find.text('Memberships'), findsNothing);
      expect(
        f.paths.any(
          (p) => p.path.contains('/finance') || p.path.contains('/verify'),
        ),
        isFalse,
      );
    },
  );
  testWidgets(
    'future and closed capture remain non-submittable despite an assigned roster',
    (tester) async {
      await large(tester);
      final f = CoachScenario()..future = true;
      await f.open(tester);
      expect(find.text('Submit ATTENDED'), findsNothing);
      expect(
        find.textContaining('Refresh after the session starts'),
        findsOneWidget,
      );
      f.future = false;
      f.closed = true;
      await tap(tester, find.text('Refresh roster'));
      expect(find.text('Submit ATTENDED'), findsNothing);
      expect(
        find.text('Attendance submission is currently closed.'),
        findsOneWidget,
      );
      expect(f.base.writes, isEmpty);
    },
  );
  testWidgets(
    'cancelled sessions keep immutable history but cannot be reaffirmed',
    (tester) async {
      await large(tester);
      final f = CoachScenario()..cancelled = true;
      f.base.returned = true;
      await f.open(tester);
      expect(find.textContaining('This session is cancelled.'), findsOneWidget);
      await tap(tester, find.text('Review attendance history'));
      expect(
        find.text('Review the exact served session attribution.'),
        findsOneWidget,
      );
      expect(find.byType(CheckboxListTile), findsNothing);
      expect(find.text('Reaffirm ATTENDED'), findsNothing);
      expect(f.base.writes, isEmpty);
    },
  );
  testWidgets(
    'a lost assigned scope conceals previously loaded participant details',
    (tester) async {
      await large(tester);
      final f = CoachScenario();
      await f.open(tester);
      expect(find.text('Assigned participant'), findsOneWidget);
      f.denied = true;
      await tap(tester, find.text('Refresh roster'));
      expect(find.text('Assigned participant'), findsNothing);
      expect(find.text('Submit ATTENDED'), findsNothing);
      expect(find.text('Try again'), findsOneWidget);
    },
  );
  testWidgets(
    'roster pagination retry keeps loaded participants and blocks stale writes',
    (tester) async {
      await large(tester);
      final f = CoachScenario()
        ..rosterPages = true
        ..failRoster = true;
      await f.open(tester);
      await tap(tester, find.text('More participants'));
      expect(find.text('Assigned participant'), findsOneWidget);
      expect(
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, 'Submit ATTENDED'),
            )
            .onPressed,
        isNull,
      );
      await tap(tester, find.text('Try again'));
      expect(find.text('Second assigned participant'), findsOneWidget);
      expect(find.text('Loaded participants: 2'), findsOneWidget);
      expect(
        f.paths
            .where((p) => p.queryParameters['after'] == 'second-page')
            .length,
        2,
      );
    },
  );
  testWidgets(
    'history pagination failure is visible inside its dialog and preserves the latest exact return',
    (tester) async {
      await large(tester);
      final f = CoachScenario()
        ..historyPages = true
        ..failHistory = true;
      f.base.returned = true;
      await f.open(tester);
      await tap(tester, find.text('Review attendance history'));
      await tap(tester, find.text('More history'));
      expect(find.text('Try again'), findsOneWidget);
      expect(
        find.text('Review the exact served session attribution.'),
        findsOneWidget,
      );
      await tap(tester, find.text('Try again'));
      expect(find.text('Revision 0 · Attended'), findsOneWidget);
      expect(
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, 'Reaffirm ATTENDED'),
            )
            .onPressed,
        isNull,
      );
      await tap(tester, find.byType(CheckboxListTile));
      await tap(tester, find.text('Reaffirm ATTENDED'));
      await tap(tester, find.text('Confirm'));
      expect(f.base.writes.single['body'], {
        'expectedScheduleRevision': 3,
        'expectedRevision': 2,
        'reviewedReturnId': 'exact-return',
        'outcome': 'ATTENDED',
      });
    },
  );
  testWidgets(
    'closing history while a page is loading drops its late UI result',
    (tester) async {
      await large(tester);
      final f = CoachScenario()
        ..historyPages = true
        ..delayedHistory = Completer<http.Response>();
      f.base.returned = true;
      await f.open(tester);
      await tap(tester, find.text('Review attendance history'));
      await tester.ensureVisible(find.text('More history'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('More history'));
      await tester.pump();
      await tap(tester, find.text('Close'));
      f.delayedHistory!.complete(
        jsonResponse({
          'items': [
            {'revision': 99, 'outcome': 'ATTENDED'},
          ],
          'nextCursor': null,
        }),
      );
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsNothing);
      expect(find.textContaining('Revision 99'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    'verified attendance stays read-only and offers no verification authority',
    (tester) async {
      await large(tester);
      final f = CoachScenario()..verified = true;
      await f.open(tester);
      expect(find.text('Verified'), findsOneWidget);
      expect(find.text('Submit ATTENDED'), findsNothing);
      await tap(tester, find.text('Review attendance history'));
      expect(find.text('Reaffirm ATTENDED'), findsNothing);
      expect(find.byType(CheckboxListTile), findsNothing);
      expect(f.base.writes, isEmpty);
      expect(
        f.paths.any(
          (p) => p.path.contains('/verify') || p.path.contains('/finance'),
        ),
        isFalse,
      );
    },
  );
  testWidgets(
    'Coach narrow Arabic views retain role isolation and large text layout',
    (tester) async {
      tester.view.physicalSize = const Size(320, 800);
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final f = CoachScenario();
      await f.home(tester, arabic: true);
      expect(tester.takeException(), isNull);
      for (final index in [1, 2]) {
        await tester.tap(find.byType(NavigationDestination).at(index));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      }
      expect(find.text('الحساب المالي'), findsNothing);
      expect(find.text('العضويات'), findsNothing);
    },
  );
}
