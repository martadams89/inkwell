# Builds dist\Inkwell.exe with the C# compiler that ships inside Windows. No SDK, no Node.
# The exe is CPU-neutral and carries the WebView2 loader for x86, x64 and ARM64.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# The only dependency: Microsoft's WebView2 SDK package, pinned by version and hash.
$pkg = 'deps\webview2\pkg'
$url = 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2792.45/microsoft.web.webview2.1.0.2792.45.nupkg'
$sha = '02FFD77440C09B5FF60F5F06DEFDC3FB07FB5630077C7CF6115BF6BE793F91E3'
if (-not (Test-Path "$pkg\lib\net462\Microsoft.Web.WebView2.Core.dll")) {
  New-Item -ItemType Directory -Force 'deps\webview2' | Out-Null
  Invoke-WebRequest $url -OutFile 'deps\webview2\pkg.zip'
  if ((Get-FileHash 'deps\webview2\pkg.zip' -Algorithm SHA256).Hash -ne $sha) { throw 'WebView2 package hash mismatch' }
  Expand-Archive 'deps\webview2\pkg.zip' $pkg -Force
}

New-Item -ItemType Directory -Force dist | Out-Null
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$lib = "$pkg\lib\net462"
$cscArgs = @(
  '/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/out:dist\Inkwell.exe',
  '/win32icon:host\inkwell.ico', '/win32manifest:host\app.manifest',
  '/r:System.dll', '/r:System.Core.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll',
  '/r:System.Web.Extensions.dll', '/r:Microsoft.VisualBasic.dll',
  "/r:$lib\Microsoft.Web.WebView2.Core.dll", "/r:$lib\Microsoft.Web.WebView2.WinForms.dll",
  "/resource:$lib\Microsoft.Web.WebView2.Core.dll,lib/Microsoft.Web.WebView2.Core.dll",
  "/resource:$lib\Microsoft.Web.WebView2.WinForms.dll,lib/Microsoft.Web.WebView2.WinForms.dll",
  "/resource:$pkg\runtimes\win-x86\native\WebView2Loader.dll,native/x86/WebView2Loader.dll",
  "/resource:$pkg\runtimes\win-x64\native\WebView2Loader.dll,native/x64/WebView2Loader.dll",
  "/resource:$pkg\runtimes\win-arm64\native\WebView2Loader.dll,native/arm64/WebView2Loader.dll"
)
foreach ($f in Get-ChildItem web -File) { $cscArgs += "/resource:web\$($f.Name),web/$($f.Name)" }
$cscArgs += 'host\Program.cs'
& $csc @cscArgs
if ($LASTEXITCODE -ne 0) { throw "Compile failed ($LASTEXITCODE)" }
Get-Item dist\Inkwell.exe | Select-Object Name, Length, LastWriteTime
