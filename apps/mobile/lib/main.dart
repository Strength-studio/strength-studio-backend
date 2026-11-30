import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'strings.dart';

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
  const StudioApp({super.key, this.api});
  final StudioApi? api;
  @override
  State<StudioApp> createState() => _StudioAppState();
}

class _StudioAppState extends State<StudioApp> with WidgetsBindingObserver {
  bool ar = false, restoring = true, obscured = false;
  Object? error;
  @override
  void initState() {
    super.initState();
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
      debugShowCheckedModeBanner: false,
      title: 'Strength Studio',
      locale: Locale(ar ? 'ar' : 'en'),
      supportedLocales: const [Locale('en'), Locale('ar')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xff307e70),
          brightness: Brightness.dark,
        ),
        useMaterial3: true,
      ),
      home: obscured
          ? const Scaffold(body: SizedBox.expand())
          : widget.api == null
          ? Scaffold(
              body: Center(
                child: Text(
                  copy.error(const ApiFailure('SERVER_NOT_CONFIGURED')),
                ),
              ),
            )
          : restoring
          ? Scaffold(
              body: Center(
                child: Semantics(
                  label: copy.t('Restoring session', 'استعادة الجلسة'),
                  child: const CircularProgressIndicator(),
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
          constraints: const BoxConstraints(maxWidth: 480),
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: AutofillGroup(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    c.t('Welcome back', 'مرحباً بعودتك'),
                    style: Theme.of(context).textTheme.headlineMedium,
                  ),
                  const SizedBox(height: 20),
                  if (error != null)
                    Text(
                      c.error(error!),
                      semanticsLabel: c.error(error!),
                      style: TextStyle(
                        color: Theme.of(context).colorScheme.error,
                      ),
                    ),
                  if (widget.api.logoutUnconfirmed)
                    Text(
                      c.t(
                        'Signed out on this device. Server sign-out could not be confirmed while offline.',
                        'تم تسجيل الخروج من الجهاز. تعذر تأكيد الخروج من الخادم أثناء انقطاع الاتصال.',
                      ),
                    ),
                  TextField(
                    controller: email,
                    enabled: !busy,
                    autofillHints: const [AutofillHints.username],
                    keyboardType: TextInputType.emailAddress,
                    decoration: InputDecoration(
                      labelText: c.t('Email', 'البريد الإلكتروني'),
                    ),
                  ),
                  TextField(
                    controller: password,
                    enabled: !busy,
                    obscureText: true,
                    autofillHints: const [AutofillHints.password],
                    decoration: InputDecoration(
                      labelText: c.t('Password', 'كلمة المرور'),
                    ),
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
                  if (notice != null) Text(notice!),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

typedef Json = Map<String, dynamic>;
List<Json> items(dynamic data) =>
    (data is Map ? data['items'] as List? : data as List?)
        ?.map((r) => Map<String, dynamic>.from(r as Map))
        .toList() ??
    [];

class Records extends StatefulWidget {
  const Records({
    super.key,
    required this.api,
    required this.path,
    required this.copy,
    required this.row,
  });
  final StudioApi api;
  final String path;
  final Copy copy;
  final Widget Function(Json) row;
  @override
  State<Records> createState() => _RecordsState();
}

class _RecordsState extends State<Records> {
  List<Json> rows = [];
  String? next;
  Object? error;
  bool busy = true;
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void didUpdateWidget(covariant Records old) {
    super.didUpdateWidget(old);
    if (old.path != widget.path) load();
  }

  Future<void> load({bool more = false}) async {
    setState(() => busy = true);
    try {
      final join = widget.path.contains('?') ? '&' : '?';
      final data = await widget.api.get(
        widget.path + (more ? '${join}after=$next' : ''),
      );
      if (!mounted) return;
      setState(() {
        rows = [if (more) ...rows, ...items(data)];
        next = data is Map ? data['nextCursor'] as String? : null;
        error = null;
      });
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.copy;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Align(
          alignment: AlignmentDirectional.centerEnd,
          child: TextButton.icon(
            onPressed: busy ? null : () => load(),
            icon: const Icon(Icons.refresh),
            label: Text(c.t('Refresh', 'تحديث')),
          ),
        ),
        if (busy) const LinearProgressIndicator(),
        if (error != null)
          Padding(
            padding: const EdgeInsets.all(12),
            child: Text(
              c.error(error!),
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          ),
        ...rows.map(widget.row),
        if (!busy && rows.isEmpty && error == null)
          Padding(
            padding: const EdgeInsets.all(24),
            child: Text(c.t('No records to show.', 'لا توجد سجلات للعرض.')),
          ),
        if (next != null)
          TextButton(
            onPressed: busy ? null : () => load(more: true),
            child: Text(c.t('Load more', 'عرض المزيد')),
          ),
      ],
    );
  }
}

class HomeShell extends StatefulWidget {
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
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int tab = 0, revision = 0;
  Object? error;
  bool busy = false;
  String finance = 'purchases';
  final refreshKey = GlobalKey();
  Copy get c => widget.copy;
  StudioApi get api => widget.api;
  Future<void> execute(String path, Json body) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      await api.command(path, body);
      if (mounted) {
        setState(() {
          revision++;
          error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> retry() async {
    setState(() => busy = true);
    try {
      await api.retry();
      if (mounted) {
        setState(() {
          revision++;
          error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<bool> confirm(String title, String message) async =>
      await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(title),
          content: Text(message),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text(c.t('Back', 'رجوع')),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(c.t('Confirm', 'تأكيد')),
            ),
          ],
        ),
      ) ??
      false;
  Future<void> detail(
    String path,
    String title,
    List<String> fields, {
    String? collection,
  }) async {
    try {
      final data = Map<String, dynamic>.from(await api.get(path));
      if (!mounted) return;
      var entries = collection == null
          ? <Json>[]
          : items({'items': data[collection]});
      String? cursor = data['nextCursor'] as String?;
      bool loading = false;
      Object? failure;
      await showDialog<void>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => AlertDialog(
            title: Text(title),
            content: SizedBox(
              width: 520,
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ...fields
                        .where((key) => data[key] != null)
                        .map(
                          (key) => Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Text(
                              '${label(key)}: ${key == 'status' ? c.status(data[key]) : data[key]}',
                            ),
                          ),
                        ),
                    ...entries.map(
                      (entry) => Card(
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Text(
                            [
                              if (entry['kind'] != null)
                                c.status(entry['kind']),
                              if (entry['units'] != null)
                                '${entry['units']} ${c.t('sessions', 'جلسات')}',
                              if (entry['amount'] != null)
                                '${entry['amount']} SAR',
                              if (entry['scheduledAmount'] != null)
                                '${c.t('Scheduled', 'المجدول')}: ${entry['scheduledAmount']} SAR',
                              if (entry['outstandingAmount'] != null)
                                '${c.t('Outstanding', 'المتبقي')}: ${entry['outstandingAmount']} SAR',
                              if (entry['effectiveDueOn'] != null)
                                entry['effectiveDueOn'],
                              if (entry['createdAt'] != null)
                                studioTime(entry['createdAt']),
                            ].join('\n'),
                          ),
                        ),
                      ),
                    ),
                    if (failure != null) Text(c.error(failure!)),
                    if (cursor != null && collection != null)
                      TextButton(
                        onPressed: loading
                            ? null
                            : () async {
                                update(() => loading = true);
                                try {
                                  final next = await api.get(
                                    '$path${path.contains('?') ? '&' : '?'}after=$cursor',
                                  );
                                  if (ctx.mounted) {
                                    update(() {
                                      entries = [
                                        ...entries,
                                        ...items({'items': next[collection]}),
                                      ];
                                      cursor = next['nextCursor'];
                                      failure = null;
                                    });
                                  }
                                } catch (e) {
                                  if (ctx.mounted) update(() => failure = e);
                                } finally {
                                  if (ctx.mounted) {
                                    update(() => loading = false);
                                  }
                                }
                              },
                        child: Text(c.t('More history', 'المزيد من السجل')),
                      ),
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: Text(c.t('Close', 'إغلاق')),
              ),
            ],
          ),
        ),
      );
    } catch (e) {
      if (mounted) setState(() => error = e);
    }
  }

  String label(String key) {
    const labels = {
      'balance': ['Remaining sessions', 'الجلسات المتبقية'],
      'allowance': ['Initial allowance', 'الجلسات الأصلية'],
      'usedSessions': ['Used sessions', 'الجلسات المستخدمة'],
      'validFrom': ['Valid from', 'صالحة من'],
      'validThrough': ['Valid through', 'صالحة حتى'],
      'status': ['Status', 'الحالة'],
      'originalAmount': ['Agreed amount (SAR)', 'المبلغ المتفق عليه (ر.س)'],
      'outstandingAmount': ['Outstanding (SAR)', 'المتبقي (ر.س)'],
      'settledAmount': ['Settled (SAR)', 'المسدد (ر.س)'],
    };
    final l = labels[key];
    return l == null ? key : l[c.ar ? 1 : 0];
  }

  Widget card(String title, List<Widget> children) => Card(
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          ...children,
        ],
      ),
    ),
  );
  Future<void> chooseSession(Json session) async {
    try {
      final data = await api.get(
        'client-workflows/sessions/${session['id']}/memberships',
      );
      if (!mounted) return;
      String? choice;
      final selected = await showDialog<String>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => AlertDialog(
            title: Text(
              c.t('Choose the exact Membership', 'اختر العضوية المحددة'),
            ),
            content: SizedBox(
              width: 480,
              child: SingleChildScrollView(
                child: Column(
                  children: items(data)
                      .map(
                        (m) => ListTile(
                          selected: choice == m['membershipId'],
                          enabled: m['eligible'] == true,
                          title: Text(
                            m['packageLabel'] ?? c.t('Membership', 'العضوية'),
                          ),
                          subtitle: Text(
                            '${m['membershipId']}\n${m['validFrom']} — ${m['validThrough']}\n${m['eligible'] == true ? c.t('Eligible', 'مؤهلة') : c.t('Not eligible for this session', 'غير مؤهلة لهذه الجلسة')}',
                          ),
                          leading: Icon(
                            choice == m['membershipId']
                                ? Icons.radio_button_checked
                                : Icons.radio_button_unchecked,
                          ),
                          onTap: m['eligible'] == true
                              ? () => update(() => choice = m['membershipId'])
                              : null,
                        ),
                      )
                      .toList(),
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: Text(c.t('Back', 'رجوع')),
              ),
              FilledButton(
                onPressed: choice == null
                    ? null
                    : () => Navigator.pop(ctx, choice),
                child: Text(c.t('Review request', 'مراجعة الطلب')),
              ),
            ],
          ),
        ),
      );
      if (selected == null || !mounted) return;
      if (await confirm(
        c.t('Request this booking?', 'طلب هذا الحجز؟'),
        '${session['sessionTypeName']}\n${studioTime(session['startsAt'])}\n${c.t('Membership', 'العضوية')}: $selected\n${c.t('Pending until Admin approval. No seat or session unit is reserved.', 'يبقى الطلب معلقاً حتى موافقة الإدارة. لا يتم حجز مقعد أو جلسة.')}',
      )) {
        await execute('client-workflows/bookings', {
          'scheduledSessionId': session['id'],
          'membershipId': selected,
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    }
  }

  Future<void> changeBooking(Json booking) async {
    final reason = TextEditingController();
    String kind = 'CANCEL', target = '';
    Json? body;
    try {
      final now = DateTime.now().toUtc(),
          until = DateTime.now().toUtc().add(const Duration(days: 30));
      final available = items(
        await api.get(
          'client-workflows/sessions?from=${Uri.encodeComponent(now.toIso8601String())}&until=${Uri.encodeComponent(until.toIso8601String())}&limit=100',
        ),
      ).where((s) => s['id'] != booking['scheduledSessionId']).toList();
      if (!mounted) return;

      body = await showDialog<Json>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => AlertDialog(
            title: Text(c.t('Request a booking change', 'طلب تعديل الحجز')),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  DropdownButtonFormField<String>(
                    initialValue: kind,
                    items: [
                      DropdownMenuItem(
                        value: 'CANCEL',
                        child: Text(c.t('Cancel request', 'طلب إلغاء')),
                      ),
                      DropdownMenuItem(
                        value: 'RESCHEDULE',
                        child: Text(
                          c.t('Reschedule request', 'طلب تغيير الموعد'),
                        ),
                      ),
                    ],
                    onChanged: (v) => update(() => kind = v!),
                  ),
                  if (kind == 'RESCHEDULE')
                    DropdownButtonFormField<String>(
                      isExpanded: true,
                      decoration: InputDecoration(
                        labelText: c.t('New session', 'الجلسة الجديدة'),
                      ),
                      items: available
                          .map(
                            (r) => DropdownMenuItem<String>(
                              value: r['id'],
                              child: Text(
                                '${r['sessionTypeName']} · ${studioTime(r['startsAt'])}',
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          )
                          .toList(),
                      onChanged: (v) => update(() => target = v ?? ''),
                    ),
                  TextField(
                    controller: reason,
                    maxLength: 500,
                    decoration: InputDecoration(
                      labelText: c.t('Reason', 'السبب'),
                    ),
                  ),
                  Text(
                    c.t(
                      'The current booking stays unchanged until Admin decides. The original Membership is retained.',
                      'يبقى الحجز الحالي دون تغيير حتى قرار الإدارة. يتم الاحتفاظ بالعضوية الأصلية.',
                    ),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: Text(c.t('Back', 'رجوع')),
              ),
              FilledButton(
                onPressed: () {
                  if (reason.text.trim().isNotEmpty &&
                      (kind != 'RESCHEDULE' || target.isNotEmpty)) {
                    Navigator.pop(ctx, {
                      'kind': kind,
                      if (kind == 'RESCHEDULE') 'targetSessionId': target,
                      'reason': reason.text.trim(),
                    });
                  }
                },
                child: Text(c.t('Review request', 'مراجعة الطلب')),
              ),
            ],
          ),
        ),
      );
    } catch (e) {
      if (mounted) setState(() => error = e);
      return;
    } finally {
      reason.dispose();
    }
    if (body != null &&
        mounted &&
        await confirm(
          c.t('Submit change request?', 'إرسال طلب التعديل؟'),
          c.t(
            'Your booking remains active until Admin approval.',
            'يبقى حجزك نشطاً حتى موافقة الإدارة.',
          ),
        )) {
      await execute('client-workflows/bookings/${booking['id']}/changes', body);
    }
  }

  Future<void> refund(Json payment) async {
    final amount = TextEditingController(), reason = TextEditingController();
    Json? body;
    try {
      body = await showDialog<Json>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(c.t('Request a refund', 'طلب استرداد')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                '${c.t('Available unapplied', 'المتاح غير المخصص')}: ${payment['availableAmount']} SAR',
              ),
              TextField(
                controller: amount,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: InputDecoration(
                  labelText: c.t('Amount (SAR)', 'المبلغ (ر.س)'),
                ),
              ),
              TextField(
                controller: reason,
                maxLength: 500,
                decoration: InputDecoration(labelText: c.t('Reason', 'السبب')),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(c.t('Back', 'رجوع')),
            ),
            FilledButton(
              onPressed: () {
                if (amount.text.isNotEmpty && reason.text.trim().isNotEmpty) {
                  Navigator.pop(ctx, {
                    'paymentId': payment['id'],
                    'bucket': 'UNAPPLIED',
                    'amount': amount.text.trim(),
                    'reason': reason.text.trim(),
                  });
                }
              },
              child: Text(c.t('Review request', 'مراجعة الطلب')),
            ),
          ],
        ),
      );
    } finally {
      amount.dispose();
      reason.dispose();
    }
    if (body != null &&
        mounted &&
        await confirm(
          c.t('Submit refund request?', 'إرسال طلب الاسترداد؟'),
          c.t(
            'Admin review is required. This request does not move money or change your Membership.',
            'يلزم قرار الإدارة. لا ينقل الطلب أموالاً ولا يغير العضوية.',
          ),
        )) {
      await execute('finance/refunds', body);
    }
  }

  Future<void> saveInboxLanguage() async {
    try {
      final p = await api.get('notifications/preferences');
      await execute('notifications/preferences', {
        'locale': c.ar ? 'ar' : 'en',
        'emailEnabled': p['emailEnabled'] == true,
      });
    } catch (e) {
      if (mounted) setState(() => error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final coach = api.actor!['role'] == 'COACH';
    final titles = [
      c.t('Home', 'الرئيسية'),
      c.t('Memberships', 'العضويات'),
      c.t('Bookings', 'الحجوزات'),
      c.t('Inbox', 'الإشعارات'),
      c.t('Finances', 'الحساب المالي'),
    ];
    return Scaffold(
      appBar: AppBar(
        title: Text(titles[tab]),
        actions: [
          TextButton(
            onPressed: widget.onLanguage,
            child: Text(c.ar ? 'English' : 'العربية'),
          ),
          IconButton(
            tooltip: c.t('Sign out', 'تسجيل الخروج'),
            onPressed: () => api.logout(),
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (error != null)
              Text(
                c.error(error!),
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            if (api.pending != null)
              FilledButton(
                onPressed: busy ? null : retry,
                child: Text(
                  c.t('Retry the saved request', 'إعادة الطلب المحفوظ'),
                ),
              ),
            if (busy) const LinearProgressIndicator(),
            if (coach)
              Text(
                c.t(
                  'Use the Coach workspace to review your assigned schedule and attendance.',
                  'استخدم مساحة المدرب لمراجعة جدولك وحضورك.',
                ),
              )
            else
              ...clientContent(titles),
          ],
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        onDestinationSelected: (v) => setState(() => tab = v),
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.home_outlined),
            label: titles[0],
          ),
          NavigationDestination(
            icon: const Icon(Icons.card_membership),
            label: titles[1],
          ),
          NavigationDestination(
            icon: const Icon(Icons.event),
            label: titles[2],
          ),
          NavigationDestination(
            icon: const Icon(Icons.notifications_outlined),
            label: titles[3],
          ),
          NavigationDestination(
            icon: const Icon(Icons.receipt_long),
            label: titles[4],
          ),
        ],
      ),
    );
  }

  List<Widget> clientContent(List<String> titles) {
    if (tab == 0) {
      return [
        Text(
          c.t('Your studio account', 'حسابك في الاستوديو'),
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        Text(api.actor!['email'] ?? ''),
        const SizedBox(height: 16),
        Text(c.t('Memberships and session balances', 'العضويات ورصيد الجلسات')),
        membershipRecords(),
        Text(c.t('Your recent bookings', 'حجوزاتك الأخيرة')),
        bookingRecords(),
      ];
    }
    if (tab == 1) return [membershipRecords()];
    if (tab == 2) {
      final now = DateTime.now().toUtc(),
          until = DateTime.now().toUtc().add(const Duration(days: 30));
      return [
        Text(
          c.t(
            'Available sessions · next 30 days',
            'الجلسات المتاحة · الثلاثون يوماً المقبلة',
          ),
        ),
        Records(
          key: ValueKey('available-$revision'),
          api: api,
          path:
              'client-workflows/sessions?from=${Uri.encodeComponent(now.toIso8601String())}&until=${Uri.encodeComponent(until.toIso8601String())}&limit=25',
          copy: c,
          row: (r) => card(r['sessionTypeName'], [
            Text(
              '${studioTime(r['startsAt'])}\n${r['coachName']}\n${c.t('Available seats', 'المقاعد المتاحة')}: ${r['availableSeats']}',
            ),
            SelectableText('${c.t('Session ID', 'معرّف الجلسة')}: ${r['id']}'),
            FilledButton(
              onPressed: busy || api.pending != null
                  ? null
                  : () => chooseSession(r),
              child: Text(
                c.t('Request with a Membership', 'طلب باستخدام عضوية'),
              ),
            ),
          ]),
        ),
        Text(c.t('Your bookings', 'حجوزاتك')),
        bookingRecords(),
        Text(c.t('Change request history', 'سجل طلبات التعديل')),
        Records(
          key: ValueKey('changes-$revision'),
          api: api,
          path: 'client-workflows/changes?limit=25',
          copy: c,
          row: (r) => card(c.status(r['status']), [
            Text(
              '${r['kind'] == 'CANCEL' ? c.t('Cancellation', 'إلغاء') : c.t('Rescheduling', 'تغيير الموعد')}\n${r['reason']}',
            ),
          ]),
        ),
      ];
    }
    if (tab == 3) {
      return [
        Records(
          key: ValueKey('inbox-$revision'),
          api: api,
          path: 'notifications?limit=25',
          copy: c,
          row: (r) => card(r['title'], [
            Text(r['text']),
            Text(studioTime(r['createdAt'])),
            TextButton(
              onPressed: busy || api.pending != null
                  ? null
                  : () => execute('notifications/${r['id']}/read', {
                      'read': r['readAt'] == null,
                    }),
              child: Text(
                r['readAt'] == null
                    ? c.t('Mark read', 'تحديد كمقروء')
                    : c.t('Mark unread', 'تحديد كغير مقروء'),
              ),
            ),
          ]),
        ),
        TextButton(
          onPressed: busy || api.pending != null ? null : saveInboxLanguage,
          child: Text(
            c.t(
              'Use this language for inbox messages',
              'استخدام هذه اللغة للإشعارات',
            ),
          ),
        ),
        Text(
          c.t('Email delivery is paused.', 'إرسال البريد الإلكتروني متوقف.'),
        ),
      ];
    }
    return [
      DropdownButtonFormField<String>(
        initialValue: finance,
        items: [
          [
            'purchases',
            c.t('Purchases and installments', 'المشتريات والأقساط'),
          ],
          ['payments', c.t('Payments', 'الدفعات')],
          ['credit-lots', c.t('Credit', 'الرصيد')],
          ['refunds', c.t('Refunds', 'الاستردادات')],
          ['history', c.t('Transaction history', 'سجل العمليات')],
        ].map((x) => DropdownMenuItem(value: x[0], child: Text(x[1]))).toList(),
        onChanged: (v) => setState(() => finance = v!),
      ),
      Records(
        key: ValueKey('finance-$finance-$revision'),
        api: api,
        path: 'finance/$finance?limit=25',
        copy: c,
        row: (r) => card(r['packageName'] ?? c.status(r['status'] ?? r['kind']), [
          if (r['requiresReview'] == true)
            Text(
              c.t(
                'This purchase needs studio review. Amounts are unavailable.',
                'تحتاج المشتريات إلى مراجعة الاستوديو. المبالغ غير متاحة.',
              ),
            )
          else
            Text(
              '${r['amount'] ?? r['balanceAmount'] ?? r['outstandingAmount'] ?? r['requestedAmount'] ?? '—'} SAR',
            ),
          if (finance == 'purchases')
            TextButton(
              onPressed: () => detail(
                'finance/purchases/${r['id']}',
                r['packageName'],
                ['originalAmount', 'settledAmount', 'outstandingAmount'],
                collection: 'installments',
              ),
              child: Text(c.t('Installment details', 'تفاصيل الأقساط')),
            ),
          if (finance == 'payments' && r['authorized'] == true)
            TextButton(
              onPressed: busy || api.pending != null ? null : () => refund(r),
              child: Text(c.t('Request a refund', 'طلب استرداد')),
            ),
          if (r['createdAt'] != null) Text(studioTime(r['createdAt'])),
        ]),
      ),
    ];
  }

  Widget membershipRecords() => Records(
    key: ValueKey('memberships-$tab-$revision'),
    api: api,
    path: 'entitlements/memberships?limit=25',
    copy: c,
    row: (r) => card(r['packageName'], [
      Text(
        '${c.status(r['status'])}\n${r['validFrom'] ?? '—'} — ${r['validThrough'] ?? '—'}',
      ),
      if (r['kind'] == 'SESSION')
        Text(
          '${c.t('Remaining / used sessions', 'الجلسات المتبقية / المستخدمة')}: ${r['balance'] ?? '—'} / ${r['usedSessions'] ?? '—'}',
        )
      else
        Text(
          c.t(
            'Time-based access · no session units',
            'عضوية زمنية · دون وحدات جلسات',
          ),
        ),
      if (r['requiresGrantReview'] == true)
        Text(
          c.t(
            'Session allowance needs studio review.',
            'يحتاج رصيد الجلسات إلى مراجعة الاستوديو.',
          ),
        ),
      TextButton(
        onPressed: () =>
            detail('entitlements/memberships/${r['id']}', r['packageName'], [
              'status',
              'validFrom',
              'validThrough',
              'allowance',
              'usedSessions',
              'balance',
            ], collection: 'entries'),
        child: Text(
          c.t('Membership and ledger history', 'العضوية وسجل الجلسات'),
        ),
      ),
    ]),
  );
  Widget bookingRecords() => Records(
    key: ValueKey('bookings-$tab-$revision'),
    api: api,
    path: 'client-workflows/bookings?limit=25',
    copy: c,
    row: (r) => card(r['sessionTypeName'], [
      Text(
        '${studioTime(r['startsAt'])}\n${r['coachName']}\n${c.status(r['status'])} · ${c.status(r['attendanceStatus'])}',
      ),
      if (['PENDING', 'CONFIRMED'].contains(r['status']) &&
          r['attendanceStatus'] != 'VERIFIED' &&
          r['sessionCancelled'] != true)
        TextButton(
          onPressed: busy || api.pending != null
              ? null
              : () => changeBooking(r),
          child: Text(
            c.t(
              'Request cancellation or rescheduling',
              'طلب إلغاء أو تغيير الموعد',
            ),
          ),
        ),
    ]),
  );
}
