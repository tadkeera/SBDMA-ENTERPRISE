param(
  [string]$PgBin = 'C:\Program Files\PostgreSQL\17\bin',
  [string]$HostName = '127.0.0.1',
  [int]$Port = 55432,
  [string]$User = 'postgres',
  [string]$SourceDb = 'sbdma_test',
  [string]$PasswordFile = 'D:\SBDMA\_local\pgadmin.pass',
  [string]$WorkDir = 'D:\SBDMA\_local\phase8_restore_drills',
  [string]$LogFile = 'D:\SBDMA\_local\phase8_logs\g18_restore_drill_weekly.log',
  [int]$RetentionDays = 14
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($env:PGPASSWORD) -and (Test-Path $PasswordFile)) {
  $env:PGPASSWORD = (Get-Content $PasswordFile -Raw).Trim()
}

New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
$logDir = Split-Path -Parent $LogFile
if ($logDir) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }

$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$dumpFile = Join-Path $WorkDir ("drill_$stamp.dump")
$drillDb = "sbdma_restore_drill_$stamp"
$psql = Join-Path $PgBin 'psql.exe'
$pgDump = Join-Path $PgBin 'pg_dump.exe'
$pgRestore = Join-Path $PgBin 'pg_restore.exe'
$createDb = Join-Path $PgBin 'createdb.exe'
$dropDb = Join-Path $PgBin 'dropdb.exe'

function Write-DrillLog([string]$line) {
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
  Write-Output $line
}

function Get-DbCounts([string]$db) {
  $query = "select (select count(*) from core.app_users)||','||(select count(*) from audit.events)||','||(select count(*) from audit.security_events)||','||(select count(*) from workflow.approvals)||','||(select count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema'))"
  $raw = & $psql -h $HostName -p $Port -U $User -d $db -X -t -A -c $query 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "count query failed for $db : $($raw -join ' ')"
  }
  return (($raw | Where-Object { $_ -and $_.Trim() } | Select-Object -Last 1).Trim())
}

$started = Get-Date
$step = 'start'
try {
  $step = 'dump'
  & $pgDump -h $HostName -p $Port -U $User -d $SourceDb -Fc -f $dumpFile 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed exit=$LASTEXITCODE" }

  $step = 'create-drill-db'
  & $createDb -h $HostName -p $Port -U $User $drillDb 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "createdb failed exit=$LASTEXITCODE" }

  $step = 'restore'
  & $pgRestore -h $HostName -p $Port -U $User -d $drillDb --no-owner --no-privileges $dumpFile 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "pg_restore failed exit=$LASTEXITCODE" }

  $step = 'verify'
  $sourceCounts = Get-DbCounts $SourceDb
  $drillCounts = Get-DbCounts $drillDb
  if ($sourceCounts -ne $drillCounts) {
    throw "count mismatch source=$sourceCounts drill=$drillCounts"
  }

  $step = 'cleanup'
  & $dropDb -h $HostName -p $Port -U $User --if-exists $drillDb 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "dropdb failed exit=$LASTEXITCODE" }

  $elapsed = [Math]::Round(((Get-Date) - $started).TotalSeconds, 2)
  $dumpMb = [Math]::Round((Get-Item $dumpFile).Length / 1MB, 2)
  Write-DrillLog ("$(Get-Date -Format o) status=OK source_db=$SourceDb drill_db=$drillDb dump_mb=$dumpMb elapsed_s=$elapsed counts_users_events_security_approvals_tables=$sourceCounts drill_db_dropped=true")

  $cutoff = (Get-Date).AddDays(-$RetentionDays)
  Get-ChildItem $WorkDir -File -Filter 'drill_*.dump' |
    Where-Object { $_.LastWriteTime -lt $cutoff } |
    ForEach-Object {
      Remove-Item $_.FullName -Force
      Write-DrillLog ("$(Get-Date -Format o) pruned=$($_.Name)")
    }

  exit 0
}
catch {
  $elapsed = [Math]::Round(((Get-Date) - $started).TotalSeconds, 2)
  Write-DrillLog ("$(Get-Date -Format o) status=FAIL step=$step elapsed_s=$elapsed drill_db=$drillDb drill_db_retained=true error=$($_.Exception.Message)")
  exit 1
}
