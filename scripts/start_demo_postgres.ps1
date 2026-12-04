# Khởi động PostgreSQL 17 Demo Server & SPMS Demo App (WBS R121)
param(
    [switch]$StartApp
)

$pgBin = "C:\Program Files\PostgreSQL\17\bin"
$pgData = "D:\ADMIN\Documents\QLDA\spms_pg_demo_data"
$pgLog = "D:\ADMIN\Documents\QLDA\spms_pg_demo.log"

$status = & "$pgBin\pg_ctl.exe" -D $pgData status 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "[PG] Starting PostgreSQL 17 demo cluster..."
    & "$pgBin\pg_ctl.exe" -D $pgData -l $pgLog -o "-p 5432" start
} else {
    Write-Host "[PG] PostgreSQL 17 demo cluster is already running."
}

$env:SPMS_PG_HOST = "127.0.0.1"
$env:SPMS_PG_PORT = "5432"
$env:SPMS_PG_USER = "postgres"
$env:SPMS_PG_PASSWORD = ""
$env:SPMS_PG_DBNAME = "spms_demo"
$env:SPMS_FORCE_SQLITE = "0"

if ($StartApp) {
    Write-Host "[SPMS] Starting run_demo.py with PostgreSQL DB: $env:SPMS_PG_DBNAME ..."
    python (Join-Path (Split-Path $PSScriptRoot -Parent) "run_demo.py")
}
