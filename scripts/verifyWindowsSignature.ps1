# An unsigned release must be explicit. Never treat invalid or unexpected signatures as unsigned.
param(
  [Parameter(Mandatory)][string[]]$Path,
  [Parameter(Mandatory)][AllowEmptyString()][string]$Publisher
)
$ErrorActionPreference = 'Stop'
foreach ($file in $Path) {
  $signature = Get-AuthenticodeSignature -LiteralPath $file
  if (!$Publisher) {
    if ($signature.Status -ne 'NotSigned') { throw "Unexpected signature on $file ($($signature.Status))." }
    Write-Host "$file is unsigned."
    continue
  }
  if ($signature.Status -ne 'Valid' -or $signature.SignatureType -ne 'Authenticode' -or
      !$signature.TimeStamperCertificate -or $signature.SignerCertificate.GetNameInfo('SimpleName', $false) -cne $Publisher) {
    throw "Expected a valid timestamped Authenticode signature by $Publisher on $file ($($signature.Status))."
  }
  Write-Host "$file is signed by $Publisher."
}
