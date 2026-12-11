param(
  [string]$PgBin = 'C:\Program Files\PostgreSQL\17\bin',
  [string]$DatabaseUrl = $env:SBDMA_DATABASE_URL,
  [string]$BackupRoot = 'D:\SBDMA\_local\phase8_backups',
  [string]$PasswordFile = 'D:\SBDMA\_local\pgadmin.pass',
  [int]$RetentionDays = 0
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($DatabaseUrl)) {
  $DatabaseUrl = 'postgresql://postgres@127.0.0.1:55432/sbdma_test'
}
if ([string]::IsNullOrWhiteSpace($env:PGPASSWORD) -and (Test-Path $PasswordFile)) {
  $env:PGPASSWORD = (Get-Content $PasswordFile -Raw).Trim()
}

New-Item -ItemType Directory -Force -Path $BackupRoot | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$target = Join-Path $BackupRoot ("base_$stamp")
$logPath = Join-Path $BackupRoot 'backup.log'

if (Test-Path $target) {
  throw "Backup target already exists: $target"
}

$started = Get-Date
& (Join-Path $PgBin 'pg_basebackup.exe') -d $DatabaseUrl -D $target -Fp -Xs -c fast 2>&1 | Out-Null
$exitCode = $LASTEXITCODE
$elapsed = [Math]::Round(((Get-Date) - $started).TotalSeconds, 2)

if ($exitCode -ne 0) {
  $line = "$(Get-Date -Format o) status=FAIL exit=$exitCode target=$target elapsed_s=$elapsed"
  Add-Content -Path $logPath -Value $line -Encoding UTF8
  Write-Output $line
  exit 1
}

$hasLabel = Test-Path (Join-Path $target 'backup_label')
$hasVersion = Test-Path (Join-Path $target 'PG_VERSION')
$sizeBytes = (Get-ChildItem $target -Recurse -File | Measure-Object Length -Sum).Sum
$status = if ($hasLabel -and $hasVersion) { 'OK' } else { 'FAIL' }
$line = "$(Get-Date -Format o) status=$status target=$target elapsed_s=$elapsed size_mb=$([Math]::Round($sizeBytes / 1MB, 2)) backup_label=$hasLabel pg_version=$hasVersion"
Add-Content -Path $logPath -Value $line -Encoding UTF8
Write-Output $line

if ($status -ne 'OK') { exit 1 }

if ($RetentionDays -gt 0) {
  $cutoff = (Get-Date).AddDays(-$RetentionDays)
  Get-ChildItem $BackupRoot -Directory -Filter 'base_*' |
    Where-Object { $_.LastWriteTime -lt $cutoff -and $_.FullName -ne $target } |
    ForEach-Object {
      $removed = $_.FullName
      Remove-Item $removed -Recurse -Force
      Add-Content -Path $logPath -Value "$(Get-Date -Format o) pruned=$removed" -Encoding UTF8
    }
}

exit 0
