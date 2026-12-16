// The two programs behind a viewer: the one its terminal runs to follow the
// log as it grows, and the one the mod holds open to add to it. On macOS and
// Linux they are tail and cat; on Windows, short scripts for Windows
// PowerShell, which every Windows has.

/** A PowerShell single-quoted string: its quote marks, and the typographic ones it also takes, doubled. */
const quoted = (text: string) => `'${text.replace(/['‘’‚‛]/g, '$&$&')}'`

/** The form `-EncodedCommand` takes: the script as UTF-16LE, in base64, so no quoting reaches the command line. */
export function encodeCommand(script: string): string {
  let bytes = ''
  for (let i = 0; i < script.length; i++) {
    const unit = script.charCodeAt(i)
    bytes += String.fromCharCode(unit & 0xff, unit >> 8)
  }
  return btoa(bytes)
}

const powershell = (script: string) => ['powershell.exe', '-NoProfile', '-NonInteractive', '-EncodedCommand', encodeCommand(script)]

/** Prints the log from its first line, then whatever is added to it, as `tail -n +1 -f` does. */
export function followScript(log: string): string {
  return [
    // The console reads what is written in its code page: make it UTF-8, for the tree lines and the model's text.
    'try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}',
    // Shared for writing and deleting, so the writer can append and the viewer's end can delete the log.
    `$f = [System.IO.File]::Open(${quoted(log)}, 'OpenOrCreate', 'Read', 'ReadWrite, Delete')`,
    // One decoder for the whole file, so a character split between two reads comes out whole.
    '$r = New-Object System.IO.StreamReader($f, (New-Object System.Text.UTF8Encoding $false), $false)',
    '$b = New-Object char[] 65536',
    'while ($true) { $n = $r.Read($b, 0, $b.Length); if ($n -gt 0) { [Console]::Out.Write($b, 0, $n); [Console]::Out.Flush() } else { Start-Sleep -Milliseconds 100 } }',
  ].join('\n')
}

/** Adds what comes in on standard input to the log, each piece as it comes, as `cat >>` does. */
export function appendScript(log: string): string {
  return [
    '$i = [Console]::OpenStandardInput()',
    `$o = [System.IO.File]::Open(${quoted(log)}, 'Append', 'Write', 'ReadWrite, Delete')`,
    '$b = New-Object byte[] 65536',
    'while (($n = $i.Read($b, 0, $b.Length)) -gt 0) { $o.Write($b, 0, $n); $o.Flush() }',
    '$o.Close()',
  ].join('\n')
}

/** What a viewer's terminal runs: follows `log` from its first line until the terminal ends. */
export const followArgv = (log: string, windows: boolean): string[] =>
  windows ? powershell(followScript(log)) : ['tail', '-n', '+1', '-f', log]

/** The writer the mod holds open for a viewer: adds what it is sent to `log`. */
export const appendArgv = (log: string, windows: boolean): string[] =>
  windows ? powershell(appendScript(log)) : ['sh', '-c', 'exec cat >> "$1"', 'sh', log]
