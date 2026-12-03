# Build on x64 Windows with the repository's pinned Node, pnpm and workspace dependencies.
[CmdletBinding()]
param(
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version = '0.1.12',
    [string]$OutputDirectory,
    [string]$CacheDirectory = (Join-Path $env:LOCALAPPDATA 'WeaveStudio/packaging-cache'),
    [string]$WorkDirectory,
    [string]$MinGitArchive
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
if (!$OutputDirectory) { $OutputDirectory = Join-Path $root 'release' }
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
$CacheDirectory = [IO.Path]::GetFullPath($CacheDirectory)
$tar = Join-Path $env:SystemRoot 'System32/tar.exe'
$csc = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$manifest = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$nodeVersion = '26.13.1'
if ($manifest.engines.node -ne $nodeVersion) { throw 'Update the pinned Windows Node archive and checksum for this source revision.' }
$work = if ($WorkDirectory) { [IO.Path]::GetFullPath($WorkDirectory) } else { Join-Path ([IO.Path]::GetTempPath()) ('lemon-windows-' + [guid]::NewGuid().ToString('N')) }
$payload = Join-Path $work 'payload'
$server = Join-Path $payload 'server'
$dist = Join-Path $server 'dist'
$runtime = Join-Path $payload 'runtime'
$nsis = Join-Path $work 'nsis'
$paths = @($dist, $runtime, $nsis, $CacheDirectory, $OutputDirectory)
foreach ($path in $paths) { [void][IO.Directory]::CreateDirectory($path) }

function Require-Exit([string]$Operation) {
    if ($LASTEXITCODE -ne 0) { throw "$Operation failed ($LASTEXITCODE)." }
}
function Get-Asset([string]$Url, [string]$Hash) {
    $archive = Join-Path $CacheDirectory ([IO.Path]::GetFileName($Url))
    if (!(Test-Path -LiteralPath $archive) -or ((Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash -ne $Hash)) {
        $partial = "$archive.$([guid]::NewGuid().ToString('N')).download"
        try {
            & curl.exe --fail --location --silent --show-error --retry 3 --output $partial $Url
            if ($LASTEXITCODE -ne 0) { Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $partial }
            if ((Get-FileHash -Algorithm SHA256 -LiteralPath $partial).Hash -ne $Hash) { throw "Archive checksum mismatch: $Url" }
            [IO.File]::Copy($partial, $archive, $true)
        } finally {
            if ([IO.File]::Exists($partial)) { [IO.File]::Delete($partial) }
        }
    }
    return $archive
}
function Copy-Bundle([string]$Source, [string]$Target) {
    & robocopy.exe $Source $Target /E /XJ /XF '*.map' '.weave-revision' /XD '.vite' /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copy failed: $Source" }
}
$previousPath = $env:PATH
$previousCI = $env:CI
$previousNodeOptions = $env:NODE_OPTIONS
$previousNsis = $env:NSISDIR
$previousAppVersion = $env:APP_VERSION
Push-Location $root
try {
    # Use the source launcher's pinned build tools if available.
    $shims = Join-Path $env:LOCALAPPDATA 'WeaveStudio/build-tools/node_modules'
    if (Test-Path -LiteralPath "$shims/node/bin/node.exe") { $env:PATH = "$shims/node/bin;$shims/.bin;$env:PATH" }
    $env:CI = 'true'
    $env:APP_VERSION = $Version
    $env:NODE_OPTIONS = "$previousNodeOptions --max-old-space-size=8192".Trim()
    if ((& node.exe --version) -ne "v$nodeVersion" -or "pnpm@$(& pnpm.cmd --version)" -ne $manifest.packageManager) {
        throw "This checkout needs Node $nodeVersion and $($manifest.packageManager)."
    }
    & pnpm.cmd --filter '@t3tools/web' run build
    Require-Exit 'Building web client'
    & pnpm.cmd --filter t3 run build:bundle
    Require-Exit 'Building server'
    Copy-Bundle (Join-Path $root 'apps/server/dist') $dist
    Copy-Bundle (Join-Path $root 'apps/web/dist') (Join-Path $dist 'client')

    $nodeZip = Get-Asset "https://nodejs.org/dist/v$nodeVersion/node-v$nodeVersion-win-x64.zip" 'e2edda75bfb089654705cf65a13b58933bfd5f57148e8ebda916f58a2474f1f7'
    & $tar -xf $nodeZip --strip-components 1 -C $runtime
    Require-Exit 'Extracting official Node runtime'
    # The bridge starts pinned local entries on the installed machine, without npx.
    $acpx = Join-Path $server 'acpx'
    [void][IO.Directory]::CreateDirectory($acpx)
    foreach ($file in @('package.json', 'package-lock.json', 'agent.mjs', 'runtime.mjs')) {
        Copy-Item -LiteralPath (Join-Path $root "packaging/acpx/$file") -Destination $acpx
    }
    $bundledNode = Join-Path $runtime 'node.exe'
    $bundledNpm = Join-Path $runtime 'node_modules/npm/bin/npm-cli.js'
    & (Join-Path $PSScriptRoot 'Install-WeaveAcpx.ps1') -Directory $acpx -Node $bundledNode -NpmCli $bundledNpm
    # Use the same upstream native libraries as the release our server was forked from.
    # The installed server and client code above always come from this checkout.
    $upstream = 't3-0.1.13-win32-x64'
    $upstreamZip = Get-Asset "https://github.com/pingdotgg/t3code/releases/download/v0.1.13/$upstream.zip" '691457b9fb0fec2de132a0da1e801997a79e9be9c148981d291c37bf6d312a3e'
    & $tar -xf $upstreamZip --strip-components 1 -C $server "$upstream/node_modules"
    Require-Exit 'Extracting server native dependencies'
    & $tar -xf $upstreamZip --strip-components 1 -C $dist "$upstream/resource-monitor"
    Require-Exit 'Extracting resource monitor'
    $gitStage = @{ Destination = (Join-Path $payload 'git') }
    if ($MinGitArchive) { $gitStage.ArchivePath = $MinGitArchive }
    & (Join-Path $PSScriptRoot 'Stage-WeaveGit.ps1') @gitStage
    [void][IO.Directory]::CreateDirectory((Join-Path $payload 'workflows'))
    Copy-Item -LiteralPath (Join-Path $root 'workflows/weave-collaboration.ts') -Destination (Join-Path $payload 'workflows')
    Copy-Item -Recurse -LiteralPath (Join-Path $root 'workflows/lib') -Destination (Join-Path $payload 'workflows/lib')
    Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination (Join-Path $payload 'LICENSE.txt')
    Copy-Item -LiteralPath (Join-Path $root 'apps/web/src/components/workflows/weave-card-art/THIRD-PARTY-NOTICES.txt') -Destination (Join-Path $payload 'Model-card-credits.txt')
    $sdkVersion = '1.0.4370.26'
    $sdk = Get-Asset "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdkVersion/microsoft.web.webview2.$sdkVersion.nupkg" '1c0dacac84b70109b3fd42f90c53a0ba942abc3a87590d7a4e0ccd86e4a06cf4'
    $sdkStage = Join-Path $work 'webview-sdk'
    $webview = Join-Path $payload 'webview2'
    [void][IO.Directory]::CreateDirectory($sdkStage)
    [void][IO.Directory]::CreateDirectory($webview)
    & $tar -xf $sdk -C $sdkStage 'lib/net462/Microsoft.Web.WebView2.Core.dll' 'lib/net462/Microsoft.Web.WebView2.WinForms.dll' 'runtimes/win-x64/native/WebView2Loader.dll' 'LICENSE.txt'
    Require-Exit 'Extracting Microsoft WebView2 SDK'
    $core = Join-Path $payload 'Microsoft.Web.WebView2.Core.dll'
    $forms = Join-Path $payload 'Microsoft.Web.WebView2.WinForms.dll'
    Copy-Item -LiteralPath (Join-Path $sdkStage 'lib/net462/Microsoft.Web.WebView2.Core.dll') -Destination $core
    Copy-Item -LiteralPath (Join-Path $sdkStage 'lib/net462/Microsoft.Web.WebView2.WinForms.dll') -Destination $forms
    Copy-Item -LiteralPath (Join-Path $sdkStage 'runtimes/win-x64/native/WebView2Loader.dll') -Destination $webview
    Copy-Item -LiteralPath (Join-Path $sdkStage 'LICENSE.txt') -Destination (Join-Path $webview 'SDK-LICENSE.txt')
    $bootstrapper = Get-Asset 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/9b528ab8-af1b-4197-aff0-5f4ef619d36e/MicrosoftEdgeWebview2Setup.exe' '32b9a5803be0d338b20f3faf9bd0932bead82320158c03d3807eddca081494b4'
    $signature = Get-AuthenticodeSignature -LiteralPath $bootstrapper
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.GetNameInfo('SimpleName', $false) -ne 'Microsoft Corporation') {
        throw 'The WebView2 bootstrapper must carry a valid Microsoft signature.'
    }
    Copy-Item -LiteralPath $bootstrapper -Destination $webview
    $icon = Join-Path $root 'apps/web/public/favicon.ico'
    $assembly = Join-Path $work 'Version.cs'
    [IO.File]::WriteAllText($assembly, "[assembly: System.Reflection.AssemblyProduct(""Lemon Studio"")]`n[assembly: System.Reflection.AssemblyFileVersion(""$Version.0"")]")
    & $csc /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/reference:$core" "/reference:$forms" "/win32icon:$icon" "/out:$payload/WeaveStudio.exe" (Join-Path $PSScriptRoot 'WeaveStudio.cs') (Join-Path $PSScriptRoot 'DesktopWindow.cs') $assembly
    Require-Exit 'Building the desktop window and tray launcher'
    # Same Unicode NSIS distribution and checksum as this checkout's electron-builder.
    $nsisArchive = Get-Asset 'https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis-3.0.4.1/nsis-3.0.4.1.7z' '9877df902530f96357d13a7a31ae2b9df67f48b11ffc9a1700a7c961574ec5fa'
    & $tar -xf $nsisArchive -C $nsis
    Require-Exit 'Extracting Unicode NSIS'
    $list = Join-Path $work 'uninstall-files.nsh'
    $prefix = $payload.Length + 1
    # NSIS waits for and deletes the tray executable before it removes the remaining files.
    $trayExecutable = Join-Path $payload 'WeaveStudio.exe'
    $lines = @(
        Get-ChildItem -LiteralPath $payload -File -Recurse -Force | Where-Object FullName -ne $trayExecutable | ForEach-Object {
            'Delete "$INSTDIR\' + $_.FullName.Substring($prefix).Replace('$','$$') + '"'
        }
        Get-ChildItem -LiteralPath $payload -Directory -Recurse -Force | Sort-Object { $_.FullName.Length } -Descending | ForEach-Object {
            'RMDir "$INSTDIR\' + $_.FullName.Substring($prefix).Replace('$','$$') + '"'
        }
    )
    [IO.File]::WriteAllLines($list, [string[]]$lines, (New-Object Text.UTF8Encoding $true))
    $out = Join-Path $OutputDirectory "Lemon-Studio-$Version-windows-x64.exe"
    $env:NSISDIR = $nsis
    & (Join-Path $nsis 'Bin/makensis.exe') /V2 /INPUTCHARSET UTF8 "/DVERSION=$Version" "/DOUTPUT=$out" "/DPAYLOAD=$payload" "/DICON=$icon" "/DUNINSTALL_LIST=$list" (Join-Path $PSScriptRoot 'weave.nsi')
    Require-Exit 'Creating Windows installer'
    Write-Host "Installer: $out"
    Get-FileHash -LiteralPath $out -Algorithm SHA256
} finally {
    $env:PATH = $previousPath
    $env:CI = $previousCI
    $env:NODE_OPTIONS = $previousNodeOptions
    $env:NSISDIR = $previousNsis
    $env:APP_VERSION = $previousAppVersion
    Pop-Location
}
