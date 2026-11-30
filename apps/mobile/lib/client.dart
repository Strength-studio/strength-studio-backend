import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'strings.dart';
import 'records.dart';
import 'design_system.dart';
import 'navigation.dart';
import 'client_views.dart';

class ClientHome extends StatefulWidget {
  const ClientHome({
    super.key,
    required this.api,
    required this.copy,
    required this.onLanguage,
  });
  final StudioApi api;
  final Copy copy;
  final VoidCallback onLanguage;
  @override
  State<ClientHome> createState() => _ClientHomeState();
}

class _ClientHomeState extends State<ClientHome> {
  int tab = 0, revision = 0;
  Object? error;
  bool busy = false;
  String finance = 'purchases';
  int bookingView = 0;
  bool unreadOnly = false, opening = false, loadingOptions = false;
  String? notice;
  late final DateTime availabilityFrom = DateTime.now().toUtc();
  late final DateTime availabilityUntil = availabilityFrom.add(
    const Duration(days: 30),
  );
  bool get blocked => busy || opening || api.pending != null;
  Copy get c => widget.copy;
  StudioApi get api => widget.api;
  Future<void> execute(String path, Json body) async {
    if (busy) return;
    setState(() {
      busy = true;
      notice = null;
      error = null;
    });
    try {
      await api.command(path, body);
      if (mounted) {
        setState(() {
          revision++;
          error = null;
          notice = c.t(
            'Request recorded. Refreshed status is shown below.',
            'تم تسجيل الطلب. تظهر الحالة المحدثة أدناه.',
          );
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> retry() async {
    setState(() {
      busy = true;
      notice = null;
      error = null;
    });
    try {
      await api.retry();
      if (mounted) {
        setState(() {
          revision++;
          error = null;
          notice = c.t(
            'Request recorded. Refreshed status is shown below.',
            'تم تسجيل الطلب. تظهر الحالة المحدثة أدناه.',
          );
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<bool> confirm(String title, String message) =>
      studioConfirm(context, copy: c, title: title, message: message);
  Future<void> detail(String path, String title, String kind) => Navigator.push(
    context,
    MaterialPageRoute<void>(
      builder: (_) => ClientDetailPage(
        api: api,
        copy: c,
        path: path,
        title: title,
        kind: kind,
      ),
    ),
  );
  Widget card(String title, List<Widget> children) =>
      StudioSummary(title: title, copy: c, children: children);
  Future<void> chooseSession(Json session) async {
    if (blocked) return;
    setState(() {
      opening = true;
      loadingOptions = true;
    });
    try {
      final data = await api.get(
        'client-workflows/sessions/${session['id']}/memberships',
      );
      if (!mounted) return;
      setState(() => loadingOptions = false);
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
                  children: [
                    if (items(data).isEmpty)
                      StudioEmpty(
                        message: c.t(
                          'No Membership choices are available for this session.',
                          'لا توجد عضويات متاحة لهذه الجلسة.',
                        ),
                      ),
                    ...items(data).map(
                      (m) => ListTile(
                        selected: choice == m['membershipId'],
                        enabled: m['eligible'] == true,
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
                        leading: Icon(
                          choice == m['membershipId']
                              ? Icons.radio_button_checked
                              : Icons.radio_button_unchecked,
                        ),
                        onTap: m['eligible'] == true
                            ? () => update(() => choice = m['membershipId'])
                            : null,
                      ),
                    ),
                  ],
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
        '${session['sessionTypeName']}\n\u2066${studioTime(session['startsAt'])}\u2069\n${c.t('Membership', 'العضوية')}: \u2066$selected\u2069\n${c.t('Pending until Admin approval. No seat or session unit is reserved.', 'يبقى الطلب معلقاً حتى موافقة الإدارة. لا يتم حجز مقعد أو جلسة.')}',
      )) {
        await execute('client-workflows/bookings', {
          'scheduledSessionId': session['id'],
          'membershipId': selected,
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) {
        setState(() {
          opening = false;
          loadingOptions = false;
        });
      }
    }
  }

  Future<void> changeBooking(Json booking) async {
    if (blocked) return;
    setState(() => opening = true);
    try {
      final body = await showDialog<Json>(
        context: context,
        builder: (_) => ClientChangeForm(api: api, copy: c, booking: booking),
      );
      if (body != null &&
          mounted &&
          await confirm(
            c.t('Submit change request?', 'إرسال طلب التعديل؟'),
            c.t(
              'Your booking remains active until Admin approval.',
              'يبقى حجزك نشطاً حتى موافقة الإدارة.',
            ),
          )) {
        await execute(
          'client-workflows/bookings/${booking['id']}/changes',
          body,
        );
      }
    } finally {
      if (mounted) setState(() => opening = false);
    }
  }

  Future<void> refund(Json payment) async {
    if (blocked) return;
    setState(() => opening = true);
    try {
      final body = await showDialog<Json>(
        context: context,
        builder: (_) => ClientRefundForm(copy: c, payment: payment),
      );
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
    } finally {
      if (mounted) setState(() => opening = false);
    }
  }

  Future<void> saveInboxLanguage() async {
    if (blocked) return;
    setState(() => opening = true);
    try {
      final p = await api.get('notifications/preferences');
      await execute('notifications/preferences', {
        'locale': c.ar ? 'ar' : 'en',
        'emailEnabled': p['emailEnabled'] == true,
      });
    } catch (e) {
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return StudioShell(
      role: StudioRole.client,
      copy: c,
      selectedIndex: tab,
      onSelected: (v) => setState(() => tab = v),
      onLanguage: widget.onLanguage,
      onLogout: () => api.logout(),
      body: ListView(
        key: PageStorageKey('client-$tab-$bookingView-$finance-$unreadOnly'),
        padding: StudioTokens.pagePadding,
        children: [
          if (error != null)
            StudioNotice(message: c.error(error!), tone: StudioTone.error),
          if (notice != null)
            StudioNotice(message: notice!, tone: StudioTone.success),
          if (api.pending != null)
            StudioNotice(
              message: c.t(
                'The result is not confirmed. Retry the saved request before starting another action.',
                'لم يتم تأكيد النتيجة. أعد الطلب المحفوظ قبل بدء إجراء آخر.',
              ),
              tone: StudioTone.warning,
            ),
          if (api.pending != null)
            StudioButton(
              onPressed: busy ? null : retry,
              label: c.t('Retry the saved request', 'إعادة الطلب المحفوظ'),
            ),
          if (loadingOptions)
            StudioLoading(
              label: c.t(
                'Loading request options…',
                'جارٍ تحميل خيارات الطلب…',
              ),
            ),
          if (busy)
            StudioLoading(label: c.t('Saving request…', 'جارٍ حفظ الطلب…')),
          ...clientContent(),
        ],
      ),
    );
  }

  List<Widget> clientContent() {
    if (tab == 0) {
      return [
        StudioSection(
          c.t('Your studio account', 'حسابك في الاستوديو'),
          subtitle: api.actor!['email'],
        ),
        Wrap(
          spacing: StudioTokens.sm,
          runSpacing: StudioTokens.sm,
          children: [
            OutlinedButton.icon(
              onPressed: () => setState(() => tab = 2),
              icon: const Icon(Icons.add),
              label: Text(c.t('Find a session', 'ابحث عن جلسة')),
            ),
            OutlinedButton.icon(
              onPressed: () => Navigator.push(
                context,
                MaterialPageRoute<void>(
                  builder: (_) => ClientProfile(
                    api: api,
                    copy: c,
                    onLanguage: widget.onLanguage,
                  ),
                ),
              ),
              icon: const Icon(Icons.person_outline),
              label: Text(
                c.t('Profile and settings', 'الملف الشخصي والإعدادات'),
              ),
            ),
          ],
        ),
        const SizedBox(height: StudioTokens.xl),
        ClientSnapshot(
          key: ValueKey('home-inbox-$revision'),
          api: api,
          path: 'notifications?limit=1',
          copy: c,
          builder: (r) => StudioCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  r['unreadCount'] is int
                      ? '${c.t('Unread messages', 'الرسائل غير المقروءة')}: ${r['unreadCount']}'
                      : c.t('Studio messages', 'رسائل الاستوديو'),
                ),
                TextButton(
                  onPressed: () => setState(() => tab = 3),
                  child: Text(c.t('Open inbox', 'فتح الإشعارات')),
                ),
              ],
            ),
          ),
        ),
        StudioSection(
          c.t('Memberships and session balances', 'العضويات ورصيد الجلسات'),
        ),
        membershipRecords(limit: 2),
        StudioSection(
          c.t('Your recent bookings', 'حجوزاتك الأخيرة'),
          subtitle: c.t(
            'Ordered by request date. Open Bookings to see all history.',
            'مرتبة حسب تاريخ الطلب. افتح الحجوزات لعرض السجل كاملاً.',
          ),
        ),
        bookingRecords(limit: 2),
      ];
    }
    if (tab == 1) {
      return [
        StudioSection(
          c.t('Your Memberships', 'عضوياتك'),
          subtitle: c.t(
            'Balances and eligibility are provided by the studio.',
            'الأرصدة والأهلية وفقاً لبيانات الاستوديو.',
          ),
        ),
        membershipRecords(),
      ];
    }
    if (tab == 2) {
      return [
        Wrap(
          spacing: StudioTokens.sm,
          runSpacing: StudioTokens.sm,
          children: [
            for (final entry in [
              (0, c.t('Available sessions', 'الجلسات المتاحة')),
              (1, c.t('My bookings', 'حجوزاتي')),
              (2, c.t('Change requests', 'طلبات التعديل')),
            ])
              ChoiceChip(
                label: Text(entry.$2),
                selected: bookingView == entry.$1,
                onSelected: (_) => setState(() => bookingView = entry.$1),
              ),
          ],
        ),
        const SizedBox(height: StudioTokens.lg),
        if (bookingView == 0) ...[
          StudioSection(
            c.t(
              'Available sessions · next 30 days',
              'الجلسات المتاحة · الثلاثون يوماً المقبلة',
            ),
            subtitle: c.t(
              'Pending requests reserve no seat or session units.',
              'الطلبات المعلقة لا تحجز مقعداً أو وحدات جلسات.',
            ),
          ),
          Records(
            key: ValueKey('available-$revision'),
            api: api,
            path:
                'client-workflows/sessions?from=${Uri.encodeComponent(availabilityFrom.toIso8601String())}&until=${Uri.encodeComponent(availabilityUntil.toIso8601String())}&limit=25',
            copy: c,
            emptyMessage: c.t(
              'No available sessions in this window.',
              'لا توجد جلسات متاحة في هذه الفترة.',
            ),
            row: (r) => StudioSummary(
              title: r['sessionTypeName'],
              copy: c,
              children: [
                StudioDate(r['startsAt'], copy: c),
                Text(r['coachName'] ?? ''),
                Text(
                  '${c.t('Available seats', 'المقاعد المتاحة')}: ${r['availableSeats']}',
                ),
                const SizedBox(height: StudioTokens.sm),
                StudioButton(
                  label: c.t('Request with a Membership', 'طلب باستخدام عضوية'),
                  onPressed: blocked ? null : () => chooseSession(r),
                ),
              ],
            ),
          ),
        ] else if (bookingView == 1) ...[
          StudioSection(c.t('Your bookings', 'حجوزاتك')),
          bookingRecords(),
        ] else ...[
          StudioSection(c.t('Change request history', 'سجل طلبات التعديل')),
          Records(
            key: ValueKey('changes-$revision'),
            api: api,
            path: 'client-workflows/changes?limit=25',
            copy: c,
            emptyMessage: c.t(
              'No change requests yet.',
              'لا توجد طلبات تعديل بعد.',
            ),
            row: (r) => StudioSummary(
              title: r['kind'] == 'CANCEL'
                  ? c.t('Cancellation', 'إلغاء')
                  : c.t('Rescheduling', 'تغيير الموعد'),
              copy: c,
              status: r['status'],
              children: [
                clientDate(
                  c,
                  c.t('Original session', 'الجلسة الأصلية'),
                  r['sourceStartsAt'],
                ),
                if (r['targetStartsAt'] != null)
                  clientDate(
                    c,
                    c.t('Requested session', 'الجلسة المطلوبة'),
                    r['targetStartsAt'],
                  ),
                Text(r['reason'] ?? ''),
                Text(
                  c.t(
                    'The confirmed booking changes only after Admin approval.',
                    'يتغير الحجز المؤكد بعد موافقة الإدارة فقط.',
                  ),
                ),
              ],
            ),
          ),
        ],
      ];
    }
    if (tab == 3) {
      return [
        StudioSection(c.t('Your notifications', 'إشعاراتك')),
        Wrap(
          spacing: StudioTokens.sm,
          children: [
            ChoiceChip(
              label: Text(c.t('All messages', 'كل الرسائل')),
              selected: !unreadOnly,
              onSelected: (_) => setState(() => unreadOnly = false),
            ),
            ChoiceChip(
              label: Text(c.t('Unread', 'غير المقروءة')),
              selected: unreadOnly,
              onSelected: (_) => setState(() => unreadOnly = true),
            ),
          ],
        ),
        TextButton(
          onPressed: blocked ? null : saveInboxLanguage,
          child: Text(
            c.t(
              'Use this language for inbox messages',
              'استخدام هذه اللغة للإشعارات',
            ),
          ),
        ),
        Text(
          c.t('Email delivery is paused.', 'إرسال البريد الإلكتروني متوقف.'),
          style: Theme.of(context).textTheme.bodySmall,
        ),
        Records(
          key: ValueKey('inbox-$unreadOnly-$revision'),
          api: api,
          path: 'notifications?limit=25${unreadOnly ? '&unread=true' : ''}',
          copy: c,
          emptyMessage: unreadOnly
              ? c.t('You have no unread messages.', 'لا توجد رسائل غير مقروءة.')
              : c.t(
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
                        : () => execute('notifications/${r['id']}/read', {
                            'read': r['readAt'] == null,
                          }),
                    child: Text(
                      r['readAt'] == null
                          ? c.t('Mark read', 'تحديد كمقروء')
                          : c.t('Mark unread', 'تحديد كغير مقروء'),
                    ),
                  ),
                  if ([
                    'MEMBERSHIP',
                    'ATTENDANCE',
                    'BOOKING',
                    'INSTALLMENT',
                  ].contains(r['category']))
                    TextButton(
                      onPressed: () => setState(() {
                        if (r['category'] == 'BOOKING') {
                          tab = 2;
                          bookingView = 1;
                        } else if (r['category'] == 'INSTALLMENT') {
                          tab = 4;
                          finance = 'purchases';
                        } else {
                          tab = 1;
                        }
                      }),
                      child: Text(
                        c.t('Open related records', 'فتح السجلات المرتبطة'),
                      ),
                    ),
                ],
              ),
            ],
          ),
        ),
      ];
    }
    return [
      StudioSection(
        c.t('Your finances', 'حسابك المالي'),
        subtitle: c.t(
          'Each amount belongs to its purchase or credit source.',
          'كل مبلغ مرتبط بعملية الشراء أو مصدر الرصيد الخاص به.',
        ),
      ),
      DropdownButtonFormField<String>(
        initialValue: finance,
        isExpanded: true,
        decoration: InputDecoration(
          labelText: c.t('Financial view', 'عرض السجل المالي'),
        ),
        items:
            [
                  [
                    'purchases',
                    c.t('Purchases and installments', 'المشتريات والأقساط'),
                  ],
                  ['payments', c.t('Payments', 'الدفعات')],
                  ['credit-lots', c.t('Credit', 'الرصيد')],
                  ['refunds', c.t('Refunds', 'الاستردادات')],
                  ['history', c.t('Transaction history', 'سجل العمليات')],
                ]
                .map(
                  (x) => DropdownMenuItem(
                    value: x[0],
                    child: Text(x[1], overflow: TextOverflow.ellipsis),
                  ),
                )
                .toList(),
        onChanged: (v) => setState(() => finance = v!),
      ),
      const SizedBox(height: StudioTokens.lg),
      Records(
        key: ValueKey('finance-$finance-$revision'),
        api: api,
        path: 'finance/$finance?limit=25',
        copy: c,
        emptyMessage: c.t(
          'No records in this financial view.',
          'لا توجد سجلات في هذا العرض المالي.',
        ),
        row: financeRecord,
      ),
    ];
  }

  Widget financeRecord(Json r) => StudioSummary(
    title:
        r['packageName'] ??
        (finance == 'credit-lots'
            ? c.t('Credit source', 'مصدر الرصيد')
            : c.status(r['status'] ?? r['kind'])),
    copy: c,
    status: r['status'],
    children: [
      if (r['requiresReview'] == true)
        StudioNotice(
          message: c.t(
            'This purchase needs studio review. Amounts are unavailable.',
            'تحتاج المشتريات إلى مراجعة الاستوديو. المبالغ غير متاحة.',
          ),
          tone: StudioTone.warning,
        )
      else if (finance == 'purchases') ...[
        clientMoney(c, c.t('Outstanding', 'المتبقي'), r['outstandingAmount']),
        clientMoney(c, c.t('Settled', 'المسدد'), r['settledAmount']),
        clientMoney(c, c.t('Overdue', 'المتأخر'), r['overdueAmount']),
      ] else if (finance == 'credit-lots') ...[
        Text(c.status(r['kind'])),
        clientMoney(c, c.t('Balance', 'الرصيد'), r['balanceAmount']),
        clientMoney(c, c.t('Available', 'المتاح'), r['availableAmount']),
        clientMoney(c, c.t('Held', 'المحجوز'), r['heldAmount']),
      ] else if (finance == 'refunds') ...[
        clientMoney(c, c.t('Requested', 'المطلوب'), r['requestedAmount']),
        if (r['approvedAmount'] != null)
          clientMoney(c, c.t('Approved', 'المعتمد'), r['approvedAmount']),
        clientMoney(
          c,
          c.t('Actual payout', 'المبلغ المسترد فعلياً'),
          r['actualAmount'],
        ),
      ] else ...[
        clientMoney(c, c.t('Amount', 'المبلغ'), r['amount']),
        if (finance == 'payments')
          clientMoney(
            c,
            c.t('Available unapplied', 'المتاح غير المخصص'),
            r['availableAmount'],
          ),
      ],
      if (finance == 'purchases')
        TextButton(
          onPressed: () => detail(
            'finance/purchases/${r['id']}?limit=25',
            r['packageName'] ?? c.t('Purchase', 'الشراء'),
            'purchase',
          ),
          child: Text(c.t('Installment details', 'تفاصيل الأقساط')),
        ),
      if (finance == 'refunds')
        TextButton(
          onPressed: () => detail(
            'finance/refunds/${r['id']}',
            c.t('Refund details', 'تفاصيل الاسترداد'),
            'refund',
          ),
          child: Text(c.t('Refund details', 'تفاصيل الاسترداد')),
        ),
      if (finance == 'payments' && r['authorized'] == true)
        TextButton(
          onPressed:
              blocked || !positiveAmount(r['availableAmount']?.toString() ?? '')
              ? null
              : () => refund(r),
          child: Text(c.t('Request a refund', 'طلب استرداد')),
        ),
      if (r['createdAt'] != null) StudioDate(r['createdAt'], copy: c),
    ],
  );
  Widget membershipRecords({int limit = 25}) => Records(
    key: ValueKey('memberships-$tab-$revision'),
    api: api,
    path: 'entitlements/memberships?limit=$limit',
    copy: c,
    emptyMessage: c.t(
      'No Memberships are recorded yet.',
      'لا توجد عضويات مسجلة بعد.',
    ),
    row: (r) => clientMembership(
      r,
      c,
      action: TextButton(
        onPressed: () => detail(
          'entitlements/memberships/${r['id']}?limit=25',
          r['packageName'] ?? c.t('Membership', 'العضوية'),
          'membership',
        ),
        child: Text(
          c.t('Membership and ledger history', 'العضوية وسجل الجلسات'),
        ),
      ),
    ),
  );
  Widget bookingRecords({int limit = 25}) => Records(
    key: ValueKey('bookings-$tab-$revision'),
    api: api,
    path: 'client-workflows/bookings?limit=$limit',
    copy: c,
    emptyMessage: c.t(
      'No bookings yet. Find a session to make a request.',
      'لا توجد حجوزات بعد. ابحث عن جلسة لإرسال طلب.',
    ),
    row: (r) => StudioSummary(
      title: r['sessionTypeName'],
      copy: c,
      status: r['status'],
      children: [
        StudioDate(r['startsAt'], copy: c),
        Text(r['coachName'] ?? ''),
        Text(c.status(r['attendanceStatus'])),
        if (r['sessionCancelled'] == true)
          StudioNotice(
            message: c.t(
              'The studio cancelled this session.',
              'ألغى الاستوديو هذه الجلسة.',
            ),
            tone: StudioTone.warning,
          ),
        if (['PENDING', 'CONFIRMED'].contains(r['status']) &&
            r['attendanceStatus'] != 'VERIFIED' &&
            r['sessionCancelled'] != true)
          TextButton(
            onPressed: blocked ? null : () => changeBooking(r),
            child: Text(
              c.t(
                'Request cancellation or rescheduling',
                'طلب إلغاء أو تغيير الموعد',
              ),
            ),
          ),
      ],
    ),
  );
}
