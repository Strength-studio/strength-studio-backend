import 'package:material_ui/material_ui.dart';

import 'strings.dart';

/// Source RGB values from the supplied visual identity, plus accessible UI states.
abstract final class StudioTokens {
  static const primary = Color(0xffa42875);
  static const plum = Color(0xff7f2668);
  static const accent = Color(0xffd1208c);
  static const ink = Color(0xff000000);
  static const secondaryInk = Color(0xff474848);
  static const muted = Color(0xffa0a09f);
  static const canvas = Color(0xfff8f6f8);
  static const surface = Color(0xffffffff);
  static const line = Color(0xffe5dfe4);
  static const tint = Color(0xfff6eaf2);
  static const success = Color(0xff216c4b);
  static const warning = Color(0xff7b5100);
  static const error = Color(0xffb3261e);
  static const xs = 4.0, sm = 8.0, md = 12.0, lg = 16.0;
  static const xl = 24.0, xxl = 32.0, xxxl = 48.0;
  static const fieldRadius = 8.0, cardRadius = 16.0, overlayRadius = 24.0;
  static const restingElevation = 0.0, overlayElevation = 2.0;
  static const smallIcon = 20.0, icon = 24.0, touch = 48.0;
  static const formWidth = 480.0, readingWidth = 720.0, railBreakpoint = 840.0;
  static const font = 'StudioAdir';
  static const pagePadding = EdgeInsets.all(xl);
}

ThemeData studioTheme() {
  final scheme =
      ColorScheme.fromSeed(
        seedColor: StudioTokens.primary,
        brightness: Brightness.light,
      ).copyWith(
        primary: StudioTokens.primary,
        onPrimary: StudioTokens.surface,
        secondary: StudioTokens.plum,
        onSecondary: StudioTokens.surface,
        surface: StudioTokens.surface,
        onSurface: StudioTokens.ink,
        onSurfaceVariant: StudioTokens.secondaryInk,
        outline: StudioTokens.muted,
        outlineVariant: StudioTokens.line,
        error: StudioTokens.error,
      );
  final base = ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    fontFamily: StudioTokens.font,
  );
  const shape = RoundedRectangleBorder(
    borderRadius: BorderRadius.all(Radius.circular(StudioTokens.fieldRadius)),
  );
  final button = ButtonStyle(
    minimumSize: const WidgetStatePropertyAll(
      Size(StudioTokens.touch, StudioTokens.touch),
    ),
    padding: const WidgetStatePropertyAll(
      EdgeInsets.symmetric(
        horizontal: StudioTokens.xl,
        vertical: StudioTokens.md,
      ),
    ),
    shape: const WidgetStatePropertyAll(shape),
    textStyle: WidgetStatePropertyAll(
      base.textTheme.labelLarge?.copyWith(
        fontSize: 16,
        fontWeight: FontWeight.w700,
      ),
    ),
  );
  return base.copyWith(
    scaffoldBackgroundColor: StudioTokens.canvas,
    textTheme: base.textTheme.copyWith(
      headlineMedium: base.textTheme.headlineMedium?.copyWith(
        fontSize: 30,
        fontWeight: FontWeight.w700,
        height: 1.3,
      ),
      headlineSmall: base.textTheme.headlineSmall?.copyWith(
        fontSize: 24,
        fontWeight: FontWeight.w700,
        height: 1.35,
      ),
      titleLarge: base.textTheme.titleLarge?.copyWith(
        fontSize: 22,
        fontWeight: FontWeight.w700,
      ),
      titleMedium: base.textTheme.titleMedium?.copyWith(
        fontSize: 18,
        fontWeight: FontWeight.w700,
        height: 1.4,
      ),
      bodyLarge: base.textTheme.bodyLarge?.copyWith(fontSize: 17, height: 1.55),
      bodyMedium: base.textTheme.bodyMedium?.copyWith(
        fontSize: 17,
        height: 1.55,
      ),
      bodySmall: base.textTheme.bodySmall?.copyWith(
        fontSize: 14,
        height: 1.5,
        color: StudioTokens.secondaryInk,
      ),
      labelLarge: base.textTheme.labelLarge?.copyWith(
        fontSize: 16,
        fontWeight: FontWeight.w700,
      ),
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: StudioTokens.surface,
      foregroundColor: StudioTokens.ink,
      elevation: StudioTokens.restingElevation,
      scrolledUnderElevation: StudioTokens.overlayElevation,
      centerTitle: false,
      toolbarHeight: 72,
    ),
    cardTheme: const CardThemeData(
      color: StudioTokens.surface,
      surfaceTintColor: Colors.transparent,
      elevation: StudioTokens.restingElevation,
      margin: EdgeInsets.only(bottom: StudioTokens.md),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.all(
          Radius.circular(StudioTokens.cardRadius),
        ),
        side: BorderSide(color: StudioTokens.line),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(style: button),
    outlinedButtonTheme: OutlinedButtonThemeData(style: button),
    textButtonTheme: TextButtonThemeData(style: button),
    iconButtonTheme: const IconButtonThemeData(
      style: ButtonStyle(
        minimumSize: WidgetStatePropertyAll(
          Size(StudioTokens.touch, StudioTokens.touch),
        ),
      ),
    ),
    inputDecorationTheme: const InputDecorationThemeData(
      filled: true,
      fillColor: StudioTokens.surface,
      contentPadding: EdgeInsets.symmetric(
        horizontal: StudioTokens.lg,
        vertical: StudioTokens.lg,
      ),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.all(
          Radius.circular(StudioTokens.fieldRadius),
        ),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.all(
          Radius.circular(StudioTokens.fieldRadius),
        ),
        borderSide: BorderSide(color: StudioTokens.secondaryInk),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.all(
          Radius.circular(StudioTokens.fieldRadius),
        ),
        borderSide: BorderSide(color: StudioTokens.primary, width: 2),
      ),
    ),
    dialogTheme: const DialogThemeData(
      backgroundColor: StudioTokens.surface,
      surfaceTintColor: Colors.transparent,
      elevation: StudioTokens.overlayElevation,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.all(
          Radius.circular(StudioTokens.overlayRadius),
        ),
      ),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: StudioTokens.surface,
      showDragHandle: true,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(StudioTokens.overlayRadius),
        ),
      ),
    ),
    navigationBarTheme: const NavigationBarThemeData(
      backgroundColor: StudioTokens.surface,
      indicatorColor: StudioTokens.tint,
      elevation: StudioTokens.restingElevation,
      labelBehavior: NavigationDestinationLabelBehavior.onlyShowSelected,
    ),
    navigationRailTheme: const NavigationRailThemeData(
      backgroundColor: StudioTokens.surface,
      indicatorColor: StudioTokens.tint,
      useIndicator: true,
    ),
    dividerTheme: const DividerThemeData(
      color: StudioTokens.line,
      space: StudioTokens.xl,
    ),
  );
}

class StudioLogo extends StatelessWidget {
  const StudioLogo({super.key, this.width = 200});
  final double width;
  @override
  Widget build(BuildContext context) => Image.asset(
    'assets/brand/strength-studio.png',
    width: width,
    fit: BoxFit.contain,
    semanticLabel: 'Strength Studio',
    matchTextDirection: false,
  );
}

class StudioSection extends StatelessWidget {
  const StudioSection(this.title, {super.key, this.subtitle, this.action});
  final String title;
  final String? subtitle;
  final Widget? action;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(
      top: StudioTokens.sm,
      bottom: StudioTokens.lg,
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Semantics(
          header: true,
          child: Text(title, style: Theme.of(context).textTheme.titleLarge),
        ),
        if (subtitle != null)
          Text(subtitle!, style: Theme.of(context).textTheme.bodySmall),
        ?action,
      ],
    ),
  );
}

class StudioCard extends StatelessWidget {
  const StudioCard({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.all(StudioTokens.lg),
      child: child,
    ),
  );
}

class StudioButton extends StatelessWidget {
  const StudioButton({
    super.key,
    required this.label,
    this.onPressed,
    this.secondary = false,
  });
  final String label;
  final VoidCallback? onPressed;
  final bool secondary;
  @override
  Widget build(BuildContext context) => secondary
      ? OutlinedButton(
          onPressed: onPressed,
          child: Text(label, textAlign: TextAlign.center),
        )
      : FilledButton(
          onPressed: onPressed,
          child: Text(label, textAlign: TextAlign.center),
        );
}

/// A shared field; password content never enters custom semantics or logs.
class StudioField extends StatefulWidget {
  const StudioField({
    super.key,
    required this.controller,
    required this.label,
    this.enabled = true,
    this.password = false,
    this.keyboardType,
    this.autofillHints,
    this.onSubmitted,
    this.textInputAction,
    this.showPasswordLabel,
    this.hidePasswordLabel,
    this.search = false,
  });
  final TextEditingController controller;
  final String label;
  final bool enabled, password, search;
  final TextInputType? keyboardType;
  final Iterable<String>? autofillHints;
  final ValueChanged<String>? onSubmitted;
  final TextInputAction? textInputAction;
  final String? showPasswordLabel, hidePasswordLabel;
  @override
  State<StudioField> createState() => _StudioFieldState();
}

class _StudioFieldState extends State<StudioField> {
  bool reveal = false;
  @override
  Widget build(BuildContext context) => TextField(
    controller: widget.controller,
    enabled: widget.enabled,
    keyboardType: widget.keyboardType,
    autofillHints: widget.autofillHints,
    textInputAction: widget.textInputAction,
    onSubmitted: widget.onSubmitted,
    obscureText: widget.password && !reveal,
    autocorrect:
        !widget.password && widget.keyboardType != TextInputType.emailAddress,
    enableSuggestions: !widget.password,
    decoration: InputDecoration(
      labelText: widget.label,
      prefixIcon: widget.search ? const Icon(Icons.search) : null,
      suffixIcon: widget.password
          ? IconButton(
              onPressed: widget.enabled
                  ? () => setState(() => reveal = !reveal)
                  : null,
              tooltip: reveal
                  ? widget.hidePasswordLabel
                  : widget.showPasswordLabel,
              icon: Icon(
                reveal
                    ? Icons.visibility_off_outlined
                    : Icons.visibility_outlined,
              ),
            )
          : null,
    ),
  );
}

enum StudioTone { information, success, warning, error }

class StudioNotice extends StatelessWidget {
  const StudioNotice({
    super.key,
    required this.message,
    this.tone = StudioTone.information,
    this.action,
    this.announce = true,
  });
  final String message;
  final StudioTone tone;
  final Widget? action;
  final bool announce;
  @override
  Widget build(BuildContext context) {
    final color = switch (tone) {
      StudioTone.information => StudioTokens.plum,
      StudioTone.success => StudioTokens.success,
      StudioTone.warning => StudioTokens.warning,
      StudioTone.error => StudioTokens.error,
    };
    final icon = switch (tone) {
      StudioTone.information => Icons.info_outline,
      StudioTone.success => Icons.check_circle_outline,
      StudioTone.warning => Icons.warning_amber_rounded,
      StudioTone.error => Icons.error_outline,
    };
    return Semantics(
      liveRegion: announce,
      child: Container(
        margin: const EdgeInsets.only(bottom: StudioTokens.lg),
        padding: const EdgeInsets.all(StudioTokens.lg),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.06),
          borderRadius: BorderRadius.circular(StudioTokens.cardRadius),
          border: Border.all(color: color.withValues(alpha: 0.3)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ExcludeSemantics(
                  child: Icon(icon, color: color, size: StudioTokens.icon),
                ),
                const SizedBox(width: StudioTokens.md),
                Expanded(
                  child: Text(message, style: TextStyle(color: color)),
                ),
              ],
            ),
            if (action != null)
              Padding(
                padding: const EdgeInsets.only(top: StudioTokens.sm),
                child: action,
              ),
          ],
        ),
      ),
    );
  }
}

class StudioEmpty extends StatelessWidget {
  const StudioEmpty({
    super.key,
    required this.message,
    this.icon = Icons.inbox_outlined,
  });
  final String message;
  final IconData icon;
  @override
  Widget build(BuildContext context) => StudioCard(
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: StudioTokens.xl),
      child: Column(
        children: [
          ExcludeSemantics(
            child: Icon(
              icon,
              color: StudioTokens.plum,
              size: StudioTokens.xxxl,
            ),
          ),
          const SizedBox(height: StudioTokens.md),
          Text(message, textAlign: TextAlign.center),
        ],
      ),
    ),
  );
}

class StudioSkeleton extends StatelessWidget {
  const StudioSkeleton({super.key});
  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: StudioCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final width in [0.65, 1.0, 0.4])
            Padding(
              padding: const EdgeInsets.symmetric(vertical: StudioTokens.xs),
              child: FractionallySizedBox(
                widthFactor: width,
                child: Container(
                  height: StudioTokens.md,
                  decoration: BoxDecoration(
                    color: StudioTokens.line,
                    borderRadius: BorderRadius.circular(StudioTokens.xs),
                  ),
                ),
              ),
            ),
        ],
      ),
    ),
  );
}

class StudioLoading extends StatelessWidget {
  const StudioLoading({super.key, required this.label, this.skeleton = false});
  final String label;
  final bool skeleton;
  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    label: label,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ExcludeSemantics(
          child: Text(label, style: Theme.of(context).textTheme.bodySmall),
        ),
        const SizedBox(height: StudioTokens.sm),
        const LinearProgressIndicator(),
        const SizedBox(height: StudioTokens.lg),
        if (skeleton) const StudioSkeleton(),
      ],
    ),
  );
}

class StudioStatus extends StatelessWidget {
  const StudioStatus({super.key, required this.value, required this.copy});
  final Object? value;
  final Copy copy;
  @override
  Widget build(BuildContext context) {
    final tone = switch (value) {
      'ACTIVE' ||
      'VERIFIED' ||
      'CONFIRMED' ||
      'APPROVED' ||
      'SETTLED' => StudioTone.success,
      'RETURNED' ||
      'PENDING_REVIEW' ||
      'PENDING' ||
      'OVERDUE' ||
      'UNCERTAIN' => StudioTone.warning,
      'REJECTED' || 'TERMINATED' => StudioTone.error,
      _ => StudioTone.information,
    };
    final color = switch (tone) {
      StudioTone.success => StudioTokens.success,
      StudioTone.warning => StudioTokens.warning,
      StudioTone.error => StudioTokens.error,
      _ => StudioTokens.plum,
    };
    return Align(
      alignment: AlignmentDirectional.centerStart,
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: StudioTokens.md,
          vertical: StudioTokens.xs,
        ),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.07),
          borderRadius: BorderRadius.circular(StudioTokens.fieldRadius),
        ),
        child: Text(
          copy.status(value),
          style: TextStyle(color: color, fontWeight: FontWeight.w700),
        ),
      ),
    );
  }
}

class StudioSummary extends StatelessWidget {
  const StudioSummary({
    super.key,
    required this.title,
    required this.copy,
    this.status,
    this.subtitle,
    this.children = const [],
  });
  final String title;
  final Copy copy;
  final Object? status;
  final String? subtitle;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => StudioCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(title, style: Theme.of(context).textTheme.titleMedium),
        if (status != null)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: StudioTokens.sm),
            child: StudioStatus(value: status, copy: copy),
          ),
        if (subtitle != null) Text(subtitle!),
        ...children,
      ],
    ),
  );
}

class StudioAmount extends StatelessWidget {
  const StudioAmount(this.amount, {super.key, required this.copy});
  final String amount;
  final Copy copy;
  @override
  Widget build(BuildContext context) =>
      Text('$amount ${copy.t('SAR', 'ر.س')}', textDirection: TextDirection.ltr);
}

class StudioDate extends StatelessWidget {
  const StudioDate(this.value, {super.key, required this.copy});
  final Object? value;
  final Copy copy;
  @override
  Widget build(BuildContext context) {
    final raw = value?.toString() ?? '—';
    final dateOnly = RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(raw);
    final text = dateOnly ? raw : studioTime(value);
    return Text(
      text,
      textDirection: TextDirection.ltr,
      semanticsLabel: dateOnly
          ? text
          : '${copy.t('Studio time (Riyadh)', 'توقيت الاستوديو (الرياض)')}: $text',
    );
  }
}

Future<bool> studioConfirm(
  BuildContext context, {
  required Copy copy,
  required String title,
  required String message,
}) async =>
    await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        scrollable: true,
        title: Text(title),
        content: Text(message),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(copy.t('Back', 'رجوع')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(copy.t('Confirm', 'تأكيد')),
          ),
        ],
      ),
    ) ??
    false;

// Drafts stay in this route only. Account changes dispose the navigator and draft.
mixin StudioDraftGuard<T extends StatefulWidget> on State<T> {
  bool get hasDraft;
  bool reviewing = false;
  bool _askingDiscard = false;
  Future<void> cancelDraft() async {
    if (_askingDiscard || reviewing) return;
    if (!hasDraft) {
      Navigator.pop(context);
      return;
    }
    _askingDiscard = true;
    final c = Copy.of(context);
    final discard = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(c.t('Discard this draft?', 'تجاهل المسودة؟')),
        content: Text(
          c.t(
            'Your unsent changes will be lost.',
            'ستفقد التغييرات غير المرسلة.',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(c.t('Keep editing', 'متابعة التعديل')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(c.t('Discard', 'تجاهل')),
          ),
        ],
      ),
    );
    _askingDiscard = false;
    if (mounted && discard == true) Navigator.pop(context);
  }

  Widget protectDraft(Widget child) => PopScope(
    canPop: false,
    onPopInvokedWithResult: (didPop, _) {
      if (!didPop) cancelDraft();
    },
    child: child,
  );
}

Future<T?> studioSheet<T>(
  BuildContext context, {
  required String title,
  required Widget child,
}) => showModalBottomSheet<T>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  builder: (ctx) => Padding(
    padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(ctx).bottom),
    child: ConstrainedBox(
      constraints: BoxConstraints(
        maxHeight: MediaQuery.sizeOf(ctx).height * 0.85,
      ),
      child: SingleChildScrollView(
        padding: StudioTokens.pagePadding,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [StudioSection(title), child],
        ),
      ),
    ),
  ),
);
