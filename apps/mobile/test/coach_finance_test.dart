import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/testing.dart';
import 'package:strength_studio/api.dart';
import 'package:strength_studio/main.dart';

import 'api_test.dart' show MemoryCredentials, jsonResponse, pair, actor;

void main() {
  for (final ar in [false, true]) {
    testWidgets(
      'Coach financial profile is own-scope, read-only and refreshes safely (${ar ? 'AR' : 'EN'})',
      (tester) async {
        var paid = false, expire = false;
        final paths = <String>[], writes = <String>[];
        final api = StudioApi(
          base: Uri.parse('https://studio.example.invalid/api/v1/'),
          credentials: MemoryCredentials(),
          client: MockClient((r) async {
            paths.add(r.url.toString());
            if (r.method == 'POST') writes.add(r.url.path);
            if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
            if (r.url.path.endsWith('/me')) {
              return expire
                  ? jsonResponse({'code': 'UNAUTHENTICATED'}, 401)
                  : jsonResponse({...actor, 'role': 'COACH'});
            }
            if (r.url.path.endsWith('scheduling/my-sessions')) {
              return jsonResponse({'items': [], 'nextCursor': null});
            }
            final row = {
              'id': 'own-distribution',
              'coachId': actor['id'],
              'coachName': 'Own Coach',
              'createdAt': '2026-12-01T09:00:00Z',
              'revision': paid ? 3 : 2,
              'currency': 'SAR',
              'amount': '100.01',
              'paidAmount': paid ? '100.01' : '40.01',
              'outstandingAmount': paid ? '0.00' : '60.00',
              'periodStart': '2026-11-01',
              'periodEnd': '2026-11-30',
              'notes': paid
                  ? 'Current paid distribution'
                  : 'Manual distribution details',
              'status': paid ? 'PAID' : 'PARTIALLY_PAID',
            };
            if (r.url.path.endsWith('/coach/commissions')) {
              return jsonResponse({
                'items': [row],
                'nextCursor': null,
              });
            }
            if (r.url.path.endsWith('/coach/commissions/own-distribution')) {
              return jsonResponse({
                ...row,
                'payments': [
                  {
                    'id': 'own-payment',
                    'amount': '40.01',
                    'paidAt': '2026-12-01T10:00:00Z',
                    'recordedAt': '2026-12-01T10:01:00Z',
                    'reference': 'Own payout receipt',
                    'notes': 'Coach-visible paid portion',
                    'reversedAt': null,
                  },
                ],
                'history': [
                  {
                    'id': 'own-revision',
                    'revision': 1,
                    'amount': '100.01',
                    'periodStart': '2026-11-01',
                    'periodEnd': '2026-11-30',
                    'notes': 'Original manual assignment',
                    'recordedAt': '2026-12-01T09:00:00Z',
                  },
                ],
                'paymentsNextCursor': null,
                'historyNextCursor': null,
              });
            }
            return jsonResponse({'items': [], 'nextCursor': null});
          }),
        );
        await api.login('coach', 'password');
        await tester.pumpWidget(
          StudioApp(api: api, initialLocale: Locale(ar ? 'ar' : 'en')),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byIcon(Icons.receipt_long_outlined));
        await tester.pumpAndSettle();
        expect(find.text('Manual distribution details'), findsOneWidget);
        expect(find.textContaining('40.01'), findsOneWidget);
        expect(find.byType(TextField), findsNothing);
        final open = find.text(
          ar ? 'عرض التوزيع والمدفوعات' : 'View distribution and payments',
        );
        await tester.drag(find.byType(ListView).first, const Offset(0, -250));
        await tester.pumpAndSettle();
        await tester.ensureVisible(open);
        await tester.pumpAndSettle();
        await tester.tap(open);
        await tester.pumpAndSettle();
        expect(find.text('Own payout receipt'), findsOneWidget);
        expect(find.text('Coach-visible paid portion'), findsOneWidget);
        expect(
          paths
              .where((p) => p.contains('commissions'))
              .every(
                (p) =>
                    p.contains('/coach/commissions') &&
                    !p.contains('coachId=') &&
                    !p.contains('userId='),
              ),
          isTrue,
        );
        expect(writes.where((p) => p.contains('commissions')), isEmpty);
        paid = true;
        await api.revalidateSession();
        await tester.pumpAndSettle();
        expect(find.text('Current paid distribution'), findsOneWidget);
        expect(find.text('Manual distribution details'), findsNothing);
        expect(
          Directionality.of(
            tester.element(find.text('Current paid distribution')),
          ),
          ar ? TextDirection.rtl : TextDirection.ltr,
        );
        expire = true;
        await api.revalidateSession();
        await tester.pumpAndSettle();
        expect(api.signedIn, isFalse);
        expect(find.text('Current paid distribution'), findsNothing);
        expect(find.text('Own payout receipt'), findsNothing);
        expect(tester.takeException(), isNull);
        api.dispose();
      },
    );
  }
}
