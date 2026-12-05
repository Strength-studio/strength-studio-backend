import 'account_lifecycle.dart';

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
          : r['kind'] != 'TIME'
          ? c.t('Membership type unavailable', 'نوع العضوية غير متاح')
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

class ClientDetailPage extends StatefulWidget {
  const ClientDetailPage({
    super.key,
    required this.api,
    required this.copy,
    required this.path,
    required this.title,
    required this.kind,
    this.onLanguage,
  });
  final StudioApi api;
  final Copy copy;
  final String path, title, kind;
  final VoidCallback? onLanguage;
  @override
  State<ClientDetailPage> createState() => _ClientDetailPageState();
}

class _ClientDetailPageState extends State<ClientDetailPage> {
  int revision = 0;
  late int _lastSessionVersion = widget.api.sessionVersion;

  @override
  void initState() {
    super.initState();
    widget.api.addListener(_onApiChanged);
  }

  @override
  void didUpdateWidget(covariant ClientDetailPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.api != widget.api) {
      oldWidget.api.removeListener(_onApiChanged);
      _lastSessionVersion = widget.api.sessionVersion;
      widget.api.addListener(_onApiChanged);
    }
  }

  @override
  void dispose() {
    widget.api.removeListener(_onApiChanged);
    super.dispose();
  }

  void _onApiChanged() {
    if (!widget.api.signedIn) {
      _lastSessionVersion = widget.api.sessionVersion;
      return;
    }
    if (widget.api.sessionVersion != _lastSessionVersion) {
      _lastSessionVersion = widget.api.sessionVersion;
      if (mounted) setState(() => revision++);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = Copy.of(context);
    final api = widget.api;
    final path = widget.path;
    final title = widget.title;
    final kind = widget.kind;
    final onLanguage = widget.onLanguage;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          kind == 'membership'
              ? c.t('Membership history', 'سجل العضوية')
              : kind == 'purchase'
              ? c.t('Purchase details', 'تفاصيل الشراء')
              : c.t('Refund details', 'تفاصيل الاسترداد'),
        ),
        actions: [
          if (onLanguage != null)
            TextButton(
              onPressed: onLanguage,
              child: Text(c.ar ? 'English' : 'العربية'),
            ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: StudioTokens.pagePadding,
          children: [
            Records(
              key: ValueKey('detail-$kind-$path-$revision'),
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
                    if (items({'items': r['settlementAdjustments']})
                        .isNotEmpty) ...[
                      StudioSection(
                        c.t('Settlement adjustments', 'تعديلات التسوية'),
                      ),
                      if (r['settlementAdjustmentsHasMore'] == true)
                        Text(
                          c.t(
                            'Showing the latest 100 adjustments. The settled total includes all adjustments.',
                            'تظهر آخر 100 تعديل. يشمل إجمالي التسوية جميع التعديلات.',
                          ),
                        ),
                      ...items({'items': r['settlementAdjustments']}).map(
                        (e) => StudioSummary(
                          title: c.status(e['kind']),
                          copy: c,
                          children: [
                            if (e['amount'] != null)
                              StudioAmount(e['amount'].toString(), copy: c),
                            StudioDate(e['createdAt'], copy: c),
                          ],
                        ),
                      ),
                    ],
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

class ClientMembershipForm extends StatefulWidget {
  const ClientMembershipForm({
    super.key,
    required this.session,
    required this.memberships,
  });
  final Json session;
  final List<Json> memberships;
  @override
  State<ClientMembershipForm> createState() => _ClientMembershipFormState();
}

class _ClientMembershipFormState extends State<ClientMembershipForm>
    with StudioDraftGuard<ClientMembershipForm> {
  String? choice;
  @override
  bool get hasDraft => choice != null;
  Future<void> review() async {
    if (choice == null || reviewing) return;
    final selected = choice!;
    final c = Copy.of(context);
    setState(() => reviewing = true);
    final confirmed = await studioConfirm(
      context,
      copy: c,
      title: c.t('Request this booking?', 'طلب هذا الحجز؟'),
      message:
          '${widget.session['sessionTypeName']}\n\u2066${studioTime(widget.session['startsAt'])}\u2069\n${c.t('Membership', 'العضوية')}: \u2066$selected\u2069\n${c.t('Pending until Admin approval. No seat or session unit is reserved.', 'يبقى الطلب معلقاً حتى موافقة الإدارة. لا يتم حجز مقعد أو جلسة.')}',
    );
    if (!mounted) return;
    setState(() => reviewing = false);
    if (confirmed) Navigator.pop(context, selected);
  }

  @override
  Widget build(BuildContext context) {
    final c = Copy.of(context);
    return protectDraft(
      AlertDialog(
        title: Text(c.t('Choose the exact Membership', 'اختر العضوية المحددة')),
        content: SizedBox(
          width: StudioTokens.formWidth,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (widget.memberships.isEmpty)
                  StudioEmpty(
                    message: c.t(
                      'No Membership choices are available for this session.',
                      'لا توجد عضويات متاحة لهذه الجلسة.',
                    ),
                  ),
                ...widget.memberships.map(
                  (m) => ListTile(
                    selected: choice == m['membershipId'],
                    enabled: m['eligible'] == true && !reviewing,
                    leading: Icon(
                      choice == m['membershipId']
                          ? Icons.radio_button_checked
                          : Icons.radio_button_unchecked,
                    ),
                    title: Text(
                      m['packageLabel'] ?? c.t('Membership', 'العضوية'),
                    ),
                    subtitle: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        SelectableText(
                          m['membershipId'],
                          textDirection: TextDirection.ltr,
                        ),
                        Wrap(
                          spacing: StudioTokens.sm,
                          children: [
                            StudioDate(m['validFrom'], copy: c),
                            const Text('—'),
                            StudioDate(m['validThrough'], copy: c),
                          ],
                        ),
                        Text(
                          m['eligible'] == true
                              ? c.t('Eligible', 'مؤهلة')
                              : c.t(
                                  'Not eligible for this session',
                                  'غير مؤهلة لهذه الجلسة',
                                ),
                        ),
                      ],
                    ),
                    onTap: m['eligible'] == true && !reviewing
                        ? () => setState(() => choice = m['membershipId'])
                        : null,
                  ),
                ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: reviewing ? null : cancelDraft,
            child: Text(c.t('Back', 'رجوع')),
          ),
          FilledButton(
            onPressed: choice == null || reviewing ? null : review,
            child: Text(c.t('Review request', 'مراجعة الطلب')),
          ),
        ],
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
    this.directCancellation = false,
  });
  final StudioApi api;
  final Copy copy;
  final Json booking;
  final bool directCancellation;
  @override
  State<ClientChangeForm> createState() => _ClientChangeFormState();
}

class _ClientChangeFormState extends State<ClientChangeForm>
    with StudioDraftGuard<ClientChangeForm> {
  @override
  bool get hasDraft =>
      reason.text.isNotEmpty || kind != 'CANCEL' || target != null;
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
    final c = Copy.of(context);
    return protectDraft(
      AlertDialog(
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
                      child: Text(
                        c.t('Reschedule request', 'طلب تغيير الموعد'),
                      ),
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
                        'client-workflows/sessions?from=${Uri.encodeComponent(formatApiInstant(from))}&until=${Uri.encodeComponent(formatApiInstant(until))}&limit=25',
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
                  decoration: InputDecoration(
                    labelText: c.t('Reason', 'السبب'),
                  ),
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
            onPressed: reviewing ? null : cancelDraft,
            child: Text(c.t('Back', 'رجوع')),
          ),
          FilledButton(
            onPressed: reviewing
                ? null
                : () async {
                    if (reviewing) return;
                    final valid = form.currentState!.validate();
                    setState(
                      () =>
                          targetError = kind == 'RESCHEDULE' && target == null,
                    );
                    if (valid && !targetError) {
                      final body = <String, dynamic>{
                        'kind': kind,
                        if (kind == 'RESCHEDULE')
                          'targetSessionId': target!['id'],
                        'reason': reason.text.trim(),
                      };
                      setState(() => reviewing = true);
                      FocusScope.of(context).unfocus();
                      final confirmed = await studioConfirm(
                        context,
                        copy: c,
                        title: c.t(
                          'Submit change request?',
                          'إرسال طلب التعديل؟',
                        ),
                        message:
                            '${c.t('Your booking remains active until Admin approval.', 'يبقى حجزك نشطاً حتى موافقة الإدارة.')}\n${c.t('Request type', 'نوع الطلب')}: ${c.status(body['kind'])}\n${body['targetSessionId'] == null ? '' : '${c.t('New session', 'الجلسة الجديدة')}: \u2066${body['targetSessionId']}\u2069\n'}${c.t('Reason', 'السبب')}: ${body['reason']}',
                      );
                      if (!mounted) return;
                      setState(() => reviewing = false);
                      if (confirmed && context.mounted) {
                        Navigator.pop(context, body);
                      }
                    }
                  },
            child: Text(c.t('Review request', 'مراجعة الطلب')),
          ),
        ],
      ),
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

class _ClientRefundFormState extends State<ClientRefundForm>
    with StudioDraftGuard<ClientRefundForm> {
  @override
  bool get hasDraft => amount.text.isNotEmpty || reason.text.isNotEmpty;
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
    final c = Copy.of(context);
    return protectDraft(
      AlertDialog(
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
                  validator: (v) {
                    final canonical = canonicalAmount(v ?? '');
                    if (!positiveAmount(canonical)) {
                      return c.t(
                        'Enter a positive amount with two decimal places, e.g. 25.00.',
                        'أدخل مبلغاً موجباً بمنزلتين عشريتين، مثل ٢٥٫٠٠.',
                      );
                    }
                    final availRaw = widget.payment['availableAmount']
                        ?.toString();
                    if (availRaw != null &&
                        RegExp(r'^\d+\.\d{2}$').hasMatch(availRaw)) {
                      int toMinor(String s) {
                        final parts = s.split('.');
                        return int.parse(parts[0]) * 100 + int.parse(parts[1]);
                      }

                      if (toMinor(canonical) > toMinor(availRaw)) {
                        return c.t(
                          'Amount cannot exceed the available unapplied balance.',
                          'لا يمكن أن يتجاوز المبلغ الرصيد غير المخصص المتاح.',
                        );
                      }
                    }
                    return null;
                  },
                ),
                const SizedBox(height: StudioTokens.lg),
                TextFormField(
                  controller: reason,
                  maxLength: 500,
                  minLines: 2,
                  maxLines: 4,
                  decoration: InputDecoration(
                    labelText: c.t('Reason', 'السبب'),
                  ),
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
            onPressed: reviewing ? null : cancelDraft,
            child: Text(c.t('Back', 'رجوع')),
          ),
          FilledButton(
            onPressed: reviewing
                ? null
                : () async {
                    if (reviewing) return;
                    if (form.currentState!.validate()) {
                      final body = <String, dynamic>{
                        'paymentId': widget.payment['id'],
                        'bucket': 'UNAPPLIED',
                        'amount': canonicalAmount(amount.text),
                        'reason': reason.text.trim(),
                      };
                      setState(() => reviewing = true);
                      FocusScope.of(context).unfocus();
                      final confirmed = await studioConfirm(
                        context,
                        copy: c,
                        title: c.t(
                          'Submit refund request?',
                          'إرسال طلب الاسترداد؟',
                        ),
                        message:
                            '${c.t('Admin review is required. This request does not move money or change your Membership.', 'يلزم قرار الإدارة. لا ينقل الطلب أموالاً ولا يغير العضوية.')}\n${c.t('Amount (SAR)', 'المبلغ (ر.س)')}: \u2066${body['amount']}\u2069\n${c.t('Reason', 'السبب')}: ${body['reason']}',
                      );
                      if (!mounted) return;
                      setState(() => reviewing = false);
                      if (confirmed && context.mounted) {
                        Navigator.pop(context, body);
                      }
                    }
                  },
            child: Text(c.t('Review request', 'مراجعة الطلب')),
          ),
        ],
      ),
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
  bool busy = false;
  Object? error;
  bool recoveryRecorded = false;
  int revision = 0;
  late int _lastSessionVersion = widget.api.sessionVersion;

  @override
  void initState() {
    super.initState();
    widget.api.addListener(_onApiChanged);
  }

  @override
  void didUpdateWidget(covariant ClientProfile oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.api != widget.api) {
      oldWidget.api.removeListener(_onApiChanged);
      _lastSessionVersion = widget.api.sessionVersion;
      widget.api.addListener(_onApiChanged);
    }
  }

  @override
  void dispose() {
    widget.api.removeListener(_onApiChanged);
    super.dispose();
  }

  void _onApiChanged() {
    if (!widget.api.signedIn) {
      _lastSessionVersion = widget.api.sessionVersion;
      return;
    }
    if (widget.api.sessionVersion != _lastSessionVersion) {
      _lastSessionVersion = widget.api.sessionVersion;
      if (mounted) setState(() => revision++);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = Copy.of(context);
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
            if (recoveryRecorded)
              StudioNotice(
                message: c.t(
                  'Recovery request recorded. Contact the studio for approved recovery instructions.',
                  'تم تسجيل طلب الاسترداد. تواصل مع الاستوديو للحصول على التعليمات المعتمدة.',
                ),
                tone: StudioTone.success,
              ),
            ClientSnapshot(
              key: ValueKey('profile-$revision'),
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
              label: c.ar ? 'English' : 'العربية',
              secondary: true,
              onPressed: () {
                widget.onLanguage();
              },
            ),
            const SizedBox(height: StudioTokens.xl),
            AccountDeletionRequestCard(api: widget.api),
            StudioSection(c.t('Account security', 'أمان الحساب')),
            Text(
              c.t(
                'Recovery uses the studio’s approved email verification process.',
                'يستخدم الاسترداد عملية التحقق بالبريد الإلكتروني المعتمدة لدى الاستوديو.',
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
                            recoveryRecorded = true;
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
