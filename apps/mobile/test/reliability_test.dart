import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:strength_studio/api.dart';
import 'package:strength_studio/client_views.dart';
import 'package:strength_studio/design_system.dart';
import 'package:strength_studio/language.dart';
import 'package:strength_studio/main.dart';
import 'package:strength_studio/client.dart';
import 'package:strength_studio/coach.dart';
import 'package:strength_studio/strings.dart';

import 'api_test.dart'
    show MemoryCredentials, actor, pair, jsonResponse, apiFor;
import 'client_experience_test.dart' show ClientFixture, large, tap;
import 'foundation_test.dart' show frame;
import 'coach_widget_test.dart' show CoachFixture;

class Preferences implements LanguagePreferences {
  final restored = Completer<String?>();
  final writes = <String>[];
  Completer<void>? hold;
  bool fail = false;
  @override
  Future<String?> read() => restored.future;
  @override
  Future<void> write(String code) async {
    writes.add(code);
    await hold?.future;
    if (fail) throw StateError('device storage');
  }
}

void main() {
  testWidgets(
    'missing Membership kind never invents time access or session units',
    (tester) async {
      await tester.pumpWidget(
        frame(
          clientMembership({
            'packageName': 'Incomplete record',
          }, const Copy(false)),
        ),
      );
      expect(find.text('Membership type unavailable'), findsOneWidget);
      expect(find.text('Time-based access · no session units'), findsNothing);
      expect(find.text('Remaining sessions'), findsNothing);
    },
  );

  test('API configuration accepts approved HTTPS and debug loopback only', () {
    for (final host in ['localhost', '127.0.0.1', '10.0.2.2']) {
      final base = Uri.parse('http://$host:3000/api/v1/');
      expect(
        () => StudioApi(base: base, credentials: MemoryCredentials()),
        throwsA(isA<ApiFailure>()),
      );
      StudioApi(
        base: base,
        credentials: MemoryCredentials(),
        allowLocalHttp: true,
      ).dispose();
    }
    StudioApi(
      base: Uri.parse('https://staging.example.invalid/api/v1/'),
      credentials: MemoryCredentials(),
    ).dispose();
    for (final raw in [
      '',
      'https://staging.example.invalid/',
      'http://192.0.2.1/api/v1/',
      'https://user:secret@example.invalid/api/v1/',
      'https://example.invalid/api/v1/?credential=synthetic',
      'https://example.invalid/api/v1/#fragment',
    ]) {
      expect(
        () => StudioApi(
          base: Uri.parse(raw),
          credentials: MemoryCredentials(),
          allowLocalHttp: true,
        ),
        throwsA(isA<ApiFailure>()),
      );
    }
  });

  test(
    'late stored language cannot replace explicit choice; writes stay ordered',
    () async {
      final preferences = Preferences()..hold = Completer<void>();
      final language = StudioLanguage('en', preferences);
      final restore = language.restore();
      language.toggle();
      language.toggle();
      preferences.restored.complete('ar');
      await restore;
      await Future<void>.delayed(Duration.zero);
      expect(language.code, 'en');
      expect(preferences.writes, ['ar']);
      preferences.hold!.complete();
      await language.settled;
      expect(preferences.writes, ['ar', 'en']);
      language.dispose();
    },
  );

  test(
    'language restores only allowed values and failures are nonblocking',
    () async {
      final preferences = Preferences()..fail = true;
      final language = StudioLanguage('en', preferences);
      preferences.restored.complete('ar');
      await language.restore();
      expect(language.code, 'ar');
      language.toggle();
      await language.settled;
      expect(language.code, 'en');
      expect(language.saveFailed, isTrue);
      preferences.fail = false;
      language.toggle();
      await language.settled;
      expect(language.saveFailed, isFalse);
      language.dispose();
    },
  );

  test(
    'failed language read and completion after disposal do not change state',
    () async {
      final preferences = Preferences();
      final language = StudioLanguage('en', preferences);
      final restore = language.restore();
      language.dispose();
      preferences.restored.completeError(StateError('device storage'));
      await restore;
      expect(language.code, 'en');
    },
  );

  testWidgets(
    'pushed Membership locale changes live without popping its loaded history',
    (tester) async {
      await large(tester);
      final fixture = ClientFixture();
      await fixture.open(tester);
      await tap(tester, find.text('Memberships'));
      await tap(tester, find.text('Membership and ledger history').first);
      await tap(tester, find.text('العربية'));
      expect(find.text('سجل العضوية'), findsOneWidget);
      expect(find.text('استخدام جلسة معتمد'), findsOneWidget);
      expect(
        Directionality.of(tester.element(find.byType(ClientDetailPage))),
        TextDirection.rtl,
      );
      await tap(tester, find.text('English'));
      expect(find.text('Verified session use'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'review Back keeps reason; system Back offers keep or discard before any write',
    (tester) async {
      await large(tester);
      final fixture = ClientFixture();
      await fixture.open(tester);
      await tap(tester, find.text('Request cancellation or rescheduling'));
      await tester.enterText(
        find.byType(TextFormField),
        'Keep this private draft',
      );
      await tap(tester, find.text('Review request'));
      await tap(tester, find.text('Back').last);
      expect(find.text('Keep this private draft'), findsOneWidget);
      expect(fixture.writes, isEmpty);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      await tap(tester, find.text('Keep editing'));
      expect(find.text('Keep this private draft'), findsOneWidget);
      await tap(tester, find.text('Back'));
      await tap(tester, find.text('Discard'));
      expect(find.byType(ClientChangeForm), findsNothing);
      expect(fixture.writes, isEmpty);
    },
  );

  testWidgets(
    'refund review retains exact amount and reason; repeated Review makes one confirmation',
    (tester) async {
      await large(tester);
      await tester.pumpWidget(
        frame(
          Builder(
            builder: (context) => TextButton(
              onPressed: () => showDialog<void>(
                context: context,
                barrierDismissible: false,
                builder: (_) => const ClientRefundForm(
                  copy: Copy(false),
                  payment: {'id': 'p', 'availableAmount': '50.00'},
                ),
              ),
              child: const Text('Open'),
            ),
          ),
        ),
      );
      await tap(tester, find.text('Open'));
      await tester.enterText(find.byType(TextFormField).first, '25.00');
      await tester.enterText(find.byType(TextFormField).last, 'My own reason');
      final review = tester.widget<FilledButton>(
        find.ancestor(
          of: find.text('Review request'),
          matching: find.byType(FilledButton),
        ),
      );
      review.onPressed!();
      review.onPressed!();
      await tester.pumpAndSettle();
      expect(find.text('Confirm'), findsOneWidget);
      await tap(tester, find.text('Back').last);
      expect(
        tester
            .widget<TextFormField>(find.byType(TextFormField).first)
            .controller!
            .text,
        '25.00',
      );
      expect(find.text('My own reason'), findsOneWidget);
    },
  );

  test('expiry clears authority with reason; explicit failed-storage logout clears memory truthfully', () async {
    final store = MemoryCredentials();
    final api = apiFor(store, (request) {
      if (request.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (request.url.path.endsWith('/me')) return jsonResponse(actor);
      return jsonResponse({}, 401);
    });
    await api.login('test@example.invalid', 'synthetic');
    await expectLater(api.get('private'), throwsA(isA<ApiFailure>()));
    expect(api.signedIn, isFalse);
    expect(api.sessionEndCode, 'SESSION_EXPIRED');
    expect(store.value, isNull);
    await api.login('test@example.invalid', 'synthetic');
    store.failDelete = true;
    await api.logout();
    expect(api.signedIn, isFalse);
    expect(api.pending, isNull);
    expect(api.sessionEndCode, isNull);
    expect(api.logoutUnconfirmed, isTrue);
  });

  test('enabled input boundaries have at least 3:1 contrast', () {
    final border =
        studioTheme().inputDecorationTheme.enabledBorder! as OutlineInputBorder;
    final contrast =
        (StudioTokens.surface.computeLuminance() + .05) /
        (border.borderSide.color.computeLuminance() + .05);
    expect(contrast, greaterThanOrEqualTo(3));
  });

  testWidgets(
    'Coach pushed roster translates live and keeps assigned session',
    (tester) async {
      await large(tester);
      final fixture = CoachFixture();
      await fixture.api.login('coach@example.invalid', 'synthetic');
      await tester.pumpWidget(
        StudioApp(api: fixture.api, initialLocale: const Locale('en')),
      );
      await tester.pumpAndSettle();
      await tap(tester, find.text('Open participant roster').first);
      await tap(tester, find.text('العربية'));
      expect(find.text('قائمة الجلسة المسندة'), findsOneWidget);
      expect(find.byType(CoachRoster), findsOneWidget);
      expect(
        Directionality.of(tester.element(find.byType(CoachRoster))),
        TextDirection.rtl,
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'expiry while private detail is open clears routes and explains sign-in',
    (tester) async {
      await large(tester);
      var expire = false;
      final api = apiFor(MemoryCredentials(), (request) {
        if (request.url.path.endsWith('auth/login')) {
          return jsonResponse(pair());
        }
        if (request.url.path.endsWith('/me')) return jsonResponse(actor);
        if (expire) return jsonResponse({}, 401);
        return jsonResponse({'items': [], 'entries': [], 'nextCursor': null});
      });
      await api.login('test@example.invalid', 'synthetic');
      await tester.pumpWidget(
        StudioApp(api: api, initialLocale: const Locale('en')),
      );
      await tester.pumpAndSettle();
      final context = tester.element(find.byType(ClientHome));
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => ClientDetailPage(
            api: api,
            copy: const Copy(false),
            path: 'private',
            title: 'Private',
            kind: 'membership',
          ),
        ),
      );
      await tester.pumpAndSettle();
      expire = true;
      await expectLater(api.get('private'), throwsA(isA<ApiFailure>()));
      await tester.pumpAndSettle();
      expect(find.byType(ClientDetailPage), findsNothing);
      expect(find.text('Your session ended. Sign in again.'), findsOneWidget);
      expect(find.text('Sign in'), findsOneWidget);
    },
  );

  testWidgets(
    'refund scrolls in small Arabic view with keyboard and large text',
    (tester) async {
      tester.view.physicalSize = const Size(320, 640);
      tester.view.devicePixelRatio = 1;
      tester.view.viewInsets = const FakeViewPadding(bottom: 250);
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        frame(
          Builder(
            builder: (context) => TextButton(
              onPressed: () => showDialog<void>(
                context: context,
                barrierDismissible: false,
                builder: (_) => const ClientRefundForm(
                  copy: Copy(true),
                  payment: {'id': 'p', 'availableAmount': '50.00'},
                ),
              ),
              child: const Text('Open'),
            ),
          ),
          arabic: true,
          scale: 1.8,
        ),
      );
      await tap(tester, find.text('Open'));
      await tap(tester, find.text('مراجعة الطلب'));
      expect(find.text('اكتب السبب.'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
