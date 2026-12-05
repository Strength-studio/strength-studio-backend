# KVM1 architecture

Date: 2026-12-05 (Africa/Cairo). Repository preparation only. No live VPS, DNS, firewall, TLS, production data, deployment or cutover has been accessed or changed. Commands are for a future separately authorized operator.

The application is NestJS 11/Prisma 6/PostgreSQL 17, Next.js 16/React 19, and Flutter 3.50.1. Historical ASP.NET references do not describe this repository. No framework rewrite is needed.

```mermaid
flowchart LR
  Client[Android / iOS / browser] -->|HTTPS 443| Edge[Nginx]
  Edge --> Dashboard[Next.js Dashboard / BFF]
  Edge --> API[NestJS API / embedded notification worker]
  Dashboard --> API
  API --> DB[(PostgreSQL / private evidence / commissions / audit)]
  API -->|TLS / STARTTLS| SMTP[Owner SMTP]
  DB -. encrypted host backup .-> Backup[Independent off-host custody]
```

Four steady containers; one maintenance-only migrator. No Redis, queue service, Elasticsearch or always-on monitoring stack is required. The worker uses PostgreSQL claims and runs inside Backend, bounded concurrency 2/batch 25 by default when explicitly enabled. Push stays disabled/provider unselected; SMS is optional. In-app notification state is durable in PostgreSQL; SMTP acceptance does not prove inbox delivery.

Only Nginx publishes 80/443. PostgreSQL and Dashboard are exclusively on `prod_internal` (`internal: true`); Backend also has `prod_egress`. This network permits outbound traffic; it is not a destination firewall. Nginx also joins `prod_edge`. Private subnet 172.29.0.0/24, dynamic pool .128/25; Nginx .10 and Dashboard .20 are the only trusted proxy /32s. Owner must check host/subnet conflicts before deployment. No DB host port. API and Dashboard share one owner hostname: `/api/v1/` is Backend, other paths Dashboard, with WebSocket upgrade handling. BFF reaches exactly `http://backend:3000`, server-side only.

Persistent `prod_postgres_data` contains business data, append-only ledgers/audit, private evidence, commission schema and deletion requests. Evidence has no public directory/URL; authorized API streams it. PostgreSQL backup covers all schemas and evidence bytes. Certificates, environment, backup key, encrypted archives and off-host copies are separate owner-controlled resources. Never delete or recreate the database volume as an upgrade step.

Base images are pinned by digest. Production Postgres/Nginx derivatives refresh available OS fixes; Postgres preserves Debian/glibc and rebuilds pinned gosu with supported pinned Go. Node 22 runtime images remove unused global package-manager tools. Builds happen off VPS; patched packages depend on build date, so preserve final image IDs/archive and scanner reports. Digest pinning alone does not guarantee zero vulnerabilities.

See [resource assessment](KVM1-RESOURCE-ASSESSMENT.md), [runbook](KVM1-DEPLOYMENT-RUNBOOK.md), [owner inputs](KVM1-OWNER-INPUTS.md) and [environment](KVM1-ENVIRONMENT-REFERENCE.md).
