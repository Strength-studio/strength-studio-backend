import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'strings.dart';
import 'design_system.dart';

class ClientRegistration extends StatefulWidget {
  const ClientRegistration({super.key, required this.api});
  final StudioApi api;
  @override
  State<ClientRegistration> createState() => _ClientRegistrationState();
}

class _ClientRegistrationState extends State<ClientRegistration> {
  final name = TextEditingController(), email = TextEditingController();
  final form = GlobalKey<FormState>();
  bool? available;
  bool busy = true, recorded = false;
  Object? error;
  Copy get c => Copy.of(context);
  @override
  void initState() {
    super.initState();
    check();
  }

  @override
  void dispose() {
    name.dispose();
    email.dispose();
    super.dispose();
  }

  Future<void> check() async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final value = await widget.api.registrationAvailable();
      if (mounted) setState(() => available = value);
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> submit() async {
    if (busy || available != true || !form.currentState!.validate()) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.api.requestRegistration(email.text, name.text);
      if (mounted) setState(() => recorded = true);
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(c.t('Create a Client account', 'إنشاء حساب عميل')),
    ),
    body: SafeArea(
      child: ListView(
        padding: StudioTokens.pagePadding,
        children: [
          if (error != null)
            StudioNotice(message: c.error(error!), tone: StudioTone.error),
          if (busy) const LinearProgressIndicator(),
          if (recorded)
            Text(
              c.t(
                'Request recorded. If your email is eligible and registration is available, follow the studio email link to verify your email and set your password, then return here to sign in.',
                'تم تسجيل الطلب. إذا كان بريدك مؤهلاً والتسجيل متاحاً، فاتبع رابط بريد الاستوديو للتحقق من البريد وتعيين كلمة المرور، ثم عد لتسجيل الدخول.',
              ),
            )
          else if (available == true)
            Form(
              key: form,
              child: Column(
                children: [
                  TextFormField(
                    controller: name,
                    enabled: !busy,
                    maxLength: 120,
                    decoration: InputDecoration(
                      labelText: c.t('Display name', 'الاسم'),
                    ),
                    validator: (v) => v == null || v.trim().isEmpty
                        ? c.t('Enter your name.', 'أدخل اسمك.')
                        : null,
                  ),
                  TextFormField(
                    controller: email,
                    enabled: !busy,
                    maxLength: 254,
                    keyboardType: TextInputType.emailAddress,
                    autofillHints: const [AutofillHints.email],
                    decoration: InputDecoration(
                      labelText: c.t('Email', 'البريد الإلكتروني'),
                    ),
                    validator: (v) =>
                        v == null || !v.trim().contains('@') || v.contains(' ')
                        ? c.t(
                            'Enter a valid email.',
                            'أدخل بريداً إلكترونياً صالحاً.',
                          )
                        : null,
                  ),
                  StudioButton(
                    label: c.t('Request registration', 'طلب التسجيل'),
                    onPressed: busy ? null : submit,
                  ),
                ],
              ),
            )
          else if (available == false)
            Text(
              c.t(
                'Self-registration is closed. Contact Studio Admin for an invitation.',
                'التسجيل الذاتي مغلق. تواصل مع مدير الاستوديو للحصول على دعوة.',
              ),
            ),
          if (!recorded && available == null && !busy)
            TextButton(
              onPressed: check,
              child: Text(
                c.t('Retry availability check', 'إعادة التحقق من التوفر'),
              ),
            ),
          TextButton(
            onPressed: busy ? null : () => Navigator.pop(context),
            child: Text(c.t('Back to sign in', 'العودة لتسجيل الدخول')),
          ),
        ],
      ),
    ),
  );
}

class AccountDeletionRequestCard extends StatefulWidget {
  const AccountDeletionRequestCard({super.key, required this.api});
  final StudioApi api;
  @override
  State<AccountDeletionRequestCard> createState() =>
      _AccountDeletionRequestCardState();
}

class _AccountDeletionRequestCardState
    extends State<AccountDeletionRequestCard> {
  Map<String, dynamic>? data;
  Object? error;
  bool busy = true;
  int generation = 0;
  late int version = widget.api.sessionVersion;
  Copy get c => Copy.of(context);
  static const path = 'me/account-deletion-request';
  @override
  void initState() {
    super.initState();
    widget.api.addListener(changed);
    load();
  }

  @override
  void dispose() {
    widget.api.removeListener(changed);
    super.dispose();
  }

  void changed() {
    if (!mounted) return;
    if (!widget.api.signedIn) {
      generation++;
      setState(() => data = null);
      return;
    }
    if (version != widget.api.sessionVersion) {
      version = widget.api.sessionVersion;
      load();
    } else {
      setState(() {});
    }
  }

  Future<void> load() async {
    final request = ++generation;
    setState(() {
      busy = true;
      data = null;
      error = null;
    });
    try {
      final result = await widget.api.get(path);
      if (mounted && request == generation) {
        setState(() => data = Map<String, dynamic>.from(result as Map));
      }
    } catch (e) {
      if (mounted && request == generation) setState(() => error = e);
    } finally {
      if (mounted && request == generation) setState(() => busy = false);
    }
  }

  Future<void> request({bool retry = false}) async {
    if (busy) return;
    if (!retry &&
        !await studioConfirm(
          context,
          copy: c,
          title: c.t('Request account deletion?', 'طلب حذف الحساب؟'),
          message: c.t(
            'Send a request to Studio Admin. Processing and retained records require the studio’s approved policy; your account remains active until processed.',
            'أرسل طلباً إلى مدير الاستوديو. تتطلب المعالجة والسجلات المحتفظ بها سياسة الاستوديو المعتمدة؛ ويبقى حسابك نشطاً حتى المعالجة.',
          ),
        )) {
      return;
    }
    if (!mounted) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (retry) {
        await widget.api.retry();
      } else {
        await widget.api.command(path, {'confirm': true});
      }
      await load();
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.api.signedIn) return const SizedBox.shrink();
    final pending = widget.api.pending?.path == path;
    final record = data?['request'];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StudioSection(c.t('Account deletion request', 'طلب حذف الحساب')),
        Text(
          c.t(
            'Studio Admin handles requests first and escalates technical work. A request or acknowledgement is not completed deletion.',
            'يتولى مدير الاستوديو الطلبات أولاً ويصعّد العمل التقني. الطلب أو الإقرار بالاستلام لا يعني اكتمال الحذف.',
          ),
        ),
        if (error != null)
          StudioNotice(message: c.error(error!), tone: StudioTone.error),
        if (record is Map) ...[
          Text(
            record['status'] == 'ACKNOWLEDGED'
                ? c.t(
                    'Studio Admin acknowledged your request.',
                    'أقر مدير الاستوديو باستلام طلبك.',
                  )
                : c.t(
                    'Your request is awaiting Studio Admin.',
                    'طلبك بانتظار مدير الاستوديو.',
                  ),
          ),
          StudioDate(record['createdAt'], copy: c),
        ] else if (data != null)
          StudioButton(
            label: c.t('Request account deletion', 'طلب حذف الحساب'),
            secondary: true,
            onPressed: busy || widget.api.pending != null ? null : request,
          ),
        if (pending)
          TextButton(
            onPressed: busy ? null : () => request(retry: true),
            child: Text(
              c.t('Retry the same request', 'إعادة محاولة الطلب نفسه'),
            ),
          ),
        if (!busy)
          TextButton(
            onPressed: load,
            child: Text(c.t('Refresh request status', 'تحديث حالة الطلب')),
          ),
      ],
    );
  }
}
