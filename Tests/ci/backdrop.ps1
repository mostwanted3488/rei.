# Full-screen colourful window standing in for the DAW (CI only): if the overlay is really
# transparent, this checkerboard shows around REI in the screenshot.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$f = New-Object System.Windows.Forms.Form
$f.FormBorderStyle = 'None'; $f.WindowState = 'Maximized'; $f.Text = 'fake-daw'; $f.TopMost = $false
$f.Add_Paint({ param($s, $e)
  $g = $e.Graphics; $n = 48
  for ($y = 0; $y -lt $s.Height; $y += $n) { for ($x = 0; $x -lt $s.Width; $x += $n) {
    $c = if ((($x + $y) / $n) % 2 -eq 0) { [System.Drawing.Color]::FromArgb(255, 60, 200, 120) } else { [System.Drawing.Color]::FromArgb(255, 230, 90, 40) }
    $b = New-Object System.Drawing.SolidBrush $c; $g.FillRectangle($b, $x, $y, $n, $n); $b.Dispose() } }
  $font = New-Object System.Drawing.Font 'Arial', 28; $g.DrawString('FAKE DAW', $font, [System.Drawing.Brushes]::White, 40, 40) })
[System.Windows.Forms.Application]::Run($f)
