import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/testing.dart';
import 'package:strength_studio/api.dart';
import 'package:strength_studio/account_lifecycle.dart';

import 'api_test.dart' show MemoryCredentials, jsonResponse, pair, actor;

Widget frame(Widget child, bool ar) => MaterialApp(
  locale: Locale(ar ? 'ar' : 'en'),
  supportedLocales: const [Locale('en'), Locale('ar')],
  localizationsDelegates: GlobalMaterialLocalizations.delegates,
  home: Scaffold(body: SingleChildScrollView(child: child)),
);
void main() {
  for (final ar in [false, true]) {
    testWidgets(
      'Client registration uses public non-enumerating endpoint and email handoff (${ar ? 'AR' : 'EN'})',
      (tester) async {
        final bodies = <Map<String, dynamic>>[];
        final api = StudioApi(
          base: Uri.parse('https://studio.example.invalid/api/v1/'),
          credentials: MemoryCredentials(),
          client: MockClient((r) async {
            expect(r.headers['Authorization'], isNull);
            if (r.url.path.endsWith('registration-policy')) {
              return jsonResponse({'registrationEnabled': true});
            }
            if (r.url.path.endsWith('/auth/register')) {
              bodies.add(jsonDecode(r.body) as Map<String, dynamic>);
              return jsonResponse({'accepted': true}, 202);
            }
            throw StateError('Unexpected public route');
          }),
        );
        await tester.pumpWidget(
          MaterialApp(
            locale: Locale(ar ? 'ar' : 'en'),
            supportedLocales: const [Locale('en'), Locale('ar')],
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            home: ClientRegistration(api: api),
          ),
        );
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byType(TextFormField).at(0),
          'Studio Client',
        );
        await tester.enterText(find.byType(TextFormField).at(1), 'invalid');
        await tester.tap(
          find.text(ar ? 'طلب التسجيل' : 'Request registration'),
        );
        await tester.pumpAndSettle();
        expect(bodies, isEmpty);
        await tester.enterText(
          find.byType(TextFormField).at(1),
          'client@example.invalid',
        );
        await tester.tap(
          find.text(ar ? 'طلب التسجيل' : 'Request registration'),
        );
        await tester.pumpAndSettle();
        expect(bodies, [
          {'email': 'client@example.invalid', 'displayName': 'Studio Client'},
        ]);
        expect(
          find.textContaining(ar ? 'تم تسجيل الطلب' : 'Request recorded'),
          findsOneWidget,
        );
        expect(api.signedIn, isFalse);
        expect(tester.takeException(), isNull);
        api.dispose();
      },
    );
    testWidgets(
      'Account request confirms intent and retries same key without claiming erasure (${ar ? 'AR' : 'EN'})',
      (tester) async {
        final keys = <String?>[], bodies = <String>[];
        var exists = false;
        final api = StudioApi(
          base: Uri.parse('https://studio.example.invalid/api/v1/'),
          credentials: MemoryCredentials(),
          client: MockClient((r) async {
            if (r.url.path.endsWith('auth/login')) {
              return jsonResponse(pair());
            }
            if (r.url.path.endsWith('/me')) {
              return jsonResponse(actor);
            }
            if (r.url.path.endsWith('me/account-deletion-request')) {
              if (r.method == 'POST') {
                keys.add(r.headers['Idempotency-Key']);
                bodies.add(r.body);
                exists = true;
                return keys.length == 1
                    ? jsonResponse({'code': 'SERVER_UNAVAILABLE'}, 503)
                    : jsonResponse({'requestId': 'own-request'}, 202);
              }
              return jsonResponse({
                'processingEnabled': false,
                'retentionPolicyConfigured': false,
                'request': exists
                    ? {
                        'id': 'own-request',
                        'createdAt': '2026-12-05T09:00:00Z',
                        'status': 'REQUESTED',
                        'acknowledgedAt': null,
                      }
                    : null,
              });
            }
            throw StateError('Unexpected account route');
          }),
        );
        await api.login('client', 'password');
        await tester.pumpWidget(
          frame(AccountDeletionRequestCard(api: api), ar),
        );
        await tester.pumpAndSettle();
        await tester.tap(
          find.text(ar ? 'طلب حذف الحساب' : 'Request account deletion').last,
        );
        await tester.pumpAndSettle();
        expect(keys, isEmpty);
        await tester.tap(find.text(ar ? 'تأكيد' : 'Confirm'));
        await tester.pumpAndSettle();
        expect(keys.length, 1);
        expect(api.pending, isNotNull);
        final retry = find.text(
          ar ? 'إعادة محاولة الطلب نفسه' : 'Retry the same request',
        );
        await tester.ensureVisible(retry);
        await tester.pumpAndSettle();
        await tester.tap(retry);
        await tester.pumpAndSettle();
        expect(keys.length, 2);
        expect(keys[0], keys[1]);
        expect(bodies[0], bodies[1]);
        expect(api.pending, isNull);
        expect(api.signedIn, isTrue);
        expect(
          find.text(
            ar
                ? 'طلبك بانتظار مدير الاستوديو.'
                : 'Your request is awaiting Studio Admin.',
          ),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
        api.dispose();
      },
    );
  }
}
