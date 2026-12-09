param([Parameter(Mandatory)][string]$HostExecutable)

$ErrorActionPreference = 'Stop'
$hostFile = Get-Item -LiteralPath $HostExecutable
if ($hostFile.PSIsContainer -or $hostFile.Name -ne 'Notifica.RetiroHost.exe') {
    throw 'Provide the compiled Notifica.RetiroHost.exe.'
}
$hostName = 'cl.notificaia.retiro_pilot'
$manifestPath = Join-Path $hostFile.DirectoryName "$hostName.json"
$registryPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$hostName"
if (Test-Path -LiteralPath $registryPath) {
    $registered = (Get-Item -LiteralPath $registryPath).GetValue('')
    if ($registered -and $registered -ne $manifestPath) { throw 'A different Retiro pilot host is already registered.' }
}
$manifest = [ordered]@{
    name = $hostName
    description = 'Notifica IA Retiro desktop pilot'
    path = $hostFile.FullName
    type = 'stdio'
    allowed_origins = @('chrome-extension://gdgaiglmihpbokmmniiamlchcldnjhel/')
} | ConvertTo-Json
[IO.File]::WriteAllText($manifestPath, $manifest, [Text.UTF8Encoding]::new($false))
New-Item -Path $registryPath -Force -Value $manifestPath | Out-Null
