# Stage the official, unmodified Git for Windows runtime with its licenses.
param(
    [Parameter(Mandatory)][string]$Destination,
    [string]$ArchivePath
)
$ErrorActionPreference = 'Stop'
$version = '2.56.1'
$tag = "v$version.windows.1"
$name = "MinGit-$version-64-bit.zip"
$release = "https://github.com/git-for-windows/git/releases"
$expected = '4a92850b6e917da4fd010669b614b55dccf5b0ec333a534cc4be4700dfefdafd'
$target = [IO.Path]::GetFullPath($Destination)
if ((Test-Path -LiteralPath $target) -and (Get-ChildItem -Force -LiteralPath $target | Select-Object -First 1)) {
    throw "Use an empty MinGit staging directory: $target"
}
$download = $null
try {
    if (!$ArchivePath) {
        $download = [IO.Path]::GetTempFileName()
        & curl.exe --silent --show-error --fail --location --retry 2 --output $download "$release/download/$tag/$name"
        if ($LASTEXITCODE -ne 0) { throw "Could not fetch $name." }
        $ArchivePath = $download
    }
    if ((Get-FileHash -LiteralPath $ArchivePath -Algorithm SHA256).Hash -ne $expected) {
        throw "The SHA-256 of $name does not match the published Git for Windows digest."
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory((Resolve-Path -LiteralPath $ArchivePath).Path, $target)
    $git = Join-Path $target 'cmd/git.exe'
    $reported = & $git --version
    if ($LASTEXITCODE -ne 0 -or $reported -ne "git version $version.windows.1") {
        throw "Unexpected Git for Windows build: $reported"
    }
    $sources = @(
        "Git for Windows $tag ($name)"
        "Release, package inventory and corresponding Git source archive: $release/tag/$tag"
        "Upstream source tree: https://github.com/git-for-windows/git/tree/$tag"
        "Additional components are listed in etc/package-versions.txt. Their licenses are included in this distribution."
    )
    [IO.File]::WriteAllLines((Join-Path $target 'SOURCES.txt'), [string[]]$sources)
} finally {
    if ($download) { Remove-Item -LiteralPath $download -Force }
}
