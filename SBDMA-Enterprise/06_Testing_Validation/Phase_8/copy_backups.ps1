param(
  [string]$BackupRoot = 'D:\SBDMA\_local\phase8_backups',
  [Parameter(Mandatory = $true)]
  [string]$DestinationRoot,
  [string]$LogFile = ''
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($LogFile)) {
  $LogFile = Join-Path $DestinationRoot 'copy_log.txt'
}

New-Item -ItemType Directory -Force -Path $DestinationRoot | Out-Null
$logDir = Split-Path -Parent $LogFile
if ($logDir) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }

function Write-CopyLog([string]$line) {
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
  Write-Output $line
}

$latest = Get-ChildItem $BackupRoot -Directory -Filter 'base_*' -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $latest) {
  Write-CopyLog "$(Get-Date -Format o) status=FAIL reason=no_base_backup_found root=$BackupRoot"
  exit 1
}

$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$destName = "$($latest.Name)_copy_$stamp"
$dest = Join-Path $DestinationRoot $destName
if (Test-Path $dest) {
  $dest = $dest + '_' + [guid]::NewGuid().ToString('N').Substring(0, 8)
}

$started = Get-Date
Copy-Item -Path $latest.FullName -Destination $dest -Recurse -Force
$sourceFiles = Get-ChildItem $latest.FullName -Recurse -File
$destFiles = Get-ChildItem $dest -Recurse -File | Where-Object { $_.Name -ne 'SHA256SUMS.txt' }

if ($sourceFiles.Count -ne $destFiles.Count) {
  Write-CopyLog "$(Get-Date -Format o) status=FAIL reason=file_count_mismatch source_count=$($sourceFiles.Count) dest_count=$($destFiles.Count) source=$($latest.FullName) dest=$dest"
  exit 1
}

$sumLines = foreach ($f in ($destFiles | Sort-Object FullName)) {
  $rel = $f.FullName.Substring($dest.Length + 1)
  $hash = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  "$hash  $rel"
}
$sumLines | Set-Content -Path (Join-Path $dest 'SHA256SUMS.txt') -Encoding UTF8

$elapsed = [Math]::Round(((Get-Date) - $started).TotalSeconds, 2)
$totalMb = [Math]::Round((($destFiles | Measure-Object Length -Sum).Sum) / 1MB, 2)
Write-CopyLog "$(Get-Date -Format o) status=OK source=$($latest.FullName) dest=$dest files=$($destFiles.Count) size_mb=$totalMb elapsed_s=$elapsed sums=SHA256SUMS.txt"
exit 0
