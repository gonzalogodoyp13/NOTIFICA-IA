param([Parameter(Mandatory)][string]$OutputDirectory)

$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$compiler = Join-Path $framework 'csc.exe'
$wpf = Join-Path $framework 'WPF'
$output = New-Item -ItemType Directory -Path $OutputDirectory -Force
$target = Join-Path $output.FullName 'Notifica.RetiroHost.exe'
$sources = Join-Path $PSScriptRoot 'RetiroHost.cs'
& $compiler /nologo /warnaserror /optimize+ /target:exe /platform:x64 "/out:$target" `
    "/reference:$(Join-Path $framework 'System.Web.Extensions.dll')" `
    "/reference:$(Join-Path $wpf 'WindowsBase.dll')" `
    "/reference:$(Join-Path $wpf 'UIAutomationClient.dll')" `
    "/reference:$(Join-Path $wpf 'UIAutomationTypes.dll')" $sources
if ($LASTEXITCODE -ne 0) { throw 'Retiro host build failed.' }
$target
