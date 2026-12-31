# Strength Studio — Security & Risk Register

**Date:** 2026-12-31  
**Scanner:** Pinned Trivy `0.77.0` + `pnpm audit --prod --audit-level high`

## 1. Application Dependency Security

- **`pnpm audit --prod --audit-level high`:** **PASS** (`No known vulnerabilities found`).
- **`ws@8.23.4` Remediation:** Eliminated all **8 fixable** HIGH/CRITICAL findings (4 in `backend`, 4 in `migrator`) by overriding `'ws@8': 8.23.4` in `pnpm-workspace.yaml` and regenerating `pnpm-lock.yaml` with pinned `pnpm@10.34.9`.

## 2. Container Image Vulnerability Summary (Trivy 0.77.0)

> **Important:** The 5 production images have **0 fixable HIGH/CRITICAL** vulnerabilities, but they are **NOT vulnerability-free**. **132 unfixed** upstream Debian 12.15 OS package findings remain and are tracked below as accepted residual risk pending upstream Debian/base-image fixes.

| Image | Fixable HIGH/CRITICAL | Unfixed HIGH/CRITICAL | Risk Classification & Mitigation |
|---|---:|---:|---|
| `strength-studio/nginx` | 0 | 0 | Clean; sole public entrypoint (`:80`/`:443`). |
| `strength-studio/backend` | 0 | 12 | Debian 12.15 OS packages with no upstream fix; internal network only, non-root, `cap_drop: [ALL]`, read-only rootfs. |
| `strength-studio/migrator` | 0 | 12 | Same base as backend; one-shot migration container, not long-running, no network exposure. |
| `strength-studio/dashboard` | 0 | 12 | Debian 12.15 OS packages with no upstream fix; internal network only behind Nginx, non-root, `cap_drop: [ALL]`. |
| `strength-studio/postgres` | 0 | 96 | Debian 12.15 OS packages with no upstream fix; GPG packages purged; internal-only (`172.29.0.0/24`), no host port, `cap_drop: [ALL]` + minimal `cap_add: [CHOWN, SETUID, SETGID, DAC_OVERRIDE]`. |
| **Total** | **0** | **132** | Re-scan on every base image rebuild and monthly maintenance cycle. |

## 3. Infrastructure & Operational Risks

| ID | Risk | Severity | Current Status / Mitigation |
|---|---|---|---|
| **R-01** | KVM1 VPS has 3.823 GiB RAM and **0B swap** | Medium | Add a 2 GB `/swapfile` (`vm.swappiness=10`) on `srv2220893` before starting the production Compose stack. |
| **R-02** | 132 unfixed Debian 12.15 OS CVEs | Medium | No upstream Debian fix available yet; mitigated by strict network isolation (only Nginx public), `cap_drop: [ALL]`, non-root runtimes, and monthly base-image rebuilds. |
| **R-03** | Unresolved owner business policies (`OWNER_DECISIONS_REQUIRED.md`) | Medium | Fail-closed defaults in place (e.g., `PUSH_TRANSPORT=disabled`, `409 ADMIN_LIFECYCLE_POLICY_PENDING`, manual deletion acknowledgement). |
| **R-04** | Live SMTP & Push providers not yet configured | High (for launch) | Required before onboarding real clients; `SmtpEmailTransport` is implemented and ready for live credentials. |
| **R-05** | Mobile signing & physical-device QA pending | High (for mobile launch) | Android keystore and Apple Developer / App Store Connect signing must be completed by owner before store submission. |
