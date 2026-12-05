import 'package:material_ui/material_ui.dart';

import 'design_system.dart';
import 'strings.dart';

enum StudioRole { client, coach }

class StudioDestination {
  const StudioDestination(this.label, this.icon);
  final String label;
  final IconData icon;
}

List<StudioDestination> studioDestinations(
  StudioRole role,
  Copy c,
) => switch (role) {
  StudioRole.client => [
    StudioDestination(c.t('Home', 'الرئيسية'), Icons.home_outlined),
    StudioDestination(
      c.t('Memberships', 'العضويات'),
      Icons.card_membership_outlined,
    ),
    StudioDestination(c.t('Bookings', 'الحجوزات'), Icons.event_outlined),
    StudioDestination(c.t('Inbox', 'الإشعارات'), Icons.notifications_outlined),
    StudioDestination(
      c.t('Finances', 'الحساب المالي'),
      Icons.receipt_long_outlined,
    ),
  ],
  StudioRole.coach => [
    StudioDestination(
      c.t('My schedule', 'جدولي'),
      Icons.calendar_month_outlined,
    ),
    StudioDestination(c.t('My Clients', 'عملائي'), Icons.people_outline),
    StudioDestination(c.t('Inbox', 'الإشعارات'), Icons.notifications_outlined),
    StudioDestination(
      c.t('Financial profile', 'الملف المالي'),
      Icons.receipt_long_outlined,
    ),
  ],
};

/// Navigation state stays with the identity-keyed caller, never across accounts.
class StudioShell extends StatelessWidget {
  const StudioShell({
    super.key,
    required this.role,
    required this.copy,
    required this.selectedIndex,
    required this.onSelected,
    required this.onLanguage,
    required this.onLogout,
    required this.body,
  });
  final StudioRole role;
  final Copy copy;
  final int selectedIndex;
  final ValueChanged<int> onSelected;
  final VoidCallback onLanguage, onLogout;
  final Widget body;
  @override
  Widget build(BuildContext context) {
    final destinations = studioDestinations(role, copy);
    return LayoutBuilder(
      builder: (context, constraints) {
        final wide = constraints.maxWidth >= StudioTokens.railBreakpoint;
        final nav = wide
            ? NavigationRail(
                selectedIndex: selectedIndex,
                onDestinationSelected: onSelected,
                labelType: NavigationRailLabelType.all,
                destinations: [
                  for (final d in destinations)
                    NavigationRailDestination(
                      icon: Icon(d.icon),
                      label: Text(d.label),
                    ),
                ],
              )
            : null;
        return PopScope(
          canPop: selectedIndex == 0,
          onPopInvokedWithResult: (didPop, result) {
            if (!didPop && selectedIndex != 0) onSelected(0);
          },
          child: Scaffold(
            appBar: AppBar(
              title: Text(destinations[selectedIndex].label),
              actions: [
                TextButton(
                  onPressed: onLanguage,
                  child: Text(copy.ar ? 'English' : 'العربية'),
                ),
                IconButton(
                  tooltip: copy.t('Sign out', 'تسجيل الخروج'),
                  onPressed: onLogout,
                  icon: const Icon(Icons.logout),
                ),
              ],
            ),
            body: SafeArea(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ?nav,
                  if (nav != null) const VerticalDivider(width: 1),
                  Expanded(
                    child: Column(
                      children: [
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.symmetric(
                            horizontal: StudioTokens.xl,
                            vertical: StudioTokens.md,
                          ),
                          decoration: const BoxDecoration(
                            color: StudioTokens.surface,
                            border: Border(
                              bottom: BorderSide(color: StudioTokens.line),
                            ),
                          ),
                          child: Wrap(
                            alignment: WrapAlignment.spaceBetween,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            spacing: StudioTokens.lg,
                            runSpacing: StudioTokens.sm,
                            children: [
                              const StudioLogo(width: 144),
                              Text(
                                role == StudioRole.client
                                    ? copy.t('Client space', 'مساحة العميل')
                                    : copy.t('Coach space', 'مساحة المدرب'),
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ),
                        Expanded(
                          child: Align(
                            alignment: Alignment.topCenter,
                            child: ConstrainedBox(
                              constraints: const BoxConstraints(
                                maxWidth: StudioTokens.readingWidth,
                              ),
                              child: body,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            bottomNavigationBar: wide
                ? null
                : NavigationBar(
                    labelBehavior:
                        MediaQuery.textScalerOf(context).scale(14) > 21
                        ? NavigationDestinationLabelBehavior.alwaysHide
                        : NavigationDestinationLabelBehavior.onlyShowSelected,
                    selectedIndex: selectedIndex,
                    onDestinationSelected: onSelected,
                    destinations: [
                      for (final d in destinations)
                        NavigationDestination(
                          icon: Icon(d.icon),
                          label: d.label,
                        ),
                    ],
                  ),
          ),
        );
      },
    );
  }
}
