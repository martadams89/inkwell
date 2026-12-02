# Regenerates every raster icon from the same drawing as web\logo.svg:
#   host\inkwell.ico (Windows exe), assets\icon.png (Electron), web\icon-*.png (PWA).
# Only needed when the logo changes; the outputs are committed.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Add-Type -AssemblyName System.Drawing

function New-LogoPng([int]$s, [switch]$Maskable) {
  $bmp = New-Object System.Drawing.Bitmap $s, $s
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.ScaleTransform($s / 256, $s / 256)
  $tile = New-Object System.Drawing.Drawing2D.LinearGradientBrush ([System.Drawing.Point]::new(0, 0)), ([System.Drawing.Point]::new(256, 256)), ([System.Drawing.Color]::FromArgb(253, 251, 245)), ([System.Drawing.Color]::FromArgb(235, 229, 214))
  if ($Maskable) {
    # Full-bleed background with the mark inside the safe zone, so any OS mask shape works.
    $g.FillRectangle($tile, 0, 0, 256, 256)
    $g.TranslateTransform(35.84, 35.84); $g.ScaleTransform(0.72, 0.72)
  } else {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = 116
    $path.AddArc(8, 8, $d, $d, 180, 90); $path.AddArc(248 - $d, 8, $d, $d, 270, 90)
    $path.AddArc(248 - $d, 248 - $d, $d, $d, 0, 90); $path.AddArc(8, 248 - $d, $d, $d, 90, 90); $path.CloseFigure()
    $g.FillPath($tile, $path)
    $edge = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(217, 210, 195)), 3
    $g.DrawPath($edge, $path)
  }
  $ink = New-Object System.Drawing.Drawing2D.LinearGradientBrush ([System.Drawing.Point]::new(40, 200)), ([System.Drawing.Point]::new(216, 60)), ([System.Drawing.Color]::FromArgb(47, 62, 70)), ([System.Drawing.Color]::FromArgb(82, 121, 111))
  $pen = New-Object System.Drawing.Pen $ink, 26
  $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
  $g.DrawBezier($pen, 54, 178, 98, 44, 150, 234, 204, 88)
  $dot = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(208, 140, 96))
  $g.FillEllipse($dot, 177, 173, 26, 26)
  $g.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  return , $ms.ToArray()
}

New-Item -ItemType Directory -Force (Join-Path $root 'assets') | Out-Null
[System.IO.File]::WriteAllBytes((Join-Path $root 'assets\icon.png'), (New-LogoPng 1024))
[System.IO.File]::WriteAllBytes((Join-Path $root 'web\icon-192.png'), (New-LogoPng 192))
[System.IO.File]::WriteAllBytes((Join-Path $root 'web\icon-512.png'), (New-LogoPng 512))
[System.IO.File]::WriteAllBytes((Join-Path $root 'web\icon-maskable-512.png'), (New-LogoPng 512 -Maskable))

$sizes = 256, 64, 48, 32, 16
$pngs = foreach ($s in $sizes) { , (New-LogoPng $s) }
$out = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $out
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $w.Write([byte]($sizes[$i] % 256)); $w.Write([byte]($sizes[$i] % 256)); $w.Write([byte]0); $w.Write([byte]0)
  $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$offset)
  $offset += $pngs[$i].Length
}
foreach ($p in $pngs) { $w.Write([byte[]]$p) }
$w.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $root 'host\inkwell.ico'), $out.ToArray())
Get-ChildItem (Join-Path $root 'assets\icon.png'), (Join-Path $root 'host\inkwell.ico'), (Join-Path $root 'web\icon-*.png') | Select-Object Name, Length
