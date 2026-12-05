# KVM1 resource assessment

Date: 2026-12-05 (Africa/Cairo). Repository preparation only. No live VPS, DNS, firewall, TLS, production data, deployment or cutover has been accessed or changed. Commands are for a future separately authorized operator.

[Hostinger advertises KVM1](https://www.hostinger.com/vps-hosting) as 1 vCPU/4 GB RAM/50 GB NVMe/4 TB bandwidth. These are planning assumptions; purchased allocation, OS, disk free space and workload have not been measured. A larger VPS is not assumed.

| Service | Hard memory ceiling | Reservation | Controls |
|---|---:|---:|---|
| PostgreSQL | 1024 MiB | 512 MiB | shared_buffers 256 MB; work_mem 4 MB per operation; maintenance_work_mem 64 MB; max_connections 40 |
| Backend + worker | 768 MiB | 384 MiB | Node old space 512 MiB; Prisma pool 4; worker concurrency 2 |
| Dashboard | 768 MiB | 384 MiB | Node old space 512 MiB; no build on host |
| Nginx | 192 MiB | 64 MiB | bounded requests/logs |
| Steady total | **2752 MiB** | **1344 MiB** | about 1.3 GiB remaining on a 4 GiB host; actual 4 GB allocation may be smaller |

Reservations are not guaranteed dedicated RAM. Node heap is not total RSS; PostgreSQL work_mem can multiply by operation and connection. effective_cache_size=768 MB is a planner hint, not allocation. vCPU is shared by all services; no throughput/concurrency claim is justified until measured. Migrations/backup compete for CPU and disk. One-shot migrator ceiling 768 MiB + DB 1024 MiB = 1792 MiB with app services stopped. Avoid migrations alongside both web processes on a full host.

Encrypted backup streams 64 KiB chunks. Restore authenticates a single buffer before plaintext reaches a private temporary file, with default archive cap 1 GiB (`STUDIO_RESTORE_MAX_BYTES`). Stop app/worker during recovery, budget Python/crypto overhead plus DB and OS, and verify free RAM before raising this cap. The tool rejects oversize archives before allocation/target creation. Disk must fit current DB, separate restore target, decrypted dump, encrypted archive and WAL simultaneously. Never restore in-place to save disk. If it cannot fit, use an authorized separate recovery environment; do not invent a bigger server deployment.

Container logs are 10 MiB × 5 files × 4 steady services = about 200 MiB ceiling, plus temporary migrator logs, system journal, WAL, Docker layers and archives. Evidence and immutable financial/audit records grow without automatic deletion. Owner retention is pending. Reserve free space before pulling/building/loading a second release; no blanket `docker system prune` or volume prune. Suggested health diagnostics are disk 80%, RAM 85%, certificate 14 days and backup age 2160 minutes; these are configurable thresholds, not accepted retention or achieved RPO. A suggested 2 GiB swap is an owner infrastructure decision, not capacity evidence or an OOM fix.

Future authorized measurement: record `free -m`, `df -h`, `docker stats --no-stream`, per-container OOM/restarts, DB size/WAL/connection counts, p50/p95 request latency under representative synthetic attendance/booking/payment load, worker drain time, backup peak RSS/size/duration and restore peak RSS/disk/duration. Set alert routing and agreed thresholds from these results. Host load, peak capacity, RPO/RTO and production performance remain **NOT_TESTED**.
