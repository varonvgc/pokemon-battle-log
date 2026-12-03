# Build Clean Roster from pokemon.json (Confirmed Only) with Strict Mega Exclusion
[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12

$rootDir = Split-Path $PSScriptRoot -Parent
$dataDir = Join-Path $rootDir "data"
$assetsDir = Join-Path $rootDir "assets"
$iconsDir = Join-Path $assetsDir "pokemon_icons"

Write-Host "Building Clean Roster from data/pokemon.json & verified Showdown icons..." -ForegroundColor Cyan

$pkmJsonPath = Join-Path $dataDir "pokemon.json"
$pkmData = Get-Content $pkmJsonPath -Encoding UTF8 -Raw | ConvertFrom-Json

$uNormal = [System.Text.RegularExpressions.Regex]::Unescape("\u30ce\u30fc\u30de\u30eb")
$uFire = [System.Text.RegularExpressions.Regex]::Unescape("\u307b\u306e\u304a")
$uWater = [System.Text.RegularExpressions.Regex]::Unescape("\u307f\u305a")
$uElectric = [System.Text.RegularExpressions.Regex]::Unescape("\u3067\u3093\u304d")
$uGrass = [System.Text.RegularExpressions.Regex]::Unescape("\u304f\u3055")
$uIce = [System.Text.RegularExpressions.Regex]::Unescape("\u3053\u304a\u308a")
$uFighting = [System.Text.RegularExpressions.Regex]::Unescape("\u304b\u304f\u3068\u3046")
$uPoison = [System.Text.RegularExpressions.Regex]::Unescape("\u3069\u304f")
$uGround = [System.Text.RegularExpressions.Regex]::Unescape("\u3058\u3081\u3093")
$uFlying = [System.Text.RegularExpressions.Regex]::Unescape("\u3072\u3053\u3046")
$uPsychic = [System.Text.RegularExpressions.Regex]::Unescape("\u30a8\u30b9\u30d1\u30fc")
$uBug = [System.Text.RegularExpressions.Regex]::Unescape("\u3080\u3057")
$uRock = [System.Text.RegularExpressions.Regex]::Unescape("\u3044\u308f")
$uGhost = [System.Text.RegularExpressions.Regex]::Unescape("\u30b4\u30fc\u30b9\u30c8")
$uDragon = [System.Text.RegularExpressions.Regex]::Unescape("\u30c9\u30e9\u30b4\u30f3")
$uDark = [System.Text.RegularExpressions.Regex]::Unescape("\u3042\u304f")
$uSteel = [System.Text.RegularExpressions.Regex]::Unescape("\u306f\u304c\u306d")
$uFairy = [System.Text.RegularExpressions.Regex]::Unescape("\u30d5\u30a7\u30a2\u30ea\u30fc")

$typeMap = @{
    $uNormal = "normal"
    $uFire = "fire"
    $uWater = "water"
    $uElectric = "electric"
    $uGrass = "grass"
    $uIce = "ice"
    $uFighting = "fighting"
    $uPoison = "poison"
    $uGround = "ground"
    $uFlying = "flying"
    $uPsychic = "psychic"
    $uBug = "bug"
    $uRock = "rock"
    $uGhost = "ghost"
    $uDragon = "dragon"
    $uDark = "dark"
    $uSteel = "steel"
    $uFairy = "fairy"
}

$cleanRoster = @()
$seenNames = [System.Collections.Generic.HashSet[string]]::new()

$megaStonesPath = Join-Path $dataDir "mega_stones.json"
$megaDisplayNames = [System.Collections.Generic.HashSet[string]]::new()
if (Test-Path $megaStonesPath) {
    $megaStonesData = Get-Content $megaStonesPath -Encoding UTF8 -Raw | ConvertFrom-Json
    foreach ($prop in $megaStonesData.PSObject.Properties) {
        $megaDisplayNames.Add($prop.Value) | Out-Null
    }
}

$pokeMapPath = Join-Path $assetsDir "pokemon_map.json"
$transPath = Join-Path $dataDir "translation_map.json"

$nameToFileName = @{}
if (Test-Path $pokeMapPath) {
    $pokeMapData = Get-Content $pokeMapPath -Encoding UTF8 -Raw | ConvertFrom-Json
    foreach ($m in $pokeMapData) {
        if ($m.nameJa -and $m.fileName) {
            $nameToFileName[$m.nameJa] = $m.fileName
        }
    }
}

$jaToEnId = @{}
if (Test-Path $transPath) {
    $transData = Get-Content $transPath -Encoding UTF8 -Raw | ConvertFrom-Json
    if ($transData.pokemon_en_to_ja) {
        foreach ($prop in $transData.pokemon_en_to_ja.PSObject.Properties) {
            $enId = $prop.Name
            $jaName = $prop.Value
            $jaToEnId[$jaName] = $enId
        }
    }
}

$uMrRime = [System.Text.RegularExpressions.Regex]::Unescape("\u30d0\u30ea\u30b3\u30aa\u30eb")
$uMaushold = [System.Text.RegularExpressions.Regex]::Unescape("\u30a4\u30c3\u30ab\u30cd\u30ba\u30df")
$uPalafin = [System.Text.RegularExpressions.Regex]::Unescape("\u30a4\u30eb\u30ab\u30de\u30f3")
$uLycanMidday = [System.Text.RegularExpressions.Regex]::Unescape("\u307e\u3072\u308b")
$uLycanMid = [System.Text.RegularExpressions.Regex]::Unescape("\u307e\u3088\u306a\u304b")
$uLycanDusk = [System.Text.RegularExpressions.Regex]::Unescape("\u305f\u305d\u304c\u308c")
$uMeowMale = [System.Text.RegularExpressions.Regex]::Unescape("\u30aa\u30b9")
$uMeowFemale = [System.Text.RegularExpressions.Regex]::Unescape("\u30e1\u30b9")
$uBascMale = [System.Text.RegularExpressions.Regex]::Unescape("\u30aa\u30b9")
$uBascFemale = [System.Text.RegularExpressions.Regex]::Unescape("\u30e1\u30b9")
$uStunGalar = [System.Text.RegularExpressions.Regex]::Unescape("\u30ac\u30e9\u30eb")

foreach ($p in $pkmData) {
    if (-not $p.confirmed) { continue }
    $disp = if ($p.display) { $p.display } else { $p.name }

    # Exclude Mega Evolution forms accurately for recognition engine
    $isMega = $megaDisplayNames.Contains($disp) -or 
              ($p.form -and ($p.form -like "*メガ*" -or $p.form -like "*Mega*")) -or 
              ($p.display -and ($p.display -like "*(メガ*" -or $p.display -like "*-Mega*"))
    if ($isMega -or $p.form -eq "Bond") { continue }

    if ($seenNames.Contains($disp)) { continue }
    $seenNames.Add($disp) | Out-Null

    $t1 = if ($p.type1 -and $typeMap.ContainsKey($p.type1)) { $typeMap[$p.type1] } else { "none" }
    $t2 = if ($p.type2 -and $typeMap.ContainsKey($p.type2)) { $typeMap[$p.type2] } else { "none" }

    # Determine icon file
    # N:1 Mapping: Find all candidates in pokemon_map.json by pokeDexId (no)
    $matchedFiles = @()
    $candidates = $null
    if (Test-Path $pokeMapPath) {
        if (-not $global:pokeMapDataList) {
            $global:pokeMapDataList = Get-Content $pokeMapPath -Encoding UTF8 -Raw | ConvertFrom-Json
        }
        $candidates = $global:pokeMapDataList | Where-Object { [string]$_.pokeDexId -eq [string]$p.no }
    }

    if ($candidates) {
        if ($disp -match "オス" -or $disp -match "\bMale\b" -or $disp -match "M-Mega") {
            $filtered = $candidates | Where-Object { $_.nameJa -match "オス" -or $_.nameEn -match "\bMale\b" }
            if ($filtered) { $candidates = $filtered }
        } elseif ($disp -match "メス" -or $disp -match "Female" -or $disp -match "F-Mega") {
            $filtered = $candidates | Where-Object { $_.nameJa -match "メス" -or $_.nameEn -match "Female" }
            if ($filtered) { $candidates = $filtered }
        }
        
        foreach ($c in $candidates) {
            if ($c.fileName -and (Test-Path (Join-Path $iconsDir $c.fileName)) -and -not $matchedFiles.Contains($c.fileName)) {
                $matchedFiles += $c.fileName
            }
        }
    }

    if ($matchedFiles.Count -eq 0) {
        if ($jaToEnId.ContainsKey($disp)) {
            $enFile = "$($jaToEnId[$disp]).png"
            if (Test-Path (Join-Path $iconsDir $enFile)) { $matchedFiles += $enFile }
        } elseif ($jaToEnId.ContainsKey($p.name)) {
            $enFile = "$($jaToEnId[$p.name]).png"
            if (Test-Path (Join-Path $iconsDir $enFile)) { $matchedFiles += $enFile }
        }
    }

    if ($matchedFiles.Count -eq 0 -and $p.no) {
        $numStr = [string]$p.no
        $dexFile = "dex_$numStr.png"
        if (Test-Path (Join-Path $iconsDir $dexFile)) { $matchedFiles += $dexFile }
    }

    if ($matchedFiles.Count -eq 0) {
        $matchedFiles += ""
    }

    foreach ($file in $matchedFiles) {
        $baseId = "$($p.no)_$disp"
        $uid = if ($file) { "${baseId}_${file}" } else { $baseId }
        
        $cleanRoster += [PSCustomObject]@{
            id = $uid
            originalId = $baseId
            no = [string]$p.no
            name = $p.name
            display = $disp
            t1 = $t1
            t2 = $t2
            file = $file
        }
    }
}

$outPath = Join-Path $assetsDir "clean_roster.json"
$cleanRoster | ConvertTo-Json -Depth 5 | Out-File $outPath -Encoding UTF8
Write-Host "Generated assets/clean_roster.json with $($cleanRoster.Count) confirmed entries!" -ForegroundColor Green
