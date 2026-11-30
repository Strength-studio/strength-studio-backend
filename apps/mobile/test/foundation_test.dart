import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:strength_studio/api.dart';
import 'package:strength_studio/design_system.dart';
import 'package:strength_studio/main.dart';
import 'package:strength_studio/navigation.dart';
import 'package:strength_studio/records.dart';
import 'package:strength_studio/strings.dart';

import 'api_test.dart' show MemoryCredentials, actor, pair, jsonResponse;
import 'coach_widget_test.dart' show CoachFixture;

StudioApi fixture({String role = 'CLIENT'}) => StudioApi(
  base: Uri.parse('https://studio.example.invalid/api/v1/'),
  credentials: MemoryCredentials(),
  client: MockClient((r) async {
    if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
    if (r.url.path.endsWith('/me')) {
      return jsonResponse({...actor, 'role': role});
    }
    if (r.url.path.endsWith('auth/logout')) return http.Response('', 204);
    return jsonResponse({'items': [], 'nextCursor': null});
  }),
);

Widget frame(Widget child, {bool arabic = false, double scale = 1}) =>
    MaterialApp(
      theme: studioTheme(),
      locale: Locale(arabic ? 'ar' : 'en'),
      supportedLocales: const [Locale('en'), Locale('ar')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context)
            .copyWith(textScaler: TextScaler.linear(scale)),
        child: child!,
      ),
      home: Scaffold(body: child),
    );

void main() {
  test('brand actions and body colors retain readable contrast on white', () {
    double contrast(Color a, Color b) {
      final x = a.computeLuminance(), y = b.computeLuminance();
      return x > y ? (x + .05) / (y + .05) : (y + .05) / (x + .05);
    }

    for (final color in [
      StudioTokens.primary,
      StudioTokens.plum,
      StudioTokens.secondaryInk,
      StudioTokens.success,
      StudioTokens.warning,
      StudioTokens.error,
    ]) {
      expect(contrast(color, StudioTokens.surface), greaterThanOrEqualTo(4.5));
    }
  });

  testWidgets(
    'password visibility has localized labels and retains obscuring by default',
    (tester) async {
      final semantics = tester.ensureSemantics();
      final api = fixture();
      await tester.pumpWidget(
        StudioApp(api: api, initialLocale: const Locale('ar')),
      );
      await tester.pumpAndSettle();
      expect(
        Directionality.of(tester.element(find.byType(TextField).first)),
        TextDirection.rtl,
      );
      expect(
        tester.widget<TextField>(find.byType(TextField).last).obscureText,
        isTrue,
      );
      await tester.tap(find.byTooltip('إظهار كلمة المرور'));
      await tester.pumpAndSettle();
      expect(
        tester.widget<TextField>(find.byType(TextField).last).obscureText,
        isFalse,
      );
      expect(find.byTooltip('إخفاء كلمة المرور'), findsOneWidget);
      await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
      await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
      semantics.dispose();
    },
  );

  testWidgets(
    'narrow login scrolls with keyboard and large Arabic text without overflow',
    (tester) async {
      tester.view.physicalSize = const Size(320, 640);
      tester.view.devicePixelRatio = 1;
      tester.view.viewInsets = const FakeViewPadding(bottom: 260);
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await tester.pumpWidget(
        StudioApp(api: fixture(), initialLocale: const Locale('ar')),
      );
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('تسجيل الدخول'));
      expect(tester.takeException(), isNull);
      expect(find.byType(SingleChildScrollView), findsOneWidget);
    },
  );

  testWidgets(
    'Client destinations remain accessible and root back returns Home',
    (tester) async {
      final api = fixture();
      await api.login('client', 'password');
      await tester.pumpWidget(StudioApp(api: api));
      await tester.pumpAndSettle();
      expect(find.byType(NavigationDestination), findsNWidgets(5));
      expect(find.byType(StudioShell), findsOneWidget);
      await tester.tap(find.text('Bookings'));
      await tester.pumpAndSettle();
      expect(
        tester.widget<NavigationBar>(find.byType(NavigationBar)).selectedIndex,
        2,
      );
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(
        tester.widget<NavigationBar>(find.byType(NavigationBar)).selectedIndex,
        0,
      );
      expect(find.text('Your studio account'), findsOneWidget);
    },
  );

  testWidgets(
    'wide Coach layout uses own-role rail and Arabic large labels fit narrow navigation',
    (tester) async {
      final api = fixture(role: 'COACH');
      await api.login('coach', 'password');
      tester.view.physicalSize = const Size(1100, 900);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        StudioApp(api: api, initialLocale: const Locale('ar')),
      );
      await tester.pumpAndSettle();
      expect(find.byType(NavigationRail), findsOneWidget);
      expect(find.byType(NavigationBar), findsNothing);
      expect(find.text('الحساب المالي'), findsNothing);
      expect(find.text('العضويات'), findsNothing);
      tester.view.physicalSize = const Size(320, 740);
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await tester.pumpAndSettle();
      expect(find.byType(NavigationBar), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'five-destination foundation fits small screens at large Arabic text scale',
    (tester) async {
      tester.view.physicalSize = const Size(320, 700);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        frame(
          StudioShell(
            role: StudioRole.client,
            copy: const Copy(true),
            selectedIndex: 4,
            onSelected: (_) {},
            onLanguage: () {},
            onLogout: () {},
            body: const SizedBox.expand(),
          ),
          arabic: true,
          scale: 2,
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(NavigationDestination), findsNWidgets(5));
      expect(
        tester.widget<NavigationBar>(find.byType(NavigationBar)).labelBehavior,
        NavigationDestinationLabelBehavior.alwaysHide,
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'inactive Navigator hides private roster and resumes its route without discarding state',
    (tester) async {
      final f = CoachFixture();
      await f.open(tester);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await tester.pump();
      expect(find.text('Assigned participant'), findsNothing);
      expect(
        find.text('Assigned participant', skipOffstage: false),
        findsOneWidget,
      );
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(find.text('Assigned participant'), findsOneWidget);
      expect(find.text('Assigned session roster'), findsOneWidget);
    },
  );

  testWidgets(
    'account switch clears pushed roster and pending dialog; Client never inherits Coach stack',
    (tester) async {
      final f = CoachFixture();
      await f.open(tester);
      await tester.tap(find.text('Submit ATTENDED'));
      await tester.pumpAndSettle();
      f.api.actor = {...actor, 'id': 'another-client'};
      f.api.notifyListeners();
      await tester.pumpAndSettle();
      expect(find.text('Assigned participant'), findsNothing);
      expect(find.byType(AlertDialog), findsNothing);
      expect(find.text('Your studio account'), findsOneWidget);
      expect(find.byType(NavigationDestination), findsNWidgets(5));
      expect(f.writes, isEmpty);
    },
  );

  testWidgets(
    'same-account role change and session invalidation discard every private route',
    (tester) async {
      final f = CoachFixture();
      await f.open(tester);
      f.api.actor = {...actor, 'role': 'CLIENT'};
      f.api.notifyListeners();
      await tester.pumpAndSettle();
      expect(find.text('Assigned participant'), findsNothing);
      expect(find.text('Your studio account'), findsOneWidget);
      f.api.actor = null;
      f.api.notifyListeners();
      await tester.pumpAndSettle();
      expect(find.text('Your studio account'), findsNothing);
      expect(find.text('Sign in'), findsOneWidget);
    },
  );

  testWidgets(
    'new Records query wins over a late response from the previous filter',
    (tester) async {
      final old = Completer<http.Response>();
      final api = StudioApi(
        base: Uri.parse('https://studio.example.invalid/api/v1/'),
        credentials: MemoryCredentials(),
        client: MockClient((r) async {
          if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
          if (r.url.path.endsWith('/me')) return jsonResponse(actor);
          if (r.url.path.endsWith('old')) return old.future;
          return jsonResponse({
            'items': [
              {'name': 'Current selection'},
            ],
            'nextCursor': null,
          });
        }),
      );
      await api.login('e', 'p');
      Widget screen(String path) => frame(
        Records(
          key: const ValueKey('records'),
          api: api,
          path: path,
          copy: const Copy(false),
          row: (r) => Text(r['name']),
        ),
      );
      await tester.pumpWidget(screen('old'));
      await tester.pump();
      expect(find.byType(StudioLoading), findsOneWidget);
      await tester.pumpWidget(screen('new'));
      await tester.pumpAndSettle();
      expect(find.text('Current selection'), findsOneWidget);
      old.complete(
        jsonResponse({
          'items': [
            {'name': 'Stale private selection'},
          ],
          'nextCursor': null,
        }),
      );
      await tester.pumpAndSettle();
      expect(find.text('Stale private selection'), findsNothing);
      expect(find.text('Current selection'), findsOneWidget);
    },
  );

  testWidgets(
    'Records error retries safely and cursor pagination preserves existing rows',
    (tester) async {
      bool fail = true;
      final cursors = <String?>[];
      final api = StudioApi(
        base: Uri.parse('https://studio.example.invalid/api/v1/'),
        credentials: MemoryCredentials(),
        client: MockClient((r) async {
          if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
          if (r.url.path.endsWith('/me')) return jsonResponse(actor);
          if (fail) return http.Response('private-provider-error', 503);
          final cursor = r.url.queryParameters['after'];
          cursors.add(cursor);
          return jsonResponse({
            'items': [
              {'name': cursor == null ? 'First record' : 'Second record'},
            ],
            'nextCursor': cursor == null ? 'opaque+/cursor=' : null,
          });
        }),
      );
      await api.login('e', 'p');
      await tester.pumpWidget(
        frame(
          SingleChildScrollView(
            child: Records(
              api: api,
              path: 'records?limit=1',
              copy: const Copy(false),
              row: (r) => Text(r['name']),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(StudioNotice), findsOneWidget);
      expect(find.textContaining('private-provider-error'), findsNothing);
      fail = false;
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Load more'));
      await tester.pumpAndSettle();
      expect(find.text('First record'), findsOneWidget);
      expect(find.text('Second record'), findsOneWidget);
      expect(cursors, [null, 'opaque+/cursor=']);
    },
  );

  testWidgets(
    'shared status, exact currency, date-only and sheet support RTL and long text',
    (tester) async {
      await tester.pumpWidget(
        frame(
          SingleChildScrollView(
            child: Column(
              children: [
                const StudioSummary(
                  title: 'عضوية التدريب',
                  copy: Copy(true),
                  status: 'PENDING',
                ),
                const StudioAmount('12345678901234.05', copy: Copy(true)),
                const StudioDate('2026-12-01', copy: Copy(true)),
                Builder(
                  builder: (ctx) => TextButton(
                    onPressed: () => studioSheet(
                      ctx,
                      title: 'تفاصيل العضوية',
                      child: const Text(
                        'بيانات العضوية والخدمة المعتمدة من الاستوديو',
                      ),
                    ),
                    child: const Text('فتح التفاصيل'),
                  ),
                ),
              ],
            ),
          ),
          arabic: true,
          scale: 2,
        ),
      );
      expect(find.text('12345678901234.05 ر.س'), findsOneWidget);
      expect(find.text('2026-12-01'), findsOneWidget);
      expect(find.text('بانتظار مراجعة الإدارة'), findsOneWidget);
      await tester.tap(find.text('فتح التفاصيل'));
      await tester.pumpAndSettle();
      expect(find.text('تفاصيل العضوية'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
