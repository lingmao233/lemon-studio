param(
    [Parameter(Mandatory)][string]$Directory,
    [Parameter(Mandatory)][string]$Node,
    [string]$NpmCli,
    [switch]$ReuseInstall
)
$ErrorActionPreference = 'Stop'
$lock = (Get-FileHash -LiteralPath (Join-Path $Directory 'package-lock.json')).Hash
$stamp = Join-Path $Directory 'node_modules/.weave-lock'
$arch = (& $Node -p process.arch)
if ($LASTEXITCODE -ne 0 -or $arch -notin @('x64', 'arm64')) { throw 'The Windows ACP adapters require x64 or ARM64 Node.' }
$entries = @(
    'acpx/dist/cli.js', 'acpx/dist/runtime.js',
    '@agentclientprotocol/codex-acp/dist/index.js',
    '@agentclientprotocol/claude-agent-acp/dist/index.js',
    "@openai/codex-win32-$arch/package.json",
    "@anthropic-ai/claude-agent-sdk-win32-$arch/claude.exe"
)
if ($ReuseInstall -and (Test-Path -LiteralPath $stamp) -and ([IO.File]::ReadAllText($stamp) -eq $lock)) {
    $missing = $entries | Where-Object { !(Test-Path -LiteralPath (Join-Path $Directory "node_modules/$_") -PathType Leaf) }
    if (!$missing) { return }
}
$installArgs = @('ci', '--prefix', $Directory, '--prefer-offline', '--omit=dev', '--include=optional', '--ignore-scripts', '--no-audit', '--no-fund')
if ($NpmCli) { & $Node $NpmCli @installArgs } else { & npm.cmd @installArgs }
if ($LASTEXITCODE -ne 0) { throw "Installing locked ACP runtime dependencies failed ($LASTEXITCODE)." }
foreach ($entry in $entries) {
    if (!(Test-Path -LiteralPath (Join-Path $Directory "node_modules/$entry") -PathType Leaf)) { throw "Missing ACP runtime dependency: $entry" }
}
Push-Location -LiteralPath $Directory
try {
    'import { createAcpRuntime } from "acpx/runtime"; if (typeof createAcpRuntime !== "function") process.exit(1);' | & $Node --input-type=module -
    if ($LASTEXITCODE -ne 0) { throw 'Loading the ACP runtime failed.' }
    & $Node (Join-Path $Directory 'node_modules/@openai/codex/bin/codex.js') --version
    if ($LASTEXITCODE -ne 0) { throw 'Launching the Windows Codex CLI failed.' }
} finally { Pop-Location }
if ($ReuseInstall) { [IO.File]::WriteAllText($stamp, $lock) }
