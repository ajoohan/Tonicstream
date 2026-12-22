# Tonicstream 업데이트 도우미
# 이 파일이 들어 있는 폴더(= 확장 폴더)를 최신 버전으로 바꿉니다. 같은 폴더의 Tonicstream-update.cmd를 더블클릭하면 실행됩니다.
# 하는 일: 새 버전 확인 → 내려받기 → 이 폴더의 파일 교체. 그 밖에는 아무것도 바꾸지 않습니다.
$ErrorActionPreference = 'Stop'
$Site = if ($env:TONIC_SITE) { $env:TONIC_SITE } else { 'https://stream.plustonic.com' }
$Ext = $PSScriptRoot
$tmp = $null
$staged = @()
function Done($msg, $color = 'Green') {
  Write-Host ''
  Write-Host $msg -ForegroundColor $color
  if (-not $env:TONIC_NOPAUSE) { Read-Host '창을 닫으려면 Enter' | Out-Null }
}
# 바탕화면 "Tonicstream 업데이트" 바로가기
# - 있는데 가리키는 파일이 없어졌으면(확장 폴더를 옮기거나 지움) 지금 폴더로 고친다.
#   가리키는 파일이 아직 있으면 건드리지 않는다 (다른 곳에 풀어 둔 복사본에서 실행해도 바로가기를 빼앗지 않게).
# - 없으면 -Ask일 때만(실제로 업데이트한 뒤) 만들지 묻는다.
function Fix-Shortcut([switch]$Ask) {
  try {
    $desk = [Environment]::GetFolderPath('Desktop')
    if (-not $desk) { return }
    $lnk = Join-Path $desk 'Tonicstream 업데이트.lnk'
    $target = Join-Path $Ext 'Tonicstream-update.cmd'
    $shell = New-Object -ComObject WScript.Shell
    if (Test-Path -LiteralPath $lnk) {
      $sc = $shell.CreateShortcut($lnk)
      if ($sc.TargetPath -eq $target -or ($sc.TargetPath -and (Test-Path -LiteralPath $sc.TargetPath))) { return }
      $sc.TargetPath = $target; $sc.WorkingDirectory = $Ext; $sc.Save()
      Write-Host '바탕화면 바로가기가 예전 폴더를 가리키고 있어 지금 폴더로 고쳤습니다.'
      return
    }
    if (-not $Ask -or $env:TONIC_NOPAUSE) { return }
    $ans = Read-Host '바탕화면에 "Tonicstream 업데이트" 바로가기를 만들까요? (Y/N)'
    if ($ans -match '^[Yy예]') {
      $sc = $shell.CreateShortcut($lnk)
      $sc.TargetPath = $target
      $sc.WorkingDirectory = $Ext
      $sc.IconLocation = "$env:SystemRoot\System32\shell32.dll,238"
      $sc.Save()
      Write-Host '바로가기를 만들었습니다. 다음부터는 바탕화면에서 더블클릭하세요.'
    }
  } catch {}
}
try {
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
  $Host.UI.RawUI.WindowTitle = 'Tonicstream 업데이트'
  Write-Host '== Tonicstream 업데이트 ==' -ForegroundColor Cyan
  $manifest = Join-Path $Ext 'manifest.json'
  $m = Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($m.name -notmatch 'Tonicstream') { throw "확장 폴더가 아닙니다: $Ext" }
  $local = $m.version
  Write-Host "설치된 버전: $local"
  Write-Host '새 버전을 확인하는 중…'
  $remote = (Invoke-RestMethod -Uri "$Site/version.json?t=$([DateTime]::UtcNow.Ticks)" -UseBasicParsing).version
  if ([version]$remote -le [version]$local -and -not $env:TONIC_FORCE) {
    Fix-Shortcut
    Done "이미 최신 버전($local)입니다."
    return
  }
  Write-Host "새 버전 $remote 을(를) 내려받는 중…"
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('tonicstream-' + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $zip = Join-Path $tmp 'ext.zip'
  $ProgressPreference = 'SilentlyContinue' # 진행 표시를 그리면 내려받기가 아주 느려진다 (PowerShell 5.1)
  Invoke-WebRequest -Uri "$Site/tonicstream-extension.zip?t=$([DateTime]::UtcNow.Ticks)" -OutFile $zip -UseBasicParsing
  $new = Join-Path $tmp 'new'
  Expand-Archive -LiteralPath $zip -DestinationPath $new -Force
  if (-not (Test-Path (Join-Path $new 'manifest.json'))) { throw '내려받은 파일이 올바르지 않습니다.' }

  Write-Host '파일을 바꾸는 중…'
  # 지난번에 이 도우미가 깐 파일 목록 (files.txt). 지울 때는 이 목록에 있던 것만 지운다.
  # 같은 폴더에 있는 다른 파일(사용자가 둔 문서 등)은 절대 건드리지 않는다.
  $oldList = Join-Path $Ext 'files.txt'
  $old = @()
  if (Test-Path -LiteralPath $oldList) { $old = Get-Content -LiteralPath $oldList -Encoding UTF8 | Where-Object { $_ -and $_ -notmatch '\.\.' } }
  $keep = @{}
  # 1) 새 파일을 모두 임시 이름(.tonicnew)으로 먼저 쓴다. 도중에 실패하면(공간 부족 등) 지금 파일은 그대로 남는다.
  # 2) 모두 준비됐으면 이름을 바꿔 끼운다.
  # manifest.json(버전 정보)은 맨 마지막에 바꾼다. 확장이 새 버전을 알아챌 때 다른 파일은 이미 모두 바뀌어 있도록.
  foreach ($f in (Get-ChildItem -LiteralPath $new -Recurse -File -Force)) {
    $rel = $f.FullName.Substring($new.Length).TrimStart('\', '/')
    $keep[$rel.ToLower().Replace('\', '/')] = $true
    if ($rel -eq 'manifest.json') { continue }
    $dest = Join-Path $Ext $rel
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dest) | Out-Null
    $staged += $dest
    Copy-Item -LiteralPath $f.FullName -Destination "$dest.tonicnew" -Force
  }
  Copy-Item -LiteralPath (Join-Path $new 'manifest.json') -Destination "$manifest.tonicnew" -Force
  foreach ($dest in $staged) { Move-Item -LiteralPath "$dest.tonicnew" -Destination $dest -Force }
  # 지난 버전에는 있었는데 새 버전에는 없는 파일만 지운다 (지난 목록이 없으면 지우지 않는다)
  foreach ($rel in $old) {
    $r = $rel.Trim().Replace('\', '/')
    if (-not $r -or $r.StartsWith('/') -or $r -match ':' -or $keep.ContainsKey($r.ToLower())) { continue }
    $target = Join-Path $Ext $r
    if (Test-Path -LiteralPath $target -PathType Leaf) { Remove-Item -LiteralPath $target -Force }
  }
  Move-Item -LiteralPath "$manifest.tonicnew" -Destination $manifest -Force

  Fix-Shortcut -Ask

  Done "$remote 버전으로 바꿨습니다. Edge에서 Tonicstream 아이콘을 눌러 맨 위의 [지금 적용]을 누르세요. (또는 Edge를 껐다 켜기)"
} catch {
  Done "업데이트하지 못했습니다: $($_.Exception.Message)" 'Red'
} finally {
  foreach ($dest in ($staged + $manifest)) { if ($dest -and (Test-Path -LiteralPath "$dest.tonicnew")) { Remove-Item -LiteralPath "$dest.tonicnew" -Force -ErrorAction SilentlyContinue } }
  if ($tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}
