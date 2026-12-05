import 'coach_finance.dart';
import 'attendance_policy.dart';

import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'strings.dart';
import 'records.dart';
import 'design_system.dart';
import 'navigation.dart';

DateTime _studioDayUtc(DateTime value) {
  final local = value.toUtc().add(const Duration(hours: 3));
  return DateTime.utc(
    local.year,
    local.month,
    local.day,
  ).subtract(const Duration(hours: 3));
}

class CoachHome extends StatefulWidget {
  const CoachHome({
    super.key,
    required this.api,
    required this.copy,
    required this.onLanguage,
  });
  final StudioApi api;
  final Copy copy;
  final VoidCallback onLanguage;
  @override
  State<CoachHome> createState() => _CoachHomeState();
}

class _CoachHomeState extends State<CoachHome> {
  int tab = 0, revision = 0;
  late int _lastSessionVersion = widget.api.sessionVersion;
  DateTime start = _studioDayUtc(DateTime.now());
  String window = 'UPCOMING';
  Object? error;
  bool busy = false, readingPreferences = false, recorded = false;
  Copy get c => Copy.of(context);
  StudioApi get api => widget.api;

  @override
  void initState() {
    super.initState();
    widget.api.addListener(_onApiChanged);
  }

  @override
  void didUpdateWidget(covariant CoachHome oldWidget) {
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
    // ADV-10 / RE-E-L08: Refresh visible Coach schedule/assignments/inbox on foreground resume;
    // ignore logout/expiry reset (signedIn == false) so no dead setState runs.
    if (!widget.api.signedIn) {
      _lastSessionVersion = widget.api.sessionVersion;
      return;
    }
    if (widget.api.sessionVersion != _lastSessionVersion) {
      _lastSessionVersion = widget.api.sessionVersion;
      if (mounted) setState(() => revision++);
    }
  }

  Future<void> command(String path, Json body) async {
    if (busy) return;
    setState(() {
      busy = true;
      recorded = false;
      error = null;
    });
    try {
      await api.command(path, body);
      if (mounted) {
        setState(() {
          revision++;
          error = null;
          recorded = true;
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> retry() async {
    if (busy || api.pending == null) return;
    setState(() {
      busy = true;
      recorded = false;
      error = null;
    });
    try {
      await api.retry();
      if (mounted) {
        setState(() {
          revision++;
          error = null;
          recorded = true;
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> saveLanguage() async {
    if (busy || readingPreferences || api.pending != null) return;
    setState(() => readingPreferences = true);
    try {
      final p = await api.get('notifications/preferences');
      await command('notifications/preferences', {
        'locale': c.ar ? 'ar' : 'en',
        'emailEnabled': p['emailEnabled'] == true,
      });
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => readingPreferences = false);
    }
  }

  void selectWindow(String value) {
    setState(() {
      window = value;
      final today = _studioDayUtc(DateTime.now());
      start = value == 'HISTORY'
          ? today.subtract(const Duration(days: 14))
          : today;
    });
  }

  @override
  Widget build(BuildContext context) {
    final days = window == 'TODAY' ? 1 : 14,
        until = start.add(Duration(days: days));
    final query = Uri(
      queryParameters: {
        'from': formatApiInstant(start),
        'until': formatApiInstant(until),
        'limit': '25',
      },
    ).query;
    final blocked = busy || readingPreferences || api.pending != null;
    return StudioShell(
      role: StudioRole.coach,
      copy: c,
      selectedIndex: tab,
      onSelected: (v) => setState(() => tab = v),
      onLanguage: widget.onLanguage,
      onLogout: () => api.logout(),
      body: ListView(
        key: PageStorageKey('coach-$tab-$window-$start'),
        padding: StudioTokens.pagePadding,
        children: [
          if (error != null)
            StudioNotice(message: c.error(error!), tone: StudioTone.error),
          if (recorded)
            StudioNotice(
              message: c.t(
                'Request recorded. Current status is shown below.',
                'تم تسجيل الطلب. تظهر الحالة الحالية أدناه.',
              ),
              tone: StudioTone.success,
            ),
          if (api.pending != null) ...[
            StudioNotice(
              message: c.t(
                'The saved request is not confirmed. Resolve it before starting another action.',
                'لم يتم تأكيد الطلب المحفوظ. أكمله قبل بدء إجراء آخر.',
              ),
              tone: StudioTone.warning,
            ),
            StudioButton(
              label: c.t('Retry the saved request', 'إعادة الطلب المحفوظ'),
              onPressed: busy ? null : retry,
            ),
          ],
          if (tab == 0) ...[
            StudioSection(
              c.t('Your assigned sessions', 'جلساتك المسندة'),
              subtitle: c.t(
                'Open a roster to review pending and returned attendance.',
                'افتح قائمة المشاركين لمراجعة الحضور المعلق والمعاد.',
              ),
            ),
            Wrap(
              spacing: StudioTokens.sm,
              runSpacing: StudioTokens.sm,
              children: [
                for (final item in [
                  ('TODAY', c.t('Today', 'اليوم')),
                  ('UPCOMING', c.t('Upcoming', 'المقبل')),
                  ('HISTORY', c.t('History', 'السجل')),
                ])
                  ChoiceChip(
                    label: Text(item.$2),
                    selected: window == item.$1,
                    onSelected: (_) => selectWindow(item.$1),
                  ),
              ],
            ),
            const SizedBox(height: StudioTokens.lg),
            Text(
              '${studioTime(start.toIso8601String())} — ${studioTime(until.toIso8601String())}',
              textDirection: TextDirection.ltr,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            Wrap(
              spacing: StudioTokens.sm,
              children: [
                TextButton(
                  onPressed: () => setState(
                    () => start = start.subtract(Duration(days: days)),
                  ),
                  child: Text(c.t('Earlier', 'السابق')),
                ),
                TextButton(
                  onPressed: () =>
                      setState(() => start = start.add(Duration(days: days))),
                  child: Text(c.t('Later', 'التالي')),
                ),
              ],
            ),
            Records(
              key: ValueKey('schedule-$query-$revision'),
              api: api,
              path: 'scheduling/my-sessions?$query',
              copy: c,
              emptyMessage: c.t(
                'No assigned sessions in this window.',
                'لا توجد جلسات مسندة في هذه الفترة.',
              ),
              row: (r) => Card(
                child: ListTile(
                  title: Text(
                    r['sessionTypeName'],
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  subtitle: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      StudioDate(r['startsAt'], copy: c),
                      StudioStatus(value: r['status'], copy: c),
                      Text(
                        c.t('Open participant roster', 'فتح قائمة المشاركين'),
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                  trailing: Icon(
                    c.ar ? Icons.chevron_left : Icons.chevron_right,
                  ),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute<void>(
                      builder: (_) => CoachRoster(
                        api: api,
                        copy: c,
                        sessionId: r['id'],
                        onLanguage: widget.onLanguage,
                      ),
                    ),
                  ),
                ),
              ),
            ),
            Text(
              c.t(
                'History shows sessions still assigned to you. Attendance history is available inside each authorized roster.',
                'يعرض السجل الجلسات التي ما زالت مسندة إليك. يتوفر سجل الحضور داخل كل قائمة مصرح بها.',
              ),
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ] else if (tab == 1) ...[
            StudioSection(
              c.t(
                'Your current Client assignments',
                'العملاء المسندون إليك حالياً',
              ),
              subtitle: c.t(
                'Participant and attendance details are in the assigned session roster.',
                'تتوفر تفاصيل المشاركين والحضور في قائمة الجلسة المسندة.',
              ),
            ),
            Records(
              key: ValueKey('assignments-$revision'),
              api: api,
              path: 'coach-assignments?limit=25',
              copy: c,
              emptyMessage: c.t(
                'No current Client assignments.',
                'لا يوجد عملاء مسندون حالياً.',
              ),
              row: (r) => StudioSummary(
                title: r['client']['displayName'],
                copy: c,
                children: [
                  Text(
                    c.t('Assigned since', 'مسند منذ'),
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  StudioDate(r['assignedAt'], copy: c),
                ],
              ),
            ),
          ] else if (tab == 2) ...[
            StudioSection(c.t('Your notifications', 'إشعاراتك')),
            TextButton(
              onPressed: blocked ? null : saveLanguage,
              child: Text(
                c.t(
                  'Use this language for inbox messages',
                  'استخدام هذه اللغة للإشعارات',
                ),
              ),
            ),
            Text(
              c.t(
                'In-app inbox messages are always available; email notifications follow studio delivery settings.',
                'إشعارات التطبيق متاحة دائماً؛ وتخضع إشعارات البريد لإعدادات الاستوديو.',
              ),
              style: Theme.of(context).textTheme.bodySmall,
            ),
            Records(
              key: ValueKey('coach-inbox-$revision'),
              api: api,
              path: 'notifications?limit=25',
              copy: c,
              emptyMessage: c.t(
                'Your inbox is empty.',
                'لا توجد رسائل في صندوق الإشعارات.',
              ),
              summary: (r) => StudioSection(
                r['unreadCount'] is int
                    ? '${c.t('Unread messages', 'الرسائل غير المقروءة')}: ${r['unreadCount']}'
                    : c.t('Messages', 'الرسائل'),
              ),
              row: (r) => StudioSummary(
                title: r['title'],
                copy: c,
                children: [
                  Text(
                    r['readAt'] == null
                        ? c.t('Unread', 'غير مقروءة')
                        : c.t('Read', 'مقروءة'),
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  Text(r['text']),
                  StudioDate(r['createdAt'], copy: c),
                  Wrap(
                    spacing: StudioTokens.sm,
                    children: [
                      TextButton(
                        onPressed: blocked
                            ? null
                            : () => command('notifications/${r['id']}/read', {
                                'read': r['readAt'] == null,
                              }),
                        child: Text(
                          r['readAt'] == null
                              ? c.t('Mark read', 'تحديد كمقروء')
                              : c.t('Mark unread', 'تحديد كغير مقروء'),
                        ),
                      ),
                      if ([
                        'COACH_SCHEDULE',
                        'COACH_RETURN',
                      ].contains(r['category']))
                        TextButton(
                          onPressed: () {
                            selectWindow(
                              r['category'] == 'COACH_RETURN'
                                  ? 'HISTORY'
                                  : 'UPCOMING',
                            );
                            setState(() => tab = 0);
                          },
                          child: Text(
                            c.t(
                              'Open assigned sessions',
                              'فتح الجلسات المسندة',
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ] else ...[
            CoachFinancialProfile(api: api, copy: c),
          ],
        ],
      ),
    );
  }
}

class CoachRoster extends StatefulWidget {
  const CoachRoster({
    super.key,
    required this.api,
    required this.copy,
    required this.sessionId,
    this.onLanguage,
  });
  final StudioApi api;
  final Copy copy;
  final String sessionId;
  final VoidCallback? onLanguage;
  @override
  State<CoachRoster> createState() => _CoachRosterState();
}

class _CoachRosterState extends State<CoachRoster> {
  Json? data;
  List<Json> rows = [];
  String? next;
  Object? error;
  bool loading = true,
      saving = false,
      historyLoading = false,
      retryMore = false,
      recorded = false;
  int generation = 0;
  late int _lastSessionVersion = widget.api.sessionVersion;
  Copy get c => Copy.of(context);
  StudioApi get api => widget.api;
  String get path => 'attendance/sessions/${widget.sessionId}';
  @override
  void initState() {
    super.initState();
    widget.api.addListener(_onApiChanged);
    load();
  }

  @override
  void didUpdateWidget(covariant CoachRoster oldWidget) {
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
      if (mounted && !saving && !historyLoading) {
        load();
      }
    }
  }

  bool get approvedPolicy => data?['attendancePolicy'] == 'ABP-v1';
  bool get captureOpen {
    final session = data?['session'];
    final start = DateTime.tryParse(session?['startsAt']?.toString() ?? '');
    final now = DateTime.tryParse(data?['serverTime']?.toString() ?? '');
    return data?['submissionEnabled'] == true &&
        (approvedPolicy || session?['cancelledAt'] == null) &&
        start != null &&
        now != null &&
        !now.isBefore(start);
  }

  bool get writeBlocked =>
      loading ||
      saving ||
      historyLoading ||
      error != null ||
      api.pending != null;
  Future<void> load({bool more = false}) async {
    if (more && (loading || saving || next == null)) return;
    final request = ++generation;
    setState(() {
      loading = true;
      error = null;
      retryMore = false;
    });
    try {
      final result = Map<String, dynamic>.from(
        await api.get(
          '$path?limit=25${more ? '&after=${Uri.encodeQueryComponent(next!)}' : ''}',
        ),
      );
      if (!mounted || request != generation) return;
      setState(() {
        data = result;
        rows = [if (more) ...rows, ...items(result)];
        next = result['nextCursor'];
        error = null;
      });
    } catch (e) {
      if (mounted && request == generation) {
        setState(() {
          error = e;
          retryMore = more;
          if (!more ||
              ![
                'SERVER_UNAVAILABLE',
                'CONNECTION_INTERRUPTED',
                'RATE_LIMITED',
              ].contains(e.toString())) {
            data = null;
            rows = [];
          }
        });
      }
    } finally {
      if (mounted && request == generation) setState(() => loading = false);
    }
  }

  Future<bool> confirm(String title, String message) =>
      studioConfirm(context, copy: c, title: title, message: message);

  Future<void> send(String command, Json body) async {
    if (saving) return;
    setState(() {
      saving = true;
      recorded = false;
      error = null;
    });
    try {
      await api.command(command, body);
      await load();
      if (mounted) setState(() => recorded = true);
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  Future<void> retry() async {
    if (saving || api.pending == null) return;
    setState(() {
      saving = true;
      recorded = false;
      error = null;
    });
    try {
      await api.retry();
      await load();
      if (mounted) setState(() => recorded = true);
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  Future<void> policyRecord(Json row, {String? returnId}) async {
    final input = await showDialog<Json>(
      context: context,
      barrierDismissible: false,
      builder: (_) => PolicyAttendanceForm(
        copy: c,
        scheduledStart: data!['session']['startsAt'],
        scheduledEnd: data!['session']['endsAt'],
        returned: returnId != null,
      ),
    );
    if (input != null && mounted) {
      await send('attendance-policy/submissions', {
        'bookingId': row['bookingId'],
        'expectedScheduleRevision': data!['session']['revision'],
        'expectedRevision': row['revision'],
        ...input,
        'reviewedReturnId': ?returnId,
      });
    }
  }

  Future<void> policyWithdraw(Json row) async {
    final reason = await showDialog<String>(
      context: context,
      builder: (_) => PolicyExplanationForm(
        copy: c,
        title: c.t('Request withdrawal', 'طلب سحب السجل'),
      ),
    );
    if (reason != null && mounted) {
      await send('attendance-policy/reviews', {
        'bookingId': row['bookingId'],
        'expectedScheduleRevision': data!['session']['revision'],
        'expectedRevision': row['revision'],
        'action': 'WITHDRAWAL_REQUESTED',
        'reason': reason,
      });
    }
  }

  Future<void> history(Json row) async {
    if (loading || saving || historyLoading) return;
    setState(() => historyLoading = true);
    try {
      final initial = await api.get(
        '$path/participants/${row['bookingId']}?limit=25',
      );
      if (!mounted) return;
      setState(() => historyLoading = false);
      List<Json> revisions = items(initial);
      String? cursor = initial['nextCursor'];
      bool acknowledged = false, fetching = false;
      String selectedOutcome =
          const ['ATTENDED', 'NO_SHOW', 'RETRACTED'].contains(row['outcome'])
          ? row['outcome'] as String
          : 'ATTENDED';
      Object? historyFailure;
      final latest = revisions.isEmpty ? null : revisions.first;
      final returned = latest?['reviewDecision'];
      final canReaffirm =
          row['reviewStatus'] == 'RETURNED' &&
          row['bookingStatus'] == 'CONFIRMED' &&
          returned != null &&
          latest?['verification'] == null &&
          captureOpen;
      Future<void> more(StateSetter update, BuildContext dialog) async {
        if (fetching || cursor == null) return;
        update(() => fetching = true);
        try {
          final page = await api.get(
            '$path/participants/${row['bookingId']}?limit=25&after=${Uri.encodeQueryComponent(cursor!)}',
          );
          if (dialog.mounted) {
            update(() {
              revisions = [...revisions, ...items(page)];
              cursor = page['nextCursor'];
              historyFailure = null;
            });
          }
        } catch (e) {
          if (dialog.mounted) update(() => historyFailure = e);
        } finally {
          if (dialog.mounted) update(() => fetching = false);
        }
      }

      final body = await showDialog<Json>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => AlertDialog(
            scrollable: true,
            title: Text(
              '${row['clientDisplayName']} · ${c.t('Attendance history', 'سجل الحضور')}',
            ),
            content: SizedBox(
              width: StudioTokens.formWidth,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (returned != null) ...[
                    StudioSection(
                      c.t(
                        'Latest Admin return reason',
                        'آخر سبب إعادة من الإدارة',
                      ),
                    ),
                    StudioNotice(
                      message: returned['reason'],
                      tone: StudioTone.warning,
                    ),
                  ],
                  if (canReaffirm && !approvedPolicy) ...[
                    DropdownButtonFormField<String>(
                      initialValue: selectedOutcome,
                      isExpanded: true,
                      decoration: InputDecoration(
                        labelText: c.t(
                          'Reaffirmed outcome',
                          'النتيجة المعاد تأكيدها',
                        ),
                      ),
                      items: [
                        DropdownMenuItem(
                          value: 'ATTENDED',
                          child: Text(c.status('ATTENDED')),
                        ),
                        DropdownMenuItem(
                          value: 'NO_SHOW',
                          child: Text(c.status('NO_SHOW')),
                        ),
                        DropdownMenuItem(
                          value: 'RETRACTED',
                          child: Text(c.status('RETRACTED')),
                        ),
                      ],
                      onChanged: (v) {
                        if (v != null) update(() => selectedOutcome = v);
                      },
                    ),
                    CheckboxListTile(
                      value: acknowledged,
                      onChanged: (v) => update(() => acknowledged = v == true),
                      title: Text(
                        c.t(
                          'I reviewed this exact return reason and submit this updated outcome.',
                          'راجعت سبب الإعادة المحدد وأرسل النتيجة المحدثة.',
                        ),
                      ),
                    ),
                  ],
                  if (revisions.isEmpty)
                    StudioEmpty(
                      message: c.t(
                        'No attendance revisions yet.',
                        'لا توجد مراجعات حضور بعد.',
                      ),
                    ),
                  ...revisions.map(
                    (r) => StudioSummary(
                      title:
                          '${c.t('Revision', 'المراجعة')} ${r['revision']} · ${c.status(r['outcome'])}',
                      copy: c,
                      status: r['verification'] != null
                          ? 'VERIFIED'
                          : r['reviewDecision'] != null
                          ? 'RETURNED'
                          : 'PENDING_REVIEW',
                      children: [
                        StudioDate(r['submittedAt'], copy: c),
                        if (r['details']?['actualStart'] != null) ...[
                          Text(c.t('Actual start', 'البداية الفعلية')),
                          StudioDate(r['details']['actualStart'], copy: c),
                        ],
                        if (r['details']?['actualEnd'] != null) ...[
                          Text(c.t('Actual end', 'النهاية الفعلية')),
                          StudioDate(r['details']['actualEnd'], copy: c),
                        ],
                        if (r['details']?['durationMinutes'] != null)
                          Text(
                            '${c.t('Actual minutes', 'الدقائق الفعلية')}: ${r['details']['durationMinutes']}',
                          ),
                        if (r['reviewDecision'] != null &&
                            r['id'] != latest?['id'])
                          Text(r['reviewDecision']['reason']),
                      ],
                    ),
                  ),
                  if (fetching)
                    StudioLoading(
                      label: c.t('Loading history…', 'جارٍ تحميل السجل…'),
                    ),
                  if (historyFailure != null)
                    StudioNotice(
                      message: c.error(historyFailure!),
                      tone: StudioTone.error,
                      action: StudioButton(
                        label: c.t('Try again', 'حاول مجدداً'),
                        secondary: true,
                        onPressed: fetching ? null : () => more(update, ctx),
                      ),
                    ),
                  if (cursor != null && historyFailure == null)
                    TextButton(
                      onPressed: fetching ? null : () => more(update, ctx),
                      child: Text(c.t('More history', 'المزيد من السجل')),
                    ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: Text(c.t('Close', 'إغلاق')),
              ),
              if (canReaffirm && approvedPolicy)
                FilledButton(
                  onPressed: () => Navigator.pop(ctx, {
                    'policyForm': true,
                    'returnId': returned['id'],
                  }),
                  child: Text(
                    c.t('Correct and resubmit', 'تصحيح وإعادة الإرسال'),
                  ),
                ),
              if (canReaffirm && !approvedPolicy)
                FilledButton(
                  onPressed: acknowledged && !saving && api.pending == null
                      ? () => Navigator.pop(ctx, {
                          'expectedScheduleRevision':
                              data!['session']['revision'],
                          'expectedRevision': row['revision'],
                          'reviewedReturnId': returned['id'],
                          'outcome': selectedOutcome,
                        })
                      : null,
                  child: Text(
                    selectedOutcome == 'ATTENDED'
                        ? c.t('Reaffirm ATTENDED', 'تأكيد الحضور مجدداً')
                        : selectedOutcome == 'NO_SHOW'
                        ? c.t('Reaffirm NO_SHOW', 'تأكيد عدم الحضور')
                        : c.t('Reaffirm RETRACTED', 'تأكيد التراجع'),
                  ),
                ),
            ],
          ),
        ),
      );
      if (body != null && mounted) {
        if (body['policyForm'] == true) {
          await policyRecord(row, returnId: body['returnId']);
          return;
        }
        final chosenOutcome = body['outcome']?.toString();
        final confirmTitle = chosenOutcome == 'NO_SHOW'
            ? c.t('Confirm NO_SHOW reaffirmation?', 'تأكيد عدم الحضور؟')
            : chosenOutcome == 'RETRACTED'
            ? c.t('Confirm RETRACTED reaffirmation?', 'تأكيد التراجع؟')
            : c.t('Confirm ATTENDED reaffirmation?', 'تأكيد الحضور مجدداً؟');
        if (await confirm(
          confirmTitle,
          c.t(
            'This appends your reviewed attendance revision for Admin review.',
            'يضيف هذا الإجراء مراجعة حضور جديدة لمراجعة الإدارة.',
          ),
        )) {
          await send('$path/participants/${row['bookingId']}/reaffirm', body);
        }
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => historyLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = data?['session'];
    final canSubmit = captureOpen;
    return Scaffold(
      appBar: AppBar(
        title: Text(c.t('Assigned session roster', 'قائمة الجلسة المسندة')),
        actions: [
          if (widget.onLanguage != null)
            TextButton(
              onPressed: widget.onLanguage,
              child: Text(c.ar ? 'English' : 'العربية'),
            ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: StudioTokens.pagePadding,
          children: [
            TextButton.icon(
              onPressed: loading || saving ? null : () => load(),
              icon: const Icon(Icons.refresh),
              label: Text(c.t('Refresh roster', 'تحديث القائمة')),
            ),
            if (loading)
              StudioLoading(
                label: c.t('Loading roster…', 'جارٍ تحميل القائمة…'),
                skeleton: data == null,
              ),
            if (historyLoading)
              StudioLoading(
                label: c.t('Loading history…', 'جارٍ تحميل السجل…'),
              ),
            if (error != null)
              StudioNotice(
                message: c.error(error!),
                tone: StudioTone.error,
                action: StudioButton(
                  label: c.t('Try again', 'حاول مجدداً'),
                  secondary: true,
                  onPressed: loading || saving
                      ? null
                      : () => load(more: retryMore),
                ),
              ),
            if (recorded)
              StudioNotice(
                message: c.t(
                  'Request recorded. Refresh to check its current status.',
                  'تم تسجيل الطلب. حدّث الصفحة للتحقق من حالته الحالية.',
                ),
                tone: StudioTone.success,
              ),
            if (api.pending != null)
              FilledButton(
                onPressed: saving ? null : retry,
                child: Text(
                  c.t('Retry the saved request', 'إعادة الطلب المحفوظ'),
                ),
              ),
            if (session != null) ...[
              Text(
                session['served']?['sessionTypeName'] ??
                    session['sessionTypeName'],
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              StudioDate(
                session['served']?['startsAt'] ?? session['startsAt'],
                copy: c,
              ),
              Text(
                session['served'] != null
                    ? c.t('Served session attribution', 'بيانات الجلسة المقدمة')
                    : c.t('Scheduled session', 'الجلسة المجدولة'),
                style: Theme.of(context).textTheme.bodySmall,
              ),
              if (session['cancelledAt'] != null)
                StudioNotice(
                  message: c.t(
                    'This session is cancelled. History remains available.',
                    'تم إلغاء الجلسة. يبقى السجل متاحاً.',
                  ),
                  tone: StudioTone.warning,
                ),
              StudioNotice(
                message: c.t(
                  'Coach submission records attendance evidence. Admin verification is separate.',
                  'يسجل المدرب دليل الحضور. اعتماد الإدارة إجراء منفصل.',
                ),
                announce: false,
              ),
              if (data?['submissionEnabled'] == true &&
                  !canSubmit &&
                  session['cancelledAt'] == null)
                Text(
                  c.t(
                    'Refresh after the session starts to review submission availability.',
                    'حدّث الحالة بعد بدء الجلسة لمراجعة إتاحة تسجيل الحضور.',
                  ),
                ),
              StudioSection(
                '${c.t('Loaded participants', 'المشاركون المعروضون')}: ${rows.length}',
              ),
              if (data?['submissionEnabled'] != true)
                Text(
                  c.t(
                    'Attendance submission is currently closed.',
                    'تسجيل الحضور مغلق حالياً.',
                  ),
                ),
              ...rows.map(
                (r) => Card(
                  child: Padding(
                    padding: StudioTokens.pagePadding,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          r['clientDisplayName'],
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        Wrap(
                          spacing: StudioTokens.sm,
                          runSpacing: StudioTokens.sm,
                          children: [
                            StudioStatus(value: r['bookingStatus'], copy: c),
                            StudioStatus(value: r['reviewStatus'], copy: c),
                            if (r['outcome'] != null)
                              StudioStatus(value: r['outcome'], copy: c),
                          ],
                        ),
                        if (approvedPolicy &&
                            data?['submissionOverdue'] == true &&
                            r['reviewStatus'] == 'UNSUBMITTED')
                          Text(
                            c.t(
                              'Attendance overdue. Explain the delay; Admin must approve the late submission.',
                              'تأخر تسجيل الحضور. وضّح السبب؛ يتطلب التسجيل المتأخر موافقة المسؤول.',
                            ),
                          ),
                        if (canSubmit &&
                            r['reviewStatus'] == 'UNSUBMITTED' &&
                            (r['bookingStatus'] == 'CONFIRMED' ||
                                approvedPolicy &&
                                    r['bookingStatus'] == 'CANCELLED'))
                          Wrap(
                            spacing: StudioTokens.sm,
                            runSpacing: StudioTokens.sm,
                            children: [
                              if (approvedPolicy)
                                FilledButton(
                                  onPressed: writeBlocked
                                      ? null
                                      : () => policyRecord(r),
                                  child: Text(
                                    c.t('Record attendance', 'تسجيل الحضور'),
                                  ),
                                ),
                              if (!approvedPolicy)
                                FilledButton(
                                  onPressed: writeBlocked
                                      ? null
                                      : () async {
                                          if (await confirm(
                                            c.t(
                                              'Submit ATTENDED?',
                                              'تسجيل الحضور؟',
                                            ),
                                            r['clientDisplayName'],
                                          )) {
                                            await send('$path/submit', {
                                              'expectedScheduleRevision':
                                                  session['revision'],
                                              'entries': [
                                                {
                                                  'bookingId': r['bookingId'],
                                                  'expectedRevision':
                                                      r['revision'],
                                                  'outcome': 'ATTENDED',
                                                },
                                              ],
                                            });
                                          }
                                        },
                                  child: Text(
                                    c.t('Submit ATTENDED', 'تسجيل الحضور'),
                                  ),
                                ),
                              if (!approvedPolicy)
                                OutlinedButton(
                                  onPressed: writeBlocked
                                      ? null
                                      : () async {
                                          if (await confirm(
                                            c.t(
                                              'Submit NO_SHOW?',
                                              'تسجيل عدم الحضور؟',
                                            ),
                                            r['clientDisplayName'],
                                          )) {
                                            await send('$path/submit', {
                                              'expectedScheduleRevision':
                                                  session['revision'],
                                              'entries': [
                                                {
                                                  'bookingId': r['bookingId'],
                                                  'expectedRevision':
                                                      r['revision'],
                                                  'outcome': 'NO_SHOW',
                                                },
                                              ],
                                            });
                                          }
                                        },
                                  child: Text(
                                    c.t('Submit NO_SHOW', 'تسجيل عدم الحضور'),
                                  ),
                                ),
                            ],
                          ),
                        if (approvedPolicy &&
                            r['reviewStatus'] == 'PENDING_REVIEW')
                          StudioButton(
                            label: c.t('Request withdrawal', 'طلب سحب السجل'),
                            onPressed: writeBlocked
                                ? null
                                : () => policyWithdraw(r),
                          ),
                        if (r['revision'] > 0)
                          TextButton(
                            onPressed: loading || saving || historyLoading
                                ? null
                                : () => history(r),
                            child: Text(
                              c.t(
                                'Review attendance history',
                                'مراجعة سجل الحضور',
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
              if (rows.isEmpty && !loading)
                StudioEmpty(
                  message: c.t(
                    'No participants in this roster.',
                    'لا يوجد مشاركون في هذه القائمة.',
                  ),
                ),
              if (next != null)
                TextButton(
                  onPressed: loading || saving ? null : () => load(more: true),
                  child: Text(c.t('More participants', 'المزيد من المشاركين')),
                ),
            ],
          ],
        ),
      ),
    );
  }
}
