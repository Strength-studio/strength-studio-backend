import 'package:material_ui/material_ui.dart';
import 'package:file_selector/file_selector.dart';
import 'package:share_plus/share_plus.dart';

import 'api.dart';
import 'records.dart';
import 'strings.dart';
import 'design_system.dart';

class AttendancePolicyScreen extends StatefulWidget {
  const AttendancePolicyScreen({
    super.key,
    required this.api,
    required this.copy,
  });
  final StudioApi api;
  final Copy copy;
  @override
  State<AttendancePolicyScreen> createState() => _AttendancePolicyScreenState();
}

class _AttendancePolicyScreenState extends State<AttendancePolicyScreen> {
  List<Json> rows = [], disputes = [];
  Json? prefs;
  String? next, disputeNext;
  Object? error;
  bool busy = false;
  int generation = 0;
  late final String? actor = widget.api.actor?['id'];
  StudioApi get api => widget.api;
  Copy get c => Copy.of(context);
  bool get blocked => busy || api.pending != null;
  bool get sameActor =>
      actor != null && api.actor?['id'] == actor && api.signedIn;
  @override
  void initState() {
    super.initState();
    api.addListener(changed);
    load();
  }

  @override
  void dispose() {
    api.removeListener(changed);
    generation++;
    super.dispose();
  }

  void changed() {
    if (!sameActor && mounted) {
      generation++;
      setState(() {
        rows = [];
        disputes = [];
        prefs = null;
        error = const ApiFailure('SESSION_EXPIRED');
      });
    }
  }

  Future<void> load({bool more = false, bool moreDisputes = false}) async {
    if (!sameActor) return;
    final g = ++generation;
    setState(() => busy = true);
    try {
      if (moreDisputes) {
        final p = await api.get(
          'attendance-policy/disputes?after=$disputeNext',
        );
        if (!mounted || g != generation || !sameActor) return;
        setState(() {
          disputes.addAll(items(p));
          disputeNext = p['nextCursor'];
        });
        return;
      }
      final p = await api.get(
        'attendance-policy/history${more ? '?after=$next' : ''}',
      );
      final d = await api.get('attendance-policy/disputes');
      final pref = await api.get('notifications/preferences');
      if (!mounted || g != generation || !sameActor) return;
      setState(() {
        rows = [if (more) ...rows, ...items(p)];
        next = p['nextCursor'];
        disputes = items(d);
        disputeNext = d['nextCursor'];
        prefs = Map<String, dynamic>.from(pref);
        error = null;
      });
    } catch (e) {
      if (mounted && g == generation) {
        setState(() {
          error = e;
          if (!more) {
            rows = [];
            disputes = [];
          }
        });
      }
    } finally {
      if (mounted && g == generation) setState(() => busy = false);
    }
  }

  Future<void> run(String path, Json body) async {
    if (blocked || !sameActor) return;
    setState(() => busy = true);
    try {
      await api.command(path, body);
      if (mounted && sameActor) {
        setState(() => busy = false);
        await load();
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> retry() async {
    if (busy || !sameActor) return;
    setState(() => busy = true);
    try {
      await api.retry();
      if (mounted && sameActor) {
        setState(() => busy = false);
        await load();
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<String?> explain(String title) => showDialog<String>(
    context: context,
    barrierDismissible: false,
    builder: (_) => PolicyExplanationForm(copy: c, title: title),
  );
  Future<void> dispute(Json booking, Json revision) async {
    final value = await showDialog<Json>(
      context: context,
      barrierDismissible: false,
      builder: (_) => PolicyDisputeForm(copy: c),
    );
    if (value != null) {
      await run('attendance-policy/disputes', {
        'bookingId': booking['bookingId'],
        'verificationId': revision['verificationId'],
        ...value,
      });
    }
  }

  Future<void> disputeAction(Json d, String action) async {
    final value = await explain(
      action == 'WITHDRAW'
          ? c.t('Withdrawal reason', 'سبب سحب الاعتراض')
          : c.t('Additional information', 'معلومات إضافية'),
    );
    if (value != null) {
      await run('attendance-policy/disputes/${d['id']}/actions', {
        'action': action,
        'explanation': value,
        'expectedEventId': (d['events'] as List).last['id'],
      });
    }
  }

  Future<void> attach(Json d) async {
    if (blocked) return;
    setState(() => busy = true);
    try {
      const group = XTypeGroup(
        label: 'PNG, JPEG, PDF',
        extensions: ['png', 'jpg', 'jpeg', 'pdf'],
        mimeTypes: ['image/png', 'image/jpeg', 'application/pdf'],
        uniformTypeIdentifiers: ['public.png', 'public.jpeg', 'com.adobe.pdf'],
      );
      final f = await openFile(acceptedTypeGroups: [group]);
      if (f == null || !sameActor) return;
      if (await f.length() > 5242880) {
        throw const ApiFailure('EVIDENCE_TOO_LARGE');
      }
      final ext = f.name.toLowerCase().split('.').last,
          type = ext == 'png'
              ? 'image/png'
              : ext == 'jpg' || ext == 'jpeg'
              ? 'image/jpeg'
              : ext == 'pdf'
              ? 'application/pdf'
              : '';
      final bytes = await f.readAsBytes();
      if (!sameActor) return;
      await api.uploadEvidence(d['id'], bytes, type);
      if (mounted && sameActor) {
        setState(() => busy = false);
        await load();
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> evidence(Json e) async {
    if (blocked) return;
    setState(() => busy = true);
    try {
      final bytes = await api.evidence(e['id']);
      if (!mounted || !sameActor) return;
      if (e['mediaType'].toString().startsWith('image/')) {
        await showDialog<void>(
          context: context,
          builder: (_) => AlertDialog(
            title: Text(c.t('Private evidence', 'مرفق خاص')),
            content: SizedBox(
              width: 500,
              height: 400,
              child: Image.memory(bytes, fit: BoxFit.contain),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: Text(c.t('Close', 'إغلاق')),
              ),
            ],
          ),
        );
      } else {
        final box = context.findRenderObject() as RenderBox?;
        await SharePlus.instance.share(
          ShareParams(
            files: [XFile.fromData(bytes, mimeType: 'application/pdf')],
            fileNameOverrides: ['attendance-evidence.pdf'],
            sharePositionOrigin: box == null
                ? null
                : box.localToGlobal(Offset.zero) & box.size,
          ),
        );
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(c.t('Attendance and disputes', 'الحضور والاعتراضات')),
      ),
      body: !sameActor
          ? Center(child: Text(c.t('Sign in again.', 'سجّل الدخول مرة أخرى.')))
          : ListView(
              padding: StudioTokens.pagePadding,
              children: [
                Text(
                  c.t(
                    'Submission does not change your session balance. Only verified attendance applies the configured policy.',
                    'تسجيل الحضور لا يغير رصيد الجلسات. تُطبق السياسة المحددة بعد اعتماد الحضور فقط.',
                  ),
                ),
                if (error != null)
                  StudioNotice(
                    message: policyError(error!, c),
                    tone: StudioTone.error,
                  ),
                if (busy) const LinearProgressIndicator(),
                if (api.pending != null)
                  StudioButton(
                    label: c.t(
                      'Retry the saved request',
                      'إعادة الطلب المحفوظ',
                    ),
                    onPressed: busy ? null : retry,
                  ),
                StudioButton(
                  label: c.t('Refresh', 'تحديث'),
                  onPressed: blocked ? null : () => load(),
                ),
                ...rows.map(
                  (r) => Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          StudioDate(r['scheduledStart'], copy: c),
                          Text(
                            c.t('Remaining sessions: ', 'الجلسات المتبقية: ') +
                                (r['balance']?.toString() ??
                                    c.t('Time membership', 'عضوية زمنية')),
                          ),
                          ...((r['revisions'] as List?) ?? []).map((raw) {
                            final v = Map<String, dynamic>.from(raw);
                            return Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${v['revision']}: ${policyLabel(v['outcome'], c)} · ${policyLabel(v['status'], c)}',
                                ),
                                if (v['actualStart'] != null)
                                  StudioDate(v['actualStart'], copy: c),
                                if (v['actualEnd'] != null)
                                  StudioDate(v['actualEnd'], copy: c),
                                if (v['durationMinutes'] != null)
                                  Text(
                                    c.t(
                                          'Actual duration: ',
                                          'المدة الفعلية: ',
                                        ) +
                                        v['durationMinutes'].toString() +
                                        c.t(' minutes', ' دقيقة'),
                                  ),
                                if (v['verificationId'] != null)
                                  StudioButton(
                                    label: c.t(
                                      'Dispute this verified record',
                                      'الاعتراض على هذا السجل المعتمد',
                                    ),
                                    onPressed: blocked
                                        ? null
                                        : () => dispute(r, v),
                                  ),
                              ],
                            );
                          }),
                        ],
                      ),
                    ),
                  ),
                ),
                if (next != null)
                  StudioButton(
                    label: c.t(
                      'Load more attendance',
                      'المزيد من سجلات الحضور',
                    ),
                    onPressed: blocked ? null : () => load(more: true),
                  ),
                ...[
                  Text(
                    c.t('Disputes', 'الاعتراضات'),
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  ...disputes.map(
                    (d) => Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(policyLabel(d['state'], c)),
                            Text(d['explanation']),
                            StudioDate(d['createdAt'], copy: c),
                            if (d['overdue'] == true)
                              Text(
                                c.t(
                                  'Review overdue; the dispute remains open.',
                                  'تأخرت المراجعة؛ يبقى الاعتراض مفتوحًا.',
                                ),
                              ),
                            ...(d['events'] as List)
                                .where((e) => e['publicExplanation'] != null)
                                .map((e) => Text(e['publicExplanation'])),
                            ...(d['evidence'] as List).map(
                              (e) => StudioButton(
                                label:
                                    '${c.t('Open evidence', 'فتح المرفق')} (${e['mediaType']})',
                                onPressed: blocked
                                    ? null
                                    : () => evidence(
                                        Map<String, dynamic>.from(e),
                                      ),
                              ),
                            ),
                            if ([
                              'RECEIVED',
                              'IN_REVIEW',
                              'MORE_INFORMATION_REQUIRED',
                            ].contains(d['state'])) ...[
                              if (d['state'] == 'MORE_INFORMATION_REQUIRED')
                                StudioButton(
                                  label: c.t(
                                    'Respond with information',
                                    'تقديم معلومات إضافية',
                                  ),
                                  onPressed: blocked
                                      ? null
                                      : () => disputeAction(d, 'RESPOND'),
                                ),
                              StudioButton(
                                label: c.t('Withdraw dispute', 'سحب الاعتراض'),
                                onPressed: blocked
                                    ? null
                                    : () => disputeAction(d, 'WITHDRAW'),
                              ),
                              StudioButton(
                                label: c.t(
                                  'Add image or document (up to 5 MiB)',
                                  'إضافة صورة أو مستند (حتى ٥ ميغابايت)',
                                ),
                                onPressed: blocked ? null : () => attach(d),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ),
                  if (disputeNext != null)
                    StudioButton(
                      label: c.t('Load more disputes', 'المزيد من الاعتراضات'),
                      onPressed: blocked
                          ? null
                          : () => load(moreDisputes: true),
                    ),
                  if (prefs != null)
                    Column(
                      children: [
                        Text(
                          c.t(
                            'Attendance notification preferences',
                            'تفضيلات إشعارات الحضور',
                          ),
                        ),
                        for (final item in [
                          ('inAppEnabled', 'In-app', 'داخل التطبيق'),
                          ('emailEnabled', 'Email', 'البريد الإلكتروني'),
                          (
                            'pushEnabled',
                            'Push (provider unavailable)',
                            'إشعارات الجهاز (المزود غير متاح)',
                          ),
                          (
                            'smsEnabled',
                            'SMS (optional; provider unavailable)',
                            'رسائل نصية اختيارية (المزود غير متاح)',
                          ),
                        ])
                          CheckboxListTile(
                            title: Text(c.t(item.$2, item.$3)),
                            value: prefs![item.$1] ?? item.$1 == 'inAppEnabled',
                            onChanged: blocked
                                ? null
                                : (v) => setState(() => prefs![item.$1] = v),
                          ),
                        StudioButton(
                          label: c.t('Save preferences', 'حفظ التفضيلات'),
                          onPressed: blocked
                              ? null
                              : () => run('notifications/preferences', {
                                  'locale': prefs!['locale'],
                                  'emailEnabled': prefs!['emailEnabled'],
                                  'inAppEnabled':
                                      prefs!['inAppEnabled'] ?? true,
                                  'pushEnabled': prefs!['pushEnabled'] ?? false,
                                  'smsEnabled': prefs!['smsEnabled'] ?? false,
                                }),
                        ),
                      ],
                    ),
                ],
              ],
            ),
    );
  }
}

String policyLabel(dynamic value, Copy c) {
  final labels = <String, (String, String)>{
    'COMPLETED': ('Completed', 'مكتملة'),
    'ATTENDED': ('Completed (legacy)', 'مكتملة (سجل سابق)'),
    'NO_SHOW': ('Client no-show', 'عدم حضور العميل'),
    'CANCELLED': ('Cancelled', 'ملغاة'),
    'COACH_ABSENT': ('Coach absent', 'غياب المدرب'),
    'UNSUBMITTED': ('Not submitted', 'لم يُسجّل الحضور'),
    'PENDING_REVIEW': ('Pending review', 'بانتظار المراجعة'),
    'RETURNED': ('Returned for correction', 'أعيدت للتصحيح'),
    'VERIFIED': ('Verified', 'معتمدة'),
    'RECEIVED': ('Dispute received', 'تم استلام الاعتراض'),
    'IN_REVIEW': ('In review', 'قيد المراجعة'),
    'MORE_INFORMATION_REQUIRED': (
      'More information required',
      'مطلوب معلومات إضافية',
    ),
    'ACCEPTED': (
      'Accepted; correction workflow initiated',
      'مقبول؛ بدأت معالجة التصحيح',
    ),
    'REJECTED': ('Rejected', 'مرفوض'),
    'WITHDRAWN': ('Withdrawn', 'مسحوب'),
    'SUPERSEDED': (
      'Closed after verified correction',
      'أُغلق بعد اعتماد التصحيح',
    ),
  };
  final v = labels[value];
  return v == null ? value?.toString() ?? '—' : c.t(v.$1, v.$2);
}

String policyError(Object e, Copy c) {
  final code = e.toString();
  const en = {
    'ATTENDANCE_REASON_REQUIRED': 'Provide the required explanation.',
    'LATE_APPROVAL_PENDING': 'The late submission needs Admin approval.',
    'NO_SHOW_CONFIRMATION_REQUIRED': 'Confirm that the Client did not attend.',
    'INVALID_ACTUAL_SESSION_TIME': 'Check the actual start and end times.',
    'DISPUTE_DEADLINE_EXPIRED': 'The 14-day window has ended. A late dispute requires an Admin exception.',
    'DISPUTE_TERMINAL': 'This dispute is closed and cannot be changed.',
    'EVIDENCE_LIMIT_REACHED': 'This dispute already has five attachments.',
    'INVALID_DISPUTE_EVIDENCE': 'Choose a valid PNG, JPEG or PDF up to 5 MiB.',
    'EVIDENCE_TOO_LARGE': 'The attachment must be no larger than 5 MiB.',
  };
  return en.containsKey(code)
      ? c.t(
          en[code]!,
          {
                'ATTENDANCE_REASON_REQUIRED': 'أدخل التفسير المطلوب.',
                'DISPUTE_DEADLINE_EXPIRED': 'انتهت مهلة ١٤ يومًا. يتطلب الاعتراض المتأخر استثناءً من المسؤول.',
                'INVALID_ACTUAL_SESSION_TIME':
                    'تحقق من وقتي البداية والنهاية الفعليين.',
                'EVIDENCE_TOO_LARGE': 'يجب ألا يتجاوز المرفق ٥ ميغابايت.',
              }[code] ??
              'تعذر تنفيذ الإجراء. راجع بيانات الطلب وحالة السجل.',
        )
      : c.error(e);
}

class PolicyAttendanceForm extends StatefulWidget {
  const PolicyAttendanceForm({
    super.key,
    required this.copy,
    required this.scheduledStart,
    required this.scheduledEnd,
    this.initial,
    this.returned = false,
  });
  final Copy copy;
  final String scheduledStart, scheduledEnd;
  final dynamic initial;
  final bool returned;
  @override
  State<PolicyAttendanceForm> createState() => _PolicyAttendanceFormState();
}

class _PolicyAttendanceFormState extends State<PolicyAttendanceForm> {
  final form = GlobalKey<FormState>();
  final values = <String, String>{};
  String outcome = 'COMPLETED', initiator = 'CLIENT';
  bool confirmed = false;
  Copy get c => widget.copy;
  Widget field(
    String key,
    String en,
    String ar, {
    bool required = false,
    String? initial,
  }) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: TextFormField(
      initialValue: values[key] ?? initial,
      decoration: InputDecoration(labelText: c.t(en, ar)),
      maxLength: 1000,
      validator: (v) => required && (v?.trim().isEmpty ?? true)
          ? c.t('Required', 'مطلوب')
          : null,
      onSaved: (v) => values[key] = v?.trim() ?? '',
    ),
  );
  String local(String value) =>
      DateTime.parse(value).toLocal().toIso8601String();
  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(c.t('Record attendance', 'تسجيل الحضور')),
    content: SizedBox(
      width: 500,
      child: SingleChildScrollView(
        child: Form(
          key: form,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DropdownButtonFormField<String>(
                initialValue: outcome,
                decoration: InputDecoration(
                  labelText: c.t('Outcome', 'النتيجة'),
                ),
                items: ['COMPLETED', 'NO_SHOW', 'CANCELLED', 'COACH_ABSENT']
                    .map(
                      (v) => DropdownMenuItem(
                        value: v,
                        child: Text(policyLabel(v, c)),
                      ),
                    )
                    .toList(),
                onChanged: (v) => setState(() => outcome = v!),
              ),
              if (outcome == 'COMPLETED') ...[
                field(
                  'actualStart',
                  'Actual start (device local time, YYYY-MM-DDTHH:MM)',
                  'البداية الفعلية (التوقيت المحلي للجهاز YYYY-MM-DDTHH:MM)',
                  required: true,
                  initial: local(
                    widget.initial?['actualStart'] ?? widget.scheduledStart,
                  ),
                ),
                field(
                  'actualEnd',
                  'Actual end (device local time, YYYY-MM-DDTHH:MM)',
                  'النهاية الفعلية (التوقيت المحلي للجهاز YYYY-MM-DDTHH:MM)',
                  required: true,
                  initial: local(
                    widget.initial?['actualEnd'] ?? widget.scheduledEnd,
                  ),
                ),
                field(
                  'earlyCompletionReason',
                  'Early completion explanation',
                  'تفسير الانتهاء المبكر',
                ),
                field(
                  'lateStartReason',
                  'Late start explanation',
                  'تفسير البداية المتأخرة',
                ),
              ],
              if (outcome == 'NO_SHOW')
                CheckboxListTile(
                  title: Text(
                    c.t(
                      'I confirm the Client did not attend',
                      'أؤكد عدم حضور العميل',
                    ),
                  ),
                  value: confirmed,
                  onChanged: (v) => setState(() => confirmed = v!),
                ),
              if (outcome == 'CANCELLED') ...[
                field(
                  'cancellationReason',
                  'Cancellation reason',
                  'سبب الإلغاء',
                  required: true,
                ),
                DropdownButtonFormField<String>(
                  initialValue: initiator,
                  decoration: InputDecoration(
                    labelText: c.t('Initiated by', 'المبادر بالإلغاء'),
                  ),
                  items:
                      [
                            ('CLIENT', 'Client', 'العميل'),
                            ('COACH', 'Coach', 'المدرب'),
                            ('ADMIN', 'Admin', 'المسؤول'),
                            ('STUDIO', 'Studio', 'الاستوديو'),
                          ]
                          .map(
                            (v) => DropdownMenuItem(
                              value: v.$1,
                              child: Text(c.t(v.$2, v.$3)),
                            ),
                          )
                          .toList(),
                  onChanged: (v) => initiator = v!,
                ),
              ],
              if (outcome == 'COACH_ABSENT')
                field(
                  'coachAbsenceReason',
                  'Coach absence explanation',
                  'تفسير غياب المدرب',
                  required: true,
                ),
              field('notes', 'Notes (optional)', 'ملاحظات (اختيارية)'),
              field(
                'lateSubmissionReason',
                'Late submission explanation (required after deadline)',
                'تفسير التسجيل المتأخر (مطلوب بعد المهلة)',
              ),
            ],
          ),
        ),
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: Text(c.t('Cancel', 'إلغاء')),
      ),
      FilledButton(
        onPressed: () {
          if (!form.currentState!.validate()) return;
          form.currentState!.save();
          if (outcome == 'NO_SHOW' && !confirmed) return;
          final Json v = {'outcome': outcome};
          for (final key in [
            'notes',
            'lateSubmissionReason',
            if (outcome == 'COMPLETED')
              ...'actualStart actualEnd earlyCompletionReason lateStartReason'
                  .split(' '),
            if (outcome == 'CANCELLED') 'cancellationReason',
            if (outcome == 'COACH_ABSENT') 'coachAbsenceReason',
          ]) {
            if (values[key]?.isNotEmpty ?? false) {
              if (key == 'actualStart' || key == 'actualEnd') {
                final d = DateTime.tryParse(values[key]!);
                if (d == null) return;
                v[key] = d.toUtc().toIso8601String();
              } else {
                v[key] = values[key];
              }
            }
          }
          if (outcome == 'NO_SHOW') v['noShowConfirmed'] = true;
          if (outcome == 'CANCELLED') v['cancellationInitiator'] = initiator;
          Navigator.pop(context, v);
        },
        child: Text(c.t('Submit for review', 'إرسال للمراجعة')),
      ),
    ],
  );
}

class PolicyExplanationForm extends StatefulWidget {
  const PolicyExplanationForm({
    super.key,
    required this.copy,
    required this.title,
  });
  final Copy copy;
  final String title;
  @override
  State<PolicyExplanationForm> createState() => _PolicyExplanationFormState();
}

class _PolicyExplanationFormState extends State<PolicyExplanationForm> {
  final f = GlobalKey<FormState>();
  String value = '';
  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: Form(
      key: f,
      child: TextFormField(
        maxLength: 2000,
        decoration: InputDecoration(
          labelText: widget.copy.t('Explanation', 'التفسير'),
        ),
        validator: (v) => v?.trim().isNotEmpty == true
            ? null
            : widget.copy.t('Required', 'مطلوب'),
        onSaved: (v) => value = v!.trim(),
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: Text(widget.copy.t('Cancel', 'إلغاء')),
      ),
      FilledButton(
        onPressed: () {
          if (f.currentState!.validate()) {
            f.currentState!.save();
            Navigator.pop(context, value);
          }
        },
        child: Text(widget.copy.t('Confirm', 'تأكيد')),
      ),
    ],
  );
}

class PolicyDisputeForm extends StatefulWidget {
  const PolicyDisputeForm({super.key, required this.copy});
  final Copy copy;
  @override
  State<PolicyDisputeForm> createState() => _PolicyDisputeFormState();
}

class _PolicyDisputeFormState extends State<PolicyDisputeForm> {
  String reason = 'OUTCOME_INCORRECT', explanation = '';
  final f = GlobalKey<FormState>();
  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.copy.t('Dispute attendance', 'الاعتراض على الحضور')),
    content: Form(
      key: f,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          DropdownButtonFormField<String>(
            initialValue: reason,
            items:
                [
                      (
                        'OUTCOME_INCORRECT',
                        'Incorrect outcome',
                        'نتيجة غير صحيحة',
                      ),
                      (
                        'TIMING_INCORRECT',
                        'Incorrect timing',
                        'توقيت غير صحيح',
                      ),
                      (
                        'ENTITLEMENT_INCORRECT',
                        'Incorrect entitlement',
                        'رصيد غير صحيح',
                      ),
                      ('OTHER', 'Other', 'سبب آخر'),
                    ]
                    .map(
                      (v) => DropdownMenuItem(
                        value: v.$1,
                        child: Text(widget.copy.t(v.$2, v.$3)),
                      ),
                    )
                    .toList(),
            onChanged: (v) => reason = v!,
          ),
          TextFormField(
            maxLength: 2000,
            decoration: InputDecoration(
              labelText: widget.copy.t('Explanation', 'التفسير'),
            ),
            validator: (v) => v?.trim().isNotEmpty == true
                ? null
                : widget.copy.t('Required', 'مطلوب'),
            onSaved: (v) => explanation = v!.trim(),
          ),
          Text(
            widget.copy.t(
              'Submit within 14 days of verification. Optional image or document evidence can be added after submission.',
              'أرسل الاعتراض خلال ١٤ يومًا من الاعتماد. يمكن إضافة صورة أو مستند اختياري بعد الإرسال.',
            ),
          ),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: Text(widget.copy.t('Cancel', 'إلغاء')),
      ),
      FilledButton(
        onPressed: () {
          if (f.currentState!.validate()) {
            f.currentState!.save();
            Navigator.pop(context, {
              'reason': reason,
              'explanation': explanation,
            });
          }
        },
        child: Text(widget.copy.t('Submit dispute', 'إرسال الاعتراض')),
      ),
    ],
  );
}
