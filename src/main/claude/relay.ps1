# The helper Claude starts on Windows to reach RT Story Tracker. It runs in Windows PowerShell, not in the app's own program, so
# nothing of the app is running while the app is closed, and nothing holds up an update. It passes each message to the open app,
# which answers it (server.js). While the app is closed it answers what Claude asks as it starts, and says so for the rest.
# Keep this file plain ASCII: Windows PowerShell reads a script without a byte order mark in the computer's own code page.
param([Parameter(Mandatory = $true)][string]$Dir)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$in = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$out.AutoFlush = $true
$out.NewLine = "`n"

# The app's answer, or nothing where the app can't be reached. The message goes on as it came, never read and written again.
function Send-ToApp([string]$line) {
  $pipe = $null
  try {
    $info = [System.IO.File]::ReadAllText((Join-Path $Dir 'connector.json'), $utf8) | ConvertFrom-Json
    $name = $info.endpoint -replace '^\\\\\.\\pipe\\', ''
    $pipe = New-Object System.IO.Pipes.NamedPipeClientStream('.', $name, [System.IO.Pipes.PipeDirection]::InOut)
    $pipe.Connect(2000)
    $send = New-Object System.IO.StreamWriter($pipe, $utf8)
    $send.NewLine = "`n"
    $send.WriteLine('{"token":"' + $info.token + '","mcp":' + $line + '}')
    $send.Flush()
    return (New-Object System.IO.StreamReader($pipe, $utf8)).ReadLine()
  } catch {
    return $null
  } finally {
    if ($pipe) { $pipe.Dispose() }
  }
}

function Get-ClosedAnswer([string]$line) {
  try { $message = $line | ConvertFrom-Json } catch { return '{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}' }
  if ($null -eq $message.id) { return $null }
  $say = [System.IO.File]::ReadAllText((Join-Path $Dir 'claude-helper.json'), $utf8) | ConvertFrom-Json
  $head = '{"jsonrpc":"2.0","id":' + (ConvertTo-Json -InputObject $message.id -Compress) + ','
  switch ($message.method) {
    'initialize' { return $head + '"result":' + $say.initialize + '}' }
    'ping' { return $head + '"result":{}}' }
    'tools/list' { return $head + '"result":' + $say.tools + '}' }
    'tools/call' { return $head + '"result":' + $say.closed + '}' }
    default { return $head + '"error":{"code":-32601,"message":"Method not found"}}' }
  }
}

while ($null -ne ($line = $in.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $reply = Send-ToApp $line
  if ($null -eq $reply) { $reply = Get-ClosedAnswer $line }
  if ($reply -and $reply -ne 'null') { $out.WriteLine($reply) }
}
