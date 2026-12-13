# Ephemeral Windows signing runner with the certificate in the user's store.
$ErrorActionPreference = 'Stop'
$thumbprint = $env:AEGIS_SIGNING_THUMBPRINT
if ($thumbprint -notmatch '^[a-fA-F0-9]{40}$') { throw 'Missing signer thumbprint.' }
$certificate = Get-Item "Cert:\CurrentUser\My\$thumbprint"
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$recovery = "release/Aegis-Recovery-$version-windows-x64.exe"
$helper = 'desktop/bin/win-x64/aegis-helper.exe'
foreach ($file in @($recovery, $helper)) {
  $signed = Set-AuthenticodeSignature -FilePath $file -Certificate $certificate -HashAlgorithm SHA256 -TimestampServer 'http://timestamp.digicert.com'
  if ($signed.Status -ne 'Valid' -or !$signed.TimeStamperCertificate) { throw "Signing failed for $file" }
}
npx.cmd --no-install electron-builder --config electron-builder.yml --publish never --win --x64 '-c.forceCodeSigning=true' "-c.win.signtoolOptions.certificateSha1=$thumbprint"
if ($LASTEXITCODE -ne 0) { throw 'Windows packaging failed.' }
foreach ($file in @($recovery, "release/Aegis-$version-windows-x64-setup.exe", 'release/win-unpacked/Aegis AI Blocker.exe', 'release/win-unpacked/resources/helper/aegis-helper.exe')) {
  $signature = Get-AuthenticodeSignature -FilePath $file
  if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Thumbprint -ne $thumbprint -or !$signature.TimeStamperCertificate) {
    throw "Invalid release signature for $file"
  }
}
