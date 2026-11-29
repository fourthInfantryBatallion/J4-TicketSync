#Requires -RunAsAdministrator
# Installs J4-TicketSync as an auto-start scheduled task under a dedicated low-privilege local user.
# Prerequisites: Node.js >= 20, `npm ci --omit=dev` done, `.env` and `data\state.json` present.
$ErrorActionPreference = 'Stop'
$d = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$u = 'svc-j4ticketsync'
$task = '4IB-J4TicketSync'
$node = 'C:\Program Files\nodejs\node.exe'
if (-not (Test-Path "$d\.env")) { throw '.env missing' }
if (-not (Test-Path $node)) { throw 'node.exe not found' }
New-Item -ItemType Directory -Force "$d\data", "$d\logs" | Out-Null

$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 24; $rng.GetBytes($bytes)
$pass = ([Convert]::ToBase64String($bytes) -replace '[+/=]', 'x') + 'aA1!'
$secure = ConvertTo-SecureString $pass -AsPlainText -Force
if (Get-LocalUser $u -ErrorAction SilentlyContinue) { Set-LocalUser $u -Password $secure }
else {
    New-LocalUser $u -Password $secure -PasswordNeverExpires -UserMayNotChangePassword -Description 'J4-TicketSync service account' | Out-Null
    Add-LocalGroupMember -Group 'Users' -Member $u -ErrorAction SilentlyContinue
}

# Only SYSTEM/Administrators and the service user can read the folder (it contains .env).
icacls $d /inheritance:r /grant:r 'SYSTEM:(OI)(CI)F' 'Administrators:(OI)(CI)F' "${u}:(OI)(CI)RX" | Out-Null
foreach ($sub in 'data', 'logs') { icacls "$d\$sub" /grant "${u}:(OI)(CI)M" | Out-Null }

$a = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"`"$node`" --env-file=.env dist\index.js >> logs\bot.log 2>&1`"" -WorkingDirectory $d
$t = New-ScheduledTaskTrigger -AtStartup
$s = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask $task -Action $a -Trigger $t -Settings $s -User $u -Password $pass -RunLevel Limited -Force | Out-Null
$pass = $null
Start-ScheduledTask $task
Start-Sleep 20
Get-Content "$d\logs\bot.log" -Tail 12
(Get-ScheduledTask $task).State
