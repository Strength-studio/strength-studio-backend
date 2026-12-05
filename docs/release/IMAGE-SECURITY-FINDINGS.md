# Built-image security findings

Source `43a3f15ddcf2a85363a4dcb6ae80db890c76c9cc`. [Full exact-source Foundation run](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47564744384); Trivy 0.77.0. Scan reports are preserved in the run's server-security artifact for 14 days. Raw counts are package/advisory occurrences per image, not unique vulnerabilities across services. npm dependency audits returned zero findings; they do not replace OS/native review.

| Image | HIGH + CRITICAL occurrences | Fix available in scanner DB | No fix listed |
|---|---:|---:|---:|
| backend | 17 | 0 | 17 |
| dashboard | 17 | 0 | 17 |
| migrator | 17 | 0 | 17 |
| postgres | 94 | 0 | 94 |
| nginx | 0 | 0 | 0 |

Gate result: **PASS for fix-available HIGH/CRITICAL**. It is not a zero-vulnerability attestation. **Production security risk acceptance remains BLOCKED**, with no blanket exception granted. Refresh reports at actual release time. No ignore file or fabricated VEX suppresses these results.

Critical triage uses primary Debian sources:

- [CVE-2023-45853](https://security-tracker.debian.org/tracker/CVE-2023-45853): Debian's Bookworm notes say the vulnerable bundled MiniZip code is not built into these binaries. This is relevant vendor evidence for review of the scanner's zlib1g finding; raw findings remain visible and no local suppression is applied.
- [CVE-2025-7458](https://security-tracker.debian.org/tracker/CVE-2025-7458): Bookworm SQLite remains listed vulnerable, with Debian classifying it as a minor no-DSA issue; exploiting it requires arbitrary crafted SQLite SQL. The studio application uses PostgreSQL, but absence of a public SQLite feature is not proof that every image code path is unaffected. Retain for image-level review/remediation.
- [CVE-2026-6653](https://security-tracker.debian.org/tracker/CVE-2026-6653): Bookworm libxml2 remains vulnerable/postponed in Debian's tracker. A private database and constrained application endpoints reduce exposure; they do not prove the vulnerable parser unreachable. No exploitability exemption is asserted.

35 unique HIGH/CRITICAL advisory IDs across all images:

| Advisory | Scanner severity | Packages | Images | Listed fixed version |
|---|---|---|---|---|
| [CVE-2023-45853](https://security-tracker.debian.org/tracker/CVE-2023-45853) | CRITICAL | zlib1g | backend, dashboard, migrator, postgres | None in selected release scan |
| [CVE-2025-7458](https://security-tracker.debian.org/tracker/CVE-2025-7458) | CRITICAL | libsqlite3-0 | postgres | None in selected release scan |
| [CVE-2026-6653](https://security-tracker.debian.org/tracker/CVE-2026-6653) | CRITICAL | libxml2 | postgres | None in selected release scan |
| [CVE-2023-2953](https://security-tracker.debian.org/tracker/CVE-2023-2953) | HIGH | libldap-2.5-0 | postgres | None in selected release scan |
| [CVE-2025-69720](https://security-tracker.debian.org/tracker/CVE-2025-69720) | HIGH | libncursesw6, libtinfo6, ncurses-base, ncurses-bin | backend, dashboard, migrator, postgres | None in selected release scan |
| [CVE-2026-107364](https://security-tracker.debian.org/tracker/CVE-2026-107364) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-112315](https://security-tracker.debian.org/tracker/CVE-2026-112315) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-112316](https://security-tracker.debian.org/tracker/CVE-2026-112316) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-112317](https://security-tracker.debian.org/tracker/CVE-2026-112317) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-112318](https://security-tracker.debian.org/tracker/CVE-2026-112318) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-112319](https://security-tracker.debian.org/tracker/CVE-2026-112319) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-112320](https://security-tracker.debian.org/tracker/CVE-2026-112320) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-112321](https://security-tracker.debian.org/tracker/CVE-2026-112321) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-112322](https://security-tracker.debian.org/tracker/CVE-2026-112322) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-112323](https://security-tracker.debian.org/tracker/CVE-2026-112323) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-11822](https://security-tracker.debian.org/tracker/CVE-2026-11822) | HIGH | libsqlite3-0 | postgres | None in selected release scan |
| [CVE-2026-11824](https://security-tracker.debian.org/tracker/CVE-2026-11824) | HIGH | libsqlite3-0 | postgres | None in selected release scan |
| [CVE-2026-118380](https://security-tracker.debian.org/tracker/CVE-2026-118380) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-119079](https://security-tracker.debian.org/tracker/CVE-2026-119079) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-119373](https://security-tracker.debian.org/tracker/CVE-2026-119373) | HIGH | libsqlite3-0 | postgres | None in selected release scan |
| [CVE-2026-119374](https://security-tracker.debian.org/tracker/CVE-2026-119374) | HIGH | libsqlite3-0 | postgres | None in selected release scan |
| [CVE-2026-119379](https://security-tracker.debian.org/tracker/CVE-2026-119379) | HIGH | libsqlite3-0 | postgres | None in selected release scan |
| [CVE-2026-16742](https://security-tracker.debian.org/tracker/CVE-2026-16742) | HIGH | libsystemd-shared, libsystemd0, libudev1, systemd | backend, dashboard, migrator, postgres | None in selected release scan |
| [CVE-2026-41992](https://security-tracker.debian.org/tracker/CVE-2026-41992) | HIGH | gzip | backend, dashboard, migrator, postgres | None in selected release scan |
| [CVE-2026-53613](https://security-tracker.debian.org/tracker/CVE-2026-53613) | HIGH | bsdutils, libblkid1, libfdisk1, libmount1, libsmartcols1, libuuid1, mount, util-linux, util-linux-extra | backend, dashboard, migrator, postgres | None in selected release scan |
| [CVE-2026-54369](https://security-tracker.debian.org/tracker/CVE-2026-54369) | HIGH | libacl1 | backend, dashboard, migrator, postgres | None in selected release scan |
| [CVE-2026-71199](https://security-tracker.debian.org/tracker/CVE-2026-71199) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-71200](https://security-tracker.debian.org/tracker/CVE-2026-71200) | HIGH | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 | postgres | None in selected release scan |
| [CVE-2026-74860](https://security-tracker.debian.org/tracker/CVE-2026-74860) | HIGH | libxml2 | postgres | None in selected release scan |
| [CVE-2026-86138](https://security-tracker.debian.org/tracker/CVE-2026-86138) | HIGH | libxml2 | postgres | None in selected release scan |
| [CVE-2026-86140](https://security-tracker.debian.org/tracker/CVE-2026-86140) | HIGH | libxml2 | postgres | None in selected release scan |
| [CVE-2026-86142](https://security-tracker.debian.org/tracker/CVE-2026-86142) | HIGH | libxml2 | postgres | None in selected release scan |
| [CVE-2026-86143](https://security-tracker.debian.org/tracker/CVE-2026-86143) | HIGH | libxml2 | postgres | None in selected release scan |
| [CVE-2026-86144](https://security-tracker.debian.org/tracker/CVE-2026-86144) | HIGH | libxml2 | postgres | None in selected release scan |
| [CVE-2026-9538](https://security-tracker.debian.org/tracker/CVE-2026-9538) | HIGH | libperl5.36, perl, perl-base, perl-modules-5.36 | backend, dashboard, migrator, postgres | None in selected release scan |

All fix-available findings from the initial public bases were addressed by dependency overrides, OS package refresh, removal of unused global Node package managers and a pinned current-Go gosu rebuild. Debian/glibc compatibility is preserved for PostgreSQL; its existing-index minor-upgrade review remains separately required. The owner and technical security reviewer must decide remediation/acceptance from complete reports before production authorization.
