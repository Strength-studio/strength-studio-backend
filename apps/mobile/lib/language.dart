import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

abstract interface class LanguagePreferences {
  Future<String?> read();
  Future<void> write(String code);
}

class SecureLanguagePreferences implements LanguagePreferences {
  static const key = 'studio.ui.language.v1';
  final storage = const FlutterSecureStorage();
  @override
  Future<String?> read() => storage.read(key: key);
  @override
  Future<void> write(String code) => storage.write(key: key, value: code);
}

// This preference carries no account authority and is separate from credentials.
class StudioLanguage extends ChangeNotifier {
  StudioLanguage(this.code, this.preferences);
  final LanguagePreferences? preferences;
  String code;
  bool saveFailed = false, _disposed = false;
  int _generation = 0;
  Future<void> _writes = Future.value();
  Future<void> restore() async {
    final generation = _generation;
    try {
      final stored = await preferences?.read();
      if (!_disposed &&
          generation == _generation &&
          ['en', 'ar'].contains(stored)) {
        code = stored!;
        notifyListeners();
      }
    } catch (_) {
      // A device preference failure never changes authentication state.
    }
  }

  void toggle() {
    final generation = ++_generation;
    code = code == 'ar' ? 'en' : 'ar';
    final selected = code;
    saveFailed = false;
    notifyListeners();
    _writes = _writes.then((_) async {
      try {
        await preferences?.write(selected);
      } catch (_) {
        if (!_disposed && generation == _generation) {
          saveFailed = true;
          notifyListeners();
        }
      }
    });
  }

  Future<void> get settled => _writes;
  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
