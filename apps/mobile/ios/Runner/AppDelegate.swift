import Flutter
import Security
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private static let installSentinelKey = "com.strengthstudio.installInitialized.v1"

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    clearKeychainOnFreshInstall()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  private func clearKeychainOnFreshInstall() {
    let defaults = UserDefaults.standard
    if !defaults.bool(forKey: AppDelegate.installSentinelKey) {
      let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword]
      SecItemDelete(query as CFDictionary)
      defaults.set(true, forKey: AppDelegate.installSentinelKey)
    }
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
  }
}
