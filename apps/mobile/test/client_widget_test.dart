import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/testing.dart';
import 'package:http/http.dart' as http;
import 'package:strength_studio/main.dart';
import 'package:strength_studio/api.dart';

import 'api_test.dart' show MemoryCredentials, jsonResponse, pair, actor;

void main() {
  testWidgets(
    'Client selects an exact Membership and submits a pending request through scoped API paths',
    (tester) async {
      final writes = <Map<String, dynamic>>[];
      final api = StudioApi(
        base: Uri.parse('https://studio.example.invalid/api/v1/'),
        credentials: MemoryCredentials(),
        client: MockClient((r) async {
          if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
          if (r.url.path.endsWith('/me')) return jsonResponse(actor);
          if (r.url.path.endsWith('sessions/session/memberships')) {
            return jsonResponse({
              'items': [
                {
                  'membershipId': 'exact-membership',
                  'packageLabel': 'Own session package',
                  'validFrom': '2026-11-01',
                  'validThrough': '2026-12-30',
                  'eligible': true,
                },
              ],
            });
          }
          if (r.url.path.endsWith('client-workflows/sessions')) {
            return jsonResponse({
              'items': [
                {
                  'id': 'session',
                  'sessionTypeName': 'Strength session',
                  'startsAt': '2026-12-01T09:00:00Z',
                  'coachName': 'Assigned Coach',
                  'availableSeats': 1,
                },
              ],
              'nextCursor': null,
            });
          }
          if (r.method == 'POST') {
            writes.add({
              'path': r.url.path,
              'body': jsonDecode(r.body),
              'key': r.headers['Idempotency-Key'],
            });
            return jsonResponse({
              'bookingId': 'booking',
              'status': 'PENDING',
            }, 201);
          }
          return jsonResponse({'items': [], 'nextCursor': null});
        }),
      );
      await tester.pumpWidget(StudioApp(api: api));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byType(TextField).at(0),
        'client@example.invalid',
      );
      await tester.enterText(find.byType(TextField).at(1), 'password');
      await tester.tap(find.text('Sign in'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Bookings'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Request with a Membership'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Request with a Membership'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Own session package'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Review request'));
      await tester.pumpAndSettle();
      expect(
        find.textContaining('No seat or session unit is reserved.'),
        findsOneWidget,
      );
      await tester.tap(find.text('Confirm'));
      await tester.pumpAndSettle();
      expect(writes.length, 1);
      expect(writes.single['body'], {
        'scheduledSessionId': 'session',
        'membershipId': 'exact-membership',
      });
      expect(writes.single['path'], '/api/v1/client-workflows/bookings');
      expect(writes.single['key'], isNotEmpty);
      expect(find.text('Admin verification'), findsNothing);
    },
  );
  testWidgets('inbox language preference preserves the existing email choice', (
    tester,
  ) async {
    final writes = <dynamic>[];
    final api = StudioApi(
      base: Uri.parse('https://studio.example.invalid/api/v1/'),
      credentials: MemoryCredentials(),
      client: MockClient((r) async {
        if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
        if (r.url.path.endsWith('/me')) return jsonResponse(actor);
        if (r.method == 'POST') {
          writes.add(jsonDecode(r.body));
          return http.Response('', 204);
        }
        if (r.url.path.endsWith('notifications/preferences')) {
          return jsonResponse({'locale': 'en', 'emailEnabled': true});
        }
        return jsonResponse({'items': [], 'nextCursor': null});
      }),
    );
    await api.login('e', 'p');
    await tester.pumpWidget(StudioApp(api: api));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Inbox'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Use this language for inbox messages'));
    await tester.pumpAndSettle();
    expect(writes.single, {'locale': 'en', 'emailEnabled': true});
  });
}
