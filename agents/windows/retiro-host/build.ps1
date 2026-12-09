param(
    [Parameter(Mandatory)][string]$OutputDirectory,
    [ValidatePattern('^[a-p]{32}$')][string]$ProductionPilotExtensionId
)

$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$compiler = Join-Path $framework 'csc.exe'
$wpf = Join-Path $framework 'WPF'
$output = New-Item -ItemType Directory -Path $OutputDirectory -Force
$target = Join-Path $output.FullName 'Notifica.RetiroHost.exe'
$sources = Join-Path $PSScriptRoot 'RetiroHost.cs'
$profileSource = $null
$profileOptions = @('/define:RETIRO_FIXTURE')
if ($ProductionPilotExtensionId) {
    if ($ProductionPilotExtensionId -eq 'gdgaiglmihpbokmmniiamlchcldnjhel') {
        throw 'The production pilot requires a separate extension ID.'
    }
    $profileSource = Join-Path $output.FullName "RetiroHost.$([Guid]::NewGuid()).cs"
    [IO.File]::WriteAllText($profileSource, "internal static partial class RetiroHost { private const string Extension = `"chrome-extension://$ProductionPilotExtensionId/`"; }")
    $profileOptions = @($profileSource)
}
try {
    & $compiler /nologo /warnaserror /optimize+ /target:exe /platform:x64 "/out:$target" `
        "/reference:$(Join-Path $framework 'System.Web.Extensions.dll')" `
        "/reference:$(Join-Path $wpf 'WindowsBase.dll')" `
        "/reference:$(Join-Path $wpf 'UIAutomationClient.dll')" `
        "/reference:$(Join-Path $wpf 'UIAutomationTypes.dll')" $sources @profileOptions
    if ($LASTEXITCODE -ne 0) { throw 'Retiro host build failed.' }
} finally {
    if ($profileSource) { Remove-Item -LiteralPath $profileSource -ErrorAction SilentlyContinue }
}
$target
