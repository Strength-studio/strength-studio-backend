import 'account_lifecycle.dart';

import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'strings.dart';
import 'coach.dart';
import 'design_system.dart';
import 'client.dart';
import 'language.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  const server = String.fromEnvironment('API_BASE_URL');
  StudioApi? api;
  try {
    final base = Uri.parse(server);
    api = StudioApi(
      base: base,
      credentials: SecureCredentials(base.toString()),
      allowLocalHttp: kDebugMode,
    );
  } catch (_) {
    /* Configuration is shown safely, without an invented server. */
  }
  runApp(StudioApp(api: api, languagePreferences: SecureLanguagePreferences()));
}

class StudioApp extends StatefulWidget {
  const StudioApp({
    super.key,
    this.api,
    this.initialLocale,
    this.languagePreferences,
  });
  final StudioApi? api;
  final Locale? initialLocale;
  final LanguagePreferences? languagePreferences;
  @override
  State<StudioApp> createState() => _StudioAppState();
}

class _StudioAppState extends State<StudioApp> with WidgetsBindingObserver {
  late final StudioLanguage language;
  final messenger = GlobalKey<ScaffoldMessengerState>();
  bool languageFailureShown = false;
  bool get ar => language.code == 'ar';
  bool restoring = false,
      obscured = false,
      _restoreInFlight = false,
      _loginInteracted = false;
  Object? error;
  @override
  void initState() {
    super.initState();
    language = StudioLanguage(
      (widget.initialLocale ??
                      WidgetsBinding.instance.platformDispatcher.locale)
                  .languageCode ==
              'ar'
          ? 'ar'
          : 'en',
      widget.languagePreferences,
    )..addListener(languageChanged);
    if (widget.initialLocale == null) language.restore();
    WidgetsBinding.instance.addObserver(this);
    widget.api?.addListener(changed);
    restoring = widget.api != null && !widget.api!.signedIn;
    if (restoring) unawaited(restore());
  }

  @override
  void didUpdateWidget(covariant StudioApp oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.api != widget.api) {
      oldWidget.api?.removeListener(changed);
      widget.api?.addListener(changed);
      _loginInteracted = false;
      error = null;
      restoring = widget.api != null && !widget.api!.signedIn;
      if (restoring) unawaited(restore());
    }
  }

  void languageChanged() {
    if (!mounted) return;
    setState(() {});
    if (language.saveFailed && !languageFailureShown) {
      languageFailureShown = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        messenger.currentState?.showSnackBar(
          SnackBar(
            content: Text(
              Copy(ar).t(
                'Language changed for this session. The device preference could not be saved.',
                'تم تغيير لغة الجلسة. تعذر حفظ تفضيل الجهاز.',
              ),
            ),
          ),
        );
      });
    }
    if (!language.saveFailed) languageFailureShown = false;
  }

  void changed() {
    if (mounted) {
      setState(() {
        if (widget.api?.signedIn == true) {
          error = null;
          _loginInteracted = false;
        }
      });
    }
  }

  Future<void> restore() async {
    if (widget.api == null ||
        widget.api!.signedIn ||
        widget.api!.loginInFlight) {
      if (mounted && restoring) {
        setState(() => restoring = false);
      } else {
        restoring = false;
      }
      return;
    }
    // ADV-10 / RE-E-05: Guard against concurrent restore() calls from rapid app resume events
    // and never overwrite an active login attempt.
    if (_restoreInFlight) return;
    _restoreInFlight = true;
    if (mounted && !restoring) setState(() => restoring = true);
    try {
      await widget.api?.restore();
      if (widget.api?.loginInFlight != true) error = null;
    } catch (e) {
      if (widget.api?.signedIn != true && widget.api?.loginInFlight != true) {
        error = e;
      }
    } finally {
      _restoreInFlight = false;
      if (mounted) setState(() => restoring = false);
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (!mounted) return;
    setState(() => obscured = state != AppLifecycleState.resumed);
    if (state == AppLifecycleState.resumed && widget.api != null) {
      if (widget.api!.signedIn) {
        unawaited(widget.api!.revalidateSession());
      } else if (!_restoreInFlight &&
          !restoring &&
          !_loginInteracted &&
          !widget.api!.loginInFlight &&
          error == const ApiFailure('SERVER_UNAVAILABLE')) {
        unawaited(restore());
      }
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.api?.removeListener(changed);
    language.removeListener(languageChanged);
    language.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy(ar);
    return MaterialApp(
      key: ValueKey(
        '${widget.api?.actor?['id'] ?? 'signed-out'}:${widget.api?.actor?['role'] ?? ''}',
      ),
      builder: (context, child) => Stack(
        children: [
          if (child != null)
            ExcludeFocus(
              excluding: obscured,
              child: Offstage(offstage: obscured, child: child),
            ),
          if (obscured)
            const Positioned.fill(
              child: AbsorbPointer(child: ColoredBox(color: StudioTokens.ink)),
            ),
        ],
      ),
      scaffoldMessengerKey: messenger,
      debugShowCheckedModeBanner: false,
      title: 'Strength Studio',
      locale: Locale(ar ? 'ar' : 'en'),
      supportedLocales: const [Locale('en'), Locale('ar')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      theme: studioTheme(),
      home: widget.api == null
          ? Scaffold(
              body: Center(
                child: Padding(
                  padding: StudioTokens.pagePadding,
                  child: StudioEmpty(
                    message: copy.error(
                      const ApiFailure('SERVER_NOT_CONFIGURED'),
                    ),
                  ),
                ),
              ),
            )
          : restoring
          ? Scaffold(
              body: Center(
                child: Padding(
                  padding: StudioTokens.pagePadding,
                  child: StudioLoading(
                    label: copy.t('Restoring session', 'استعادة الجلسة'),
                  ),
                ),
              ),
            )
          : widget.api!.signedIn
          ? HomeShell(
              key: ValueKey(widget.api!.actor!['id']),
              api: widget.api!,
              copy: copy,
              onLanguage: language.toggle,
            )
          : Login(
              api: widget.api!,
              copy: copy,
              onLanguage: language.toggle,
              onInteraction: () => _loginInteracted = true,
              initialError:
                  error ??
                  (widget.api!.sessionEndCode == null
                      ? null
                      : ApiFailure(widget.api!.sessionEndCode!)),
            ),
    );
  }
}

class Login extends StatefulWidget {
  const Login({
    super.key,
    required this.api,
    required this.copy,
    required this.onLanguage,
    this.onInteraction,
    this.initialError,
  });
  final StudioApi api;
  final Copy copy;
  final VoidCallback onLanguage;
  final VoidCallback? onInteraction;
  final Object? initialError;
  @override
  State<Login> createState() => _LoginState();
}

class _LoginState extends State<Login> {
  final email = TextEditingController(), password = TextEditingController();
  bool busy = false;
  bool recoveryRecorded = false;
  Object? error;
  @override
  void initState() {
    super.initState();
    error = widget.initialError;
    email.addListener(_markInteracted);
    password.addListener(_markInteracted);
  }

  void _markInteracted() {
    if (email.text.isNotEmpty || password.text.isNotEmpty) {
      widget.onInteraction?.call();
    }
  }

  @override
  void didUpdateWidget(covariant Login oldWidget) {
    super.didUpdateWidget(oldWidget);
    // ADV-10 / RE-E-05: Only push updated session/restore errors when semantically changed
    // (ApiFailure now implements value equality, so rebuilds never clobber active login/recovery state).
    if (widget.initialError != oldWidget.initialError &&
        widget.initialError != null &&
        !busy) {
      error = widget.initialError;
    }
  }

  @override
  void dispose() {
    email.removeListener(_markInteracted);
    password.removeListener(_markInteracted);
    email.dispose();
    password.dispose();
    super.dispose();
  }

  Future<void> login() async {
    final trimmedEmail = email.text.trim();
    if (trimmedEmail.isEmpty ||
        !trimmedEmail.contains('@') ||
        trimmedEmail.contains(' ')) {
      setState(() {
        error = const ApiFailure('INVALID_EMAIL');
        recoveryRecorded = false;
      });
      return;
    }
    if (password.text.isEmpty) {
      setState(() {
        error = const ApiFailure('PASSWORD_REQUIRED');
        recoveryRecorded = false;
      });
      return;
    }
    setState(() {
      busy = true;
      error = null;
      recoveryRecorded = false;
    });
    try {
      await widget.api.login(trimmedEmail, password.text);
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      password.clear();
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.copy;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Strength Studio'),
        actions: [
          TextButton(
            onPressed: widget.onLanguage,
            child: Text(c.ar ? 'English' : 'العربية'),
          ),
        ],
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: StudioTokens.formWidth),
          child: SingleChildScrollView(
            padding: StudioTokens.pagePadding,
            child: AutofillGroup(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: StudioLogo(),
                  ),
                  const SizedBox(height: StudioTokens.xxl),
                  StudioSection(
                    c.t('Welcome back', 'مرحباً بعودتك'),
                    subtitle: c.t(
                      'Your strength. Your space.',
                      'قوتك. مساحتك.',
                    ),
                  ),
                  const SizedBox(height: 20),
                  if (error != null)
                    StudioNotice(
                      message: c.error(error!),
                      tone: StudioTone.error,
                    ),
                  if (widget.api.logoutUnconfirmed)
                    Text(
                      c.t(
                        'Sign-out could not be fully confirmed. Check connectivity and device storage before sharing this device.',
                        'تعذر تأكيد اكتمال تسجيل الخروج. تحقق من الاتصال وتخزين الجهاز قبل مشاركته.',
                      ),
                    ),
                  StudioField(
                    controller: email,
                    label: c.t('Email', 'البريد الإلكتروني'),
                    enabled: !busy,
                    autofillHints: const [AutofillHints.username],
                    keyboardType: TextInputType.emailAddress,
                    textInputAction: TextInputAction.next,
                  ),
                  const SizedBox(height: StudioTokens.lg),
                  StudioField(
                    controller: password,
                    label: c.t('Password', 'كلمة المرور'),
                    enabled: !busy,
                    password: true,
                    showPasswordLabel: c.t(
                      'Show password',
                      'إظهار كلمة المرور',
                    ),
                    hidePasswordLabel: c.t(
                      'Hide password',
                      'إخفاء كلمة المرور',
                    ),
                    autofillHints: const [AutofillHints.password],
                    textInputAction: TextInputAction.done,
                    onSubmitted: (_) {
                      if (!busy) login();
                    },
                  ),
                  const SizedBox(height: 20),
                  FilledButton(
                    onPressed: busy ? null : login,
                    child: Text(
                      busy
                          ? c.t('Signing in…', 'جارٍ تسجيل الدخول…')
                          : c.t('Sign in', 'تسجيل الدخول'),
                    ),
                  ),
                  TextButton(
                    onPressed: busy
                        ? null
                        : () => Navigator.push(
                            context,
                            MaterialPageRoute<void>(
                              builder: (_) =>
                                  ClientRegistration(api: widget.api),
                            ),
                          ),
                    child: Text(
                      c.t('Create a Client account', 'إنشاء حساب عميل'),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    c.t(
                      'Use your verified studio account. Ask the studio to complete your invitation or use its secure recovery page if you need a new password.',
                      'استخدم حسابك الموثق. تواصل مع الاستوديو لإكمال الدعوة أو استخدم صفحة الاسترداد الآمنة لتغيير كلمة المرور.',
                    ),
                  ),
                  TextButton(
                    onPressed: busy
                        ? null
                        : () async {
                            // ADV-14: Validate email locally before submitting recovery request.
                            final trimmedEmail = email.text.trim();
                            if (trimmedEmail.isEmpty ||
                                !trimmedEmail.contains('@') ||
                                trimmedEmail.contains(' ')) {
                              setState(() {
                                error = const ApiFailure('INVALID_EMAIL');
                                recoveryRecorded = false;
                              });
                              return;
                            }
                            setState(() {
                              busy = true;
                              error = null;
                              recoveryRecorded = false;
                            });
                            try {
                              await widget.api.requestRecovery(trimmedEmail);
                              if (mounted) {
                                setState(() => recoveryRecorded = true);
                              }
                            } catch (e) {
                              if (mounted) setState(() => error = e);
                            } finally {
                              if (mounted) setState(() => busy = false);
                            }
                          },
                    child: Text(
                      c.t(
                        'Request password recovery',
                        'طلب استرداد كلمة المرور',
                      ),
                    ),
                  ),
                  if (recoveryRecorded)
                    StudioNotice(
                      message: c.t(
                        'Recovery request recorded. Contact the studio for approved recovery instructions.',
                        'تم تسجيل طلب الاسترداد. تواصل مع الاستوديو للحصول على التعليمات المعتمدة.',
                      ),
                      tone: StudioTone.success,
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class HomeShell extends StatelessWidget {
  const HomeShell({
    super.key,
    required this.api,
    required this.copy,
    required this.onLanguage,
  });
  final StudioApi api;
  final Copy copy;
  final VoidCallback onLanguage;
  @override
  Widget build(BuildContext context) => api.actor!['role'] == 'COACH'
      ? CoachHome(api: api, copy: copy, onLanguage: onLanguage)
      : ClientHome(api: api, copy: copy, onLanguage: onLanguage);
}
