# Maintainers only. The Windows user key never leaves CNG. GPL-3.0-only
param([ValidateSet('init','sign')][string]$Action, [string]$Digest)
$ErrorActionPreference = 'Stop'
$name = 'XiGuaOhh.CodexPrism.UI.v1'
if ([System.Security.Cryptography.CngKey]::Exists($name)) {
  $key = [System.Security.Cryptography.CngKey]::Open($name)
} elseif ($Action -eq 'init') {
  $options = New-Object System.Security.Cryptography.CngKeyCreationParameters
  $options.KeyUsage = [System.Security.Cryptography.CngKeyUsages]::Signing
  $options.ExportPolicy = [System.Security.Cryptography.CngExportPolicies]::None
  $key = [System.Security.Cryptography.CngKey]::Create([System.Security.Cryptography.CngAlgorithm]::ECDsaP256, $name, $options)
} else {
  throw 'Publisher key unavailable for this Windows user.'
}
try {
  if ($key.ExportPolicy -ne [System.Security.Cryptography.CngExportPolicies]::None) { throw 'Unexpected key policy' }
  if ($Action -eq 'init') {
    [Convert]::ToBase64String($key.Export([System.Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob))
  } else {
    $hash = [Convert]::FromBase64String($Digest)
    if ($hash.Length -ne 32) { throw 'Expected a SHA-256 digest' }
    $signer = [System.Security.Cryptography.ECDsaCng]::new($key)
    try { [Convert]::ToBase64String($signer.SignHash($hash)) } finally { $signer.Dispose() }
  }
} finally { $key.Dispose() }
