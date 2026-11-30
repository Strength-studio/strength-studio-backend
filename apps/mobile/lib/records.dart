import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'strings.dart';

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
