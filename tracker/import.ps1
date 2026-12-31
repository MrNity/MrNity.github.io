# Nyanpasu history export. Windows PowerShell 5.1 / PowerShell 7.
# Only the history link or export string you paste is used. No cache, game files or clipboard access.
[CmdletBinding()]
param(
    [ValidateSet('genshin','hsr','zzz','wuwa','sp')][string]$Game,
    [string]$Directory = [Environment]::GetFolderPath('DesktopDirectory')
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Get-HistoryPage([string]$Address, $Payload) {
    $options = @{ Uri = $Address; TimeoutSec = 25; MaximumRedirection = 0; ErrorAction = 'Stop'; UseBasicParsing = $true }
    if ($Payload) {
        $options.Method = 'Post'
        $options.ContentType = 'application/json'
        $options.Body = ConvertTo-Json $Payload -Compress
    }
    for ($attempt=0; $attempt -lt 3; $attempt++) {
        Start-Sleep -Milliseconds (500 * [math]::Pow(3,$attempt))
        try {
            $page = Invoke-RestMethod @options
            if ($page.retcode -eq -110 -or $page.retcode -eq -1008) { continue }
            return $page
        } catch { if ($attempt -eq 2) { throw 'Connection failed.' } }
    }
    throw 'Too many requests.'
}

function Export-History {
    if (!$Game) { $Game = Read-Host 'Game (genshin, hsr, zzz, wuwa, sp)' }
    if ($Game -eq 'sp') { Export-PalaceHistory; return }
    $pools = @{genshin=301,302,500,200,100; hsr=11,12,21,22,1,2; zzz=2001,3001,5001,12001,13001,1001; wuwa=1..13}
    if (!$pools.ContainsKey($Game)) { throw 'Unsupported game.' }
    $Game = $Game.ToLowerInvariant()
    $wuwa = $Game -eq 'wuwa'
    Write-Host 'Paste your own temporary wish history URL. Input is hidden.'
    $secret = Read-Host 'History URL' -AsSecureString
    try { $uri = [uri]([System.Net.NetworkCredential]::new('', $secret).Password.Trim()) }
    finally { $secret.Dispose() }
    if ($uri.Scheme -ne 'https' -or !$uri.IsDefaultPort -or $uri.UserInfo) { throw 'Invalid link.' }
    $query = $uri.Query.TrimStart('?')
    if ($wuwa) {
        if ($uri.Host -notin 'aki-gm-resources-oversea.aki-game.net','aki-gm-resources-oversea.aki-game.com' -or
            $uri.AbsolutePath -ne '/aki/gacha/index.html' -or !$uri.Fragment.StartsWith('#/record?')) { throw 'Invalid link.' }
        $query = $uri.Fragment.Substring(9)
    }
    $fields = @{}
    foreach ($pair in $query.Split('&')) {
        $parts = $pair -split '=',2
        if ($parts.Length -eq 2) { $fields[$parts[0]] = [Net.WebUtility]::UrlDecode($parts[1]) }
    }
    $owner = ''
    if ($wuwa) {
        if (!$fields.record_id -or !$fields.svr_id -or !$fields.resources_id -or $fields.player_id -notmatch '^[0-9]{5,24}$') { throw 'Invalid link.' }
        $owner = $fields.player_id
    } else {
        $cn = $uri.Host.EndsWith('.mihoyo.com')
        $biz = @{genshin='hk4e';hsr='hkrpg';zzz='nap'}[$Game]
        $path = @{genshin='gacha_info';hsr='common/hkrpg_gacha_record';zzz='common/gacha_record'}[$Game]
        if (!$fields.authkey -or (!$cn -and !$uri.Host.EndsWith('.hoyoverse.com'))) { throw 'Invalid link.' }
        $service = $biz
        if ($cn) { $domain = '.mihoyo.com'; $region = 'cn' }
        else {
            $domain = '-sg.hoyoverse.com'; $region = 'global'
            if ($Game -eq 'zzz') { $service = 'common' }
        }
        $target = "public-operation-$service$domain"
        $options = @{authkey_ver=1;sign_type=2;game_biz=($biz+'_'+$region);lang='ru';size=20}
        if (($fields.game_biz -and $fields.game_biz -ne $options.game_biz) -or
            ($uri.Host.StartsWith('public-operation-') -and $uri.Host -ne $target)) { throw 'Wrong game.' }
        foreach ($field in 'authkey','authkey_ver','sign_type','auth_appid','region','gacha_id','init_type','game_uid') {
            if ($fields[$field]) { $options[$field] = $fields[$field] }
        }
        if ($Game -eq 'genshin') { $options.auth_appid = 'webview_gacha'; $options.init_type = 301 }
    }
    $aliases = @{genshin_301=400;zzz_1001=1;zzz_2001=2;zzz_3001=3;zzz_5001=5;zzz_12001=102;zzz_13001=103}
    $failed = [Collections.Generic.List[string]]::new()
    $banners = [Collections.Generic.List[object]]::new()
    foreach ($pool in $pools[$Game]) {
        Write-Host "Nyanpasu / $Game / $pool"
        $banner = $Game + "_" + $pool
        $rows = [Collections.Generic.List[object]]::new()
        $seen = @{}
        $end = '0'
        for ($page=1; $page -le 1000; $page++) {
            if ($wuwa) {
                $reply = Get-HistoryPage 'https://gmserver-api.aki-game2.net/gacha/record/query' @{
                    playerId=$owner; recordId=$fields.record_id; serverId=$fields.svr_id
                    cardPoolId=$fields.resources_id; cardPoolType=$pool; languageCode='en'
                }
                if ($reply.code -ne 0 -or $reply.data -isnot [array]) { $failed.Add($banner); break }
                $list = $reply.data
            } else {
                $method = if ($pool -in 21,22) { 'getLdGachaLog' } else { 'getGachaLog' }
                $options.page = $page; $options.end_id = $end; $options.gacha_type = $pool
                $params = ($options.GetEnumerator() | ForEach-Object { $_.Key + '=' + [uri]::EscapeDataString([string]$_.Value) }) -join '&'
                $reply = Get-HistoryPage ("https://$target/$path/api/" + $method + '?' + $params) $null
                if ($reply.retcode -ne 0 -or $reply.data.list -isnot [array]) { $failed.Add($banner); break }
                $list = $reply.data.list
            }
            if (!$list.Length) { break }
            foreach ($row in $list) {
                $time = [string]$row.time
                $name = [string]$row.name
                if ($wuwa) {
                    $id = [string]$row.resourceId
                    $seq = "$time/$id"
                    $seen[$seq] = 1 + [int]$seen[$seq]
                    $key = $seq + '/' + $seen[$seq]
                    $type = [string]$row.resourceType
                    if (!$type) { $type = 'game' }
                    $rank = [string]$row.qualityLevel
                    $channel = $null
                } else {
                    if (!$owner) { $owner = [string]$row.uid }
                    if ($owner -notmatch '^[0-9]{5,24}$' -or $owner -ne [string]$row.uid) { throw 'Invalid UID.' }
                    if ($row.gacha_type -and [string]$row.gacha_type -ne [string]$pool -and [string]$row.gacha_type -ne [string]$aliases[$banner]) { throw 'Invalid channel.' }
                    $key = [string]$row.id
                    if ($key -notmatch '^[1-9][0-9]*$' -or $seen[$key]) { throw 'Invalid cursor.' }
                    $seen[$key] = 1; $end = $key
                    $id = [string]$row.item_id
                    if (!$id) { $id = $name }
                    $type = [string]$row.item_type
                    $rank = [string]$row.rank_type
                    $channel = [string]$row.gacha_id
                    if (!$channel) { $channel = [string]$row.gacha_type }
                }
                if (!$id -or !$name -or !$rank -or $time -notmatch '^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$') { throw 'Invalid row.' }
                $rows.Add(@{key=$key;time=$time;id=$id;name=$name;rank=$rank;type=$type;bonus=$false;pool=$channel})
            }
            if ($wuwa) { break }
            if ($page -eq 1000) { throw 'Too many pages.' }
        }
        if ($failed.Contains($banner)) {
            Write-Warning "Could not read $banner. Skipping this banner."
            if (!$banners.Count -and $failed.Count -ge 2) { throw 'History unavailable.' }
        } elseif ($rows.Count) { $banners.Add(@{banner=$banner;entries=$rows.ToArray()}) }
    }
    if (!$banners.Count) { Write-Host 'No pulls found.'; return }
    Write-HistoryFile @{format='nyanpasu-hub';version=1;game=$Game;uid=$owner;banners=$banners.ToArray();failed=$failed.ToArray()}
}
function Export-PalaceHistory {
    # Accept only a pasted, scoped banner-history export. Never read game files or login sessions.
    $secret = Read-Host 'History string' -AsSecureString
    try { $parts = [System.Net.NetworkCredential]::new('', $secret).Password.Trim().Split('|') }
    finally { $secret.Dispose() }
    $owner = $parts[0]
    $regions = @{'976'='asia';'977'='hmt';'978'='eu';'979'='na'}
    $region = $regions[$parts[1]]
    if (!$region -or $owner -notmatch '^[0-9]{5,24}$' -or $parts.Count -lt 3 -or $parts.Count -gt 7) { throw 'Invalid export.' }
    $keys = [ordered]@{}
    foreach ($part in $parts[2..($parts.Count-1)]) {
        if ($part -notmatch '^(2001|1001|3001|1002|4001):([A-Za-z0-9_-]{1,4096}={0,2})$' -or $keys.Contains($Matches[1])) { throw 'Invalid banner.' }
        $keys.Add($Matches[1],$Matches[2])
    }
    $endpoint = "https://pd-release-$region-gacha.silverpalacegame.com/server/index.php/gacha/get_list"
    $banners = [Collections.Generic.List[object]]::new()
    $started = $false
    foreach ($pool in $keys.Keys) {
        $entries = [Collections.Generic.List[object]]::new()
        $ordinals = [Collections.Generic.Dictionary[string,int]]::new()
        $seen = @{}
        $cursor = ''
        $last = ''
        $previous = ''
        for ($page=1;$page -le 10000;$page++) {
            if ($started) { Start-Sleep -Milliseconds 2100 }
            $started = $true
            Write-Host "Nyanpasu / Silver Palace / $pool / page $page"
            $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            $url = $endpoint + '?page=' + $page + '&cursor=' + [uri]::EscapeDataString($cursor) + '&t=' + $now
            $body = Invoke-RestMethod -Uri $url -Method Get -Headers @{Authorization=('Bearer '+$keys[$pool])} -MaximumRedirection 0 -TimeoutSec 25 -UseBasicParsing -ErrorAction Stop
            if ($body.code -ne 0) { throw 'History unavailable.' }
            $data = $body.data
            if ($page -eq 1) {
                if ([string]$data.total_page -notmatch '^[0-9]+$') { throw 'Unknown page count.' }
                $pages = [int]$data.total_page
                if ($pages -gt 10000) { throw 'Too many pages.' }
            }
            $list = $data.log_data
            if ($null -eq $list) { $list = $data.list }
            $next = [string]$data.next_cursor
            if ($next -eq '0') { $next='' }
            if ($page -eq 1 -and $pages -le 1 -and !$next -and !$list.Count -and ($pages -eq 0 -or $list -is [array])) { break }
            if (!$pages -or $list -isnot [array] -or !$list.Count -or ($null -ne $data.current_page -and $page -ne $data.current_page)) { throw 'Invalid page.' }
            $signature = ConvertTo-Json -InputObject $list -Depth 4 -Compress
            if ($null -eq $data.current_page -and $previous -ceq $signature) { throw 'Repeated page.' }
            $previous = $signature
            foreach ($row in $list) {
                $time = [string]$row.date
                $id = [string]$row.item_name
                if (!$id -or [string]$row.level -notmatch '^\d+$' -or $time -notmatch '^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$' -or ($last -and $last -lt $time)) { throw 'Invalid reward.' }
                $last = $time
                $pair = "$time/$id"
                $ordinal = [int]$ordinals[$pair]
                $ordinals[$pair] = $ordinal + 1
                $entries.Add(@{key="$pair/$ordinal";id=$id;name=$id;time=$time;type=[string]$row.item_type_name;rank=[string]$row.level;bonus=$false})
            }
            if ($page -ge $pages -and !$next) { break }
            $cursor = $next
            if (!$cursor) { $cursor=[string]$data.cursor }
            if ($cursor -eq '0') { $cursor='' }
            if (($cursor -and $seen[$cursor]) -or (!$cursor -and $null -ne $data.log_data) -or $page -eq 10000) { throw 'Invalid cursor.' }
            if ($cursor) { $seen[$cursor]=$true }
        }
        if ($entries.Count) { $banners.Add(@{banner=$pool;entries=$entries.ToArray()}) }
    }
    if (!$banners.Count) { Write-Host 'No pulls found.'; return }
    Write-HistoryFile @{format='nyanpasu-hub';version=1;game='sp';uid=$owner;banners=$banners.ToArray()}
}
function Write-HistoryFile($Document) {
    $json = ConvertTo-Json -Depth 8 -Compress -InputObject $Document
    $output = Join-Path $Directory ("Nyanpasu-$Game-" + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.json')
    $writer = [IO.File]::Open($output,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
    try { $bytes = [Text.Encoding]::UTF8.GetBytes($json); $writer.Write($bytes,0,$bytes.Length) }
    finally { $writer.Dispose() }
    Write-Host "Saved to $output" -ForegroundColor Green
}
try { Export-History }
catch { Write-Warning 'Export failed. Check the game, paste a fresh history URL and check your connection or output folder.' }
