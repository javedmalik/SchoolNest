# Phase 01D — Docker Redis local development update

Owner's new decision supersedes the previous Docker-free Redis setup. Only
Redis is containerized. PostgreSQL 19 stays native on Windows port 5432, Express
on 4000, worker remains a separate host process. No new PostgreSQL migrations,
no changes to application connection code, Prisma, or dependency pins. Native
Redis CI remains unchanged and does not require Docker.

## 1. Install Docker Desktop

Use https://docs.docker.com/desktop/setup/install/windows-install/
Download x86_64 installer for typical 64-bit Intel/AMD Windows. Start Docker
Desktop after installation and use Linux containers with the WSL2 backend
(or Hyper-V if supported). WSL2 is a Windows feature, not a separately managed
Ubuntu distro: no Ubuntu installation is required. Restart if prompted. Enable
virtualization if required. Docker Desktop free-tier eligibility is conditional:
https://docs.docker.com/subscription-billing/desktop-license/

PowerShell:
```powershell
docker version
docker compose version
docker context ls
docker info --format '{{.OSType}}'
```
Expected local Docker Engine server version 28+ and OS type linux. Do not use
a remote Docker context. Engine 28+ is required because older engines had a
localhost port publication issue on some networks.

## 2. Apply the changes

Merge the original Phase 01D ZIP first (if not already applied), then merge this
supplement into D:\School SaaS\school-nest. No deletions. Do not replace .env,
database files, or .git. In PowerShell:
```powershell
cd "D:\School SaaS\school-nest"
$env:TURBO_TELEMETRY_DISABLED = "1"
pnpm install --frozen-lockfile
pnpm check
pnpm infra:verify
```
Expected 26 API, 6 shared queue, 3 worker and 7 infra unit tests = 42 total,
plus Prisma generate/validate and prior live infrastructure checks.

## 3. Generate local Redis configurations (one time)

```powershell
node scripts/setup-redis-docker.mjs
```
Creates .redis-local/ (ignored by Git) with dev.conf, test.conf and two unique
64-hex development/test passwords. Never overwrites that directory, even if
only partially created; investigate locally before proceeding. Windows file
ACLs are inherited; keep your repo under your trusted account, not a shared
folder. Never print the configs or passwords in chat; never commit them.
The script does not start containers. Do not run the old WSL setup script.

Ensure 6381 and 6382 are free (do not stop an unrelated server if occupied):
```powershell
Test-NetConnection 127.0.0.1 -Port 6381
Test-NetConnection 127.0.0.1 -Port 6382
```

## 4. Start Redis test and dev containers

```powershell
docker compose -f compose.redis.yaml up -d
docker compose -f compose.redis.yaml ps
```
Official Redis image redis:8.12.2-trixie (tag pinned, digest not pinned;
re-evaluate patched versions deliberately). Two named persistent volumes, distinct
networks, 128 MiB/64 MiB Redis memory limits, 384 MiB/256 MiB container limits
to leave headroom. AOF every second, noeviction, authentication, protected mode.
Container Redis binds 0.0.0.0 inside Docker, but the only published host ports
are 127.0.0.1:6381 and 127.0.0.1:6382. This is not a public or production Redis.
The configuration is mounted read-only; the startup command copies it to a
private container file as root, then invokes the official image entrypoint
which drops to the redis user. No passwords in container command arguments or
Compose environment. Docker administrators can still read local secrets.
Native CI continues verifying bind 127.0.0.1; Docker-specific verification checks
the Engine version, Compose identity and exact host mapping.
```powershell
docker compose -f compose.redis.yaml port redis-dev 6381
docker compose -f compose.redis.yaml port redis-test 6382
```
Expected 127.0.0.1:6381 and 127.0.0.1:6382. Do not use a public port binding.
If port verification fails, stop and inspect local Docker setup.

## 5. Test Redis and BullMQ

In root PowerShell:
```powershell
if (-not (Test-Path .env.redis-test)) { Copy-Item .env.redis-test.example .env.redis-test }
notepad .env.redis-test
```
Set SCHOOLNEST_REDIS_TEST_PASSWORD to the contents of
.redis-local/test.password. For instance, privately copy the value with
Get-Content .redis-local/test.password | Set-Clipboard (clear clipboard
after pasting). Do not overwrite a preexisting unrelated environment file.
```powershell
pnpm redis:verify
pnpm queue:verify
```
Both must pass before development smoke test. Wrong/absent passwords,
cache/TTL, queue completion, duplicate retained ID, retry, failed job
retention and graceful shutdown are tested. No business data.

## 6. API and worker

Preserve all existing API .env keys, add/update:
```dotenv
SCHOOLNEST_REDIS_HOST=127.0.0.1
SCHOOLNEST_REDIS_PORT=6381
SCHOOLNEST_REDIS_PASSWORD=
```
Fill development password from .redis-local/dev.password, never the test
password. Existing PostgreSQL settings are unchanged.
Create worker .env if absent:
```powershell
if (-not (Test-Path .\apps\worker\.env)) { Copy-Item .\apps\worker\.env.example .\apps\worker\.env }
notepad .\apps\worker\.env
```
Fill same dev Redis password. Worker doesn't require database credentials.
In separate terminals:
```powershell
pnpm dev
pnpm dev:worker
```
Run each command in its own terminal; then a third:
```powershell
curl.exe -i --noproxy "*" "http://127.0.0.1:4000/api/v1/health/ready"
pnpm queue:smoke:dev
```
Expected HTTP 200, both database and redis up, independent worker smoke PASS.

## 7. Redis outage and recovery

Without stopping API/worker, stop ONLY the project's development Redis:
```powershell
docker compose -f compose.redis.yaml stop redis-dev
```
After about 5 seconds check liveness 200 and readiness 503 (database up, Redis
down):
```powershell
curl.exe -i --noproxy "*" "http://127.0.0.1:4000/health/live"
curl.exe -i --noproxy "*" "http://127.0.0.1:4000/health/ready"
curl.exe -i --noproxy "*" "http://127.0.0.1:4000/api/v1/health/ready"
```
Restore:
```powershell
docker compose -f compose.redis.yaml start redis-dev
```
Wait until readiness 200, then run pnpm queue:smoke:dev to verify worker
reconnect without restart. If Redis is still down inspect logs without sharing
credentials. Ctrl+C native processes for graceful shutdown. To stop both
containers while preserving data:
```powershell
docker compose -f compose.redis.yaml stop
```
Next time use up -d or start. Do not run down -v or Docker volume prune:
these can delete persistent queue storage. No Docker commands affect native PG.

## 8. Acceptance

Use the original Phase 01D test-first gates; replace WSL setup and outage
commands with the Docker steps above. 42 automated tests expected instead of
40. Check .redis-local and all environment files ignored, dependencies audited,
Git clean and CI PASS. Native CI remains disposable; Docker host verification
is also tested using simulated inspection outcomes. Actual image pull, container
start, Redis commands and recovery still require live Windows verification.
