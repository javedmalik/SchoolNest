# School Nest Phase 01D — Redis and BullMQ foundation

> Local setup superseded by the owner-selected Docker Redis option. Use docs/PHASE_01D_DOCKER.md for Windows setup and outage testing. The native setup below remains the reference for native CI and the prior alternative. Automated test count is now 42.

Implementation ready for acceptance. No Docker, no PostgreSQL migration, no paid
service, and no change to the approved modular monolith, tenant strategy, web or
mobile design. PostgreSQL 19 remains the system of record. Local-only runtime;
production Redis topology, ACLs/TLS, monitoring/HA, and outbox remain gates.

## Decisions and limits

- Redis OSS in Ubuntu WSL2 on Windows is recommended (official Linux Redis;
  no Docker or paid Windows server). Memurai Developer is an alternative but
  has separate license/runtime conditions; this phase is not validated against it.
- Dedicated loopback instances: development 6381, test 6382. Avoid touching the
  usual Redis port 6379 or any existing Redis service. Separate randomly
  generated credentials, separate directories, separate process/port, and
  separate BullMQ/key prefixes. These are local-only and not tenant isolation.
- Redis 7+ (prefer a current patched stable release). BullMQ 6.9.4, ioredis
  6.2.0 pinned. The newest BullMQ release did not meet the existing 24-hour
  dependency maturity policy at implementation time; policy remains enabled.
  Optional msgpackr-extract build explicitly denied; no new native build approval.
- AOF everysec, noeviction, memory caps 128 MiB dev / 64 MiB test. These are
  initial settings, not throughput claims. AOF may lose recent acknowledged
  writes on crash and is not a substitute for PostgreSQL durability/backups.
  Local queue and synthetic cache share an instance; bounded TTL and retention
  prevent unbounded growth. Separate cache instance with suitable eviction only
  when measured; never use eviction on BullMQ data.
- API one bounded Redis client for PING and future cache. Readiness coalesces
  probes, caches 2s, probes DB and Redis in parallel. Liveness unchanged. AOF
  policy checked by local verifiers, not every HTTP request. API readiness
  checks Redis connectivity, not worker availability.
- Worker has independent process, concurrency 2, auto reconnect, 1 stalled
  recovery, bounded graceful shutdown (15s); if Redis is disconnected, force-close the worker rather than waiting indefinitely for a blocking Redis connection. Unfinished jobs are subject to stalled recovery. Producers fail quickly when the
  connection is not ready; timeout replies may be ambiguous, so reuse a
  deterministic job ID. BullMQ workers use unlimited connection retries to
  recover automatically. Test commands have a 60-second hard process deadline.
- Synthetic job only: foundation.probe.v1, strict UUID + failAttempts (0/1/3).
  Stable job ID, 3 attempts, exponential 500ms base backoff. Completed jobs
  retained up to 24h/1000; failed up to 7d/1000 (BullMQ retention is lazy).
  No automatic replay/DLQ UI. Worker never touches DB, children, payments,
  communications, or offline attendance. No HTTP job creation endpoint.
  Duplicate suppression lasts only while job ID is retained; processing is
  at-least-once. Business idempotency must be enforced transactionally in
  PostgreSQL with outbox/inbox before real jobs; no exactly-once claim.
- Current Redis password is a local dedicated-instance default-user credential,
  including configuration/probe privileges. No shared or remotely exposed
  Redis server, no public firewall rule, no business/PII payloads. Production
  requires least-privilege named ACL accounts, verified BullMQ command/key
  permissions, TLS, secret rotations, quotas, alerts, backups/recovery drill,
  and approved topology. Cache is only synthetic until tenant-scoped design.
- CI includes native disposable Redis integration on Ubuntu hosted runner,
  not a container, and no developer credentials. PostgreSQL 19 live tests
  remain local. CI changes need verification on the owner's repository.
- Official references: https://redis.io/docs/latest/operate/oss_and_stack/install/archive/install-redis/install-redis-on-windows/
  ; https://docs.bullmq.io/guide/going-to-production
  ; https://docs.bullmq.io/guide/connections
  ; https://docs.bullmq.io/guide/jobs/job-ids

## 1. Merge only the delta

Stop API with Ctrl+C. Extract ZIP into existing D:\School SaaS\school-nest
and replace included files only. Do not delete source or overwrite any .env.
Keep .git and existing PostgreSQL credentials. No migrations in 01D.

PowerShell:
```powershell
cd "D:\School SaaS\school-nest"
$env:TURBO_TELEMETRY_DISABLED = "1"
pnpm install --frozen-lockfile
pnpm check
pnpm infra:verify
pnpm audit
```

Expected 26 API tests, 6 shared queue tests, 1 worker test, 7 infrastructure
tests; Prisma generate/validate/lint/typecheck/build. Stop on high/critical audit.
The existing 12 PostgreSQL infrastructure checks still pass. No Redis needed for
unit checks. No generated Prisma or dist files committed.

## 2. Install Redis on Windows using WSL2 (no Docker)

PowerShell (elevated only for WSL installation):
```powershell
wsl --status
wsl --list --verbose
# Only if Ubuntu WSL2 is not already installed:
wsl --install -d Ubuntu
```
Restart Windows if required. Complete Ubuntu username/password setup. Confirm
Ubuntu version 2 with wsl --list --verbose. If your distribution name differs,
use the actual name in commands. Follow Microsoft WSL installation instructions
if hardware virtualization is disabled. Do not change PostgreSQL on Windows.

Open Ubuntu:
```powershell
wsl -d Ubuntu
```
In the **Ubuntu shell** (not PowerShell), install the current stable Redis from
its official apt repo:
```bash
sudo apt-get update
sudo apt-get install -y curl gpg lsb-release openssl
curl -fsSL https://packages.redis.io/gpg | sudo gpg --dearmor -o /usr/share/keyrings/redis-archive-keyring.gpg
sudo chmod 644 /usr/share/keyrings/redis-archive-keyring.gpg
echo "deb [signed-by=/usr/share/keyrings/redis-archive-keyring.gpg] https://packages.redis.io/deb $(lsb_release -cs) main" | sudo tee /etc/apt/sources.list.d/redis.list
sudo apt-get update
sudo apt-get install -y redis
redis-server --version
```
If the repo/key already exists, inspect it rather than replacing a trusted
existing setup. Do not enable firewall ports or expose Redis outside loopback.
The installer may start its own default instance at 6379; our project does not
use it or modify its config. If a project-specific port is occupied, stop and
identify the existing process rather than killing it.

In Ubuntu, create private dev/test configs once:
```bash
bash "/mnt/d/School SaaS/school-nest/infrastructure/redis/setup-local.sh"
redis-server "$HOME/.schoolnest-redis/test/redis.conf"
redis-server "$HOME/.schoolnest-redis/dev/redis.conf"
```
The script refuses to overwrite existing config/data, creates both private
password files (mode 600), and does not itself start services. Run as normal
Ubuntu user, not root. Keep Ubuntu running; WSL shutdown stops its Redis
instances. Restart using only the relevant redis-server command; never rerun
setup to reset data. The default Redis service is not used.

In Windows PowerShell:
```powershell
Test-NetConnection 127.0.0.1 -Port 6381
Test-NetConnection 127.0.0.1 -Port 6382
```
Expected TcpTestSucceeded: True for both. If forwarding fails, check WSL status,
Redis logs and localhost forwarding; do not replace bind with 0.0.0.0 or disable
protected mode.

## 3. Test instance first

Create the ignored root file if absent:
```powershell
if (-not (Test-Path .env.redis-test)) { Copy-Item .env.redis-test.example .env.redis-test }
notepad .env.redis-test
```
Set SCHOOLNEST_REDIS_TEST_PASSWORD to the exact private test password in
Ubuntu: ~/.schoolnest-redis/test/password. View it privately in Ubuntu using
cat, or on Windows copy to clipboard with:
```powershell
wsl -d Ubuntu -- bash -lc 'cat "$HOME/.schoolnest-redis/test/password"' | Set-Clipboard
```
Paste only into the ignored file, remove any extra newline, save, then clear the
clipboard with Set-Clipboard -Value "". Do not share this password in chat,
Git, screenshots or command arguments. No change to root .env (PostgreSQL).

Run:
```powershell
pnpm redis:verify
pnpm queue:verify
```
Expected REDIS: dedicated test identity and PING, persistence/bounded memory/
noeviction/loopback, unauthenticated + incorrect password denied, namespaced
cache read/write/TTL/delete. Expected BULLMQ: completed synthetic probe, duplicate
job ID suppressed, a retry succeeds, exhausted attempts retained as failed,
graceful close. Test jobs remain on the test instance with bounded retention.
If any failure, stop: do not run development worker or smoke until corrected.

## 4. Configure dev API and independent worker

The existing apps/api/.env must keep all PostgreSQL settings, CORS etc. Add:
```dotenv
SCHOOLNEST_REDIS_HOST=127.0.0.1
SCHOOLNEST_REDIS_PORT=6381
SCHOOLNEST_REDIS_PASSWORD=
```
Set SCHOOLNEST_REDIS_PASSWORD to the dev password in
~/.schoolnest-redis/dev/password, not the test password. Use the same clipboard
method (replace test with dev) or edit locally. The API will fail startup when
the password is missing/invalid; unreachable Redis allows liveness but
readiness 503. No migration/test DB secrets in API runtime.

Create the worker .env only if missing, then edit:
```powershell
if (-not (Test-Path .\apps\worker\.env)) { Copy-Item .\apps\worker\.env.example .\apps\worker\.env }
notepad .\apps\worker\.env
```
Fill the same development Redis secret and retain NODE_ENV=development.
Worker never requires PostgreSQL credentials.

Terminal 1:
```powershell
pnpm dev
```
Terminal 2:
```powershell
pnpm dev:worker
```
Expected worker log: School Nest worker ready (may take a few seconds).

Terminal 3:
```powershell
curl.exe -i --noproxy "*" "http://127.0.0.1:4000/health/live"
curl.exe -i --noproxy "*" "http://127.0.0.1:4000/api/v1/health/ready"
pnpm queue:smoke:dev
```
Expected both HTTP 200, versioned data scope http_database_redis, database up,
redis up. Smoke command submits only a synthetic UUID job and waits for the
independent worker to complete it. On failure check the worker; no public
enqueue API. Worker logs only event labels. Current OpenAPI:
docs/openapi/phase-01d.openapi.json.

## 5. Redis outage/recovery without restarting API or worker

ONLY after verifying dedicated dev instance on 6381 is yours. Keep both API
and worker running. In Ubuntu, safely stop **only** the dev Redis instance:
```bash
redis-cli -h 127.0.0.1 -p 6381 --askpass SHUTDOWN
```
At the hidden prompt provide dev Redis password. This saves AOF and stops only
that local process. Do not stop WSL, PostgreSQL, or the test/default Redis.
Wait ~5 seconds (readiness cache/reconnect lag). Windows:
```powershell
curl.exe -i --noproxy "*" "http://127.0.0.1:4000/health/live"
curl.exe -i --noproxy "*" "http://127.0.0.1:4000/health/ready"
curl.exe -i --noproxy "*" "http://127.0.0.1:4000/api/v1/health/ready"
```
Expect 200, 503, 503 with database up and redis down in legacy readiness.
Restart only the dev Redis server in Ubuntu:
```bash
redis-server "$HOME/.schoolnest-redis/dev/redis.conf"
```
Wait up to ~10 seconds, then repeat readiness and pnpm queue:smoke:dev.
Expect 200, database up, redis up, smoke PASS without restarting API or worker.
If not, inspect sanitized logs; don't kill other processes or flush Redis.
Stop both Node processes with Ctrl+C; expect graceful worker close and API
shutdown. Outage test is for synthetic jobs only, not full fault tolerance or
a guarantee that all real jobs are recoverable.

## 6. Final acceptance (12 gates)

1. Frozen install; pnpm check passes all 40 tests and Prisma schema validation.
2. PostgreSQL infra:verify 12 PASS; no migration/role changes.
3. Native Redis setup on separate dev/test ports; no Docker.
4. Test Redis authenticated identity, persistence, noeviction and memory checks.
5. Wrong/absent test credentials denied; cache TTL and namespace test PASS.
6. Test worker completes synthetic job and duplicate retained ID suppressed.
7. Retry completes, exhaustion leaves failed job, graceful test close PASS.
8. Dev API liveness and both readiness routes HTTP 200 with db/redis up.
9. Separate dev worker + pnpm queue:smoke:dev PASS.
10. Actual dev Redis outage liveness 200/readiness 503; recovery 200 and worker
    smoke PASS without restarting API/worker; graceful shutdown.
11. pnpm audit; no high/critical; env and dist files ignored; Git diff reviewed.
12. Commit and push changes; native Redis CI checks PASS.

```powershell
git status --short
git check-ignore .env .env.redis-test apps/api/.env apps/worker/.env packages/queue/dist/index.js
git ls-files -- .env .env.redis-test apps/api/.env apps/worker/.env
```
Env files must be ignored; git ls-files prints nothing. Review all staged
changes before committing; no secret, generated code or test Redis data.
```powershell
git add -A
git diff --cached --stat
git commit -m "feat: add Redis and BullMQ foundation"
git push origin main
git status
```

Next after acceptance: Phase 01E, shared-schema tenant isolation, tenant-scoped
keys, RLS, safe tenant context and negative tests. Real cache/job usage requires
tenant authorization, transactional outbox, business idempotency and privacy
review. Offline attendance remains a later product feature.
