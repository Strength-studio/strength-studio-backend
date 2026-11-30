import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'strings.dart';
import 'coach.dart';
import 'design_system.dart';
import 'client.dart';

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
  runApp(StudioApp(api: api));
}

class StudioApp extends StatefulWidget {
  const StudioApp({super.key, this.api, this.initialLocale});
  final StudioApi? api;
  final Locale? initialLocale;
  @override
  State<StudioApp> createState() => _StudioAppState();
}

class _StudioAppState extends State<StudioApp> with WidgetsBindingObserver {
  late bool ar;
  bool restoring = true, obscured = false;
  Object? error;
  @override
  void initState() {
    super.initState();
    ar =
        (widget.initialLocale ??
                WidgetsBinding.instance.platformDispatcher.locale)
            .languageCode ==
        'ar';
    WidgetsBinding.instance.addObserver(this);
    widget.api?.addListener(changed);
    restore();
  }

  void changed() {
    if (mounted) setState(() {});
  }

  Future<void> restore() async {
    try {
      await widget.api?.restore();
    } catch (e) {
      error = e;
    }
    if (mounted) setState(() => restoring = false);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    setState(() => obscured = state != AppLifecycleState.resumed);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.api?.removeListener(changed);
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
              onLanguage: () => setState(() => ar = !ar),
            )
          : Login(
              api: widget.api!,
              copy: copy,
              onLanguage: () => setState(() => ar = !ar),
              initialError: error,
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
    this.initialError,
  });
  final StudioApi api;
  final Copy copy;
  final VoidCallback onLanguage;
  final Object? initialError;
  @override
  State<Login> createState() => _LoginState();
}

class _LoginState extends State<Login> {
  final email = TextEditingController(), password = TextEditingController();
  bool busy = false;
  String? notice;
  Object? error;
  @override
  void initState() {
    super.initState();
    error = widget.initialError;
  }

  @override
  void dispose() {
    email.dispose();
    password.dispose();
    super.dispose();
  }

  Future<void> login() async {
    setState(() => busy = true);
    try {
      await widget.api.login(email.text, password.text);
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
                        'Signed out on this device. Server sign-out could not be confirmed while offline.',
                        'تم تسجيل الخروج من الجهاز. تعذر تأكيد الخروج من الخادم أثناء انقطاع الاتصال.',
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
                            setState(() => busy = true);
                            try {
                              await widget.api.requestRecovery(email.text);
                              if (mounted) {
                                setState(
                                  () => notice = c.t(
                                    'Recovery request recorded. Contact the studio for approved recovery instructions.',
                                    'تم تسجيل طلب الاسترداد. تواصل مع الاستوديو للحصول على التعليمات المعتمدة.',
                                  ),
                                );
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
                  if (notice != null)
                    StudioNotice(message: notice!, tone: StudioTone.success),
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
