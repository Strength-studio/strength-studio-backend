import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

abstract interface class Credentials {
  Future<String?> read();
  Future<void> write(String value);
  Future<void> delete();
}

class SecureCredentials implements Credentials {
  SecureCredentials(String server)
    : key = 'studio.refresh.${base64Url.encode(utf8.encode(server))}';
  final String key;
  final FlutterSecureStorage storage = const FlutterSecureStorage();
  @override
  Future<String?> read() => storage.read(key: key);
  @override
  Future<void> write(String value) => storage.write(key: key, value: value);
  @override
  Future<void> delete() => storage.delete(key: key);
}

class ApiFailure implements Exception {
  const ApiFailure(this.code);
  final String code;
  @override
  bool operator ==(Object other) => other is ApiFailure && other.code == code;
  @override
  int get hashCode => code.hashCode;
  @override
  String toString() => code;
}

/// Formats a [DateTime] as a canonical UTC ISO-8601 instant with millisecond
/// precision (`YYYY-MM-DDTHH:MM:SS.mmmZ`), preserving UTC conversion without
/// Dart VM 6-digit microseconds.
String formatApiInstant(DateTime value) {
  final u = value.toUtc();
  return DateTime.utc(
    u.year,
    u.month,
    u.day,
    u.hour,
    u.minute,
    u.second,
    u.millisecond,
  ).toIso8601String();
}

class PendingCommand {
  PendingCommand(this.path, Map<String, dynamic> body)
    : body = jsonEncode(body),
      rawBody = null,
      contentType = null,
      key = base64Url.encode(
        List<int>.generate(24, (_) => Random.secure().nextInt(256)),
      );
  PendingCommand.binary(this.path, Uint8List bytes, this.contentType)
    : body = '',
      rawBody = Uint8List.fromList(bytes).asUnmodifiableView(),
      key = base64Url.encode(
        List<int>.generate(24, (_) => Random.secure().nextInt(256)),
      );
  final Uint8List? rawBody;
  final String? contentType;
  final String path, body, key;
}

class StudioApi extends ChangeNotifier {
  StudioApi({
    required this.base,
    required this.credentials,
    http.Client? client,
    bool allowLocalHttp = false,
  }) : client = client ?? http.Client() {
    if (base.host.isEmpty ||
        base.userInfo.isNotEmpty ||
        base.hasQuery ||
        base.hasFragment ||
        !base.path.endsWith('/api/v1/') ||
        base.scheme != 'https' &&
            !(allowLocalHttp &&
                base.scheme == 'http' &&
                ['localhost', '127.0.0.1', '10.0.2.2'].contains(base.host))) {
      throw const ApiFailure('SERVER_NOT_CONFIGURED');
    }
  }
  final Uri base;
  final Credentials credentials;
  final http.Client client;
  String? _access, _refresh;
  String? _sessionEndCode;
  String? get sessionEndCode => _sessionEndCode;
  Future<void>? _refreshFlight;
  Future<void>? _restoreFlight;
  bool _loginInFlight = false;
  bool get loginInFlight => _loginInFlight;
  int _refreshEpoch = 0;
  int _epoch = 0;
  int _sessionVersion = 0;
  int get sessionVersion => _sessionVersion;
  Map<String, dynamic>? actor;
  PendingCommand? pending;
  bool logoutUnconfirmed = false;
  bool get signedIn => actor != null;
  Uri uri(String path) {
    final result = base.resolve(path);
    if (!result.toString().startsWith(base.toString()) ||
        path.startsWith('/') ||
        path.contains('..')) {
      throw const ApiFailure('INVALID_PATH');
    }
    return result;
  }

  Future<http.Response> _send(
    String path, {
    String method = 'GET',
    String? body,
    String? token,
    String? key,
    Uint8List? rawBody,
    String? contentType,
  }) => client
      .send(
        http.Request(method, uri(path))
          ..followRedirects = false
          ..maxRedirects = 0
          ..headers.addAll({
            'Accept': 'application/json',
            if (rawBody != null)
              'Content-Type': contentType!
            else if (body != null)
              'Content-Type': 'application/json',
            if (token != null) 'Authorization': 'Bearer $token',
            'Idempotency-Key': ?key,
          })
          ..bodyBytes = rawBody ?? utf8.encode(body ?? ''),
      )
      .then(http.Response.fromStream)
      .timeout(const Duration(seconds: 15));
  dynamic decode(http.Response r) {
    if (r.statusCode == 204) return <String, dynamic>{};
    try {
      return jsonDecode(r.body);
    } catch (_) {
      throw const ApiFailure('SERVER_UNAVAILABLE');
    }
  }

  Future<void> _revokeCredentials(String? refresh, String? access) async {
    if (refresh == null && access == null) return;
    try {
      final r = await _send(
        'auth/logout',
        method: 'POST',
        token: refresh == null ? access : null,
        body: jsonEncode({'refreshToken': ?refresh}),
      );
      if (r.statusCode == 401 && refresh != null && access != null) {
        await _send('auth/logout', method: 'POST', token: access, body: '{}');
      }
    } catch (_) {
      /* No token is logged or retained. */
    }
  }

  Future<void> _revokePair(Map<String, dynamic> pair) async {
    final refresh = pair['refreshToken'], access = pair['accessToken'];
    await _revokeCredentials(
      refresh is String ? refresh : null,
      access is String ? access : null,
    );
  }

  Future<void> _accept(Map<String, dynamic> pair, int epoch) async {
    if (epoch != _epoch) {
      await _revokePair(pair);
      throw const ApiFailure('SESSION_EXPIRED');
    }
    final refresh = pair['refreshToken'], access = pair['accessToken'];
    if (refresh is! String || access is! String) {
      throw const ApiFailure('SERVER_UNAVAILABLE');
    }
    try {
      await credentials.write(refresh);
    } catch (_) {
      await _revokePair(pair);
      throw const ApiFailure('SECURE_STORAGE_UNAVAILABLE');
    }
    if (epoch != _epoch) {
      try {
        if (await credentials.read() == refresh) {
          await credentials.delete();
        }
      } catch (_) {}
      await _revokePair(pair);
      throw const ApiFailure('SESSION_EXPIRED');
    }
    _refresh = refresh;
    _access = access;
  }

  Future<void> _clear({String? reason}) async {
    _sessionEndCode = reason;
    _epoch++;
    // Invalidating the login epoch also releases its lifecycle ownership.
    // A late completion cannot clear a newer login because login() fences finally.
    _loginInFlight = false;
    _sessionVersion = 0;
    _refreshFlight = null;
    _refreshEpoch = _epoch;
    _access = null;
    _refresh = null;
    actor = null;
    pending = null;
    try {
      await credentials.delete();
    } finally {
      notifyListeners();
    }
  }

  Future<void> _rollbackSession(int epoch) async {
    if (epoch != _epoch) return;
    final refresh = _refresh, access = _access;
    try {
      await _clear();
    } catch (_) {}
    await _revokeCredentials(refresh, access);
  }

  Future<void> login(String email, String password) async {
    final previousRefresh = _refresh, previousAccess = _access;
    final epoch = ++_epoch;
    _loginInFlight = true;
    _sessionVersion = 0;
    _refreshFlight = null;
    _refreshEpoch = epoch;
    _access = null;
    _refresh = null;
    actor = null;
    pending = null;
    logoutUnconfirmed = false;
    _sessionEndCode = null;
    try {
      // RE-E-05: Always clear any leftover stored refresh token (e.g., from an
      // offline cold start) so a subsequent restore() can never race with login().
      try {
        await credentials.delete();
      } catch (_) {}
      if (previousRefresh != null || previousAccess != null) {
        unawaited(_revokeCredentials(previousRefresh, previousAccess));
      }
      final r = await _send(
        'auth/login',
        method: 'POST',
        body: jsonEncode({'email': email.trim(), 'password': password}),
      );
      if (r.statusCode != 200) {
        if (epoch != _epoch) throw const ApiFailure('SESSION_EXPIRED');
        if (r.statusCode == 429) throw const ApiFailure('RATE_LIMITED');
        if (r.statusCode >= 500 ||
            (r.statusCode >= 300 && r.statusCode < 400)) {
          throw const ApiFailure('SERVER_UNAVAILABLE');
        }
        throw const ApiFailure('SIGN_IN_DENIED');
      }
      // Always route 200 responses through _accept() so a stale login revokes its minted pair.
      await _accept(Map<String, dynamic>.from(decode(r)), epoch);
      try {
        await _loadActor(epoch);
      } on ApiFailure catch (e) {
        if (e.code != 'MOBILE_ROLE_UNSUPPORTED') {
          await _rollbackSession(epoch);
        }
        rethrow;
      } catch (_) {
        await _rollbackSession(epoch);
        rethrow;
      }
    } finally {
      if (epoch == _epoch) _loginInFlight = false;
    }
  }

  Future<void> _loadActor(int epoch) async {
    final me = Map<String, dynamic>.from(await get('me'));
    if (epoch != _epoch) throw const ApiFailure('SESSION_EXPIRED');
    if (!['CLIENT', 'COACH'].contains(me['role'])) {
      await logout();
      throw const ApiFailure('MOBILE_ROLE_UNSUPPORTED');
    }
    actor = me;
    notifyListeners();
  }

  Future<void> restore() async {
    if (signedIn || _loginInFlight) return;
    final existing = _restoreFlight;
    if (existing != null) return existing;
    final flight = _performRestore();
    _restoreFlight = flight;
    try {
      await flight;
    } finally {
      if (identical(_restoreFlight, flight)) _restoreFlight = null;
    }
  }

  Future<void> _performRestore() async {
    if (signedIn || _loginInFlight) return;
    final epoch = ++_epoch;
    final stored = await credentials.read();
    if (epoch != _epoch || _loginInFlight || stored == null) return;
    // Probe server reachability before consuming single-use refresh authority so
    // an offline cold start preserves the stored refresh token (F-19).
    try {
      final probe = await _send('health');
      if (epoch != _epoch || _loginInFlight) return;
      if (probe.statusCode < 200 ||
          probe.statusCode >= 500 ||
          (probe.statusCode >= 300 && probe.statusCode < 400)) {
        throw const ApiFailure('SERVER_UNAVAILABLE');
      }
    } on ApiFailure {
      rethrow;
    } catch (_) {
      throw const ApiFailure('SERVER_UNAVAILABLE');
    }
    try {
      if (epoch != _epoch || _loginInFlight) return;
      _refresh = stored;
      await _rotate();
      if (epoch != _epoch || _loginInFlight) return;
      await _loadActor(epoch);
    } catch (_) {
      if (epoch == _epoch && !_loginInFlight) {
        await _clear(reason: 'SESSION_EXPIRED');
      }
      rethrow;
    }
  }

  Future<void> revalidateSession() async {
    if (!signedIn) return;
    final epoch = _epoch;
    try {
      await _loadActor(epoch);
      if (epoch == _epoch && signedIn) {
        _sessionVersion++;
        notifyListeners();
      }
    } on ApiFailure catch (e) {
      if (epoch == _epoch &&
          const [
            'SESSION_EXPIRED',
            'FORBIDDEN',
            'UNAUTHENTICATED',
          ].contains(e.code)) {
        await _clear(reason: 'SESSION_EXPIRED');
      }
    } catch (_) {
      /* Preserve session on transient offline resume; next action rechecks. */
    }
  }

  Future<void> _rotate() {
    final epoch = _epoch;
    final flight = _refreshFlight;
    if (flight != null && _refreshEpoch == epoch) return flight;
    final future = _performRotation(epoch);
    _refreshFlight = future;
    _refreshEpoch = epoch;
    return future.whenComplete(() {
      if (identical(_refreshFlight, future)) _refreshFlight = null;
    });
  }

  Future<void> _performRotation(int epoch) async {
    final token = _refresh;
    if (epoch != _epoch || token == null) {
      throw const ApiFailure('SESSION_EXPIRED');
    }
    _refresh = null;
    // Persist consumption before sending. Ambiguous refresh is never replayed after restart.
    try {
      await credentials.delete();
      final r = await _send(
        'auth/refresh',
        method: 'POST',
        body: jsonEncode({'refreshToken': token}),
      );
      if (r.statusCode != 200) throw const ApiFailure('SESSION_EXPIRED');
      await _accept(Map<String, dynamic>.from(decode(r)), epoch);
    } catch (_) {
      if (epoch == _epoch) await _clear(reason: 'SESSION_EXPIRED');
      rethrow;
    }
  }

  Future<dynamic> _request(
    String path, {
    String method = 'GET',
    String? body,
    String? key,
    Uint8List? rawBody,
    String? contentType,
    bool binary = false,
  }) async {
    final epoch = _epoch, sent = _access;
    if (sent == null) throw const ApiFailure('SESSION_EXPIRED');
    var r = await _send(
      path,
      method: method,
      body: body,
      token: sent,
      key: key,
      rawBody: rawBody,
      contentType: contentType,
    );
    if (epoch != _epoch) throw const ApiFailure('SESSION_EXPIRED');
    if (r.statusCode == 401) {
      if (_access == sent) await _rotate();
      if (epoch != _epoch || _access == null) {
        throw const ApiFailure('SESSION_EXPIRED');
      }
      r = await _send(
        path,
        method: method,
        body: body,
        token: _access,
        key: key,
        rawBody: rawBody,
        contentType: contentType,
      );
    }
    if (epoch != _epoch) throw const ApiFailure('SESSION_EXPIRED');
    if (r.statusCode == 401) {
      await _clear(reason: 'SESSION_EXPIRED');
      throw const ApiFailure('SESSION_EXPIRED');
    }
    if (r.statusCode < 200 ||
        r.statusCode >= 500 ||
        (r.statusCode >= 300 && r.statusCode < 400)) {
      throw const ApiFailure('SERVER_UNAVAILABLE');
    }
    if (r.statusCode == 429) throw const ApiFailure('RATE_LIMITED');
    if (binary && r.statusCode >= 200 && r.statusCode < 300) return r.bodyBytes;
    final data = decode(r);
    if (r.statusCode >= 400) {
      throw ApiFailure(
        data is Map && data['code'] is String
            ? data['code'] as String
            : 'SERVER_UNAVAILABLE',
      );
    }
    return data;
  }

  Future<dynamic> get(String path) => _request(path);
  Future<dynamic> command(String path, Map<String, dynamic> body) async {
    if (pending != null) throw const ApiFailure('PENDING_COMMAND');
    pending = PendingCommand(path, body);
    notifyListeners();
    return retry();
  }

  Future<dynamic> uploadEvidence(
    String disputeId,
    Uint8List bytes,
    String mediaType,
  ) async {
    if (pending != null) throw const ApiFailure('PENDING_COMMAND');
    if (bytes.isEmpty ||
        bytes.length > 5242880 ||
        !['image/png', 'image/jpeg', 'application/pdf'].contains(mediaType)) {
      throw const ApiFailure('INVALID_DISPUTE_EVIDENCE');
    }
    if (!RegExp(r'^[0-9a-fA-F-]{36}$').hasMatch(disputeId)) {
      throw const ApiFailure('INVALID_PATH');
    }
    pending = PendingCommand.binary(
      'attendance-policy/disputes/$disputeId/evidence',
      bytes,
      mediaType,
    );
    notifyListeners();
    return retry();
  }

  Future<Uint8List> evidence(String id) async {
    if (!RegExp(r'^[0-9a-fA-F-]{36}$').hasMatch(id)) {
      throw const ApiFailure('INVALID_PATH');
    }
    return await _request('attendance-policy/evidence/$id', binary: true)
        as Uint8List;
  }

  bool _sending = false;
  Future<dynamic> retry() async {
    if (_sending) throw const ApiFailure('REQUEST_BUSY');
    final intent = pending;
    if (intent == null) return null;
    _sending = true;
    try {
      final result = await _request(
        intent.path,
        method: 'POST',
        body: intent.body,
        key: intent.key,
        rawBody: intent.rawBody,
        contentType: intent.contentType,
      );
      if (identical(pending, intent)) pending = null;
      return result;
    } on ApiFailure catch (e) {
      if (![
            'SERVER_UNAVAILABLE',
            'DASHBOARD_UNAVAILABLE',
            'RETRY_TRANSACTION',
            'RATE_LIMITED',
          ].contains(e.code) &&
          identical(pending, intent)) {
        pending = null;
      }
      rethrow;
    } catch (_) {
      throw const ApiFailure('CONNECTION_INTERRUPTED');
    } finally {
      _sending = false;
      notifyListeners();
    }
  }

  Future<bool> registrationAvailable() async {
    final response = await _send('auth/registration-policy');
    if (response.statusCode != 200) {
      throw const ApiFailure('SERVER_UNAVAILABLE');
    }
    final data = jsonDecode(response.body);
    if (data is! Map || data['registrationEnabled'] is! bool) {
      throw const ApiFailure('SERVER_UNAVAILABLE');
    }
    return data['registrationEnabled'] as bool;
  }

  Future<void> requestRegistration(String email, String displayName) async {
    final response = await _send(
      'auth/register',
      method: 'POST',
      body: jsonEncode({
        'email': email.trim(),
        'displayName': displayName.trim(),
      }),
    );
    if (response.statusCode == 202) return;
    if (response.statusCode == 400) throw const ApiFailure('INVALID_INPUT');
    if (response.statusCode == 429) throw const ApiFailure('RATE_LIMITED');
    throw const ApiFailure('SERVER_UNAVAILABLE');
  }

  Future<void> requestRecovery(String email) async {
    final http.Response r;
    try {
      r = await _send(
        'auth/request-password-reset',
        method: 'POST',
        body: jsonEncode({'email': email.trim()}),
      );
    } on ApiFailure {
      rethrow;
    } catch (_) {
      throw const ApiFailure('SERVER_UNAVAILABLE');
    }
    if (r.statusCode == 202) return;
    if (r.statusCode == 400) throw const ApiFailure('INVALID_EMAIL');
    if (r.statusCode == 401) throw const ApiFailure('SESSION_EXPIRED');
    if (r.statusCode == 403) throw const ApiFailure('FORBIDDEN');
    if (r.statusCode == 429) throw const ApiFailure('RATE_LIMITED');
    throw const ApiFailure('SERVER_UNAVAILABLE');
  }

  Future<void> logout() async {
    final access = _access, refresh = _refresh;
    bool storageCleared = true;
    try {
      await _clear();
    } catch (_) {
      storageCleared = false;
    }
    if (access == null && refresh == null) {
      logoutUnconfirmed = logoutUnconfirmed || !storageCleared;
      notifyListeners();
      return;
    }
    logoutUnconfirmed = false;
    try {
      // Prefer refreshToken so sessions idle >= 5 minutes (expired access JWT)
      // still revoke cleanly on the server; fall back to access token on 401.
      final r = await _send(
        'auth/logout',
        method: 'POST',
        token: refresh == null ? access : null,
        body: jsonEncode({'refreshToken': ?refresh}),
      );
      if (r.statusCode == 204) {
        logoutUnconfirmed = false;
      } else if (r.statusCode == 401 && refresh != null && access != null) {
        final fallback = await _send(
          'auth/logout',
          method: 'POST',
          token: access,
          body: '{}',
        );
        logoutUnconfirmed = fallback.statusCode != 204;
      } else {
        logoutUnconfirmed = true;
      }
    } catch (_) {
      logoutUnconfirmed = true;
    }
    logoutUnconfirmed = logoutUnconfirmed || !storageCleared;
    notifyListeners();
  }

  @override
  void dispose() {
    client.close();
    super.dispose();
  }
}
