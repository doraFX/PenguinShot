$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $manifest = Get-Content -Raw -Encoding UTF8 manifest.json | ConvertFrom-Json
    $files = @('manifest.json','background.js','content.js','popup.js','popup.html','popup.css','i18n.js','presets.js','fonts/InterVariable.woff2','fonts/OFL.txt','icons/logo.webp')
    $files += @($manifest.icons.psobject.Properties.Value)
    foreach ($locale in Get-ChildItem -Directory _locales) {
        $path = "_locales/$($locale.Name)/messages.json"
        $messages = Get-Content -Encoding UTF8 -Raw $path | ConvertFrom-Json
        foreach ($key in [regex]::Matches((Get-Content -Raw manifest.json),'__MSG_(\w+)__')) {
            if (!$messages.($key.Groups[1].Value).message) { throw "Missing translation in $path" }
        }
        $files += $path
    }
    foreach ($file in $files) {
        if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing $file" }
        if ($file.EndsWith('.js')) {
            node --check $file
            if ($LASTEXITCODE) { throw "Invalid script: $file" }
        }
    }
    $dist = New-Item -ItemType Directory -Force -Path (Join-Path $root 'dist')
    $out = Join-Path $dist.FullName "PenguinShot-$($manifest.version).zip"
    $tmp = "$out.$([guid]::NewGuid()).tmp"
    $zip = [IO.Compression.ZipFile]::Open($tmp,'Create')
    try {
        foreach ($file in ($files | Sort-Object)) {
            $entry = $zip.CreateEntry($file)
            $entry.LastWriteTime = [DateTimeOffset]::Parse('2000-01-01T00:00:00+00:00')
            $stream = $entry.Open()
            try {
                $bytes = [IO.File]::ReadAllBytes((Join-Path $root $file))
                $stream.Write($bytes, 0, $bytes.Length)
            } finally { $stream.Dispose() }
        }
    } finally { $zip.Dispose() }
    $zip = [IO.Compression.ZipFile]::OpenRead($tmp)
    try {
        if ($zip.Entries.Count -ne $files.Count) { throw 'File count mismatch' }
        foreach ($file in $files) {
            $stream = $zip.GetEntry($file).Open()
            try { $hash = Get-FileHash -InputStream $stream -Algorithm SHA256 }
            finally { $stream.Dispose() }
            if ($hash.Hash -ne (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash) { throw "Mismatch: $file" }
        }
    } finally { $zip.Dispose() }
    Move-Item -LiteralPath $tmp -Destination $out -Force
    Get-FileHash -LiteralPath $out -Algorithm SHA256
} finally { Pop-Location }
