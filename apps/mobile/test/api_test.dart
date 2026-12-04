import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:strength_studio/api.dart';
import 'package:strength_studio/strings.dart';

class MemoryCredentials implements Credentials {
  String? value;
  bool failWrite = false, failDelete = false;
  @override
  Future<String?> read() async => value;
  @override
  Future<void> write(String v) async {
    if (failWrite) throw Exception('storage unavailable');
    value = v;
  }

  @override
  Future<void> delete() async {
    if (failDelete) throw Exception('storage unavailable');
    value = null;
  }
}

http.Response jsonResponse(Object value, [int status = 200]) => http.Response(
  jsonEncode(value),
  status,
  headers: {'content-type': 'application/json'},
);
const actor = {
  'id': 'own-client',
  'email': 'client@example.invalid',
  'role': 'CLIENT',
};
Map<String, dynamic> pair([String n = '1']) => {
  'accessToken': 'access$n',
  'refreshToken': 'refresh$n',
  'expiresIn': 300,
};
StudioApi apiFor(
  MemoryCredentials store,
  FutureOr<http.Response> Function(http.Request) handler,
) => StudioApi(
  base: Uri.parse('https://studio.example.invalid/api/v1/'),
  credentials: store,
  client: MockClient((request) async => await handler(request)),
);
void main() {
  test('server validation and resolved paths keep credentials on the configured HTTPS API', () {
    final store = MemoryCredentials();
    expect(
      () => StudioApi(
        base: Uri.parse('http://public.example/api/v1/'),
        credentials: store,
      ),
      throwsA(isA<ApiFailure>()),
    );
    final api = apiFor(store, (_) => jsonResponse({}));
    expect(
      () => api.uri('https://other.example/api/v1/me'),
      throwsA(isA<ApiFailure>()),
    );
    expect(() => api.uri('../me'), throwsA(isA<ApiFailure>()));
    expect(() => api.uri('/me'), throwsA(isA<ApiFailure>()));
  });
  test('login stores only refresh authority and sends access through authenticated headers', () async {
    final store = MemoryCredentials();
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) {
        expect(jsonDecode(r.body), {
          'email': 'client@example.invalid',
          'password': 'password',
        });
        return jsonResponse(pair());
      }
      expect(r.headers['Authorization'], 'Bearer access1');
      return jsonResponse(actor);
    });
    await api.login(' client@example.invalid ', 'password');
    expect(store.value, 'refresh1');
    expect(api.actor, actor);
    expect(api.signedIn, true);
  });
  test('concurrent 401 responses join one refresh and persist rotation before resuming', () async {
    final store = MemoryCredentials();
    int rotations = 0;
    final api = apiFor(store, (r) async {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      if (r.url.path.endsWith('auth/refresh')) {
        rotations++;
        expect(store.value, null);
        await Future<void>.delayed(const Duration(milliseconds: 20));
        return jsonResponse(pair('2'));
      }
      if (r.headers['Authorization'] == 'Bearer access1') {
        return jsonResponse({'code': 'UNAUTHENTICATED'}, 401);
      }
      expect(store.value, 'refresh2');
      return jsonResponse({'items': []});
    });
    await api.login('e', 'p');
    await Future.wait([
      api.get('notifications'),
      api.get('client-workflows/bookings'),
    ]);
    expect(rotations, 1);
    expect(store.value, 'refresh2');
  });
  test('ambiguous refresh consumes persisted authority and is never replayed after restart', () async {
    final store = MemoryCredentials()..value = 'refresh1';
    int rotations = 0;
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('/health')) return jsonResponse({'status': 'ok'});
      rotations++;
      throw http.ClientException('connection lost');
    });
    await expectLater(api.restore(), throwsA(anything));
    expect(store.value, null);
    expect(api.signedIn, false);
    await api.restore();
    expect(rotations, 1);
  });
  test('logout during refresh fences the late result and revokes its new authority', () async {
    final store = MemoryCredentials(),
        started = Completer<void>(),
        response = Completer<http.Response>();
    final revoked = [];
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      if (r.url.path.endsWith('auth/refresh')) {
        started.complete();
        return response.future;
      }
      if (r.url.path.endsWith('auth/logout')) {
        revoked.add(r.body);
        return http.Response('', 204);
      }
      return jsonResponse({'code': 'UNAUTHENTICATED'}, 401);
    });
    await api.login('e', 'p');
    final request = api.get('notifications');
    final assertion = expectLater(request, throwsA(isA<ApiFailure>()));
    await started.future;
    await api.logout();
    response.complete(jsonResponse(pair('2')));
    await assertion;
    expect(store.value, null);
    expect(api.signedIn, false);
    expect(revoked.any((x) => x.contains('refresh2')), true);
  });
  test('secure rotation storage failure revokes new credentials and signs out safely', () async {
    final store = MemoryCredentials()
      ..value = 'refresh1'
      ..failWrite = true;
    bool revoked = false;
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/refresh')) return jsonResponse(pair('2'));
      if (r.url.path.endsWith('auth/logout')) {
        revoked = true;
        return http.Response('', 204);
      }
      return jsonResponse(actor);
    });
    await expectLater(api.restore(), throwsA(isA<ApiFailure>()));
    expect(store.value, null);
    expect(revoked, true);
    expect(api.signedIn, false);
  });
  test('a lost command result retries the identical key and body without a second effect', () async {
    final store = MemoryCredentials();
    final calls = <http.Request>[], effects = <String>{};
    bool lost = false;
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      calls.add(r);
      effects.add(r.headers['Idempotency-Key']!);
      if (!lost) {
        lost = true;
        throw http.ClientException('response lost');
      }
      return jsonResponse({'bookingId': 'booking'}, 201);
    });
    await api.login('e', 'p');
    await expectLater(
      api.command('client-workflows/bookings', {
        'membershipId': 'exact',
        'scheduledSessionId': 'session',
      }),
      throwsA(isA<ApiFailure>()),
    );
    expect(api.pending, isNotNull);
    await expectLater(api.command('other', {}), throwsA(isA<ApiFailure>()));
    await api.retry();
    expect(calls.length, 2);
    expect(calls[0].body, calls[1].body);
    expect(
      calls[0].headers['Idempotency-Key'],
      calls[1].headers['Idempotency-Key'],
    );
    expect(effects.length, 1);
    expect(api.pending, null);
  });
  test('every 5xx keeps the immutable command even with an unfamiliar server error code', () async {
    final store = MemoryCredentials();
    int attempts = 0;
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      return ++attempts == 1
          ? jsonResponse({'code': 'DATABASE_UNAVAILABLE'}, 503)
          : http.Response('', 204);
    });
    await api.login('e', 'p');
    await expectLater(
      api.command('notifications/x/read', {'read': true}),
      throwsA(isA<ApiFailure>()),
    );
    expect(api.pending, isNotNull);
    await api.retry();
    expect(api.pending, null);
  });
  test(
    'definitive conflict clears the command for a new reviewed intent',
    () async {
      final store = MemoryCredentials();
      final api = apiFor(store, (r) {
        if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
        if (r.url.path.endsWith('/me')) return jsonResponse(actor);
        return jsonResponse({'code': 'SLOT_FULL'}, 409);
      });
      await api.login('e', 'p');
      await expectLater(
        api.command('client-workflows/bookings', {}),
        throwsA(predicate((e) => e.toString() == 'SLOT_FULL')),
      );
      expect(api.pending, null);
    },
  );
  test('late own-data response is discarded after logout', () async {
    final store = MemoryCredentials(),
        started = Completer<void>(),
        response = Completer<http.Response>();
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      if (r.url.path.endsWith('auth/logout')) return http.Response('', 204);
      started.complete();
      return response.future;
    });
    await api.login('e', 'p');
    final read = api.get('finance/purchases');
    final assertion = expectLater(read, throwsA(isA<ApiFailure>()));
    await started.future;
    await api.logout();
    response.complete(
      jsonResponse({
        'items': [
          {'private': 'own data'},
        ],
      }),
    );
    await assertion;
    expect(store.value, null);
  });
  test('offline logout clears local credentials and reports unconfirmed server revocation', () async {
    final store = MemoryCredentials();
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      throw http.ClientException('offline');
    });
    await api.login('e', 'p');
    await api.logout();
    expect(store.value, null);
    expect(api.signedIn, false);
    expect(api.logoutUnconfirmed, true);
  });
  test('recovery submits a public enumeration-safe request without bearer or stored credentials', () async {
    final store = MemoryCredentials();
    final api = apiFor(store, (r) {
      expect(r.url.path.endsWith('auth/request-password-reset'), true);
      expect(r.headers.containsKey('Authorization'), false);
      expect(jsonDecode(r.body), {'email': 'client@example.invalid'});
      return jsonResponse({'accepted': true}, 202);
    });
    await api.requestRecovery('client@example.invalid');
    expect(store.value, null);
  });
  test('Admin and Staff accounts are revoked instead of entering the mobile workspace', () async {
    final store = MemoryCredentials();
    bool revoked = false;
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) {
        return jsonResponse({...actor, 'role': 'ADMIN'});
      }
      revoked = true;
      return http.Response('', 204);
    });
    await expectLater(api.login('e', 'p'), throwsA(isA<ApiFailure>()));
    expect(revoked, true);
    expect(api.signedIn, false);
  });
  test('F-01: formatApiInstant truncates microseconds to UTC milliseconds matching backend offsetInstant', () {
    final strictMsRegex = RegExp(
      r'^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$',
    );
    final withMicros = DateTime.utc(2026, 12, 1, 0, 53, 12, 123, 456);
    expect(formatApiInstant(withMicros), '2026-12-01T00:53:12.123Z');
    expect(strictMsRegex.hasMatch(formatApiInstant(withMicros)), true);

    final zeroFrac = DateTime.utc(2026, 12, 1, 9, 0, 0);
    expect(formatApiInstant(zeroFrac), '2026-12-01T09:00:00.000Z');
    expect(strictMsRegex.hasMatch(formatApiInstant(zeroFrac)), true);

    final leapBoundary = DateTime.utc(2028, 2, 29, 23, 59, 59, 999, 999);
    expect(formatApiInstant(leapBoundary), '2028-02-29T23:59:59.999Z');
    expect(strictMsRegex.hasMatch(formatApiInstant(leapBoundary)), true);

    final localSample = DateTime(2026, 12, 31, 23, 59, 59, 500, 789);
    expect(strictMsRegex.hasMatch(formatApiInstant(localSample)), true);
  });
  test('F-05: logout revokes server session via refreshToken when access JWT is expired', () async {
    final store = MemoryCredentials();
    http.Request? logoutRequest;
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      if (r.url.path.endsWith('auth/logout')) {
        logoutRequest = r;
        // Simulate backend rejecting expired access Bearer if sent without refresh
        if (r.headers.containsKey('Authorization')) {
          return jsonResponse({'code': 'UNAUTHENTICATED'}, 401);
        }
        expect(jsonDecode(r.body), {'refreshToken': 'refresh1'});
        return http.Response('', 204);
      }
      return jsonResponse({});
    });
    await api.login('e', 'p');
    await api.logout();
    expect(logoutRequest, isNotNull);
    expect(logoutRequest!.headers.containsKey('Authorization'), false);
    expect(api.logoutUnconfirmed, false);
    expect(api.signedIn, false);
    expect(store.value, null);
  });
  test('F-05: logout reports unconfirmed on already-revoked session and repeated logout makes no extra call', () async {
    final store = MemoryCredentials();
    int logoutCalls = 0;
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      if (r.url.path.endsWith('auth/logout')) {
        logoutCalls++;
        return jsonResponse({'code': 'UNAUTHENTICATED'}, 401);
      }
      return jsonResponse({});
    });
    await api.login('e', 'p');
    await api.logout();
    // Attempts refreshToken then falls back to access token (both 401 on already-revoked session)
    expect(logoutCalls, 2);
    expect(api.logoutUnconfirmed, true);
    expect(api.signedIn, false);
    expect(store.value, null);
    // Repeated logout while already signed out makes no unauthenticated HTTP call
    await api.logout();
    expect(logoutCalls, 2);
    expect(api.logoutUnconfirmed, true);
  });
  test('F-19: failed post-login /me wipes local credentials and revokes server session', () async {
    final store = MemoryCredentials();
    final revoked = <String>[];
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) return http.Response('{}', 503);
      if (r.url.path.endsWith('auth/logout')) {
        revoked.add(r.body);
        return http.Response('', 204);
      }
      return jsonResponse({});
    });
    await expectLater(
      api.login('e', 'p'),
      throwsA(predicate((e) => e.toString() == 'SERVER_UNAVAILABLE')),
    );
    expect(store.value, null);
    expect(api.signedIn, false);
    expect(api.actor, null);
    expect(revoked.any((b) => b.contains('refresh1')), true);
  });
  test('F-19: account switch mid-refresh clears _refreshFlight so new account does not join stale flight', () async {
    final store = MemoryCredentials();
    final oldRefreshStarted = Completer<void>();
    final oldRefreshResponse = Completer<http.Response>();
    int refreshCalls = 0;
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) {
        final email = (jsonDecode(r.body) as Map)['email'];
        return jsonResponse(pair(email == 'a' ? 'A1' : 'B1'));
      }
      if (r.url.path.endsWith('/me')) {
        final id = r.headers['Authorization'] == 'Bearer accessA1' ? 'userA' : 'userB';
        return jsonResponse({...actor, 'id': id});
      }
      if (r.url.path.endsWith('auth/refresh')) {
        refreshCalls++;
        final body = jsonDecode(r.body) as Map;
        if (body['refreshToken'] == 'refreshA1') {
          oldRefreshStarted.complete();
          return oldRefreshResponse.future;
        }
        return jsonResponse(pair('B2'));
      }
      if (r.url.path.endsWith('auth/logout')) return http.Response('', 204);
      if (r.headers['Authorization'] == 'Bearer accessA1' ||
          r.headers['Authorization'] == 'Bearer accessB1') {
        return jsonResponse({'code': 'UNAUTHENTICATED'}, 401);
      }
      return jsonResponse({'items': ['ok-for-B']});
    });
    await api.login('a', 'p');
    final staleRead = api.get('notifications');
    final staleAssertion = expectLater(staleRead, throwsA(isA<ApiFailure>()));
    await oldRefreshStarted.future;
    await api.logout();
    await api.login('b', 'p');
    // Account B hits 401 and must start its OWN refresh, not await Account A's stuck future
    final bData = await api.get('notifications');
    expect(bData['items'], ['ok-for-B']);
    expect(refreshCalls, 2);
    expect(store.value, 'refreshB2');
    oldRefreshResponse.complete(jsonResponse(pair('A2')));
    await staleAssertion;
    expect(store.value, 'refreshB2');
    expect(api.actor?['id'], 'userB');
  });
  test('F-19: requests disable followRedirects and reject 3xx responses safely', () async {
    final store = MemoryCredentials();
    final api = apiFor(store, (r) {
      expect(r.followRedirects, false);
      expect(r.maxRedirects, 0);
      if (r.url.path.endsWith('auth/login')) {
        return http.Response('', 302, headers: {'location': 'https://evil.example/steal'});
      }
      return jsonResponse({});
    });
    await expectLater(
      api.login('e', 'p'),
      throwsA(predicate((e) => e.toString() == 'SERVER_UNAVAILABLE')),
    );
    expect(store.value, null);

    final store2 = MemoryCredentials();
    final api2 = apiFor(store2, (r) {
      expect(r.followRedirects, false);
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      return http.Response('', 307, headers: {'location': 'https://evil.example/steal'});
    });
    await api2.login('e', 'p');
    await expectLater(
      api2.get('notifications'),
      throwsA(predicate((e) => e.toString() == 'SERVER_UNAVAILABLE')),
    );
  });
  test('F-19: concurrent logout during login revokes the late minted token pair without leaking a server session', () async {
    final store = MemoryCredentials();
    final loginStarted = Completer<void>();
    final loginResponse = Completer<http.Response>();
    final revoked = <String>[];
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) {
        loginStarted.complete();
        return loginResponse.future;
      }
      if (r.url.path.endsWith('auth/logout')) {
        revoked.add(r.body);
        return http.Response('', 204);
      }
      return jsonResponse(actor);
    });
    final pendingLogin = api.login('e', 'p');
    final assertion = expectLater(
      pendingLogin,
      throwsA(predicate((e) => e.toString() == 'SESSION_EXPIRED')),
    );
    await loginStarted.future;
    await api.logout();
    loginResponse.complete(jsonResponse(pair('late')));
    await assertion;
    expect(store.value, null);
    expect(api.signedIn, false);
    expect(revoked.any((b) => b.contains('refreshlate')), true);
    expect(api.loginInFlight, false, reason: 'Cancelled login no longer owns the session');
  });
  test('E3-M01: rejected actor hydration releases login ownership and permits future restore', () async {
    for (final role in ['ADMIN', 'UNAVAILABLE']) {
      final store = MemoryCredentials();
      var reads = 0;
      final api = apiFor(store, (r) {
        if (r.url.path.endsWith('auth/login')) return jsonResponse(pair());
        if (r.url.path.endsWith('auth/logout')) return http.Response('', 204);
        if (r.url.path.endsWith('/health')) return jsonResponse({'status': 'ok'});
        if (r.url.path.endsWith('auth/refresh')) return jsonResponse(pair('restored'));
        reads++;
        if (reads > 1) return jsonResponse(actor);
        return role == 'ADMIN'
            ? jsonResponse({...actor, 'role': role})
            : jsonResponse({'code': 'SERVER_UNAVAILABLE'}, 503);
      });
      await expectLater(api.login('e', 'p'), throwsA(isA<ApiFailure>()));
      expect(api.signedIn, false);
      expect(api.loginInFlight, false, reason: '$role login has settled');
      // Synthetic secure storage represents authority independently provisioned later.
      store.value = 'later-refresh';
      await api.restore();
      expect(api.signedIn, true);
      expect(store.value, 'refreshrestored');
    }
  });
  test('F-19: slow restore read completing after explicit login does not overwrite newer account refresh token', () async {
    final readStarted = Completer<void>();
    final readCompleter = Completer<String?>();
    final baseStore = MemoryCredentials();
    final slowStore = _SlowReadCredentials(
      baseStore,
      readStarted: readStarted,
      readCompleter: readCompleter,
    );
    final api = StudioApi(
      base: Uri.parse('https://studio.example.invalid/api/v1/'),
      credentials: slowStore,
      client: MockClient((r) async {
        if (r.url.path.endsWith('auth/login')) return jsonResponse(pair('B'));
        if (r.url.path.endsWith('/me')) return jsonResponse({...actor, 'id': 'userB'});
        if (r.url.path.endsWith('auth/logout')) return http.Response('', 204);
        return jsonResponse({});
      }),
    );
    final restoring = api.restore();
    await readStarted.future;
    await api.login('b', 'p');
    readCompleter.complete('staleRefreshA');
    await restoring;
    expect(baseStore.value, 'refreshB');
    expect(api.actor?['id'], 'userB');
    expect(api.signedIn, true);
  });
  test('F-19: offline cold start preserves stored refresh token and restores once online', () async {
    final store = MemoryCredentials()..value = 'refresh1';
    bool online = false;
    int refreshCalls = 0;
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('/health')) {
        if (!online) throw http.ClientException('offline');
        return jsonResponse({'status': 'ok'});
      }
      if (r.url.path.endsWith('auth/refresh')) {
        refreshCalls++;
        return jsonResponse(pair('2'));
      }
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      return jsonResponse({});
    });
    await expectLater(
      api.restore(),
      throwsA(predicate((e) => e.toString() == 'SERVER_UNAVAILABLE')),
    );
    expect(store.value, 'refresh1');
    expect(refreshCalls, 0);
    expect(api.signedIn, false);

    online = true;
    await api.restore();
    expect(refreshCalls, 1);
    expect(store.value, 'refresh2');
    expect(api.signedIn, true);
  });
  test('F-19: revalidateSession clears session on revoked /me and preserves on transient offline error', () async {
    final store = MemoryCredentials();
    int meCalls = 0;
    String mode = 'ok';
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair('1'));
      if (r.url.path.endsWith('/me')) {
        meCalls++;
        if (mode == 'offline') throw http.ClientException('offline');
        if (mode == 'revoked') {
          return jsonResponse({'code': 'UNAUTHENTICATED'}, 401);
        }
        return jsonResponse(actor);
      }
      if (r.url.path.endsWith('auth/refresh')) {
        return jsonResponse({'code': 'UNAUTHENTICATED'}, 401);
      }
      return jsonResponse({});
    });
    await api.login('c@example.invalid', 'password');
    expect(api.signedIn, true);
    expect(meCalls, 1);

    mode = 'offline';
    await api.revalidateSession();
    expect(api.signedIn, true);
    expect(store.value, 'refresh1');

    mode = 'revoked';
    await api.revalidateSession();
    expect(api.signedIn, false);
    expect(store.value, null);
    expect(api.sessionEndCode, 'SESSION_EXPIRED');
  });
  test('F-19: localized EN and AR copy covers backend domain error codes and attendance outcomes', () {
    const en = Copy(false);
    const ar = Copy(true);
    const codes = [
      'CLIENT_NOT_ACTIVE',
      'SESSION_CANCELLED',
      'SCHEDULE_START_IN_PAST',
      'BOOKING_ATTENDANCE_VERIFIED',
      'MEMBERSHIP_EXPIRED',
      'MEMBERSHIP_SUSPENDED',
      'MEMBERSHIP_TERMINATED',
      'INSUFFICIENT_ENTITLEMENT',
      'ATTENDANCE_ALREADY_VERIFIED',
      'REFUND_SOURCE_UNAVAILABLE',
      'REFUND_AMOUNT_EXCEEDS_AVAILABLE',
      'INVALID_EMAIL',
      'PASSWORD_REQUIRED',
    ];
    for (final code in codes) {
      expect(
        en.error(ApiFailure(code)),
        isNot(contains('Could not complete this request')),
        reason: 'Missing EN translation for $code',
      );
      expect(
        ar.error(ApiFailure(code)),
        isNot(contains('تعذر إتمام الطلب')),
        reason: 'Missing AR translation for $code',
      );
    }
    expect(en.status('NO_SHOW'), 'No show');
    expect(ar.status('NO_SHOW'), 'لم يحضر');
    expect(en.status('RETRACTED'), 'Retracted');
    expect(ar.status('RETRACTED'), 'تم التراجع');
  });
  test('ADV-10: revalidateSession increments sessionVersion on success so views refresh', () async {
    final store = MemoryCredentials();
    final api = apiFor(store, (r) {
      if (r.url.path.endsWith('auth/login')) return jsonResponse(pair('1'));
      if (r.url.path.endsWith('/me')) return jsonResponse(actor);
      return jsonResponse({});
    });
    await api.login('c@example.invalid', 'password');
    expect(api.sessionVersion, 0);
    await api.revalidateSession();
    expect(api.sessionVersion, 1);
    await api.revalidateSession();
    expect(api.sessionVersion, 2);
  });
  test('RE-E-05: ApiFailure implements value equality and hashCode', () {
    expect(
      const ApiFailure('SESSION_EXPIRED'),
      equals(ApiFailure('SESSION_EXPIRED')),
    );
    expect(
      const ApiFailure('SESSION_EXPIRED').hashCode,
      equals(ApiFailure('SESSION_EXPIRED').hashCode),
    );
    expect(
      const ApiFailure('SESSION_EXPIRED'),
      isNot(equals(const ApiFailure('INVALID_EMAIL'))),
    );
  });
  test('RE-E-05: concurrent restore() never aborts in-flight login() and direct restore() calls coalesce', () async {
    final store = MemoryCredentials()..value = 'stale-refresh';
    int healthCalls = 0, refreshCalls = 0, logoutCalls = 0;
    final loginGate = Completer<void>();
    final api = StudioApi(
      base: Uri.parse('https://studio.example.invalid/api/v1/'),
      credentials: store,
      client: MockClient((r) async {
        if (r.url.path.endsWith('/health')) {
          healthCalls++;
          return http.Response('{"status":"ok"}', 200);
        }
        if (r.url.path.endsWith('auth/refresh')) {
          refreshCalls++;
          return http.Response('{"code":"UNAUTHENTICATED"}', 401);
        }
        if (r.url.path.endsWith('auth/logout')) {
          logoutCalls++;
          return http.Response('', 204);
        }
        if (r.url.path.endsWith('auth/login')) {
          await loginGate.future;
          return jsonResponse(pair('fresh'));
        }
        if (r.url.path.endsWith('/me')) return jsonResponse(actor);
        return jsonResponse({});
      }),
    );

    final loginFuture = api.login('c@example.invalid', 'password');
    // Fire restore() while login() is in-flight -> must be a clean no-op
    await api.restore();
    expect(healthCalls, 0);
    expect(refreshCalls, 0);
    loginGate.complete();
    await loginFuture;
    expect(api.signedIn, true);
    expect(store.value, 'refreshfresh');
    expect(logoutCalls, 0);

    // Direct concurrent restore() calls while signed out coalesce into a single flight
    final store2 = MemoryCredentials()..value = 'r-init';
    int health2 = 0, refresh2 = 0;
    final hGate = Completer<void>();
    final api2 = StudioApi(
      base: Uri.parse('https://studio.example.invalid/api/v1/'),
      credentials: store2,
      client: MockClient((r) async {
        if (r.url.path.endsWith('/health')) {
          health2++;
          await hGate.future;
          return http.Response('{"status":"ok"}', 200);
        }
        if (r.url.path.endsWith('auth/refresh')) {
          refresh2++;
          return jsonResponse(pair('2'));
        }
        if (r.url.path.endsWith('/me')) return jsonResponse(actor);
        return jsonResponse({});
      }),
    );
    final f1 = api2.restore();
    final f2 = api2.restore();
    hGate.complete();
    await Future.wait([f1, f2]);
    expect(health2, 1);
    expect(refresh2, 1);
    expect(api2.signedIn, true);
    expect(store2.value, 'refresh2');
  });
  test('RE-E-L07: requestRecovery maps HTTP 400/401/403/404/429/5xx and network failures accurately', () async {
    Future<String?> runCase(Future<http.Response> Function() responder) async {
      final api = StudioApi(
        base: Uri.parse('https://studio.example.invalid/api/v1/'),
        credentials: MemoryCredentials(),
        client: MockClient((_) => responder()),
      );
      try {
        await api.requestRecovery('user@example.invalid');
        return null;
      } on ApiFailure catch (e) {
        return e.code;
      }
    }

    expect(await runCase(() async => http.Response('{}', 202)), isNull);
    expect(
      await runCase(() async => http.Response('{"code":"INVALID_INPUT"}', 400)),
      'INVALID_EMAIL',
    );
    expect(
      await runCase(() async => http.Response('{"code":"UNAUTHENTICATED"}', 401)),
      'SESSION_EXPIRED',
    );
    expect(
      await runCase(() async => http.Response('{"code":"FORBIDDEN"}', 403)),
      'FORBIDDEN',
    );
    expect(
      await runCase(() async => http.Response('{"code":"NOT_FOUND"}', 404)),
      'SERVER_UNAVAILABLE',
    );
    expect(
      await runCase(() async => http.Response('{"code":"RATE_LIMITED"}', 429)),
      'RATE_LIMITED',
    );
    expect(
      await runCase(() async => http.Response('{"code":"INTERNAL"}', 503)),
      'SERVER_UNAVAILABLE',
    );
    expect(
      await runCase(() async => throw http.ClientException('network timeout')),
      'SERVER_UNAVAILABLE',
    );
  });
}

class _SlowReadCredentials implements Credentials {
  _SlowReadCredentials(
    this.inner, {
    required this.readStarted,
    required this.readCompleter,
  });
  final MemoryCredentials inner;
  final Completer<void> readStarted;
  final Completer<String?> readCompleter;
  @override
  Future<String?> read() {
    if (!readStarted.isCompleted) readStarted.complete();
    return readCompleter.future;
  }

  @override
  Future<void> write(String value) => inner.write(value);

  @override
  Future<void> delete() => inner.delete();
}
