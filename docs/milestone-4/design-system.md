# Strength Studio mobile foundation

S12 proposal and implementation specification — 30 November 2026.

## Visual direction and provenance

Use the owner-supplied visual identity: white surfaces, charcoal hierarchy, disciplined
magenta actions and plum emphasis. Preserve the official horizontal S logo and its
proportions; no recreation, gradients or decorative fitness photography in operational
screens. Logo PNG is a transparent raster export cropped from page 1 of the supplied
PDF, not a generated mark. Adir Light/Bold are the supplied 29LT files (font embedding
metadata fsType=0); source packaging does not establish independent licensing review.
Only those two fonts and the logo are bundled, not the whole private source archive.
The brand guide specifies Adir for Arabic/English; REGAN/DIN files are not substituted
for body copy. App/store icon and splash changes remain S16.

## Tokens

| Token | Value / use |
|---|---|
| Primary | RGB #A42875; primary actions, selection |
| Plum | #7F2668; secondary emphasis |
| Accent | #D1208C; limited highlights, never state alone |
| Ink / secondary ink | #000000 / #474848 |
| Muted outline | #A0A09F; borders/decorative use, not small body text |
| Canvas / surface | #F8F6F8 / #FFFFFF |
| Space | 4, 8, 12, 16, 24, 32, 48 |
| Radius | 8 field, 16 card, 24 dialog/sheet |
| Elevation | 0 resting cards/navigation, 2 raised overlays |
| Icon / touch | 20 small, 24 standard; minimum interactive target 48 |
| Content widths | 480 form, 720 reading; rail breakpoint 840 |

Use Adir with 17px readable body, generous line height, 14px labels and bold section/
page headings. Respect system text scale; do not clamp it. Brand gray is not accessible
on white for small text; use secondary ink. Semantic success/warning/error palettes
are distinct from brand and always include icon/text. Buttons preserve disabled,
focused and pressed Material states with common minimum sizing.

## Components and adoption

`design_system.dart`: tokens/theme, official logo, branded page header, primary/
secondary buttons, labeled/password/search fields, card/info/error/empty/loading/
skeleton states, status chip, retry, confirmation, safe scrollable bottom sheet,
section heading, exact SAR/date display and Membership/session summary primitives.
Accept localized strings from Copy/callers; no local business calculations. Cards and
sheets use directional padding, wrapping text and intrinsic height rather than fixed
content heights. Status is not inferred from arbitrary colors. Formatting preserves
backend decimal strings and distinguishes date-only values from Riyadh instants.

`navigation.dart`: one shared adaptive shell with explicitly enumerated Client and
Coach destinations. Bottom navigation on phones; labeled rail on wide screens.
Selected phone destination keeps its label; other destinations retain accessible
labels/tooltips. Root back returns to the first destination before app exit; pushed
routes/dialogs retain native pop behavior. Language and sign-out remain available.
A role label is visible; no Admin/Staff or cross-role destination is added.

Preserve the identity-keyed Navigator, whole-Navigator lifecycle privacy cover,
scoped API client, current server roles and immutable retry intent. The Navigator
identity also includes current role, so same-ID role changes discard private routes.
Do not add navigation state persistence across accounts. No custom deep-link routing,
new backend endpoints, balance calculation, local booking authority or payment action.

Login and chrome receive the new foundation now. Existing domain cards and shared
Records states adopt common styling; detailed workflow content remains for S13/S14.
S12 review is required before beginning those redesign slices.
