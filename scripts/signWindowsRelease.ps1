# Sign only as Tauri packages the files. Signing the installer later invalidates its updater signature.
[CmdletBinding()]
param(
  [Parameter(Mandatory, ParameterSetName='Local')]
  [ValidatePattern('^[a-fA-F0-9]{40}$')]
  [string]$CertificateThumbprint,
  [Parameter(Mandatory, ParameterSetName='Azure')]
  [switch]$Azure
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$work = Join-Path ([IO.Path]::GetTempPath()) ("miteiru-sign-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $work | Out-Null
Push-Location -LiteralPath $root
try {
  if ($Azure) {
    # Only the protected signing job gets a short-lived Azure CLI session via GitHub OIDC.
    if ($env:WINDOWS_SIGNING_ENDPOINT -notmatch '^https://[a-z0-9-]+\.codesigning\.azure\.net/?$' -or
        !$env:WINDOWS_SIGNING_ACCOUNT -or !$env:WINDOWS_SIGNING_PROFILE -or !$env:WINDOWS_PUBLISHER) {
      throw 'Missing or invalid Windows signing endpoint, account, certificate profile or publisher.'
    }
    $publisher = $env:WINDOWS_PUBLISHER
    $tool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\signtool.exe" |
      Where-Object { [version]$_.Directory.Parent.Name -ge [version]'10.0.22621.0' } |
      Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
    if (!$tool) { throw 'Install the x64 Windows 10 SDK 10.0.22621 or later.' }

    $client = Join-Path $work 'client.zip'
    $uri = 'https://api.nuget.org/v3-flatcontainer/microsoft.artifactsigning.client/1.0.151/microsoft.artifactsigning.client.1.0.151.nupkg'
    Invoke-WebRequest -Uri $uri -OutFile $client
    if ((Get-FileHash -LiteralPath $client).Hash -ne '35375a4bc4e1102da729fc3d8d9925f774c3baae6b8b7ff6398d948ca9ab0d8a') {
      throw 'Microsoft Artifact Signing client checksum mismatch.'
    }
    Expand-Archive -LiteralPath $client -DestinationPath $work
    $metadata = Join-Path $work 'metadata.json'
    @{
      Endpoint = $env:WINDOWS_SIGNING_ENDPOINT
      CodeSigningAccountName = $env:WINDOWS_SIGNING_ACCOUNT
      CertificateProfileName = $env:WINDOWS_SIGNING_PROFILE
      ExcludeCredentials = @('ManagedIdentityCredential', 'WorkloadIdentityCredential', 'InteractiveBrowserCredential')
    } | ConvertTo-Json | Set-Content -LiteralPath $metadata -Encoding UTF8
    $windows = @{signCommand = @{
      cmd = $tool.FullName
      args = @('sign', '/fd', 'SHA256', '/tr', 'http://timestamp.acs.microsoft.com', '/td', 'SHA256',
        '/dlib', (Join-Path $work 'bin\x64\Azure.CodeSigning.Dlib.dll'), '/dmdf', $metadata, '%1')
    }}
    $mode = 'bundle' # The build job supplied the executable and its staged resources.
  } else {
    $cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$CertificateThumbprint"
    if (!$cert.HasPrivateKey -or $cert.NotAfter -le (Get-Date)) { throw 'A current code-signing key is required.' }
    $publisher = $cert.GetNameInfo('SimpleName', $false)
    $windows = @{
      certificateThumbprint = $CertificateThumbprint
      digestAlgorithm = 'sha256'
      timestampUrl = 'http://timestamp.digicert.com'
      tsp = $true
    }
    bun run build:local-captions
    if ($LASTEXITCODE) { throw 'Live Captions build failed.' }
    $mode = 'build'
  }

  $bundle = @{windows = $windows}
  if ($env:TAURI_SIGNING_PRIVATE_KEY) { $bundle.createUpdaterArtifacts = $true }
  $config = Join-Path $work 'signing.json'
  [IO.File]::WriteAllText($config, (@{bundle = $bundle} | ConvertTo-Json -Depth 8))
  bun run tauri $mode --config src-tauri/tauri.release.conf.json --config $config --bundles nsis
  if ($LASTEXITCODE) { throw 'Windows packaging or signing failed.' }

  $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
  $release = 'src-tauri/target/release'
  # Tauri restores the *unsigned* Cargo binary after bundling. CI checks the actual installed copy.
  & "$PSScriptRoot/verifyWindowsSignature.ps1" -Publisher $publisher -Path @(
    "$release/bundle/nsis/Miteiru_${version}_x64-setup.exe",
    'src-tauri/resources/live-captions/MiteiruLiveCaptionsBridge.exe',
    'src-tauri/resources/live-captions/MiteiruLiveCaptionsBridge.dll'
  )
} finally {
  Pop-Location
  Remove-Item -LiteralPath $work -Recurse -Force
}
