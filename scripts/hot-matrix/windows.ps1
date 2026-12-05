# Prints, as JSON, every visible top-level window, on the desktops named, of the process -Root and of those it
# started: { desktop, pid, title }. With -Watch, waits until one shows there, prints it and ends.
# Nothing here stops a process: a parent chain is no proof of ownership, which only the runner's job is.
param([Parameter(Mandatory)][string] $Names, [Parameter(Mandatory)][int] $Root, [switch] $Watch)
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Desktops {
  delegate bool Visit(IntPtr window, IntPtr state);
  [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr OpenDesktop(string name, int flags, bool inherit, uint access);
  [DllImport("user32")] static extern bool CloseDesktop(IntPtr desktop);
  [DllImport("user32")] static extern bool EnumDesktopWindows(IntPtr desktop, Visit visit, IntPtr state);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  const uint ReadAndEnumerate = 0x0041;
  public static List<object[]> Windows(string name) {
    var desktop = OpenDesktop(name, 0, false, ReadAndEnumerate);
    if (desktop == IntPtr.Zero) throw new InvalidOperationException("cannot open the desktop " + name);
    var found = new List<object[]>();
    EnumDesktopWindows(desktop, (window, state) => {
      if (!IsWindowVisible(window)) return true;
      var title = new StringBuilder(256);
      GetWindowText(window, title, title.Capacity);
      uint pid;
      GetWindowThreadProcessId(window, out pid);
      found.Add(new object[] { pid, title.ToString() });
      return true;
    }, IntPtr.Zero);
    CloseDesktop(desktop);
    return found;
  }
}
'@
function Get-ProcessTable {
  $table = @{}
  foreach ($process in Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, CreationDate) {
    $table[[int] $process.ProcessId] = $process
  }
  return $table
}

# Whether the process descends from the root. Windows keeps a parent's id after it ends and gives it to another
# process, so a step up counts only where the parent was created before its child.
function Test-Descendant([int] $id, [hashtable] $table) {
  for ($process = $table[$id]; $process; $process = $parent) {
    if ($process.ProcessId -eq $Root) { return $true }
    $parent = $table[[int] $process.ParentProcessId]
    if (-not $parent -or $parent.CreationDate -ge $process.CreationDate) { return $false }
  }
  return $false
}

# What was decided for each process that showed a window at the last look
$decided = @{}
function Get-OwnWindow {
  $windows = foreach ($name in $Names.Split(',')) {
    foreach ($window in [Desktops]::Windows($name)) {
      [pscustomobject]@{ desktop = $name; pid = [int] $window[0]; title = $window[1] }
    }
  }
  # Read again for a process not seen before, and before one is reported, whose id may be another's by now
  $isStale = @($windows | Where-Object { -not $decided.ContainsKey($_.pid) -or $decided[$_.pid] }).Count -gt 0
  $next = @{}
  if ($isStale) { $table = Get-ProcessTable }
  foreach ($window in $windows) {
    $next[$window.pid] = if ($isStale) { Test-Descendant $window.pid $table } else { $decided[$window.pid] }
  }
  $script:decided = $next
  $windows | Where-Object { $next[$_.pid] }
}

if (-not $Watch) {
  ConvertTo-Json -Compress -InputObject @(Get-OwnWindow)
  return
}

while ($true) {
  $shown = @(Get-OwnWindow)
  if ($shown.Count -gt 0) {
    ConvertTo-Json -Compress -InputObject $shown
    return
  }
  Start-Sleep -Milliseconds 100
}
