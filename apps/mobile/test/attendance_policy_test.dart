import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:strength_studio/api.dart';
import 'package:strength_studio/attendance_policy.dart';
import 'package:strength_studio/strings.dart';

import 'api_test.dart'
    show MemoryCredentials, apiFor, jsonResponse, pair, actor;
import 'coach_widget_test.dart' show CoachFixture;

void main() {
  testWidgets(
    'v1 Coach reuses protected roster and submits actual interval with empty optional notes',
    (tester) async {
      final f = CoachFixture()..approved = true;
      await f.open(tester);
      expect(find.text('Submit ATTENDED'), findsNothing);
      await tester.tap(find.text('Record attendance'));
      await tester.pumpAndSettle();
      expect(find.text('Notes (optional)'), findsOneWidget);
      expect(find.textContaining('Actual start'), findsOneWidget);
      await tester.tap(find.text('Submit for review'));
      await tester.pumpAndSettle();
      expect(f.writes.single['path'], '/api/v1/attendance-policy/submissions');
      final body = f.writes.single['body'] as Map;
      expect(body['outcome'], 'COMPLETED');
      expect(body['actualStart'], '2026-12-01T09:00:00.000Z');
      expect(body['actualEnd'], '2026-12-01T10:00:00.000Z');
      expect(body['bookingId'], 'own-booking');
      expect(body['expectedScheduleRevision'], 3);
      expect(body.containsKey('notes'), false);
      expect(body.containsKey('membershipId'), false);
      expect(find.text('Request withdrawal'), findsOneWidget);
    },
  );
  testWidgets(
    'all approved outcomes are visible and NO_SHOW needs explicit confirmation',
    (tester) async {
      final f = CoachFixture()..approved = true;
      await f.open(tester);
      await tester.tap(find.text('Record attendance'));
      await tester.pumpAndSettle();
      await tester.tap(find.byType(DropdownButtonFormField<String>));
      await tester.pumpAndSettle();
      expect(find.text('Coach absent'), findsOneWidget);
      expect(find.text('Cancelled'), findsOneWidget);
      await tester.tap(find.text('Client no-show').last);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Submit for review'));
      await tester.pumpAndSettle();
      expect(f.writes, isEmpty);
      await tester.tap(find.byType(CheckboxListTile));
      await tester.tap(find.text('Submit for review'));
      await tester.pumpAndSettle();
      expect(f.writes.single['body']['outcome'], 'NO_SHOW');
      expect(f.writes.single['body']['noShowConfirmed'], true);
      expect(f.writes.single['body'].containsKey('actualStart'), false);
    },
  );
  test('private evidence binary retries use identical bytes/type/key and reject oversize before transport', () async {
    final calls = <http.Request>[];
    int sends = 0;
    final api = apiFor(MemoryCredentials(), (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      if (r.url.path.endsWith('/evidence')) {
        calls.add(r);
        sends++;
        return sends == 1
            ? http.Response('', 503)
            : jsonResponse({'reference': 'evidence-id'}, 201);
      }
      return http.Response('', 204);
    });
    await api.login('client', 'password');
    final bytes = Uint8List.fromList([1, 2, 3, 4]);
    await expectLater(
      api.uploadEvidence(
        '11111111-1111-4111-8111-111111111111',
        bytes,
        'application/pdf',
      ),
      throwsA(isA<ApiFailure>()),
    );
    bytes[0] = 99;
    expect(api.pending, isNotNull);
    await api.retry();
    expect(api.pending, isNull);
    expect(calls.length, 2);
    expect(
      calls[0].headers['idempotency-key'],
      calls[1].headers['idempotency-key'],
    );
    expect(calls[0].bodyBytes, calls[1].bodyBytes);
    expect(calls[1].bodyBytes, [1, 2, 3, 4]);
    expect(calls[1].headers['content-type'], 'application/pdf');
    await expectLater(
      api.uploadEvidence(
        '11111111-1111-4111-8111-111111111111',
        Uint8List(5242881),
        'application/pdf',
      ),
      throwsA(isA<ApiFailure>()),
    );
    expect(calls.length, 2);
  });
  testWidgets(
    'Client full history shows four outcomes independently of notification opt-out and conceals on account change',
    (tester) async {
      final api = apiFor(MemoryCredentials(), (r) {
        if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
        if (r.url.path.endsWith('/me')) return jsonResponse(actor);
        if (r.url.path.endsWith('/history')) {
          return jsonResponse({
            'items': [
              {
                'bookingId': 'own',
                'scheduledStart': '2026-12-01T09:00:00Z',
                'balance': 1,
                'revisions': [
                  for (final outcome in [
                    'COMPLETED',
                    'NO_SHOW',
                    'CANCELLED',
                    'COACH_ABSENT',
                  ])
                    {
                      'revision': 1,
                      'outcome': outcome,
                      'status': 'VERIFIED',
                      'actualStart': null,
                      'actualEnd': null,
                      'durationMinutes': null,
                    },
                ],
              },
            ],
            'nextCursor': null,
          });
        }
        if (r.url.path.endsWith('/preferences')) {
          return jsonResponse({
            'locale': 'en',
            'emailEnabled': false,
            'inAppEnabled': false,
            'pushEnabled': false,
            'smsEnabled': false,
          });
        }
        return jsonResponse({'items': [], 'nextCursor': null});
      });
      await api.login('client', 'password');
      await tester.pumpWidget(
        MaterialApp(
          home: AttendancePolicyScreen(api: api, copy: const Copy(false)),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('Completed'), findsOneWidget);
      expect(find.textContaining('Client no-show'), findsOneWidget);
      expect(find.textContaining('Coach absent'), findsOneWidget);
      expect(find.textContaining('Cancelled'), findsOneWidget);
      api.actor = {...actor, 'id': 'another-client'};
      api.notifyListeners();
      await tester.pumpAndSettle();
      expect(find.text('Sign in again.'), findsOneWidget);
      expect(find.textContaining('Completed'), findsNothing);
    },
  );
}
