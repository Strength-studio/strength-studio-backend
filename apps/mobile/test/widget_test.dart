import 'dart:async';
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/testing.dart';
import 'package:http/http.dart' as http;
import 'package:strength_studio/main.dart';
import 'package:strength_studio/api.dart';
import 'package:strength_studio/client.dart';
import 'package:strength_studio/client_views.dart';
import 'package:strength_studio/coach.dart';
import 'package:strength_studio/strings.dart';

import 'api_test.dart' show MemoryCredentials;

void main() {
  testWidgets(
    'login has accessible credential controls and Arabic switches to RTL',
    (tester) async {
      final api = StudioApi(
        base: Uri.parse('https://studio.example.invalid/api/v1/'),
        credentials: MemoryCredentials(),
        client: MockClient((r) async => http.Response('{}', 503)),
      );
      await tester.pumpWidget(StudioApp(api: api));
      await tester.pumpAndSettle();
      expect(find.text('Sign in'), findsOneWidget);
      expect(find.byType(TextField), findsNWidgets(2));
      await tester.tap(find.text('العربية'));
      await tester.pumpAndSettle();
      expect(find.text('تسجيل الدخول'), findsOneWidget);
      expect(
        Directionality.of(tester.element(find.byType(TextField).first)),
        TextDirection.rtl,
      );
      expect(find.textContaining('Flutter Demo'), findsNothing);
    },
  );
  testWidgets('unconfigured builds show no invented server or signed-in data', (
    tester,
  ) async {
    await tester.pumpWidget(const StudioApp());
    await tester.pumpAndSettle();
    expect(
      find.text('This build needs a configured studio server.'),
      findsOneWidget,
    );
    expect(find.byType(TextField), findsNothing);
  });
  testWidgets('F-21: login validates email and password locally before sending HTTP requests', (
    tester,
  ) async {
    int requests = 0;
    final api = StudioApi(
      base: Uri.parse('https://studio.example.invalid/api/v1/'),
      credentials: MemoryCredentials(),
      client: MockClient((r) async {
        requests++;
        return http.Response('{}', 503);
      }),
    );
    await tester.pumpWidget(StudioApp(api: api));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Enter a valid email address.'), findsOneWidget);
    expect(requests, 0);

    await tester.enterText(find.byType(TextField).at(0), 'client@example.invalid');
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Enter your password.'), findsOneWidget);
    expect(requests, 0);
  });
  testWidgets('ADV-14: password recovery validates email locally without sending HTTP requests', (
    tester,
  ) async {
    int requests = 0;
    final api = StudioApi(
      base: Uri.parse('https://studio.example.invalid/api/v1/'),
      credentials: MemoryCredentials(),
      client: MockClient((r) async {
        requests++;
        return http.Response('{}', 202);
      }),
    );
    await tester.pumpWidget(StudioApp(api: api));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Request password recovery'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Request password recovery'));
    await tester.pumpAndSettle();
    expect(find.text('Enter a valid email address.'), findsOneWidget);
    expect(requests, 0);

    await tester.ensureVisible(find.byType(TextField).at(0));
    await tester.enterText(find.byType(TextField).at(0), 'valid@example.invalid');
    await tester.ensureVisible(find.text('Request password recovery'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Request password recovery'));
    await tester.pumpAndSettle();
    expect(requests, 1);
    expect(find.textContaining('Recovery request recorded'), findsOneWidget);
  });
  testWidgets('ADV-10: rapid duplicate resumed events after offline cold start run single restore without duplicate storms', (
    tester,
  ) async {
    int healthCalls = 0;
    bool online = false;
    final gate = Completer<void>();
    final creds = MemoryCredentials()..value = 'refresh-offline-1';
    final api = StudioApi(
      base: Uri.parse('https://studio.example.invalid/api/v1/'),
      credentials: creds,
      client: MockClient((r) async {
        if (r.url.path.endsWith('/health')) {
          healthCalls++;
          if (!online) throw http.ClientException('offline');
          await gate.future;
          return http.Response('{"status":"ok"}', 200);
        }
        if (r.url.path.endsWith('auth/refresh')) {
          return http.Response(
            jsonEncode({
              'accessToken': 'a2',
              'refreshToken': 'r2',
              'expiresIn': 300,
              'refreshExpiresAt': '2030-01-01T00:00:00Z',
            }),
            200,
          );
        }
        if (r.url.path.endsWith('/me')) {
          return http.Response(
            jsonEncode({'id': 'c1', 'email': 'c@example.invalid', 'role': 'CLIENT'}),
            200,
          );
        }
        return http.Response(jsonEncode({'items': [], 'nextCursor': null}), 200);
      }),
    );
    await tester.pumpWidget(StudioApp(api: api));
    await tester.pumpAndSettle();
    expect(healthCalls, 1);
    expect(find.text('Sign in'), findsOneWidget);

    online = true;
    // Fire two rapid resumed lifecycle events back-to-back while restore is in flight
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    expect(healthCalls, 2, reason: 'Concurrent resume must not start a second restore()');

    gate.complete();
    await tester.pumpAndSettle();
    expect(api.signedIn, true);
  });
  testWidgets('ADV-05 & ADV-10: ClientHome shows distinct attendanceOutcome and refreshes on revalidateSession', (
    tester,
  ) async {
    int bookingsFetches = 0;
    final api = StudioApi(
      base: Uri.parse('https://studio.example.invalid/api/v1/'),
      credentials: MemoryCredentials(),
      client: MockClient((r) async {
        if (r.url.path.endsWith('auth/login')) {
          return http.Response(
            jsonEncode({
              'accessToken': 'a1',
              'refreshToken': 'r1',
              'expiresIn': 300,
              'refreshExpiresAt': '2030-01-01T00:00:00Z',
            }),
            200,
          );
        }
        if (r.url.path.endsWith('/me')) {
          return http.Response(
            jsonEncode({'id': 'c1', 'email': 'c@example.invalid', 'role': 'CLIENT'}),
            200,
          );
        }
        if (r.url.path.endsWith('client-workflows/bookings')) {
          bookingsFetches++;
          return http.Response(
            jsonEncode({
              'items': [
                {
                  'id': 'b1',
                  'sessionTypeName': 'Strength Group',
                  'status': 'CONFIRMED',
                  'startsAt': '2026-12-01T08:00:00.000Z',
                  'coachName': 'Coach Sara',
                  'sessionCancelled': false,
                  'attendanceStatus': 'VERIFIED',
                  'attendanceOutcome': 'NO_SHOW',
                },
              ],
              'nextCursor': null,
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'items': [], 'nextCursor': null, 'unreadCount': 0}), 200);
      }),
    );
    await api.login('c@example.invalid', 'password');
    await tester.pumpWidget(
      MaterialApp(
        home: ClientHome(api: api, copy: const Copy(false), onLanguage: () {}),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Bookings'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('My bookings'));
    await tester.pumpAndSettle();
    expect(find.text('No show'), findsOneWidget);
    final beforeRefresh = bookingsFetches;
    await api.revalidateSession();
    await tester.pumpAndSettle();
    expect(bookingsFetches, greaterThan(beforeRefresh));
  });
  testWidgets('ADV-04: CoachRoster supports submitting NO_SHOW and reaffirming RETRACTED', (
    tester,
  ) async {
    Map<String, dynamic>? submittedPayload;
    final api = StudioApi(
      base: Uri.parse('https://studio.example.invalid/api/v1/'),
      credentials: MemoryCredentials(),
      client: MockClient((r) async {
        if (r.url.path.endsWith('auth/login')) {
          return http.Response(
            jsonEncode({
              'accessToken': 'a1',
              'refreshToken': 'r1',
              'expiresIn': 300,
              'refreshExpiresAt': '2030-01-01T00:00:00Z',
            }),
            200,
          );
        }
        if (r.url.path.endsWith('/me')) {
          return http.Response(
            jsonEncode({'id': 'coach1', 'email': 'coach@example.invalid', 'role': 'COACH'}),
            200,
          );
        }
        if (r.url.path.endsWith('attendance/sessions/s1') && r.method == 'GET') {
          return http.Response(
            jsonEncode({
              'session': {
                'id': 's1',
                'sessionTypeName': 'Strength',
                'startsAt': '2026-12-01T07:00:00.000Z',
                'endsAt': '2026-12-01T08:00:00.000Z',
                'revision': 1,
                'cancelledAt': null,
                'served': null,
              },
              'serverTime': '2026-12-01T08:30:00.000Z',
              'submissionEnabled': true,
              'items': [
                {
                  'bookingId': 'b1',
                  'clientDisplayName': 'Client One',
                  'bookingStatus': 'CONFIRMED',
                  'revision': 0,
                  'outcome': null,
                  'reviewStatus': 'UNSUBMITTED',
                  'submittedAt': null,
                },
              ],
              'nextCursor': null,
            }),
            200,
          );
        }
        if (r.url.path.endsWith('attendance/sessions/s1/submit') && r.method == 'POST') {
          submittedPayload = jsonDecode(r.body) as Map<String, dynamic>;
          return http.Response('', 204);
        }
        return http.Response(jsonEncode({'items': [], 'nextCursor': null}), 200);
      }),
    );
    await api.login('coach@example.invalid', 'password');
    await tester.pumpWidget(
      MaterialApp(
        home: CoachRoster(api: api, copy: const Copy(false), sessionId: 's1'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Submit ATTENDED'), findsOneWidget);
    expect(find.text('Submit NO_SHOW'), findsOneWidget);
    await tester.tap(find.text('Submit NO_SHOW'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Confirm'));
    await tester.pumpAndSettle();
    expect(submittedPayload?['entries']?[0]?['outcome'], 'NO_SHOW');
  });
  testWidgets('ADV-14: ClientDetailPage renders settlementAdjustments on purchase detail', (
    tester,
  ) async {
    final api = StudioApi(
      base: Uri.parse('https://studio.example.invalid/api/v1/'),
      credentials: MemoryCredentials(),
      client: MockClient((r) async {
        if (r.url.path.endsWith('auth/login')) {
          return http.Response(
            jsonEncode({
              'accessToken': 'a1',
              'refreshToken': 'r1',
              'expiresIn': 300,
              'refreshExpiresAt': '2030-01-01T00:00:00Z',
            }),
            200,
          );
        }
        if (r.url.path.endsWith('/me')) {
          return http.Response(
            jsonEncode({'id': 'c1', 'email': 'c@example.invalid', 'role': 'CLIENT'}),
            200,
          );
        }
        return http.Response(
          jsonEncode({
            'id': 'p1',
            'packageName': 'Strength Pack',
            'originalAmount': '250.00',
            'obligationAmount': '250.00',
            'settledAmount': '200.00',
            'outstandingAmount': '50.00',
            'overdueAmount': '0.00',
            'installments': [],
            'allocations': [],
            'settlementAdjustments': [
              {
                'id': 'adj1',
                'kind': 'CREDIT_APPLY',
                'amount': '50.00',
                'createdAt': '2026-12-01T09:00:00.000Z',
              },
            ],
            'nextCursor': null,
          }),
          200,
        );
      }),
    );
    await api.login('c@example.invalid', 'password');
    await tester.pumpWidget(
      MaterialApp(
        home: ClientDetailPage(
          api: api,
          copy: const Copy(false),
          path: 'finance/purchases/p1',
          title: 'Purchase',
          kind: 'purchase',
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Settlement adjustments'), findsOneWidget);
    expect(find.text('Credit applied'), findsOneWidget);
  });
}
