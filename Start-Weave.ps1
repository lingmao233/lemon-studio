param(
    [ValidateRange(1, 65535)][int]$Port = 4783,
    [string]$DataDir = (Join-Path $env:LOCALAPPDATA 'WeaveStudio/data'),
    [switch]$Rebuild,
    [switch]$NoBrowser
)
$ErrorActionPreference = 'Stop'
$repo = $PSScriptRoot
$data = [IO.Path]::GetFullPath($DataDir)
$toolsDir = Join-Path $env:LOCALAPPDATA 'WeaveStudio/build-tools'
$nodeBin = Join-Path $toolsDir 'node_modules/node/bin'
$node = Join-Path $nodeBin 'node.exe'
$shimDir = Join-Path $toolsDir 'node_modules/.bin'
$pnpm = Join-Path $shimDir 'pnpm.cmd'
$oldPath = $env:PATH
$oldHomeSetting = $env:T3CODE_HOME
$oldWorkflows = $env:T3CODE_WORKFLOWS
$oldCI = $env:CI
$oldNodeOptions = $env:NODE_OPTIONS
$desktopBridge = @{}
function Confirm-Exit([string]$operation) {
    if ($LASTEXITCODE -ne 0) { throw "$operation exited with code $LASTEXITCODE" }
}
Push-Location -LiteralPath $repo
try {
    $workspacePackage = Get-Content -LiteralPath (Join-Path $repo 'package.json') -Raw | ConvertFrom-Json
    $nodeVersion = $workspacePackage.engines.node
    $pnpmPackage = $workspacePackage.packageManager
    $pnpmManifest = Join-Path $toolsDir 'node_modules/pnpm/package.json'
    $installedPnpm = if (Test-Path -LiteralPath $pnpmManifest) {
        (Get-Content -LiteralPath $pnpmManifest -Raw | ConvertFrom-Json).version
    }
    if (!(Test-Path -LiteralPath $node) -or ((& $node --version) -ne "v$nodeVersion") -or !(Test-Path -LiteralPath $pnpm) -or "pnpm@$installedPnpm" -ne $pnpmPackage) {
        if (!(Get-Command npm.cmd -ErrorAction SilentlyContinue)) { throw 'Install Node.js with npm, then run Start-Weave.ps1 again.' }
        New-Item -ItemType Directory -Path $toolsDir -Force | Out-Null
        & npm.cmd install --prefix $toolsDir --no-fund --no-audit "node@$nodeVersion" $pnpmPackage
        Confirm-Exit 'Build tool installation'
    }
    $env:PATH = "$nodeBin;$shimDir;$oldPath"
    $env:CI = 'true'
    $env:NODE_OPTIONS = "$oldNodeOptions --max-old-space-size=8192".Trim()
    $revision = (& git rev-parse HEAD)
    Confirm-Exit 'Reading Git revision'
    $stamp = Join-Path $repo 'apps/web/dist/.weave-revision'
    $serverDeps = Join-Path $repo 'apps/server/node_modules/effect/package.json'
    if ($Rebuild -or !(Test-Path -LiteralPath $serverDeps) -or !(Test-Path -LiteralPath $stamp) -or ((Get-Content -LiteralPath $stamp -Raw).Trim() -ne $revision)) {
        & $pnpm --filter '@t3tools/monorepo' --filter '@t3tools/web...' --filter 't3...' install --frozen-lockfile
        Confirm-Exit 'Installing workspace dependencies'
        & $pnpm --filter '@t3tools/web' run build
        Confirm-Exit 'Building the collaboration canvas'
        [IO.File]::WriteAllText($stamp, $revision)
    }
    & (Join-Path $repo 'packaging/windows/Install-WeaveAcpx.ps1') -Directory (Join-Path $repo 'packaging/acpx') -Node $node -ReuseInstall
    $env:T3CODE_HOME = $data
    $env:T3CODE_WORKFLOWS = Join-Path $repo 'workflows'
    $userDataDir = Join-Path $data 'userdata'
    New-Item -Path $userDataDir -ItemType Directory -Force | Out-Null
    $settings = Join-Path $userDataDir 'settings.json'
    if (!(Test-Path -LiteralPath $settings)) {
        [IO.File]::WriteAllText($settings, '{"workflowsEnabled":true}')
    }
    # A standalone T3 server cannot use private IPC handles inherited from the Codex desktop app.
    foreach ($key in @('CODEX_WINDOWS_REGISTERED_CORE','CODEX_APP_RUNTIME_CLI_PATH','CODEX_APP_TOOLS_PIPE_PATH','CODEX_WINDOWS_SANDBOX_PACKAGE_FAMILY')) {
        $value = [Environment]::GetEnvironmentVariable($key, 'Process')
        if ($null -ne $value) {
            $desktopBridge[$key] = $value
            [Environment]::SetEnvironmentVariable($key, $null, 'Process')
        }
    }
    $serverArguments = @('apps/server/src/bin.ts', '--host', '127.0.0.1', '--port', "$Port", '--base-dir', $data)
    if ($NoBrowser) { $serverArguments += '--no-browser' }
    Write-Host "Weave Studio  http://127.0.0.1:$Port  (Ctrl+C to stop)"
    & $node @serverArguments
    Confirm-Exit 'Weave Studio'
} finally {
    foreach ($entry in $desktopBridge.GetEnumerator()) {
        [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, 'Process')
    }
    $env:PATH = $oldPath
    $env:T3CODE_HOME = $oldHomeSetting
    $env:T3CODE_WORKFLOWS = $oldWorkflows
    $env:CI = $oldCI
    $env:NODE_OPTIONS = $oldNodeOptions
    Pop-Location
}
