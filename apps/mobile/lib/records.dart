import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'strings.dart';
import 'design_system.dart';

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
  int generation = 0;
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void didUpdateWidget(covariant Records old) {
    super.didUpdateWidget(old);
    if (old.path != widget.path || old.api != widget.api) load(clear: true);
  }

  Future<void> load({bool more = false, bool clear = false}) async {
    if (more && (busy || next == null)) return;
    final request = ++generation;
    final api = widget.api, path = widget.path;
    setState(() {
      busy = true;
      error = null;
      if (clear) {
        rows = [];
        next = null;
      }
    });
    try {
      final join = path.contains('?') ? '&' : '?';
      final data = await api.get(
        path + (more ? '${join}after=${Uri.encodeQueryComponent(next!)}' : ''),
      );
      if (!mounted || request != generation) return;
      setState(() {
        rows = [if (more) ...rows, ...items(data)];
        next = data is Map ? data['nextCursor'] as String? : null;
        error = null;
      });
    } catch (e) {
      if (mounted && request == generation) setState(() => error = e);
    } finally {
      if (mounted && request == generation) setState(() => busy = false);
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
        if (busy)
          StudioLoading(
            label: c.t('Loading records…', 'جارٍ تحميل السجلات…'),
            skeleton: rows.isEmpty,
          ),
        if (error != null)
          StudioNotice(
            message: c.error(error!),
            tone: StudioTone.error,
            action: StudioButton(
              label: c.t('Try again', 'حاول مجدداً'),
              secondary: true,
              onPressed: busy ? null : () => load(),
            ),
          ),
        ...rows.map(widget.row),
        if (!busy && rows.isEmpty && error == null)
          StudioEmpty(
            message: c.t('No records to show.', 'لا توجد سجلات للعرض.'),
          ),
        if (next != null)
          StudioButton(
            label: c.t('Load more', 'عرض المزيد'),
            secondary: true,
            onPressed: busy ? null : () => load(more: true),
          ),
      ],
    );
  }
}
