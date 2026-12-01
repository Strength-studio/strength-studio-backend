import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/testing.dart';
import 'package:http/http.dart' as http;
import 'package:strength_studio/main.dart';
import 'package:strength_studio/api.dart';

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
}
