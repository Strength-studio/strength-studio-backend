# S10 Coach operational integration

30 November 2026. Reuse current assigned/served-Coach read scope, assigned schedule,
minimal confirmed roster and immutable participant history. Do not add alternate
attendance state, booking authority, financial access or commission visibility.
Existing Dashboard attendance/Coach pages remain the operational interface and gain
inbox navigation. Flutter Coach accounts use their own schedule/Client/inbox
navigation; Client finance and membership controls are absent.

Submission uses the server capture flag, server clock, exact schedule revision and
explicit ATTENDED participant. Return/reaffirmation shows the exact latest Admin
reason and requires acknowledgement before posting its exact return ID and revision.
History paginates and distinguishes pending/returned/verified evidence. Commands keep
their immutable retry intent; all eligibility and reassignment checks stay server-side.
Notifications reuse approved schedule/return recipients. Production capture remains
closed; Coach availability/unavailability policy is not approved and has no action.

Native navigation is keyed to account identity so logout/account change removes all
pushed routes and dialogs. Lifecycle concealment covers the entire Navigator, including
roster/history overlays, while preserving same-account state on resumption.

Checks: existing route/role/reassignment/return/reaffirmation/S5 verification regression;
new mobile exact submission, reviewed-return acknowledgement and stale-result/privacy
navigation tests; no finance/Admin controls or unrelated Coach routes.
