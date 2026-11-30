import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'strings.dart';
import 'records.dart';
import 'design_system.dart';

String canonicalAmount(String input) {
  const digits = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
  return input.trim().split('').map((c) {
    final index = digits.indexOf(c);
    return index >= 0
        ? '${index % 10}'
        : c == '٫'
        ? '.'
        : c;
  }).join();
}

bool positiveAmount(String input) =>
    RegExp(r'^(0|[1-9][0-9]{0,14})\.[0-9]{2}$').hasMatch(input) &&
    input != '0.00';

Widget clientField(String label, Widget value) => Padding(
  padding: const EdgeInsets.only(bottom: StudioTokens.md),
  child: Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        label,
        style: const TextStyle(color: StudioTokens.secondaryInk, fontSize: 14),
      ),
      value,
    ],
  ),
);
Widget clientMoney(Copy c, String label, Object? value) => clientField(
  label,
  value is String
      ? StudioAmount(value, copy: c)
      : Text(c.t('Unavailable', 'غير متاح')),
);
Widget clientDate(Copy c, String label, Object? value) =>
    clientField(label, StudioDate(value, copy: c));

Widget clientMembership(Json r, Copy c, {Widget? action}) => StudioSummary(
  title: r['packageName'] ?? c.t('Membership', 'العضوية'),
  copy: c,
  status: r['status'],
  children: [
    Text(
      r['kind'] == 'SESSION'
          ? c.t('Session package', 'باقة جلسات')
          : c.t(
              'Time-based access · no session units',
              'عضوية زمنية · دون وحدات جلسات',
            ),
    ),
    const SizedBox(height: StudioTokens.md),
    Wrap(
      spacing: StudioTokens.xl,
      children: [
        clientDate(c, c.t('Valid from', 'صالحة من'), r['validFrom']),
        clientDate(c, c.t('Valid through', 'صالحة حتى'), r['validThrough']),
      ],
    ),
    if (r['kind'] == 'SESSION') ...[
      Wrap(
        spacing: StudioTokens.xl,
        children: [
          clientField(
            c.t('Remaining sessions', 'الجلسات المتبقية'),
            Text(
              '${r['balance'] ?? '—'}',
              style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w700),
            ),
          ),
          clientField(
            c.t('Used sessions', 'الجلسات المستخدمة'),
            Text('${r['usedSessions'] ?? '—'}'),
          ),
          if (r['usableSessions'] != null)
            clientField(
              c.t('Usable now', 'المتاح حالياً'),
              Text('${r['usableSessions']}'),
            ),
        ],
      ),
      if (r['allowance'] != null)
        Text(
          '${c.t('Initial allowance', 'الجلسات الأصلية')}: ${r['allowance']}',
        ),
    ],
    if (r['requiresGrantReview'] == true)
      StudioNotice(
        message: c.t(
          'Session allowance needs studio review.',
          'يحتاج رصيد الجلسات إلى مراجعة الاستوديو.',
        ),
        tone: StudioTone.warning,
      ),
    ?action,
  ],
);

class ClientDetailPage extends StatelessWidget {
  const ClientDetailPage({
    super.key,
    required this.api,
    required this.copy,
    required this.path,
    required this.title,
    required this.kind,
  });
  final StudioApi api;
  final Copy copy;
  final String path, title, kind;
  @override
  Widget build(BuildContext context) {
    final c = copy;
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: SafeArea(
        child: ListView(
          padding: StudioTokens.pagePadding,
          children: [
            Records(
              api: api,
              path: path,
              copy: c,
              collection: kind == 'membership'
                  ? 'entries'
                  : kind == 'purchase'
                  ? 'allocations'
                  : 'entries',
              emptyMessage: c.t(
                'No history entries yet.',
                'لا توجد قيود في السجل بعد.',
              ),
              summary: (r) => Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (kind == 'membership') clientMembership(r, c),
                  if (kind == 'purchase') ...[
                    StudioSummary(
                      title: r['packageName'] ?? title,
                      copy: c,
                      children: [
                        if (r['requiresReview'] == true)
                          StudioNotice(
                            message: c.t(
                              'This purchase needs studio review. Amounts are unavailable.',
                              'تحتاج المشتريات إلى مراجعة الاستوديو. المبالغ غير متاحة.',
                            ),
                            tone: StudioTone.warning,
                          ),
                        clientMoney(
                          c,
                          c.t('Agreed amount', 'المبلغ المتفق عليه'),
                          r['originalAmount'],
                        ),
                        clientMoney(
                          c,
                          c.t('Current obligation', 'الالتزام الحالي'),
                          r['obligationAmount'],
                        ),
                        clientMoney(
                          c,
                          c.t('Settled', 'المسدد'),
                          r['settledAmount'],
                        ),
                        clientMoney(
                          c,
                          c.t('Outstanding', 'المتبقي'),
                          r['outstandingAmount'],
                        ),
                        clientMoney(
                          c,
                          c.t('Overdue', 'المتأخر'),
                          r['overdueAmount'],
                        ),
                      ],
                    ),
                    StudioSection(c.t('Installment schedule', 'جدول الأقساط')),
                    if (items({'items': r['installments']}).isEmpty)
                      StudioEmpty(
                        message: c.t(
                          'No installment schedule is recorded.',
                          'لا يوجد جدول أقساط مسجل.',
                        ),
                      ),
                    ...items({'items': r['installments']}).map(
                      (i) => StudioSummary(
                        title:
                            '${c.t('Installment', 'القسط')} ${i['sequence']}',
                        copy: c,
                        status: i['status'],
                        children: [
                          clientDate(
                            c,
                            c.t('Current due date', 'تاريخ الاستحقاق الحالي'),
                            i['effectiveDueOn'],
                          ),
                          clientDate(
                            c,
                            c.t('Original due date', 'تاريخ الاستحقاق الأصلي'),
                            i['originalDueOn'],
                          ),
                          clientMoney(
                            c,
                            c.t('Scheduled', 'المجدول'),
                            i['scheduledAmount'],
                          ),
                          clientMoney(
                            c,
                            c.t('Outstanding', 'المتبقي'),
                            i['outstandingAmount'],
                          ),
                          clientMoney(
                            c,
                            c.t('Paid', 'المدفوع'),
                            i['paidAmount'],
                          ),
                          if (items({'items': i['dueHistory']}).isNotEmpty) ...[
                            StudioSection(
                              c.t(
                                'Recent due-date changes',
                                'آخر تعديلات الاستحقاق',
                              ),
                            ),
                            ...items({'items': i['dueHistory']})
                                .map((d) => StudioDate(d['dueOn'], copy: c)),
                          ],
                        ],
                      ),
                    ),
                  ],
                  if (kind == 'refund')
                    StudioSummary(
                      title: c.t('Refund request', 'طلب الاسترداد'),
                      copy: c,
                      status: r['status'],
                      children: [
                        clientMoney(
                          c,
                          c.t('Requested', 'المطلوب'),
                          r['requestedAmount'],
                        ),
                        if (r['approvedAmount'] != null)
                          clientMoney(
                            c,
                            c.t('Approved', 'المعتمد'),
                            r['approvedAmount'],
                          ),
                        clientMoney(
                          c,
                          c.t('Actual payout', 'المبلغ المسترد فعلياً'),
                          r['actualAmount'],
                        ),
                      ],
                    ),
                  StudioSection(
                    kind == 'purchase'
                        ? c.t('Allocation history', 'سجل التخصيص')
                        : c.t('History', 'السجل'),
                  ),
                ],
              ),
              row: (r) => StudioSummary(
                title: r['kind'] != null
                    ? c.status(r['kind'])
                    : c.t('Payment allocation', 'تخصيص دفعة'),
                copy: c,
                children: [
                  if (r['units'] != null)
                    Text('${r['units']} ${c.t('sessions', 'جلسات')}'),
                  if (r['amount'] != null)
                    StudioAmount(r['amount'].toString(), copy: c),
                  StudioDate(r['createdAt'], copy: c),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class ClientChangeForm extends StatefulWidget {
  const ClientChangeForm({
    super.key,
    required this.api,
    required this.copy,
    required this.booking,
  });
  final StudioApi api;
  final Copy copy;
  final Json booking;
  @override
  State<ClientChangeForm> createState() => _ClientChangeFormState();
}

class _ClientChangeFormState extends State<ClientChangeForm> {
  final form = GlobalKey<FormState>(), reason = TextEditingController();
  String kind = 'CANCEL';
  Json? target;
  bool targetError = false;
  late final DateTime from = DateTime.now().toUtc(),
      until = from.add(const Duration(days: 30));
  @override
  void dispose() {
    reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.copy;
    return AlertDialog(
      scrollable: true,
      title: Text(c.t('Request a booking change', 'طلب تعديل الحجز')),
      content: SizedBox(
        width: StudioTokens.formWidth,
        child: Form(
          key: form,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              DropdownButtonFormField<String>(
                initialValue: kind,
                isExpanded: true,
                decoration: InputDecoration(
                  labelText: c.t('Request type', 'نوع الطلب'),
                ),
                items: [
                  DropdownMenuItem(
                    value: 'CANCEL',
                    child: Text(c.t('Cancel request', 'طلب إلغاء')),
                  ),
                  DropdownMenuItem(
                    value: 'RESCHEDULE',
                    child: Text(c.t('Reschedule request', 'طلب تغيير الموعد')),
                  ),
                ],
                onChanged: (v) => setState(() {
                  kind = v!;
                  targetError = false;
                }),
              ),
              const SizedBox(height: StudioTokens.lg),
              if (kind == 'RESCHEDULE') ...[
                StudioSection(
                  c.t('New session', 'الجلسة الجديدة'),
                  subtitle: c.t(
                    'Next 30 days · exact Membership retained',
                    'الثلاثون يوماً المقبلة · مع الاحتفاظ بالعضوية الأصلية',
                  ),
                ),
                if (target != null)
                  StudioNotice(
                    message:
                        '${c.t('Selected', 'المحدد')}: ${target!['sessionTypeName']} · ${studioTime(target!['startsAt'])}',
                  ),
                if (targetError)
                  StudioNotice(
                    message: c.t('Choose a new session.', 'اختر جلسة جديدة.'),
                    tone: StudioTone.error,
                  ),
                Records(
                  api: widget.api,
                  path:
                      'client-workflows/sessions?from=${Uri.encodeComponent(from.toIso8601String())}&until=${Uri.encodeComponent(until.toIso8601String())}&limit=25',
                  copy: c,
                  emptyMessage: c.t(
                    'No sessions in this window.',
                    'لا توجد جلسات في هذه الفترة.',
                  ),
                  row: (r) => StudioSummary(
                    title: r['sessionTypeName'],
                    copy: c,
                    children: [
                      StudioDate(r['startsAt'], copy: c),
                      StudioButton(
                        secondary: target?['id'] != r['id'],
                        label: r['id'] == widget.booking['scheduledSessionId']
                            ? c.t('Current session', 'الجلسة الحالية')
                            : target?['id'] == r['id']
                            ? c.t('Selected', 'محدد')
                            : c.t('Choose this session', 'اختيار هذه الجلسة'),
                        onPressed:
                            r['id'] == widget.booking['scheduledSessionId']
                            ? null
                            : () => setState(() {
                                target = r;
                                targetError = false;
                              }),
                      ),
                    ],
                  ),
                ),
              ],
              TextFormField(
                controller: reason,
                maxLength: 500,
                minLines: 2,
                maxLines: 4,
                decoration: InputDecoration(labelText: c.t('Reason', 'السبب')),
                validator: (v) => v == null || v.trim().isEmpty
                    ? c.t('Enter a reason.', 'اكتب السبب.')
                    : v.trim().length > 500
                    ? c.t(
                        'Use at most 500 characters.',
                        'استخدم ٥٠٠ حرف كحد أقصى.',
                      )
                    : null,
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
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(c.t('Back', 'رجوع')),
        ),
        FilledButton(
          onPressed: () {
            final valid = form.currentState!.validate();
            setState(
              () => targetError = kind == 'RESCHEDULE' && target == null,
            );
            if (valid && !targetError) {
              Navigator.pop(context, {
                'kind': kind,
                if (kind == 'RESCHEDULE') 'targetSessionId': target!['id'],
                'reason': reason.text.trim(),
              });
            }
          },
          child: Text(c.t('Review request', 'مراجعة الطلب')),
        ),
      ],
    );
  }
}

class ClientRefundForm extends StatefulWidget {
  const ClientRefundForm({
    super.key,
    required this.copy,
    required this.payment,
  });
  final Copy copy;
  final Json payment;
  @override
  State<ClientRefundForm> createState() => _ClientRefundFormState();
}

class _ClientRefundFormState extends State<ClientRefundForm> {
  final form = GlobalKey<FormState>(),
      amount = TextEditingController(),
      reason = TextEditingController();
  @override
  void dispose() {
    amount.dispose();
    reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.copy;
    return AlertDialog(
      scrollable: true,
      title: Text(c.t('Request a refund', 'طلب استرداد')),
      content: SizedBox(
        width: StudioTokens.formWidth,
        child: Form(
          key: form,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              clientMoney(
                c,
                c.t('Available unapplied', 'المتاح غير المخصص'),
                widget.payment['availableAmount'],
              ),
              TextFormField(
                controller: amount,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                textDirection: TextDirection.ltr,
                decoration: InputDecoration(
                  labelText: c.t('Amount (SAR)', 'المبلغ (ر.س)'),
                  hintText: '25.00',
                ),
                validator: (v) => positiveAmount(canonicalAmount(v ?? ''))
                    ? null
                    : c.t(
                        'Enter a positive amount with two decimal places, e.g. 25.00.',
                        'أدخل مبلغاً موجباً بمنزلتين عشريتين، مثل ٢٥٫٠٠.',
                      ),
              ),
              const SizedBox(height: StudioTokens.lg),
              TextFormField(
                controller: reason,
                maxLength: 500,
                minLines: 2,
                maxLines: 4,
                decoration: InputDecoration(labelText: c.t('Reason', 'السبب')),
                validator: (v) => v == null || v.trim().isEmpty
                    ? c.t('Enter a reason.', 'اكتب السبب.')
                    : v.trim().length > 500
                    ? c.t(
                        'Use at most 500 characters.',
                        'استخدم ٥٠٠ حرف كحد أقصى.',
                      )
                    : null,
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(c.t('Back', 'رجوع')),
        ),
        FilledButton(
          onPressed: () {
            if (form.currentState!.validate()) {
              Navigator.pop(context, {
                'paymentId': widget.payment['id'],
                'bucket': 'UNAPPLIED',
                'amount': canonicalAmount(amount.text),
                'reason': reason.text.trim(),
              });
            }
          },
          child: Text(c.t('Review request', 'مراجعة الطلب')),
        ),
      ],
    );
  }
}

class ClientSnapshot extends StatefulWidget {
  const ClientSnapshot({
    super.key,
    required this.api,
    required this.path,
    required this.copy,
    required this.builder,
  });
  final StudioApi api;
  final String path;
  final Copy copy;
  final Widget Function(Json) builder;
  @override
  State<ClientSnapshot> createState() => _ClientSnapshotState();
}

class _ClientSnapshotState extends State<ClientSnapshot> {
  Json? data;
  Object? error;
  int generation = 0;
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void didUpdateWidget(covariant ClientSnapshot old) {
    super.didUpdateWidget(old);
    if (old.path != widget.path || old.api != widget.api) load();
  }

  Future<void> load() async {
    final request = ++generation;
    setState(() {
      data = null;
      error = null;
    });
    try {
      final result = Map<String, dynamic>.from(
        await widget.api.get(widget.path),
      );
      if (mounted && request == generation) setState(() => data = result);
    } catch (e) {
      if (mounted && request == generation) setState(() => error = e);
    }
  }

  @override
  Widget build(BuildContext context) => error != null
      ? StudioNotice(
          message: widget.copy.error(error!),
          tone: StudioTone.error,
          action: StudioButton(
            label: widget.copy.t('Try again', 'حاول مجدداً'),
            secondary: true,
            onPressed: load,
          ),
        )
      : data == null
      ? StudioLoading(
          label: widget.copy.t(
            'Loading account details…',
            'جارٍ تحميل بيانات الحساب…',
          ),
        )
      : widget.builder(data!);
}

class ClientProfile extends StatefulWidget {
  const ClientProfile({
    super.key,
    required this.api,
    required this.copy,
    required this.onLanguage,
  });
  final StudioApi api;
  final Copy copy;
  final VoidCallback onLanguage;
  @override
  State<ClientProfile> createState() => _ClientProfileState();
}

class _ClientProfileState extends State<ClientProfile> {
  late bool ar = widget.copy.ar;
  bool busy = false;
  Object? error;
  String? notice;
  @override
  Widget build(BuildContext context) {
    final c = Copy(ar);
    return Scaffold(
      appBar: AppBar(
        title: Text(c.t('Profile and settings', 'الملف الشخصي والإعدادات')),
      ),
      body: SafeArea(
        child: ListView(
          padding: StudioTokens.pagePadding,
          children: [
            if (error != null)
              StudioNotice(message: c.error(error!), tone: StudioTone.error),
            if (notice != null)
              StudioNotice(message: notice!, tone: StudioTone.success),
            ClientSnapshot(
              api: widget.api,
              path: 'me/client-profile',
              copy: c,
              builder: (r) => StudioSummary(
                title:
                    r['displayName'] ??
                    c.t('Your studio account', 'حسابك في الاستوديو'),
                copy: c,
                children: [
                  clientField(
                    c.t('Email', 'البريد الإلكتروني'),
                    SelectableText(
                      r['email'] ?? '',
                      textDirection: TextDirection.ltr,
                    ),
                  ),
                  Text(
                    c.t(
                      'Contact the studio to update your profile.',
                      'تواصل مع الاستوديو لتحديث بياناتك.',
                    ),
                  ),
                ],
              ),
            ),
            StudioSection(c.t('Language', 'اللغة')),
            StudioButton(
              label: ar ? 'English' : 'العربية',
              secondary: true,
              onPressed: () {
                widget.onLanguage();
                setState(() => ar = !ar);
              },
            ),
            const SizedBox(height: StudioTokens.xl),
            StudioSection(c.t('Account security', 'أمان الحساب')),
            Text(
              c.t(
                'Recovery uses the studio’s approved process. Email delivery is paused.',
                'يستخدم الاسترداد إجراءات الاستوديو المعتمدة. إرسال البريد الإلكتروني متوقف.',
              ),
            ),
            StudioButton(
              label: c.t(
                'Request password recovery',
                'طلب استرداد كلمة المرور',
              ),
              secondary: true,
              onPressed: busy || widget.api.pending != null
                  ? null
                  : () async {
                      if (!await studioConfirm(
                        context,
                        copy: c,
                        title: c.t(
                          'Request password recovery?',
                          'طلب استرداد كلمة المرور؟',
                        ),
                        message: c.t(
                          'Record a recovery request for your current account. Contact the studio for approved instructions.',
                          'سجّل طلب استرداد لحسابك الحالي. تواصل مع الاستوديو للحصول على التعليمات المعتمدة.',
                        ),
                      )) {
                        return;
                      }
                      if (!mounted) return;
                      setState(() => busy = true);
                      try {
                        await widget.api.requestRecovery(
                          widget.api.actor!['email'],
                        );
                        if (mounted) {
                          setState(() {
                            notice = c.t(
                              'Recovery request recorded. Contact the studio for approved recovery instructions.',
                              'تم تسجيل طلب الاسترداد. تواصل مع الاستوديو للحصول على التعليمات المعتمدة.',
                            );
                            error = null;
                          });
                        }
                      } catch (e) {
                        if (mounted) setState(() => error = e);
                      } finally {
                        if (mounted) setState(() => busy = false);
                      }
                    },
            ),
            const SizedBox(height: StudioTokens.xl),
            StudioButton(
              label: c.t('Sign out', 'تسجيل الخروج'),
              onPressed: busy ? null : () => widget.api.logout(),
            ),
          ],
        ),
      ),
    );
  }
}
