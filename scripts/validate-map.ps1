param(
    [string]$MapPath = (Join-Path $PSScriptRoot "../data/maps/river-city-v1.json"),
    [string]$SvgPath = (Join-Path $PSScriptRoot "../assets/map-numbered.svg")
)

$ErrorActionPreference = "Stop"
$map = Get-Content -LiteralPath $MapPath -Raw -Encoding utf8 | ConvertFrom-Json
[xml]$svg = Get-Content -LiteralPath $SvgPath -Raw -Encoding utf8

$errors = [System.Collections.Generic.List[string]]::new()
$nodesById = @{}
foreach ($node in $map.nodes) {
    $key = [string]$node.id
    if ($nodesById.ContainsKey($key)) {
        $errors.Add("Duplicitní ID stanoviště: $key")
        continue
    }
    $nodesById[$key] = $node
    if ($node.x -lt 0 -or $node.x -gt $map.width -or $node.y -lt 0 -or $node.y -gt $map.height) {
        $errors.Add("Souřadnice stanoviště $key jsou mimo rozměry mapy.")
    }
}

$svgNamespaces = [System.Xml.XmlNamespaceManager]::new($svg.NameTable)
$svgNamespaces.AddNamespace("svg", "http://www.w3.org/2000/svg")
$labels = $svg.SelectNodes("/svg:svg/svg:text", $svgNamespaces)
$labelsById = @{}
foreach ($label in $labels) {
    $key = $label.InnerText.Trim()
    if ($labelsById.ContainsKey($key)) {
        $errors.Add("Duplicitní číslo ve vrstvě SVG: $key")
        continue
    }
    $labelsById[$key] = $label
}

if ($labels.Count -ne $map.nodes.Count) {
    $errors.Add("Počet popisků SVG ($($labels.Count)) neodpovídá počtu stanovišť ($($map.nodes.Count)).")
}
foreach ($node in $map.nodes) {
    $key = [string]$node.id
    if (-not $labelsById.ContainsKey($key)) {
        $errors.Add("Stanoviště $key chybí ve vrstvě SVG.")
        continue
    }
    $label = $labelsById[$key]
    if ([double]$label.GetAttribute("x") -ne [double]$node.x -or [double]$label.GetAttribute("y") -ne [double]$node.y) {
        $errors.Add("Souřadnice stanoviště $key se liší mezi JSON a SVG.")
    }
}

$allowedTypes = @("foot", "tram", "boat")
$seenEdges = @{}
foreach ($edge in $map.edges) {
    $from = [string]$edge.from
    $to = [string]$edge.to
    if (-not $nodesById.ContainsKey($from)) { $errors.Add("Spoj odkazuje na neexistující stanoviště $from.") }
    if (-not $nodesById.ContainsKey($to)) { $errors.Add("Spoj odkazuje na neexistující stanoviště $to.") }
    if ($from -eq $to) { $errors.Add("Spoj $from-$to nesmí vést sám na sebe.") }
    if ($edge.type -notin $allowedTypes) { $errors.Add("Neznámý typ dopravy '$($edge.type)' na spoji $from-$to.") }
    $pair = @([int]$edge.from, [int]$edge.to) | Sort-Object
    $edgeKey = "$($pair[0])-$($pair[1])-$($edge.type)"
    if ($seenEdges.ContainsKey($edgeKey)) { $errors.Add("Duplicitní spoj: $edgeKey") }
    $seenEdges[$edgeKey] = $true
}

if (@($map.edges | Where-Object { ($_.from -eq 8 -and $_.to -eq 1) -or ($_.from -eq 1 -and $_.to -eq 8) }).Count -gt 0) {
    $errors.Add("Spojení 8–1 podle ověření hráče neexistuje.")
}

if ($errors.Count -gt 0) {
    $errors | ForEach-Object { Write-Error $_ }
    exit 1
}

Write-Output "Mapa je strukturálně v pořádku: $($map.nodes.Count) stanovišť, $($map.edges.Count) spojů; SVG souhlasí s JSON."
