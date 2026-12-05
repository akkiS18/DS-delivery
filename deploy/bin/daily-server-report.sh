#!/usr/bin/env bash
# Daily VPS health report (RAM, disk /, 24h downtime from watchdog incidents.log, container states) stored in PlatformSetting
# key = 'server_health_daily' so DS Admin can surface one clean morning notification + a status card on "Bugun".
#   daily-server-report.sh             collect & upsert into $DBNAME (DS_ENV=staging default | production)
#   daily-server-report.sh --dry-run   print JSON report and exit without writing to PostgreSQL
set -euo pipefail
. "$(dirname "$(readlink -f "$0")")/../lib/env.sh"

DRY=0
[ "${1:-}" = "--dry-run" ] && DRY=1

STATE_DIR="$ROOT/watchdog"
INCIDENTS="$STATE_DIR/incidents.log"
NOW_EPOCH="$(date -u +%s)"
REPORTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
DAY_TASHKENT="$(TZ=Asia/Tashkent date +%Y-%m-%d)"

read -r RAM_TOTAL_MB RAM_AVAIL_MB <<< "$(free -m | awk '/^Mem:/ { print $2, $7 }')"
read -r DISK_TOTAL_MB DISK_USED_MB DISK_AVAIL_MB DISK_PCT <<< "$(df -BM --output=size,used,avail,pcent / | tail -1 | tr -dc '0-9 ')"
UPTIME_SEC="$(cut -d. -f1 /proc/uptime)"

containers_tsv=""
for c in "$PROJECT-backend-1" "$PROJECT-db-1" ds-edge-caddy-1; do
  if [ "$c" = ds-edge-caddy-1 ] && ! docker inspect ds-edge-caddy-1 >/dev/null 2>&1; then
    c="$PROJECT-caddy-1"
  fi
  st="$(docker inspect -f '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}}' "$c" 2>/dev/null || echo missing)"
  containers_tsv="${containers_tsv}${c}|${st}"$'\n'
done

JSON_PAYLOAD="$(
  REPORTED_AT="$REPORTED_AT" \
  DAY_TASHKENT="$DAY_TASHKENT" \
  NOW_EPOCH="$NOW_EPOCH" \
  RAM_TOTAL_MB="$RAM_TOTAL_MB" \
  RAM_AVAIL_MB="$RAM_AVAIL_MB" \
  DISK_TOTAL_MB="$DISK_TOTAL_MB" \
  DISK_USED_MB="$DISK_USED_MB" \
  DISK_AVAIL_MB="$DISK_AVAIL_MB" \
  DISK_PCT="$DISK_PCT" \
  UPTIME_SEC="$UPTIME_SEC" \
  CONTAINERS_RAW="$containers_tsv" \
  INCIDENTS_FILE="$INCIDENTS" \
  python3 - <<'PY'
import json, math, os

now = int(os.environ['NOW_EPOCH'])
win_start = now - 86400

ram_total = int(os.environ['RAM_TOTAL_MB'])
ram_avail = int(os.environ['RAM_AVAIL_MB'])
ram_used = max(0, ram_total - ram_avail)
ram_pct = round(ram_used * 100 / ram_total) if ram_total > 0 else 0

disk_total_gb = round(int(os.environ['DISK_TOTAL_MB']) / 1024, 1)
disk_used_gb = round(int(os.environ['DISK_USED_MB']) / 1024, 1)
disk_avail_gb = round(int(os.environ['DISK_AVAIL_MB']) / 1024, 1)
disk_pct = int(os.environ['DISK_PCT'])

uptime_sec = int(os.environ['UPTIME_SEC'])
uptime_hours = round(uptime_sec / 3600, 1)
rebooted = uptime_sec < 86400

containers = []
bad_containers = []
for line in os.environ['CONTAINERS_RAW'].splitlines():
    line = line.strip()
    if not line or '|' not in line:
        continue
    name, state = line.split('|', 1)
    containers.append({'name': name, 'state': state})
    if state not in ('running/healthy', 'running/-'):
        bad_containers.append(f'{name}: {state}')

# Parse DOWN / RECOVERED events over [win_start, now]
events = []
inc_file = os.environ['INCIDENTS_FILE']
if os.path.exists(inc_file):
    with open(inc_file, 'r', encoding='utf-8', errors='replace') as f:
        for raw in f:
            raw = raw.strip()
            if not raw:
                continue
            parts = raw.split(' ', 2)
            if len(parts) < 2 or not parts[0].isdigit():
                continue
            ts = int(parts[0])
            kind = parts[1]
            reason = parts[2].strip() if len(parts) > 2 else ''
            events.append((ts, kind, reason))
events.sort(key=lambda x: x[0])

down_start = None
down_reason = ''
outage_count = 0
outage_sec = 0
reasons = []

for ts, kind, reason in events:
    if kind == 'DOWN':
        if down_start is None:
            down_start = ts
            down_reason = reason
    elif kind == 'RECOVERED':
        if down_start is not None:
            s = max(down_start, win_start)
            e = min(ts, now)
            if e > s:
                outage_count += 1
                outage_sec += (e - s)
                if down_reason and down_reason not in reasons:
                    reasons.append(down_reason)
            down_start = None
            down_reason = ''

if down_start is not None:
    s = max(down_start, win_start)
    if now > s:
        outage_count += 1
        outage_sec += (now - s)
        if down_reason and down_reason not in reasons:
            reasons.append(down_reason)

outage_minutes = max(1, math.ceil(outage_sec / 60)) if outage_sec > 0 else 0
had_outage = outage_count > 0

if had_outage:
    r_txt = '; '.join(reasons[:2]).rstrip('; ')
    outage_summary = f'{outage_count} marta uzilish (~{outage_minutes} daq)' + (f': {r_txt}' if r_txt else '')
elif rebooted:
    had_outage = True
    outage_count = 1
    outage_minutes = 1
    outage_summary = f'Server qayta yuklangan ({uptime_hours} soat oldin)'
else:
    outage_summary = 'Oxirgi 24 soatda uzilish bölmadi'

if disk_pct >= 85 or ram_pct >= 90 or bad_containers:
    status = 'CRITICAL'
elif disk_pct >= 75 or ram_pct >= 80 or had_outage:
    status = 'WARN'
else:
    status = 'OK'

payload = {
    'day': os.environ['DAY_TASHKENT'],
    'reportedAt': os.environ['REPORTED_AT'],
    'status': status,
    'ram': {'totalMb': ram_total, 'usedMb': ram_used, 'availMb': ram_avail, 'usedPct': ram_pct},
    'disk': {'totalGb': disk_total_gb, 'usedGb': disk_used_gb, 'availGb': disk_avail_gb, 'usedPct': disk_pct},
    'uptimeHours': uptime_hours,
    'hadOutage': had_outage,
    'outageCount': outage_count,
    'outageMinutes': outage_minutes,
    'outageSummary': outage_summary,
    'containers': containers,
}
print(json.dumps(payload, ensure_ascii=False))
PY
)"

if [ "$DRY" = 1 ]; then
  echo "$JSON_PAYLOAD"
  exit 0
fi

B64_PAYLOAD="$(printf '%s' "$JSON_PAYLOAD" | base64 -w0)"
docker exec -i "$PROJECT-db-1" psql -v ON_ERROR_STOP=1 -U ds -d "$DBNAME" >/dev/null <<SQL
INSERT INTO "PlatformSetting" ("key", "value", "updatedBy", "updatedAt")
VALUES ('server_health_daily', convert_from(decode('$B64_PAYLOAD', 'base64'), 'UTF8'), 'vps-daily-report', NOW())
ON CONFLICT ("key") DO UPDATE
SET "value" = EXCLUDED."value",
    "updatedBy" = EXCLUDED."updatedBy",
    "updatedAt" = NOW();
SQL
echo "[daily-report] saved $DS_ENV ($DAY_TASHKENT)"
