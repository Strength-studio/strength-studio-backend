import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/testing.dart';
import 'package:http/http.dart' as http;
import 'package:strength_studio/api.dart';
import 'package:strength_studio/main.dart';

import 'api_test.dart' show MemoryCredentials, jsonResponse, pair, actor;

class CoachFixture {
  final paths = <String>[], writes = <Map<String, dynamic>>[];
  bool returned = false, submitted = false, approved = false;
  late final StudioApi api = StudioApi(
    base: Uri.parse('https://studio.example.invalid/api/v1/'),
    credentials: MemoryCredentials(),
    client: MockClient((r) async {
      paths.add(r.url.path);
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) {
        return jsonResponse({...actor, 'role': 'COACH'});
      }
      if (r.url.path.endsWith('auth/logout')) return http.Response('', 204);
      if (r.url.path.endsWith('scheduling/my-sessions')) {
        return jsonResponse({
          'items': [
            {
              'id': 'assigned-session',
              'sessionTypeName': 'Assigned strength session',
              'startsAt': '2026-12-01T09:00:00Z',
              'status': 'SCHEDULED',
            },
          ],
          'nextCursor': null,
        });
      }
      if (r.method == 'POST') {
        writes.add({'path': r.url.path, 'body': jsonDecode(r.body)});
        submitted = true;
        return http.Response('', 204);
      }
      if (r.url.path.endsWith('/participants/own-booking')) {
        return jsonResponse({
          'bookingId': 'own-booking',
          'items': [
            {
              'id': 'revision2',
              'revision': 2,
              'outcome': 'ATTENDED',
              'submittedAt': '2026-12-01T10:00:00Z',
              'reviewDecision': {
                'id': 'exact-return',
                'reason': 'Review the exact served session attribution.',
              },
              'verification': null,
            },
            {
              'id': 'revision1',
              'revision': 1,
              'outcome': 'ATTENDED',
              'submittedAt': '2026-12-01T09:00:00Z',
              'reviewDecision': {
                'id': 'older-return',
                'reason': 'An older return reason.',
              },
              'verification': null,
            },
          ],
          'nextCursor': null,
        });
      }
      if (r.url.path.endsWith('attendance/sessions/assigned-session')) {
        return jsonResponse({
          'session': {
            'id': 'assigned-session',
            'sessionTypeName': 'Assigned strength session',
            'startsAt': '2026-12-01T09:00:00Z',
            'endsAt': '2026-12-01T10:00:00Z',
            'revision': 3,
            'cancelledAt': null,
            'served': null,
          },
          'serverTime': '2026-12-01T12:00:00Z',
          if (approved) 'attendancePolicy': 'ABP-v1',
          'submissionEnabled': true,
          'verificationEnabled': false,
          'items': [
            {
              'bookingId': 'own-booking',
              'clientDisplayName': 'Assigned participant',
              'bookingStatus': 'CONFIRMED',
              'revision': submitted
                  ? 3
                  : returned
                  ? 2
                  : 0,
              'reviewStatus': submitted
                  ? 'PENDING_REVIEW'
                  : returned
                  ? 'RETURNED'
                  : 'UNSUBMITTED',
            },
          ],
          'nextCursor': null,
        });
      }
      return jsonResponse({'items': [], 'nextCursor': null});
    }),
  );
  Future<void> open(WidgetTester tester) async {
    await api.login('e', 'p');
    await tester.pumpWidget(StudioApp(api: api));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Assigned strength session'));
    await tester.pumpAndSettle();
  }
}

void main() {
  testWidgets(
    'Coach sees own schedule/roster without finance and submits exact ATTENDED revision',
    (tester) async {
      final f = CoachFixture();
      await f.open(tester);
      expect(find.text('Assigned participant'), findsOneWidget);
      expect(find.text('Finances'), findsNothing);
      expect(find.text('Memberships'), findsNothing);
      await tester.tap(find.text('Submit ATTENDED'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Confirm'));
      await tester.pumpAndSettle();
      expect(f.writes.single, {
        'path': '/api/v1/attendance/sessions/assigned-session/submit',
        'body': {
          'expectedScheduleRevision': 3,
          'entries': [
            {
              'bookingId': 'own-booking',
              'expectedRevision': 0,
              'outcome': 'ATTENDED',
            },
          ],
        },
      });
      expect(find.textContaining('Pending review'), findsOneWidget);
      expect(
        f.paths.any(
          (p) =>
              p.contains('/finance/') ||
              p.contains('/memberships') ||
              p.contains('/verify'),
        ),
        false,
      );
    },
  );
  testWidgets(
    'Coach must acknowledge the exact latest return before reaffirming ATTENDED',
    (tester) async {
      final f = CoachFixture()..returned = true;
      await f.open(tester);
      await tester.tap(find.text('Review attendance history'));
      await tester.pumpAndSettle();
      expect(
        find.text('Review the exact served session attribution.'),
        findsOneWidget,
      );
      expect(
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, 'Reaffirm ATTENDED'),
            )
            .onPressed,
        isNull,
      );
      await tester.tap(find.byType(CheckboxListTile));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Reaffirm ATTENDED'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Confirm'));
      await tester.pumpAndSettle();
      expect(f.writes.single['body'], {
        'expectedScheduleRevision': 3,
        'expectedRevision': 2,
        'reviewedReturnId': 'exact-return',
        'outcome': 'ATTENDED',
      });
    },
  );
  testWidgets('logout removes a pushed roster route and all participant data', (
    tester,
  ) async {
    final f = CoachFixture();
    await f.open(tester);
    expect(find.text('Assigned participant'), findsOneWidget);
    await f.api.logout();
    await tester.pumpAndSettle();
    expect(find.text('Sign in'), findsOneWidget);
    expect(find.text('Assigned participant'), findsNothing);
    expect(find.text('Assigned session roster'), findsNothing);
  });
}
