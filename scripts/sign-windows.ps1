$ErrorActionPreference = 'Stop'
if (!$env:WINDOWS_PFX_BASE64 -or !$env:WINDOWS_PFX_PASSWORD) { throw 'Windows release signing credentials missing' }
$pfx = Join-Path $env:RUNNER_TEMP 'signing.pfx'
$config = Join-Path $env:RUNNER_TEMP 'signing.json'
try {
  [IO.File]::WriteAllBytes($pfx, [Convert]::FromBase64String($env:WINDOWS_PFX_BASE64))
  $password = ConvertTo-SecureString $env:WINDOWS_PFX_PASSWORD -AsPlainText -Force
  $cert = Import-PfxCertificate -FilePath $pfx -CertStoreLocation Cert:\CurrentUser\My -Password $password | Where-Object HasPrivateKey
  if (@($cert).Count -ne 1) { throw 'Expected one signing certificate' }
  Remove-Item $pfx
  Remove-Item Env:WINDOWS_PFX_BASE64, Env:WINDOWS_PFX_PASSWORD
  @{ bundle = @{ windows = @{
    certificateThumbprint = $cert.Thumbprint
    digestAlgorithm = 'sha256'
    timestampUrl = 'http://timestamp.digicert.com'
    tsp = $true
  } } } | ConvertTo-Json -Depth 5 | Set-Content $config -Encoding utf8NoBOM
  pnpm tauri build --ci --bundles msi,nsis --config $config
  if ($LASTEXITCODE -ne 0) { throw 'Signed build failed' }
  $release = 'src-tauri/target/release'
  foreach ($file in Get-Item "$release/shellcraft.exe","$release/bundle/msi/*.msi","$release/bundle/nsis/*.exe") {
    $sig = Get-AuthenticodeSignature -FilePath $file.FullName
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Thumbprint -ne $cert.Thumbprint -or !$sig.TimeStamperCertificate) {
      throw "Invalid or untimestamped signature on $file"
    }
  }
} finally {
  Remove-Item $pfx,$config -ErrorAction SilentlyContinue
  foreach ($item in $cert) { Remove-Item -Path $item.PSPath -DeleteKey }
}
