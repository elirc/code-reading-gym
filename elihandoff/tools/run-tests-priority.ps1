# Usage: powershell -File run-tests-priority.ps1 <summary.log> [-Config <vitest config>] <test files...>
# Workstream B: run each vitest file alone (--maxWorkers=1) at AboveNormal priority, so its worker can
# start inside vitest's 60 s limit on a saturated machine. Retries only when the worker fails to start.
param([Parameter(Position = 0)][string]$Out, [string]$Config = 'vitest.config.ts', [Parameter(Position = 1, ValueFromRemainingArguments = $true)][string[]]$Files)
Set-Location 'C:\Users\Owner\Desktop\codereview'
$dir = Split-Path $Out
foreach ($f in $Files) {
  for ($try = 1; $try -le 6; $try++) {
    $log = Join-Path $dir ('wsb-' + ($f -replace '[\\/\.]', '_') + '.log')
    $p = Start-Process -FilePath 'node' -ArgumentList @('node_modules/vitest/vitest.mjs', 'run', '--config', $Config, '--maxWorkers=1', $f) -RedirectStandardOutput $log -RedirectStandardError "$log.err" -NoNewWindow -PassThru
    $null = $p.Handle
    try { $p.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::AboveNormal } catch {}
    $p.WaitForExit()
    $text = ((Get-Content $log -Raw -ErrorAction SilentlyContinue) + "`n" + (Get-Content "$log.err" -Raw -ErrorAction SilentlyContinue))
    if ($text -match 'Timeout waiting for worker|Failed to start') {
      Add-Content -Path $Out -Value "=== $f worker timeout (try $try)"
      Start-Sleep -Seconds 20
      continue
    }
    Add-Content -Path $Out -Value "=== $f (try $try) exit $($p.ExitCode)"
    break
  }
}
Add-Content -Path $Out -Value '=== ALL DONE'
