# Downloads portable Node.js (latest LTS, Windows x64) into the "node" folder next to this script.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Set-Location $PSScriptRoot
$idx = Invoke-RestMethod 'https://nodejs.org/dist/index.json'
$v = ($idx | Where-Object { $_.lts } | Select-Object -First 1).version
$name = "node-$v-win-x64"
$zip = Join-Path $PSScriptRoot "$name.zip"
Write-Host "Downloading Node $v ..."
Invoke-WebRequest "https://nodejs.org/dist/$v/$name.zip" -OutFile $zip
Expand-Archive $zip -DestinationPath $PSScriptRoot -Force
if (Test-Path (Join-Path $PSScriptRoot 'node')) { Remove-Item (Join-Path $PSScriptRoot 'node') -Recurse -Force }
Rename-Item (Join-Path $PSScriptRoot $name) 'node'
Remove-Item $zip
& (Join-Path $PSScriptRoot 'node\node.exe') --version
Write-Host "Done. Now run start.bat"
