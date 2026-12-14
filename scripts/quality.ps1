param([string]$Mode, [Parameter(ValueFromRemainingArguments)][string[]]$Files)
$ErrorActionPreference = 'Stop'
Import-Module PSScriptAnalyzer -RequiredVersion 1.24.0
foreach ($file in $Files) {
    if ($Mode -ne 'lint') {
        $source = Get-Content -LiteralPath $file -Raw
        $formatted = (Invoke-Formatter -ScriptDefinition $source).Replace("`r`n", "`n")
        if ($source -cne $formatted) {
            if ($Mode -eq 'format:check') { throw "Run npm run format to update $file" }
            Set-Content -LiteralPath $file -Value $formatted -NoNewline -Encoding utf8NoBOM
        }
    }
    if ($Mode -ne 'format' -and $Mode -ne 'format:check') {
        $issues = Invoke-ScriptAnalyzer -Path $file -Severity Error, Warning
        if ($issues) {
            $issues | Format-Table
            throw "PowerShell checks failed for $file"
        }
    }
}
