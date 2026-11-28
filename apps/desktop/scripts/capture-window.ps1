<#
.SYNOPSIS
  Save a PNG of the running CompForge window. Each milestone report ends with one screenshot
  (CLAUDE.md section 11); this takes it from the real desktop window, not from a browser tab.

.EXAMPLE
  $env:COMPFORGE_START = '#/bracket/UEFA/C223'  # optional: the screen to open on
  npm run app                                   # in one terminal: start the app
  powershell -File apps/desktop/scripts/capture-window.ps1 -OutFile m1-world.png
#>
param(
  [Parameter(Mandatory = $true)][string]$OutFile,
  [string]$ProcessName = 'compforge'
)

Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class CompForgeWindow {
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@

# Without this a scaled display gives a window size in logical pixels and a cropped picture.
[CompForgeWindow]::SetProcessDPIAware() | Out-Null

$proc = Get-Process $ProcessName -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $proc) {
  Write-Output "No window of '$ProcessName' is open. Start the app first (npm run app)."
  exit 2
}

$rect = New-Object CompForgeWindow+RECT
[CompForgeWindow]::GetWindowRect($proc.MainWindowHandle, [ref]$rect) | Out-Null
$width = $rect.Right - $rect.Left
$height = $rect.Bottom - $rect.Top
if ($width -le 0 -or $height -le 0) {
  Write-Output "The window has no size ($width x $height). Is it minimised?"
  exit 3
}

$bitmap = New-Object System.Drawing.Bitmap $width, $height
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$hdc = $graphics.GetHdc()
# 2 = PW_RENDERFULLCONTENT: the webview draws on the GPU, and a plain PrintWindow would come back black.
$ok = [CompForgeWindow]::PrintWindow($proc.MainWindowHandle, $hdc, 2)
$graphics.ReleaseHdc($hdc)
$graphics.Dispose()
$bitmap.Save($OutFile, [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()

if (-not $ok) {
  Write-Output "PrintWindow reported a failure; check $OutFile."
  exit 4
}
Write-Output "Saved '$($proc.MainWindowTitle)' ($width x $height) to $OutFile"
