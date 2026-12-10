# =============================================================================
# SBDMA Phase 2 - Concurrency and kill-client tests
# INV-009, INV-010, REG-04 | Target: sbdma_test on 127.0.0.1:55432 only.
# Prerequisite: 00_fixtures.sql, 01_engine_tests.sql and 03_regression_tests.sql.
# This script never contacts port 5432 and never uses production credentials.
# =============================================================================
$ErrorActionPreference = 'Continue'

$Root      = 'D:\SBDMA'
$Psql      = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
$LogDir    = Join-Path $Root '_local\phase2_logs'
$PidFile   = Join-Path $Root '_local\phase2_logs\conc_processes.txt'
$env:PGPASSWORD = (Get-Content (Join-Path $Root '_local\pgadmin.pass') -Raw).Trim()
$env:PGCONNECT_TIMEOUT = '10'

function Invoke-Sql {
    param([string]$Sql)
    $out = & $Psql -X -h 127.0.0.1 -p 55432 -U postgres -d sbdma_test -v ON_ERROR_STOP=1 -Atc $Sql 2>&1
    return [pscustomobject]@{
        Output   = (($out | ForEach-Object { "$_" }) -join "`n").Trim()
        ExitCode = $LASTEXITCODE
    }
}

function Write-SqlFile {
    param([string]$Path,[string]$Sql)
    Set-Content -Path $Path -Value $Sql -Encoding ASCII
}

function Start-PsqlFile {
    param([string]$SqlPath,[string]$OutPath,[string]$ErrPath)
    # Start-Process on psql.exe does not populate ExitCode on this host, so run
    # psql through cmd.exe with file redirection; cmd returns psql's exit code.
    $inner = '""' + $Psql + '" -X -h 127.0.0.1 -p 55432 -U postgres -d sbdma_test ' +
             '-v ON_ERROR_STOP=1 -qAt -f "' + $SqlPath + '" > "' + $OutPath + '" 2> "' + $ErrPath + '""'
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $env:ComSpec
    $psi.Arguments = '/c ' + $inner
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $psi
    [void]$process.Start()
    return $process
}

function Wait-PsqlProcess {
    param($Process,[string]$Name,[int]$TimeoutSeconds = 90)
    if (-not $Process.WaitForExit($TimeoutSeconds * 1000)) {
        try { $Process.Kill() } catch {}
        return [pscustomobject]@{ Name=$Name; ExitCode=-1; TimedOut=$true }
    }
    # Drain the process and refresh so ExitCode is reliable.
    try { $Process.WaitForExit() } catch {}
    $Process.Refresh()
    $exitCode = -2
    try { $exitCode = [int]$Process.ExitCode } catch {}
    return [pscustomobject]@{ Name=$Name; ExitCode=$exitCode; TimedOut=$false }
}

function Record-Result {
    param([string]$TestId,[bool]$Passed,[string]$Details)
    $status = if ($Passed) { 'PASS' } else { 'FAIL' }
    $safe = $Details.Replace("'","''")
    $r = Invoke-Sql "SELECT phase2.record_$($status.ToLower())('$TestId','$safe')"
    if ($r.ExitCode -ne 0) { Write-Host "WARN: could not record $TestId -> $($r.Output)" }
}

function Get-Scalar {
    param([string]$Sql)
    $r = Invoke-Sql $Sql
    if ($r.ExitCode -ne 0) { throw "QUERY FAILED: $Sql`n$($r.Output)" }
    return $r.Output
}

Write-Host '=== PREFLIGHT ==='
$pre = Invoke-Sql @"
SELECT count(*) FROM phase2.results WHERE test_id='INV-001';
SELECT count(*) FROM phase2.results WHERE test_id IN ('INV-009','INV-010','REG-04');
"@
Write-Host $pre.Output
if ($pre.ExitCode -ne 0) { throw 'PREFLIGHT QUERY FAILED' }
$preLines = $pre.Output -split "`n"
if ($preLines[0].Trim() -ne '1') { throw 'RUN 01_engine_tests.sql FIRST' }
if ($preLines[1].Trim() -ne '0') { throw 'CONCURRENCY RESULTS ALREADY PRESENT' }

# Fixture identifiers.
$uReceiver  = Get-Scalar "SELECT v FROM phase2.ids WHERE k='u_receiver';"
$uTransport = Get-Scalar "SELECT v FROM phase2.ids WHERE k='u_transport';"
$locA       = Get-Scalar "SELECT v FROM phase2.ids WHERE k='loc_a';"
$shipment1  = Get-Scalar "SELECT v FROM phase2.ids WHERE k='shipment1';"
$lotConc    = Get-Scalar "SELECT v FROM phase2.ids WHERE k='lot_conc';"
$lineConc   = Get-Scalar "SELECT v FROM phase2.ids WHERE k='line_conc';"
$lotIdem    = Get-Scalar "SELECT v FROM phase2.ids WHERE k='lot_idem';"
$lotKill    = Get-Scalar "SELECT v FROM phase2.ids WHERE k='lot_kill';"

Write-Host "u_receiver=$uReceiver u_transport=$uTransport"
Write-Host "lot_conc=$lotConc line_conc=$lineConc lot_idem=$lotIdem lot_kill=$lotKill"

# -----------------------------------------------------------------------------
# INV-009: two concurrent reservations of 60 each against 100 on hand.
# -----------------------------------------------------------------------------
Write-Host ''
Write-Host '=== INV-009: concurrent reserve 60 + 60 from 100 ==='

$setup9 = Invoke-Sql @"
BEGIN;
SET LOCAL app.user_id = '$uReceiver';
SELECT engine.receive_stock('$lotConc'::uuid,'$locA'::uuid,100,'$shipment1'::uuid,'INV-009 setup receipt','conc009-setup-receive-100');
COMMIT;
"@
if ($setup9.ExitCode -ne 0) { throw "INV-009 SETUP FAILED: $($setup9.Output)" }

$sql9a = @"
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL app.user_id = '$uTransport';
SELECT engine.reserve_stock('$lotConc'::uuid,'$locA'::uuid,60,'$lineConc'::uuid,'conc009-reserve-A');
COMMIT;
"@
$sql9b = @"
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL app.user_id = '$uTransport';
SELECT engine.reserve_stock('$lotConc'::uuid,'$locA'::uuid,60,'$lineConc'::uuid,'conc009-reserve-B');
COMMIT;
"@
$f9a = Join-Path $LogDir 'conc009_a.sql'; $f9b = Join-Path $LogDir 'conc009_b.sql'
Write-SqlFile $f9a $sql9a
Write-SqlFile $f9b $sql9b
$o9a = Join-Path $LogDir 'conc009_a.out'; $e9a = Join-Path $LogDir 'conc009_a.err'
$o9b = Join-Path $LogDir 'conc009_b.out'; $e9b = Join-Path $LogDir 'conc009_b.err'
$p9a = Start-PsqlFile $f9a $o9a $e9a
$p9b = Start-PsqlFile $f9b $o9b $e9b
$r9a = Wait-PsqlProcess $p9a 'INV-009-A'
$r9b = Wait-PsqlProcess $p9b 'INV-009-B'
$err9a = (Get-Content $e9a -Raw -ErrorAction SilentlyContinue)
$err9b = (Get-Content $e9b -Raw -ErrorAction SilentlyContinue)
Write-Host "A exit=$($r9a.ExitCode) B exit=$($r9b.ExitCode)"
Write-Host "A stderr: $err9a"
Write-Host "B stderr: $err9b"

$reserved9 = [decimal](Get-Scalar "SELECT quantity_reserved FROM logistics.inventory_accounts WHERE lot_id='$lotConc'::uuid AND location_id='$locA'::uuid;")
$lineReserved9 = [decimal](Get-Scalar "SELECT reserved_quantity FROM transport.permit_lines WHERE id='$lineConc'::uuid;")
$reserveLedger9 = [int](Get-Scalar "SELECT count(*) FROM logistics.inventory_ledger WHERE lot_id='$lotConc'::uuid AND movement_type='RESERVE';")
$oneSuccess = (($r9a.ExitCode -eq 0) -xor ($r9b.ExitCode -eq 0))
$loserInsufficient = (($err9a -match 'ALLOCATED_STOCK_EXCEEDS_ON_HAND') -xor ($err9b -match 'ALLOCATED_STOCK_EXCEEDS_ON_HAND'))
$pass9 = $oneSuccess -and $loserInsufficient -and ($reserved9 -eq 60) -and ($lineReserved9 -eq 60) -and ($reserveLedger9 -eq 1)
$details9 = "A_exit=$($r9a.ExitCode); B_exit=$($r9b.ExitCode); reserved=$reserved9; line_reserved=$lineReserved9; reserve_ledger_rows=$reserveLedger9; loser_error=ALLOCATED_STOCK_EXCEEDS_ON_HAND=$loserInsufficient"
Record-Result 'INV-009' $pass9 $details9
Write-Host "INV-009 $([bool]$pass9): $details9"

# -----------------------------------------------------------------------------
# INV-010: two concurrent identical requests with the same idempotency key.
# -----------------------------------------------------------------------------
Write-Host ''
Write-Host '=== INV-010: concurrent identical receive with one idempotency key ==='

$onHandBefore10 = [decimal](Get-Scalar "SELECT COALESCE((SELECT quantity_on_hand FROM logistics.inventory_accounts WHERE lot_id='$lotIdem'::uuid AND location_id='$locA'::uuid),0);")
$sql10a = @"
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL app.user_id = '$uReceiver';
SELECT engine.receive_stock('$lotIdem'::uuid,'$locA'::uuid,100,'$shipment1'::uuid,'INV-010 concurrent replay','conc010-idem-100');
COMMIT;
"@
$sql10b = $sql10a
$f10a = Join-Path $LogDir 'conc010_a.sql'; $f10b = Join-Path $LogDir 'conc010_b.sql'
Write-SqlFile $f10a $sql10a
Write-SqlFile $f10b $sql10b
$o10a = Join-Path $LogDir 'conc010_a.out'; $e10a = Join-Path $LogDir 'conc010_a.err'
$o10b = Join-Path $LogDir 'conc010_b.out'; $e10b = Join-Path $LogDir 'conc010_b.err'
$p10a = Start-PsqlFile $f10a $o10a $e10a
$p10b = Start-PsqlFile $f10b $o10b $e10b
$r10a = Wait-PsqlProcess $p10a 'INV-010-A'
$r10b = Wait-PsqlProcess $p10b 'INV-010-B'
$out10a = (Get-Content $o10a -Raw -ErrorAction SilentlyContinue).Trim()
$out10b = (Get-Content $o10b -Raw -ErrorAction SilentlyContinue).Trim()
$err10a = (Get-Content $e10a -Raw -ErrorAction SilentlyContinue)
$err10b = (Get-Content $e10b -Raw -ErrorAction SilentlyContinue)
Write-Host "A exit=$($r10a.ExitCode) output=$out10a"
Write-Host "B exit=$($r10b.ExitCode) output=$out10b"
Write-Host "A stderr: $err10a"
Write-Host "B stderr: $err10b"

$onHandAfter10 = [decimal](Get-Scalar "SELECT quantity_on_hand FROM logistics.inventory_accounts WHERE lot_id='$lotIdem'::uuid AND location_id='$locA'::uuid;")
$keyRows10 = [int](Get-Scalar "SELECT count(*) FROM logistics.inventory_ledger WHERE idempotency_key='conc010-idem-100';")
$tx10a = [regex]::Match($out10a,'[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}').Value
$tx10b = [regex]::Match($out10b,'[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}').Value
$sameResult10 = ($tx10a -ne '') -and ($tx10a -eq $tx10b)
$pass10 = ($r10a.ExitCode -eq 0) -and ($r10b.ExitCode -eq 0) -and $sameResult10 -and ($keyRows10 -eq 1) -and (($onHandAfter10 - $onHandBefore10) -eq 100)
$details10 = "A_exit=$($r10a.ExitCode); B_exit=$($r10b.ExitCode); tx_A=$tx10a; tx_B=$tx10b; same_transaction=$sameResult10; ledger_rows_for_key=$keyRows10; on_hand_before=$onHandBefore10; on_hand_after=$onHandAfter10"
Record-Result 'INV-010' $pass10 $details10
Write-Host "INV-010 $([bool]$pass10): $details10"

# -----------------------------------------------------------------------------
# REG-04: terminate a backend that has posted but not committed.
# -----------------------------------------------------------------------------
Write-Host ''
Write-Host '=== REG-04: kill client connection before COMMIT ==='

$sql11 = @"
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL app.user_id = '$uReceiver';
SELECT engine.receive_stock('$lotKill'::uuid,'$locA'::uuid,50,'$shipment1'::uuid,'REG-04 kill client before commit','reg04-kill-50');
SELECT pg_sleep(60);
COMMIT;
"@
$f11 = Join-Path $LogDir 'reg04_kill.sql'
Write-SqlFile $f11 $sql11
$o11 = Join-Path $LogDir 'reg04_kill.out'; $e11 = Join-Path $LogDir 'reg04_kill.err'
$historyBefore11 = [int](Get-Scalar "SELECT count(*) FROM security.authorization_action_history WHERE entity_schema='logistics' AND entity_table='shipments' AND entity_id='$shipment1'::uuid AND permission_code='inventory.receive';")
$env:PGAPPNAME = 'phase2_reg04'
$p11 = Start-PsqlFile $f11 $o11 $e11
Start-Sleep -Seconds 3
$backendPid = $null
for ($i = 0; $i -lt 10; $i++) {
    $candidate = Invoke-Sql "SELECT pid FROM pg_stat_activity WHERE application_name='phase2_reg04' AND state='active' LIMIT 1;"
    if ($candidate.ExitCode -eq 0 -and $candidate.Output -match '^\d+$') { $backendPid = [int]$candidate.Output; break }
    Start-Sleep -Milliseconds 500
}
if ($null -eq $backendPid) {
    try { $p11.Kill() } catch {}
    Record-Result 'REG-04' $false 'Could not locate the sleeping backend for application_name=phase2_reg04'
    Write-Host 'REG-04 FAIL: backend not found'
} else {
    Write-Host "Terminating backend pid=$backendPid"
    $term = Invoke-Sql "SELECT pg_terminate_backend($backendPid);"
    Write-Host "terminate: $($term.Output)"
    $r11 = Wait-PsqlProcess $p11 'REG-04'
    $err11 = (Get-Content $e11 -Raw -ErrorAction SilentlyContinue)
    Write-Host "REG-04 psql exit=$($r11.ExitCode); stderr=$err11"

    $account11 = [int](Get-Scalar "SELECT count(*) FROM logistics.inventory_accounts WHERE lot_id='$lotKill'::uuid AND location_id='$locA'::uuid;")
    $ledger11 = [int](Get-Scalar "SELECT count(*) FROM logistics.inventory_ledger WHERE idempotency_key='reg04-kill-50';")
    $idem11 = [int](Get-Scalar "SELECT count(*) FROM engine.idempotency_keys WHERE operation_code='inventory.receive_stock' AND idempotency_key='reg04-kill-50';")
    $history11 = [int](Get-Scalar "SELECT count(*) FROM security.authorization_action_history WHERE entity_schema='logistics' AND entity_table='shipments' AND entity_id='$shipment1'::uuid AND permission_code='inventory.receive';")
    $historyDelta11 = $history11 - $historyBefore11
    $pass11 = ($account11 -eq 0) -and ($ledger11 -eq 0) -and ($idem11 -eq 0) -and ($historyDelta11 -eq 0)
    $details11 = "killed_backend=$backendPid; accounts=$account11; ledger_rows=$ledger11; idempotency_rows=$idem11; action_history_delta=$historyDelta11; psql_exit=$($r11.ExitCode)"
    Record-Result 'REG-04' $pass11 $details11
    Write-Host "REG-04 $([bool]$pass11): $details11"
}
Remove-Item Env:PGAPPNAME -ErrorAction SilentlyContinue

Write-Host ''
Write-Host '=== CONCURRENCY AND KILL TEST SUMMARY ==='
$summary = Invoke-Sql @"
SELECT test_id||' | '||status||' | '||details FROM phase2.results
WHERE test_id IN ('INV-009','INV-010','REG-04') ORDER BY test_id;
"@
Write-Host $summary.Output
