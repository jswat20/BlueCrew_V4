param(
    [Parameter(Mandatory = $true)]
    [string]$VerificationRoot
)

$ErrorActionPreference = "Stop"

$Repository = Split-Path -Parent $PSScriptRoot
$AllowedRoot = [IO.Path]::GetFullPath(
    (Join-Path (Split-Path -Parent $Repository) "verification")
)

$Target = [IO.Path]::GetFullPath($VerificationRoot)

if (-not $Target.StartsWith(
    $AllowedRoot + [IO.Path]::DirectorySeparatorChar,
    [StringComparison]::OrdinalIgnoreCase
)) {
    throw "Verification workspace outside authorized root."
}

if (Test-Path -LiteralPath $Target) {
    throw "Verification workspace must not already exist."
}

if (Test-Path -LiteralPath "$Repository\supabase\roles.sql") {
    throw "Executable roles.sql prohibited in engineering checkout."
}

[IO.Directory]::CreateDirectory("$Target\supabase\migrations") | Out-Null
[IO.Directory]::CreateDirectory("$Target\supabase\tests") | Out-Null

Copy-Item `
    -LiteralPath "$Repository\supabase\config.toml" `
    -Destination "$Target\supabase\config.toml"

Get-ChildItem `
    -LiteralPath "$Repository\supabase\migrations" `
    -Filter "*.sql" -File |
    Copy-Item -Destination "$Target\supabase\migrations"

foreach ($Name in @(
    "legacy_security_bootstrap.sql",
    "ep004b_authoritative_configuration.sql"
)) {
    Copy-Item `
        -LiteralPath "$Repository\supabase\tests\$Name" `
        -Destination "$Target\supabase\tests\$Name"
}

Copy-Item `
    -LiteralPath "$Repository\supabase\bootstrap\legacy_platform_prerequisites.sql" `
    -Destination "$Target\supabase\roles.sql"

# Copy reviewed Edge Function source only.
# Do not copy CLI metadata or environment files.

$Functions = "$Repository\supabase\functions"

if (Test-Path -LiteralPath $Functions) {

    $SourceFiles = @(
        Get-ChildItem -LiteralPath $Functions -Recurse -Force -File
    )

    foreach ($File in $SourceFiles) {

        if ($File.Name -match '^\.env($|\.)|^\.npmrc$|\.pem$|\.key$|credentials|secrets') {
            throw "Unexpected sensitive function configuration file."
        }

        if ($File.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "Unexpected function source reparse point."
        }

        $Relative = $File.FullName.Substring($Functions.Length + 1)
        $Destination = Join-Path "$Target\supabase\functions" $Relative

        [IO.Directory]::CreateDirectory(
            (Split-Path -Parent $Destination)
        ) | Out-Null

        Copy-Item -LiteralPath $File.FullName -Destination $Destination
    }
}

Write-Host "Disposable verification workspace prepared."
Write-Host "No database command executed by preparation script."
