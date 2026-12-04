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

import 'api_test.dart' show MemoryCredentials, apiFor, jsonResponse, pair;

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
  testWidgets('ADV-04: CoachRoster supports submitting NO_SHOW', (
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
            'settlementAdjustmentsHasMore': true,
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
    expect(find.text('Showing the latest 100 adjustments. The settled total includes all adjustments.'), findsOneWidget);
    expect(find.text('Credit applied'), findsOneWidget);
  });
  testWidgets('RE-E-I02: roster cards show each submitted outcome in English and Arabic before opening history', (tester) async {
    for (final ar in [false, true]) {
      var historyReads = 0;
      final api = apiFor(MemoryCredentials(), (request) {
        if (request.url.path.endsWith('auth/login')) return jsonResponse(pair());
        if (request.url.path.endsWith('/me')) {
          return jsonResponse({'id': 'coach1', 'email': 'coach@example.invalid', 'role': 'COACH'});
        }
        if (request.url.path.contains('/participants/')) historyReads++;
        return jsonResponse({
          'session': {'id': 's1', 'sessionTypeName': 'Strength', 'startsAt': '2026-12-01T07:00:00.000Z', 'endsAt': '2026-12-01T08:00:00.000Z', 'revision': 1},
          'serverTime': '2026-12-01T08:30:00.000Z',
          'submissionEnabled': true,
          'items': [for (final outcome in ['ATTENDED', 'NO_SHOW', 'RETRACTED']) {
            'bookingId': outcome, 'clientDisplayName': 'Client $outcome', 'bookingStatus': 'CONFIRMED',
            'revision': 1, 'outcome': outcome, 'reviewStatus': 'PENDING_REVIEW',
          }],
          'nextCursor': null,
        });
      });
      await api.login('coach@example.invalid', 'password');
      await tester.pumpWidget(MaterialApp(
        key: ValueKey('roster-outcomes-$ar'), locale: Locale(ar ? 'ar' : 'en'),
        supportedLocales: const [Locale('en'), Locale('ar')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: CoachRoster(api: api, copy: Copy(ar), sessionId: 's1'),
      ));
      await tester.pumpAndSettle();
      for (final outcome in ['ATTENDED', 'NO_SHOW', 'RETRACTED']) {
        final label = find.text(Copy(ar).status(outcome));
        if (label.evaluate().isEmpty) {
          await tester.scrollUntilVisible(label, 150, scrollable: find.byType(Scrollable).first);
          await tester.pumpAndSettle();
        }
        expect(label, findsOneWidget);
      }
      expect(historyReads, 0);
      expect(Directionality.of(tester.element(find.byType(CoachRoster))), ar ? TextDirection.rtl : TextDirection.ltr);
    }
  });
  testWidgets(
    'RE-E-07 & RE-E-L06: CoachRoster reaffirms RETURNED booking as RETRACTED in EN and AR with accurate confirmation title',
    (tester) async {
      for (final isArabic in [false, true]) {
        Map<String, dynamic>? reaffirmedPayload;
        int rosterLoads = 0;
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
                jsonEncode({
                  'id': 'coach1',
                  'email': 'coach@example.invalid',
                  'role': 'COACH',
                }),
                200,
              );
            }
            if (r.url.path.endsWith('attendance/sessions/s1') &&
                r.method == 'GET') {
              rosterLoads++;
              final afterReaffirm = reaffirmedPayload != null;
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
                      'revision': afterReaffirm ? 2 : 1,
                      'outcome': afterReaffirm ? 'RETRACTED' : 'ATTENDED',
                      'reviewStatus': afterReaffirm
                          ? 'PENDING_REVIEW'
                          : 'RETURNED',
                      'submittedAt': '2026-12-01T08:05:00.000Z',
                    },
                  ],
                  'nextCursor': null,
                }),
                200,
              );
            }
            if (r.url.path.endsWith('attendance/sessions/s1/participants/b1') &&
                r.method == 'GET') {
              return http.Response(
                jsonEncode({
                  'bookingId': 'b1',
                  'items': [
                    {
                      'id': 'rev1',
                      'revision': 1,
                      'outcome': 'ATTENDED',
                      'submissionKind': 'ORIGINAL',
                      'submittedById': 'coach1',
                      'submittedAt': '2026-12-01T08:05:00.000Z',
                      'reviewDecision': {
                        'id': 'ret1',
                        'adminId': 'admin1',
                        'decision': 'RETURNED',
                        'reason': 'Accidental submission',
                        'decidedAt': '2026-12-01T08:15:00.000Z',
                      },
                      'verification': null,
                    },
                  ],
                  'nextCursor': null,
                }),
                200,
              );
            }
            if (r.url.path.endsWith(
                  'attendance/sessions/s1/participants/b1/reaffirm',
                ) &&
                r.method == 'POST') {
              reaffirmedPayload = jsonDecode(r.body) as Map<String, dynamic>;
              return http.Response('', 204);
            }
            return http.Response(
              jsonEncode({'items': [], 'nextCursor': null}),
              200,
            );
          }),
        );
        await api.login('coach@example.invalid', 'password');
        await tester.pumpWidget(
          MaterialApp(
            key: ValueKey('roster-app-$isArabic'),
            locale: Locale(isArabic ? 'ar' : 'en'),
            supportedLocales: const [Locale('en'), Locale('ar')],
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            home: CoachRoster(
              key: ValueKey('roster-$isArabic'),
              api: api,
              copy: Copy(isArabic),
              sessionId: 's1',
            ),
          ),
        );
        await tester.pumpAndSettle();

        final historyBtn = isArabic
            ? 'مراجعة سجل الحضور'
            : 'Review attendance history';
        await tester.tap(find.text(historyBtn));
        await tester.pumpAndSettle();

        // Open outcome dropdown and choose RETRACTED
        await tester.tap(find.byType(DropdownButtonFormField<String>));
        await tester.pumpAndSettle();
        final retractedLabel = isArabic ? 'تم التراجع' : 'Retracted';
        await tester.tap(find.text(retractedLabel).last);
        await tester.pumpAndSettle();

        // Check review acknowledgment and tap Reaffirm RETRACTED
        await tester.tap(find.byType(CheckboxListTile));
        await tester.pumpAndSettle();
        final reaffirmBtn = isArabic ? 'تأكيد التراجع' : 'Reaffirm RETRACTED';
        expect(find.text(reaffirmBtn), findsOneWidget);
        await tester.tap(find.text(reaffirmBtn));
        await tester.pumpAndSettle();

        // RE-E-L06: Confirm dialog title must accurately represent RETRACTED (never hardcoded ATTENDED!)
        final expectedTitle = isArabic
            ? 'تأكيد التراجع؟'
            : 'Confirm RETRACTED reaffirmation?';
        expect(find.text(expectedTitle), findsOneWidget);
        if (isArabic) {
          expect(find.text('تأكيد الحضور مجدداً؟'), findsNothing);
        }

        await tester.tap(find.text(isArabic ? 'تأكيد' : 'Confirm'));
        await tester.pumpAndSettle();

        expect(reaffirmedPayload, isNotNull);
        expect(reaffirmedPayload!['outcome'], 'RETRACTED');
        expect(reaffirmedPayload!['reviewedReturnId'], 'ret1');
        expect(reaffirmedPayload!['expectedRevision'], 1);
        expect(rosterLoads, greaterThanOrEqualTo(2));
        expect(
          find.text(isArabic ? 'بانتظار المراجعة' : 'Pending review'),
          findsOneWidget,
        );
      }
    },
  );
  testWidgets(
    'RE-E-05: Login error survives language toggle and obscure/resume rebuilds after session expiry, and offline login is not wiped on resume',
    (tester) async {
      // 1. After SESSION_EXPIRED, toggling language or obscure/resume must NOT clobber active validation/recovery state
      bool expireMe = false;
      final api1 = StudioApi(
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
            if (expireMe) return http.Response('{"code":"UNAUTHENTICATED"}', 401);
            return http.Response(
              jsonEncode({'id': 'c1', 'email': 'c@example.invalid', 'role': 'CLIENT'}),
              200,
            );
          }
          if (r.url.path.endsWith('auth/refresh')) {
            return http.Response('{"code":"UNAUTHENTICATED"}', 401);
          }
          return http.Response(jsonEncode({'items': [], 'nextCursor': null}), 200);
        }),
      );
      await api1.login('c@example.invalid', 'password');
      await tester.pumpWidget(StudioApp(api: api1));
      await tester.pumpAndSettle();

      expireMe = true;
      await api1.revalidateSession();
      await tester.pumpAndSettle();
      expect(find.text('Your session ended. Sign in again.'), findsOneWidget);

      // Trigger local validation error -> toggle language -> error must stay INVALID_EMAIL (Arabic), NOT SESSION_EXPIRED
      await tester.tap(find.text('Sign in'));
      await tester.pumpAndSettle();
      expect(find.text('Enter a valid email address.'), findsOneWidget);

      await tester.tap(find.text('العربية'));
      await tester.pumpAndSettle();
      expect(find.text('أدخل بريداً إلكترونياً صحيحاً.'), findsOneWidget);
      expect(find.text('انتهت الجلسة. سجّل الدخول مجدداً.'), findsNothing);

      // Obscure -> resume rebuild must also preserve the active validation error
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(find.text('أدخل بريداً إلكترونياً صحيحاً.'), findsOneWidget);

      // 2. Offline cold start -> user types email -> resume fires (e.g. password manager) -> form NOT wiped & login succeeds
      final creds2 = MemoryCredentials()..value = 'offline-refresh-tok';
      bool online = false;
      final loginGate = Completer<void>();
      final api2 = StudioApi(
        base: Uri.parse('https://studio.example.invalid/api/v1/'),
        credentials: creds2,
        client: MockClient((r) async {
          if (r.url.path.endsWith('/health')) {
            if (!online) throw http.ClientException('offline');
            return http.Response('{"status":"ok"}', 200);
          }
          if (r.url.path.endsWith('auth/login')) {
            await loginGate.future;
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
              jsonEncode({'id': 'c2', 'email': 'c2@example.invalid', 'role': 'CLIENT'}),
              200,
            );
          }
          return http.Response(jsonEncode({'items': [], 'nextCursor': null}), 200);
        }),
      );
      await tester.pumpWidget(
        StudioApp(key: const ValueKey('offline-cold-start'), api: api2),
      );
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).at(0), 'c2@example.invalid');
      await tester.enterText(find.byType(TextField).at(1), 'secretpass');

      online = true;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      // Typed email must still be present (Login was not unmounted by restore!)
      expect(find.text('c2@example.invalid'), findsOneWidget);

      // Start login, fire full pause->resume mid-flight -> login completes cleanly
      await tester.tap(find.text('Sign in'));
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();
      loginGate.complete();
      await tester.pumpAndSettle();
      expect(api2.signedIn, true);
    },
  );
  testWidgets(
    'RE-E-06: CoachHome Tab 1, CoachRoster, ClientDetailPage & ClientProfile refresh on revalidateSession and clear on expiry',
    (tester) async {
      int assignmentsFetches = 0, rosterFetches = 0;
      bool rosterStarted = false;
      bool expireCoach = false;
      final coachApi = StudioApi(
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
            if (expireCoach) {
              return http.Response('{"code":"UNAUTHENTICATED"}', 401);
            }
            return http.Response(
              jsonEncode({'id': 'coach1', 'email': 'coach@example.invalid', 'role': 'COACH'}),
              200,
            );
          }
          if (r.url.path.endsWith('auth/refresh')) {
            return http.Response('{"code":"UNAUTHENTICATED"}', 401);
          }
          if (r.url.path.endsWith('coach-assignments')) {
            assignmentsFetches++;
            return http.Response(
              jsonEncode({
                'items': [
                  {
                    'id': 'asgn1',
                    'client': {'displayName': 'Assigned Client'},
                    'assignedAt': '2026-12-01T07:00:00.000Z',
                  },
                ],
                'nextCursor': null,
              }),
              200,
            );
          }
          if (r.url.path.endsWith('attendance/sessions/s1')) {
            rosterFetches++;
            return http.Response(
              jsonEncode({
                'session': {
                  'id': 's1',
                  'sessionTypeName': 'Strength',
                  'startsAt': '2026-12-01T08:00:00.000Z',
                  'endsAt': '2026-12-01T09:00:00.000Z',
                  'revision': 1,
                  'cancelledAt': null,
                  'served': null,
                },
                'serverTime': rosterStarted
                    ? '2026-12-01T08:05:00.000Z'
                    : '2026-12-01T07:30:00.000Z',
                'submissionEnabled': true,
                'items': [
                  {
                    'bookingId': 'b1',
                    'clientDisplayName': 'Private Roster Client',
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
          return http.Response(jsonEncode({'items': [], 'nextCursor': null}), 200);
        }),
      );
      await coachApi.login('coach@example.invalid', 'password');
      await tester.pumpWidget(StudioApp(api: coachApi));
      await tester.pumpAndSettle();

      // Navigate to CoachHome Tab 1 (My Clients / coach-assignments) and verify revalidateSession reloads it
      await tester.tap(find.text('My Clients'));
      await tester.pumpAndSettle();
      expect(find.text('Assigned Client'), findsOneWidget);
      final beforeAssign = assignmentsFetches;
      await coachApi.revalidateSession();
      await tester.pumpAndSettle();
      expect(assignmentsFetches, greaterThan(beforeAssign));

      // Push CoachRoster, verify revalidateSession refreshes serverTime and unlocks Submit ATTENDED
      final navContext = tester.element(find.text('Assigned Client'));
      unawaited(
        Navigator.push(
          navContext,
          MaterialPageRoute<void>(
            builder: (_) =>
                CoachRoster(api: coachApi, copy: const Copy(false), sessionId: 's1'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Private Roster Client'), findsOneWidget);
      expect(find.text('Submit ATTENDED'), findsNothing);
      final beforeRoster = rosterFetches;
      rosterStarted = true;
      await coachApi.revalidateSession();
      await tester.pumpAndSettle();
      expect(rosterFetches, greaterThan(beforeRoster));
      expect(find.text('Submit ATTENDED'), findsOneWidget);

      // Session invalidation must destroy pushed CoachRoster so sensitive client name is gone
      expireCoach = true;
      await coachApi.revalidateSession();
      await tester.pumpAndSettle();
      expect(find.text('Private Roster Client'), findsNothing);
      expect(find.text('Sign in'), findsOneWidget);

      // Verify ClientDetailPage & ClientProfile both refresh on revalidateSession
      int detailFetches = 0, profileFetches = 0;
      final clientApi = StudioApi(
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
          if (r.url.path.endsWith('finance/purchases/p1')) {
            detailFetches++;
            return http.Response(
              jsonEncode({
                'id': 'p1',
                'packageName': 'Strength Pack',
                'originalAmount': '100.00',
                'obligationAmount': '100.00',
                'settledAmount': '100.00',
                'outstandingAmount': '0.00',
                'overdueAmount': '0.00',
                'installments': [],
                'allocations': [],
                'settlementAdjustments': [],
                'nextCursor': null,
              }),
              200,
            );
          }
          if (r.url.path.endsWith('me/client-profile')) {
            profileFetches++;
            return http.Response(
              jsonEncode({
                'displayName': 'Client Profile Name',
                'email': 'c@example.invalid',
                'status': 'ACTIVE',
              }),
              200,
            );
          }
          return http.Response(jsonEncode({'items': [], 'nextCursor': null}), 200);
        }),
      );
      await clientApi.login('c@example.invalid', 'password');
      await tester.pumpWidget(
        MaterialApp(
          home: ClientDetailPage(
            api: clientApi,
            copy: const Copy(false),
            path: 'finance/purchases/p1',
            title: 'Purchase',
            kind: 'purchase',
          ),
        ),
      );
      await tester.pumpAndSettle();
      final beforeDetail = detailFetches;
      await clientApi.revalidateSession();
      await tester.pumpAndSettle();
      expect(detailFetches, greaterThan(beforeDetail));

      await tester.pumpWidget(
        MaterialApp(
          home: ClientProfile(
            api: clientApi,
            copy: const Copy(false),
            onLanguage: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      final beforeProfile = profileFetches;
      await clientApi.revalidateSession();
      await tester.pumpAndSettle();
      expect(profileFetches, greaterThan(beforeProfile));
    },
  );
}
