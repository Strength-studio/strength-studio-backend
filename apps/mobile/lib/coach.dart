import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'strings.dart';
import 'records.dart';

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
  DateTime start = DateTime.now().toUtc().subtract(const Duration(days: 7));
  Object? error;
  bool busy = false;
  Copy get c => widget.copy;
  StudioApi get api => widget.api;
  Future<void> command(String path, Json body) async {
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

  @override
  Widget build(BuildContext context) {
    final titles = [
          c.t('My schedule', 'جدولي'),
          c.t('My Clients', 'عملائي'),
          c.t('Inbox', 'الإشعارات'),
        ],
        until = start.add(const Duration(days: 14)),
        query = Uri(
          queryParameters: {
            'from': start.toIso8601String(),
            'until': until.toIso8601String(),
            'limit': '50',
          },
        ).query;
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
            if (error != null) Text(c.error(error!)),
            if (api.pending != null)
              FilledButton(
                onPressed: busy ? null : retry,
                child: Text(
                  c.t('Retry the saved request', 'إعادة الطلب المحفوظ'),
                ),
              ),
            if (tab == 0) ...[
              Text(
                '${studioTime(start.toIso8601String())} — ${studioTime(until.toIso8601String())}',
              ),
              Row(
                children: [
                  TextButton(
                    onPressed: () => setState(
                      () => start = start.subtract(const Duration(days: 14)),
                    ),
                    child: Text(c.t('Earlier', 'السابق')),
                  ),
                  TextButton(
                    onPressed: () => setState(
                      () => start = start.add(const Duration(days: 14)),
                    ),
                    child: Text(c.t('Later', 'التالي')),
                  ),
                ],
              ),
              Records(
                key: ValueKey('schedule-$query-$revision'),
                api: api,
                path: 'scheduling/my-sessions?$query',
                copy: c,
                row: (r) => Card(
                  child: ListTile(
                    title: Text(r['sessionTypeName']),
                    subtitle: Text(
                      '${studioTime(r['startsAt'])}\n${c.status(r['status'])}',
                    ),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => Navigator.push(
                      context,
                      MaterialPageRoute<void>(
                        builder: (_) =>
                            CoachRoster(api: api, copy: c, sessionId: r['id']),
                      ),
                    ),
                  ),
                ),
              ),
            ] else if (tab == 1)
              Records(
                api: api,
                path: 'coach-assignments?limit=25',
                copy: c,
                row: (r) => Card(
                  child: ListTile(
                    title: Text(r['client']['displayName']),
                    subtitle: Text(
                      '${c.t('Assigned', 'مسند منذ')}: ${studioTime(r['assignedAt'])}',
                    ),
                  ),
                ),
              )
            else ...[
              Records(
                key: ValueKey('coach-inbox-$revision'),
                api: api,
                path: 'notifications?limit=25',
                copy: c,
                row: (r) => Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          r['title'],
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        Text(r['text']),
                        Text(studioTime(r['createdAt'])),
                        TextButton(
                          onPressed: busy || api.pending != null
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
                      ],
                    ),
                  ),
                ),
              ),
              TextButton(
                onPressed: busy || api.pending != null
                    ? null
                    : () async {
                        try {
                          final p = await api.get('notifications/preferences');
                          await command('notifications/preferences', {
                            'locale': c.ar ? 'ar' : 'en',
                            'emailEnabled': p['emailEnabled'] == true,
                          });
                        } catch (e) {
                          if (mounted) setState(() => error = e);
                        }
                      },
                child: Text(
                  c.t(
                    'Use this language for inbox messages',
                    'استخدام هذه اللغة للإشعارات',
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        onDestinationSelected: (v) => setState(() => tab = v),
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.calendar_month),
            label: titles[0],
          ),
          NavigationDestination(
            icon: const Icon(Icons.people_outline),
            label: titles[1],
          ),
          NavigationDestination(
            icon: const Icon(Icons.notifications_outlined),
            label: titles[2],
          ),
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
  });
  final StudioApi api;
  final Copy copy;
  final String sessionId;
  @override
  State<CoachRoster> createState() => _CoachRosterState();
}

class _CoachRosterState extends State<CoachRoster> {
  Json? data;
  List<Json> rows = [];
  String? next;
  Object? error;
  bool loading = true, saving = false;
  Copy get c => widget.copy;
  StudioApi get api => widget.api;
  String get path => 'attendance/sessions/${widget.sessionId}';
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load({bool more = false}) async {
    setState(() => loading = true);
    try {
      final result = Map<String, dynamic>.from(
        await api.get('$path?limit=25${more ? '&after=$next' : ''}'),
      );
      if (mounted) {
        setState(() {
          data = result;
          rows = [if (more) ...rows, ...items(result)];
          next = result['nextCursor'];
          error = null;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          data = null;
          rows = [];
          error = e;
        });
      }
    } finally {
      if (mounted) setState(() => loading = false);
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
  Future<void> send(String command, Json body) async {
    if (saving) return;
    setState(() => saving = true);
    try {
      await api.command(command, body);
      await load();
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  Future<void> retry() async {
    setState(() => saving = true);
    try {
      await api.retry();
      await load();
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  Future<void> history(Json row) async {
    try {
      final initial = await api.get(
        '$path/participants/${row['bookingId']}?limit=25',
      );
      if (!mounted) return;
      List<Json> revisions = items(initial);
      String? cursor = initial['nextCursor'];
      bool acknowledged = false, fetching = false;
      Json? reaffirmBody;
      final latest = revisions.isEmpty ? null : revisions.first;
      final returned = latest?['reviewDecision'];
      reaffirmBody = await showDialog<Json>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => AlertDialog(
            title: Text(
              '${row['clientDisplayName']} · ${c.t('Attendance history', 'سجل الحضور')}',
            ),
            content: SizedBox(
              width: 520,
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    ...revisions.map(
                      (r) => Card(
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${c.t('Revision', 'المراجعة')} ${r['revision']} · ${c.status(r['outcome'])}',
                              ),
                              Text(studioTime(r['submittedAt'])),
                              if (r['reviewDecision'] != null) ...[
                                Text(
                                  c.t(
                                    'Admin return reason',
                                    'سبب الإعادة من الإدارة',
                                  ),
                                ),
                                Text(r['reviewDecision']['reason']),
                              ],
                              if (r['verification'] != null)
                                Text(
                                  c.t('Verified by Admin', 'معتمد من الإدارة'),
                                ),
                            ],
                          ),
                        ),
                      ),
                    ),
                    if (cursor != null)
                      TextButton(
                        onPressed: fetching
                            ? null
                            : () async {
                                update(() => fetching = true);
                                try {
                                  final page = await api.get(
                                    '$path/participants/${row['bookingId']}?limit=25&after=$cursor',
                                  );
                                  if (ctx.mounted) {
                                    update(() {
                                      revisions = [
                                        ...revisions,
                                        ...items(page),
                                      ];
                                      cursor = page['nextCursor'];
                                    });
                                  }
                                } catch (e) {
                                  if (ctx.mounted) update(() => error = e);
                                } finally {
                                  if (ctx.mounted) {
                                    update(() => fetching = false);
                                  }
                                }
                              },
                        child: Text(c.t('More history', 'المزيد من السجل')),
                      ),
                    if (row['reviewStatus'] == 'RETURNED' &&
                        returned != null &&
                        latest?['verification'] == null &&
                        data?['submissionEnabled'] == true)
                      CheckboxListTile(
                        value: acknowledged,
                        onChanged: (v) =>
                            update(() => acknowledged = v == true),
                        title: Text(
                          c.t(
                            'I reviewed this exact return reason and reaffirm ATTENDED.',
                            'راجعت سبب الإعادة المحدد وأؤكد الحضور.',
                          ),
                        ),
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
              if (row['reviewStatus'] == 'RETURNED' &&
                  returned != null &&
                  data?['submissionEnabled'] == true)
                FilledButton(
                  onPressed: acknowledged && !saving && api.pending == null
                      ? () => Navigator.pop(ctx, {
                          'expectedScheduleRevision':
                              data!['session']['revision'],
                          'expectedRevision': row['revision'],
                          'reviewedReturnId': returned['id'],
                          'outcome': 'ATTENDED',
                        })
                      : null,
                  child: Text(c.t('Reaffirm ATTENDED', 'تأكيد الحضور مجدداً')),
                ),
            ],
          ),
        ),
      );
      if (reaffirmBody != null &&
          mounted &&
          await confirm(
            c.t('Confirm reaffirmation?', 'تأكيد الحضور مجدداً؟'),
            c.t(
              'This appends your reviewed attendance revision for Admin review.',
              'يضيف هذا الإجراء مراجعة حضور جديدة لمراجعة الإدارة.',
            ),
          )) {
        await send(
          '$path/participants/${row['bookingId']}/reaffirm',
          reaffirmBody,
        );
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = data?['session'];
    final canSubmit =
        data?['submissionEnabled'] == true &&
        session?['cancelledAt'] == null &&
        DateTime.parse(data!['serverTime'])
                .compareTo(DateTime.parse(session['startsAt'])) >=
            0;
    return Scaffold(
      appBar: AppBar(
        title: Text(c.t('Assigned session roster', 'قائمة الجلسة المسندة')),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextButton.icon(
              onPressed: loading || saving ? null : () => load(),
              icon: const Icon(Icons.refresh),
              label: Text(c.t('Refresh roster', 'تحديث القائمة')),
            ),
            if (loading) const LinearProgressIndicator(),
            if (error != null) Text(c.error(error!)),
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
              Text(
                studioTime(
                  session['served']?['startsAt'] ?? session['startsAt'],
                ),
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
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          r['clientDisplayName'],
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        Text(
                          '${c.status(r['bookingStatus'])} · ${c.status(r['reviewStatus'])}',
                        ),
                        if (canSubmit &&
                            r['reviewStatus'] == 'UNSUBMITTED' &&
                            r['bookingStatus'] == 'CONFIRMED')
                          FilledButton(
                            onPressed: saving || api.pending != null
                                ? null
                                : () async {
                                    if (await confirm(
                                      c.t('Submit ATTENDED?', 'تسجيل الحضور؟'),
                                      r['clientDisplayName'],
                                    )) {
                                      await send('$path/submit', {
                                        'expectedScheduleRevision':
                                            session['revision'],
                                        'entries': [
                                          {
                                            'bookingId': r['bookingId'],
                                            'expectedRevision': r['revision'],
                                            'outcome': 'ATTENDED',
                                          },
                                        ],
                                      });
                                    }
                                  },
                            child: Text(c.t('Submit ATTENDED', 'تسجيل الحضور')),
                          ),
                        if (r['revision'] > 0)
                          TextButton(
                            onPressed: saving ? null : () => history(r),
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
                Text(
                  c.t(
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
