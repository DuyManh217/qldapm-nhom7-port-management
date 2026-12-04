# Script Backup & Restore Seed cho DB Demo PostgreSQL (WBS R121)
param(
    [ValidateSet("backup", "restore")]
    [string]$Action = "backup",
    [string]$DbHost = "127.0.0.1",
    [int]$DbPort = 5432,
    [string]$DbUser = "postgres",
    [string]$DbName = "spms_demo",
    [string]$BackupFile = "D:\ADMIN\Documents\QLDA\spms_demo_seed_backup.sql"
)

$pgBin = "C:\Program Files\PostgreSQL\17\bin"
$pgDump = Join-Path $pgBin "pg_dump.exe"
$psql = Join-Path $pgBin "psql.exe"

if ($Action -eq "backup") {
    Write-Host "[BACKUP] Dumping $DbName -> $BackupFile ..."
    & $pgDump -h $DbHost -p $DbPort -U $DbUser -d $DbName --clean --if-exists --no-owner --no-privileges -f $BackupFile
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }
    Write-Host "[BACKUP] OK ($( (Get-Item $BackupFile).Length ) bytes)"
}
elseif ($Action -eq "restore") {
    if (-not (Test-Path $BackupFile)) { throw "Backup file not found: $BackupFile" }
    Write-Host "[RESTORE] Restoring $BackupFile -> $DbName ..."
    & $psql -h $DbHost -p $DbPort -U $DbUser -d $DbName -v ON_ERROR_STOP=1 -f $BackupFile
    if ($LASTEXITCODE -ne 0) { throw "psql restore failed with exit code $LASTEXITCODE" }
    Write-Host "[RESTORE] OK"
}
