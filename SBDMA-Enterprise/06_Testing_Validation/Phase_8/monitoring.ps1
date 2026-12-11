param(
  [string]$PsqlPath = 'C:\Program Files\PostgreSQL\17\bin\psql.exe',
  [string]$DatabaseUrl = $env:SBDMA_DATABASE_URL,
  [string]$PasswordFile = 'D:\SBDMA\_local\pgadmin.pass',
  [string]$LogDir = 'D:\SBDMA\_local\phase8_logs\monitoring'
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($DatabaseUrl)) {
  $DatabaseUrl = 'postgresql://postgres@127.0.0.1:55432/sbdma_test'
}
if ([string]::IsNullOrWhiteSpace($env:PGPASSWORD) -and (Test-Path $PasswordFile)) {
  $env:PGPASSWORD = (Get-Content $PasswordFile -Raw).Trim()
}

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$logPath = Join-Path $LogDir ('monitoring_' + (Get-Date -Format 'yyyyMMdd') + '.log')

$query = "SELECT row_to_json(m)::text FROM ops.monitoring_metrics m;"
$raw = & $PsqlPath $DatabaseUrl -X -t -A -v ON_ERROR_STOP=1 -c $query 2>&1
$exitCode = $LASTEXITCODE
if ($exitCode -ne 0) {
  $line = "$(Get-Date -Format o) status=ERROR exit=$exitCode detail=$($raw -join ' ')"
  Add-Content -Path $logPath -Value $line -Encoding UTF8
  Write-Output $line
  exit 2
}

$metrics = ($raw | Where-Object { $_ -and $_.Trim() } | Select-Object -Last 1) | ConvertFrom-Json
$issues = New-Object System.Collections.Generic.List[string]

if ([int64]$metrics.database_size_bytes -gt 10GB) {
  $issues.Add('database_size_gt_10GB')
}
if ([int]$metrics.wal_failed_count -gt 0) {
  $issues.Add('wal_archive_failures')
}
if ($null -eq $metrics.last_archived_time) {
  $issues.Add('wal_never_archived')
} else {
  $archivedAge = ((Get-Date).ToUniversalTime() - ([datetime]$metrics.last_archived_time).ToUniversalTime()).TotalMinutes
  if ($archivedAge -gt 10) {
    $issues.Add(('wal_archive_age_min={0:N1}' -f $archivedAge))
  }
}
if ([bool]$metrics.in_recovery) {
  $issues.Add('database_in_recovery')
}
if ([string]$metrics.matrix_v1_status -ne 'APPROVED') {
  $issues.Add('matrix_v1_not_approved')
}
if ([int]$metrics.active_sod_rules -ne 8) {
  $issues.Add('active_sod_rules_not_8')
}
if ([int64]$metrics.audit_action_rows -le 0) {
  $issues.Add('audit_history_empty')
}
if ([int]$metrics.failed_logins_15m -gt 50) {
  $issues.Add('failed_logins_15m_gt_50')
}
if ([int]$metrics.unpublished_outbox -gt 100) {
  $issues.Add('unpublished_outbox_gt_100')
}
if ([int]$metrics.active_connections -ge [math]::Floor([int]$metrics.max_connections * 0.8)) {
  $issues.Add('active_connections_over_80_percent')
}

$status = 'OK'
if ($issues.Count -gt 0) { $status = 'ALERT' }

$summary = @(
  "measured_at=$($metrics.measured_at)"
  "database=$($metrics.database_name)"
  "db_size_bytes=$($metrics.database_size_bytes)"
  "active_connections=$($metrics.active_connections)/$($metrics.max_connections)"
  "wal_archived=$($metrics.wal_archived_count)"
  "wal_failed=$($metrics.wal_failed_count)"
  "last_archived_wal=$($metrics.last_archived_wal)"
  "audit_rows=$($metrics.audit_action_rows)"
  "pending_approvals=$($metrics.pending_approvals)"
  "matrix_v1=$($metrics.matrix_v1_status)"
  "active_sod_rules=$($metrics.active_sod_rules)"
  "failed_logins_15m=$($metrics.failed_logins_15m)"
  "unpublished_outbox=$($metrics.unpublished_outbox)"
  "active_sessions=$($metrics.active_sessions)"
  "issues=$($issues -join ',')"
) -join ' '

$line = "$(Get-Date -Format o) status=$status $summary"
Add-Content -Path $logPath -Value $line -Encoding UTF8
Write-Output $line
if ($status -ne 'OK') { exit 1 }
exit 0
