import 'account_lifecycle.dart';

import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'records.dart';
import 'strings.dart';
import 'design_system.dart';

/// Own-Coach read-only route. Admin audit reasons and other Coach selectors are never requested.
class CoachFinancialProfile extends StatefulWidget {
  const CoachFinancialProfile({
    super.key,
    required this.api,
    required this.copy,
  });
  final StudioApi api;
  final Copy copy;
  @override
  State<CoachFinancialProfile> createState() => _CoachFinancialProfileState();
}

class _CoachFinancialProfileState extends State<CoachFinancialProfile> {
  Json? detail;
  String? selected;
  Object? error;
  bool busy = false;
  int generation = 0, revision = 0;
  late int sessionVersion = widget.api.sessionVersion;
  Copy get c => Copy.of(context);
  @override
  void initState() {
    super.initState();
    widget.api.addListener(changed);
  }

  @override
  void didUpdateWidget(covariant CoachFinancialProfile old) {
    super.didUpdateWidget(old);
    if (old.api != widget.api) {
      old.api.removeListener(changed);
      widget.api.addListener(changed);
      sessionVersion = widget.api.sessionVersion;
      generation++;
      detail = null;
      selected = null;
      revision++;
    }
  }

  @override
  void dispose() {
    widget.api.removeListener(changed);
    super.dispose();
  }

  void changed() {
    if (!widget.api.signedIn) {
      generation++;
      if (mounted) {
        setState(() {
          detail = null;
          selected = null;
          busy = false;
        });
      }
      return;
    }
    if (sessionVersion != widget.api.sessionVersion) {
      sessionVersion = widget.api.sessionVersion;
      generation++;
      if (mounted) {
        setState(() {
          detail = null;
          revision++;
        });
        if (selected != null) load(selected!);
      }
    }
  }

  Future<void> load(String id) async {
    final request = ++generation;
    setState(() {
      selected = id;
      detail = null;
      busy = true;
      error = null;
    });
    try {
      final value = await widget.api.get('coach/commissions/$id');
      if (!mounted || request != generation) return;
      setState(() => detail = value);
    } catch (e) {
      if (mounted && request == generation) setState(() => error = e);
    } finally {
      if (mounted && request == generation) setState(() => busy = false);
    }
  }

  Future<void> more(String kind) async {
    final current = detail, id = selected;
    if (current == null || id == null || busy) return;
    final key = kind == 'payments' ? 'paymentsNextCursor' : 'historyNextCursor';
    final cursor = current[key];
    if (cursor is! String) return;
    final request = ++generation;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final page = await widget.api.get(
        'coach/commissions/$id/$kind?limit=50&after=${Uri.encodeQueryComponent(cursor)}',
      );
      if (!mounted || request != generation) return;
      setState(
        () => detail = {
          ...current,
          kind: [...?current[kind] as List?, ...items(page)],
          key: page['nextCursor'],
        },
      );
    } catch (e) {
      if (mounted && request == generation) setState(() => error = e);
    } finally {
      if (mounted && request == generation) setState(() => busy = false);
    }
  }

  Widget summary(Json row) => StudioSummary(
    title: '${row['periodStart']} — ${row['periodEnd']}',
    copy: c,
    status: row['status'] == 'PENDING' ? 'COMMISSION_PENDING' : row['status'],
    children: [
      Text('${c.t('Assigned', 'المخصص')}: ${row['amount']} SAR'),
      Text('${c.t('Paid', 'المدفوع')}: ${row['paidAmount']} SAR'),
      Text('${c.t('Outstanding', 'المتبقي')}: ${row['outstandingAmount']} SAR'),
      Text(row['notes']?.toString() ?? ''),
      StudioDate(row['createdAt'], copy: c),
    ],
  );
  @override
  Widget build(BuildContext context) {
    if (!widget.api.signedIn) return const SizedBox.shrink();
    final value = detail;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StudioSection(
          c.t('Your financial profile', 'ملفك المالي'),
          subtitle: c.t(
            'Studio Admin assigns amounts and records payments. This profile is read-only.',
            'يحدد مدير الاستوديو المبالغ ويسجل المدفوعات. هذا الملف للعرض فقط.',
          ),
        ),
        if (error != null)
          StudioNotice(message: c.error(error!), tone: StudioTone.error),
        if (selected == null)
          Records(
            key: ValueKey('own-commissions-$revision'),
            api: widget.api,
            path: 'coach/commissions?limit=25',
            copy: c,
            emptyMessage: c.t(
              'No commission distributions have been assigned.',
              'لم يتم تخصيص توزيعات عمولات بعد.',
            ),
            row: (row) => Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                summary(row),
                TextButton(
                  onPressed: () => load(row['id'] as String),
                  child: Text(
                    c.t(
                      'View distribution and payments',
                      'عرض التوزيع والمدفوعات',
                    ),
                  ),
                ),
              ],
            ),
          )
        else ...[
          Wrap(
            children: [
              TextButton(
                onPressed: busy
                    ? null
                    : () {
                        generation++;
                        setState(() {
                          selected = null;
                          detail = null;
                          error = null;
                          revision++;
                        });
                      },
                child: Text(c.t('All distributions', 'كل التوزيعات')),
              ),
              TextButton(
                onPressed: busy ? null : () => load(selected!),
                child: Text(c.t('Refresh', 'تحديث')),
              ),
            ],
          ),
          if (busy) const LinearProgressIndicator(),
          if (value != null) ...[
            summary(value),
            StudioSection(c.t('Payment history', 'سجل المدفوعات')),
            for (final p in (value['payments'] as List).cast<Json>())
              StudioSummary(
                title: '${p['amount']} SAR',
                copy: c,
                children: [
                  StudioDate(p['paidAt'], copy: c),
                  Text(p['reference'] as String),
                  Text(p['notes'] as String),
                  if (p['reversedAt'] != null) ...[
                    Text(c.t('Payment record reversed', 'تم عكس سجل الدفعة')),
                    StudioDate(p['reversedAt'], copy: c),
                  ],
                ],
              ),
            if ((value['payments'] as List).isEmpty)
              Text(c.t('No payments recorded.', 'لا توجد مدفوعات مسجلة.')),
            if (value['paymentsNextCursor'] != null)
              TextButton(
                onPressed: busy ? null : () => more('payments'),
                child: Text(
                  c.t('Load more payments', 'تحميل المزيد من المدفوعات'),
                ),
              ),
            StudioSection(c.t('Distribution history', 'سجل التوزيع')),
            for (final h in (value['history'] as List).cast<Json>())
              StudioSummary(
                title:
                    '${h['amount']} SAR · ${h['periodStart']} — ${h['periodEnd']}',
                copy: c,
                children: [
                  Text(h['notes'] as String),
                  StudioDate(h['recordedAt'], copy: c),
                ],
              ),
            if (value['historyNextCursor'] != null)
              TextButton(
                onPressed: busy ? null : () => more('history'),
                child: Text(
                  c.t('Load more revisions', 'تحميل المزيد من التعديلات'),
                ),
              ),
          ],
        ],
        AccountDeletionRequestCard(api: widget.api),
      ],
    );
  }
}
