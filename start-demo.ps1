# ExamConnect demo: one-click start.
# 1) starts Docker/Moodle  2) if the Wi-Fi IP changed, updates it everywhere
# 3) starts the website in its own window  4) opens Moodle.
# Put this file + examconnect_fixip.php + start-demo.bat in the "examconnect" folder
# (the one that contains tool\), then double-click start-demo.bat.

$ErrorActionPreference = "Continue"
$here      = $PSScriptRoot
$toolDir   = Join-Path $here "tool"
$cfgPath   = Join-Path $toolDir "config.json"
$dockerDir = (Join-Path $PSScriptRoot "docker")
$container = "moodle_app"

function Say($t, $c = "Cyan") { Write-Host $t -ForegroundColor $c }

# --- 1. Docker ---------------------------------------------------------------
Say "`n[1/4] Starting Docker and Moodle..."
$tries = 0
while ($true) {
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { break }
    if ($tries -eq 0) {
        Say "  Docker Desktop is not running yet. Starting it..." Yellow
        Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe" -ErrorAction SilentlyContinue
    }
    $tries++
    if ($tries -gt 36) { Say "  Docker did not start after 3 minutes. Open Docker Desktop and run this again." Red; Read-Host "Press Enter to close"; exit 1 }
    Start-Sleep -Seconds 5
}
Push-Location $dockerDir
docker compose up -d
Pop-Location

# --- 2. IP -------------------------------------------------------------------
Say "`n[2/4] Checking the Wi-Fi IP..."
$net = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
$new = $net.IPv4Address.IPAddress
if (-not $new) { Say "  No network found. Connect to Wi-Fi and run again." Red; Read-Host "Press Enter to close"; exit 1 }

$cfgText = [IO.File]::ReadAllText($cfgPath)
$old = ([regex]::Match($cfgText, '"toolUrl"\s*:\s*"http://([0-9.]+):')).Groups[1].Value
Say "  Laptop IP now: $new   (last used: $old)"

if ($old -and $old -ne $new) {
    Say "  IP changed -> updating everything..." Yellow

    # website config + saved LTI registration
    foreach ($f in @($cfgPath) + (Get-ChildItem (Join-Path $toolDir "data") -Filter *.json -ErrorAction SilentlyContinue | ForEach-Object FullName)) {
        $t = [IO.File]::ReadAllText($f)
        if ($t.Contains($old)) { [IO.File]::WriteAllText($f, $t.Replace($old, $new)); Say "    updated $(Split-Path $f -Leaf)" Green }
    }

    # Moodle config.php fallback line (line 23)
    docker exec $container sed -i "23s#http://[0-9.]*:8080#http://${new}:8080#" /var/www/html/config.php

    # Moodle database: LTI tool URLs, Adapter setting, everything else
    docker cp (Join-Path $here "examconnect_fixip.php") "${container}:/var/www/html/examconnect_fixip.php"
    docker exec -u 33 $container php /var/www/html/examconnect_fixip.php $old $new
    docker exec -u 0 $container rm -f /var/www/html/examconnect_fixip.php
} else {
    Say "  IP unchanged. Nothing to update." Green
}

# Wi-Fi must be Private, or friends' laptops can't connect
$prof = Get-NetConnectionProfile | Where-Object { $_.InterfaceIndex -eq $net.InterfaceIndex }
if ($prof.NetworkCategory -eq 'Public') {
    Say "  WARNING: this Wi-Fi is 'Public'. Other laptops can't open the exam." Yellow
    Say "  Fix: Settings > Network & internet > Wi-Fi > this network > Private network" Yellow
}

# --- 3. Website --------------------------------------------------------------
Say "`n[3/4] Starting the website in its own window (do NOT close that window)..."
Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Process powershell -ArgumentList @('-NoExit', '-Command', "Set-Location -LiteralPath '$toolDir'; `$host.UI.RawUI.WindowTitle = 'WEB EXAM - DO NOT CLOSE'; npm start")
Start-Sleep -Seconds 6

# --- 4. Open Moodle ----------------------------------------------------------
Say "`n[4/4] Opening Moodle..."
Start-Process "http://${new}:8080/course/index.php"

Say "`nREADY." Green
Say "  Moodle:  http://${new}:8080"
Say "  Website: http://${new}:3000/health"
Say "  In the 'WEB EXAM' window, check the line:  Adapter ...: OK"
Say "  Friends on the same Wi-Fi open: http://${new}:8080"
Read-Host "`nPress Enter to close this window (the website keeps running)"
