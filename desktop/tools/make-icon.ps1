# Generates desktop/OpenChat.ico (PNG-compressed 256x256) with a violet-blue
# rounded tile and a white chat bubble. Uses only System.Drawing.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$size = 256
$bmp = New-Object System.Drawing.Bitmap($size, $size)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)

function New-RoundPath([System.Drawing.RectangleF]$r, [float]$radius) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $radius * 2
    $p.AddArc($r.X, $r.Y, $d, $d, 180, 90)
    $p.AddArc($r.Right - $d, $r.Y, $d, $d, 270, 90)
    $p.AddArc($r.Right - $d, $r.Bottom - $d, $d, $d, 0, 90)
    $p.AddArc($r.X, $r.Bottom - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}

$rect = New-Object System.Drawing.RectangleF(8, 8, 240, 240)
$path = New-RoundPath $rect 56
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.Rectangle(0, 0, 256, 256)),
    [System.Drawing.ColorTranslator]::FromHtml('#7c5cff'),
    [System.Drawing.ColorTranslator]::FromHtml('#4f8cff'),
    55.0)
$g.FillPath($brush, $path)

# soft highlight
$glow = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(40, 255, 255, 255))
$g.FillEllipse($glow, -70, -100, 300, 260)
$g.FillEllipse($glow, 150, 150, 190, 190)

# chat bubble
$bubble = New-RoundPath (New-Object System.Drawing.RectangleF(56, 66, 144, 104)) 34
$white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
$g.FillPath($white, $bubble)
$tail = New-Object System.Drawing.Drawing2D.GraphicsPath
$tail.AddPolygon(@(
    (New-Object System.Drawing.Point(104, 166)),
    (New-Object System.Drawing.Point(92, 200)),
    (New-Object System.Drawing.Point(136, 168))
))
$g.FillPath($white, $tail)

# three dots
$dot = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#6b5cff'))
$g.FillEllipse($dot, 82, 106, 20, 20)
$g.FillEllipse($dot, 118, 106, 20, 20)
$g.FillEllipse($dot, 154, 106, 20, 20)

$g.Dispose()
$brush.Dispose()
$white.Dispose()
$glow.Dispose()
$dot.Dispose()
$path.Dispose()
$bubble.Dispose()
$tail.Dispose()

$pngPath = Join-Path $PSScriptRoot '..\OpenChat-icon-256.png'
$bmp.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
$bytes = [System.IO.File]::ReadAllBytes($pngPath)

# ICO with a single PNG-compressed 256x256 entry (width/height byte 0 = 256).
$ms = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter($ms)
$w.Write([UInt16]0)          # reserved
$w.Write([UInt16]1)          # type: icon
$w.Write([UInt16]1)          # count
$w.Write([Byte]0)            # width 256
$w.Write([Byte]0)            # height 256
$w.Write([Byte]0)            # palette
$w.Write([Byte]0)            # reserved
$w.Write([UInt16]1)          # planes
$w.Write([UInt16]32)         # bpp
$w.Write([UInt32]$bytes.Length)
$w.Write([UInt32]22)         # offset
$w.Write($bytes)
$w.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $PSScriptRoot '..\OpenChat.ico'), $ms.ToArray())
$w.Dispose()
$ms.Dispose()
$bmp.Dispose()
Write-Host "Wrote desktop/OpenChat.ico"
