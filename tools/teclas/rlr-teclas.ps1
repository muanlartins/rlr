# RLR teclas: records the keys and mouse buttons pressed while Rocket League is the window in front, with
# high-precision timestamps, so RLR can line them up with a replay. Nothing is recorded in any other window.
# Run it with rlr-teclas.bat (double click); close the window or press Ctrl+C to stop.
# When a replay is saved while it runs (Demos or DemosEpic), it writes jogo-<time>.rlr next to the keys: the keys so
# far plus that replay, so RLR needs one file. Format: the keys file, then "# replay <name>", then the replay in base64.
param([string]$Out = "", [int]$Seconds = 0, [string]$Process = "RocketLeague", [string[]]$Demos = @())

$ErrorActionPreference = "Stop"
if (-not $Out) { $Out = Join-Path ([Environment]::GetFolderPath("MyDocuments")) "RLR\teclas" }
New-Item -ItemType Directory -Force -Path $Out | Out-Null

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class RlrTeclas {
  delegate IntPtr Proc(int code, IntPtr wParam, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] struct KB { public uint vk, scan, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct MS { public int x, y; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr w, l; public uint time; public int x, y; }
  [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, Proc fn, IntPtr mod, uint thread);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);
  [DllImport("user32.dll")] static extern IntPtr SetTimer(IntPtr h, IntPtr id, uint ms, IntPtr fn);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);

  static Proc kbProc = OnKey, msProc = OnMouse;
  static StreamWriter w;
  static long t0;
  static string target;
  static uint lastPid; static bool lastIs;
  static bool inFront;
  static HashSet<string> held = new HashSet<string>();
  public static int Count;
  static string keysPath, outDir;
  static string[] demoDirs;
  static DateTime since;
  static Dictionary<string, long> sizes = new Dictionary<string, long>();
  static HashSet<string> bundled = new HashSet<string>();
  static int polls;

  // A replay saved since the start, once its size holds still between two looks, goes into a jogo-<time>.rlr.
  static void Replays() {
    foreach (var dir in demoDirs) {
      if (!Directory.Exists(dir)) continue;
      foreach (var file in Directory.GetFiles(dir, "*.replay")) {
        if (bundled.Contains(file)) continue;
        var info = new FileInfo(file);
        if (info.LastWriteTimeUtc < since) continue;
        long before;
        if (info.Length == 0 || !sizes.TryGetValue(file, out before) || before != info.Length) { sizes[file] = info.Length; continue; }
        try { Bundle(file); bundled.Add(file); } catch (IOException) {}
      }
    }
  }

  static void Bundle(string replay) {
    byte[] bytes = File.ReadAllBytes(replay);
    string keys;
    using (var r = new StreamReader(new FileStream(keysPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))) keys = r.ReadToEnd();
    string name = Path.Combine(outDir, "jogo-" + File.GetLastWriteTime(replay).ToString("yyyy-MM-dd_HH-mm-ss") + ".rlr");
    using (var o = new StreamWriter(name, false, new UTF8Encoding(false))) {
      o.Write(keys);
      o.WriteLine("# replay " + Path.GetFileName(replay));
      o.WriteLine(Convert.ToBase64String(bytes, Base64FormattingOptions.InsertLineBreaks));
    }
    Console.WriteLine("Replay salvo -> " + name + " (abra esse no RLR)");
  }

  static double Now() { return (Stopwatch.GetTimestamp() - t0) * 1000.0 / Stopwatch.Frequency; }

  static bool Front() {
    uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    if (pid != lastPid) {
      lastPid = pid; lastIs = false;
      try { lastIs = string.Equals(Process.GetProcessById((int)pid).ProcessName, target, StringComparison.OrdinalIgnoreCase); } catch {}
    }
    bool now = lastIs;
    if (now != inFront) {
      double t = Now();
      if (!now) { foreach (var k in held) Line(t, "up", k); held.Clear(); }
      inFront = now;
      Line(t, now ? "front" : "back", "-");
    }
    return now;
  }

  static void Line(double t, string what, string key) {
    w.WriteLine(t.ToString("0.000", System.Globalization.CultureInfo.InvariantCulture) + "\t" + what + "\t" + key);
    Count++;
  }

  static void Press(string key, bool down) {
    double t = Now();
    if (!Front()) return;
    if (down) { if (!held.Add(key)) return; } else if (!held.Remove(key)) return;
    Line(t, down ? "down" : "up", key);
  }

  static string Name(uint vk) {
    if (vk >= 0x41 && vk <= 0x5A) return "Key" + (char)vk;
    if (vk >= 0x30 && vk <= 0x39) return "Digit" + (char)vk;
    if (vk >= 0x60 && vk <= 0x69) return "Numpad" + (vk - 0x60);
    if (vk >= 0x70 && vk <= 0x7B) return "F" + (vk - 0x6F);
    switch (vk) {
      case 0x20: return "Space"; case 0x09: return "Tab"; case 0x0D: return "Enter"; case 0x1B: return "Escape";
      case 0x08: return "Backspace"; case 0x14: return "CapsLock";
      case 0xA0: return "ShiftLeft"; case 0xA1: return "ShiftRight"; case 0x10: return "ShiftLeft";
      case 0xA2: return "ControlLeft"; case 0xA3: return "ControlRight"; case 0x11: return "ControlLeft";
      case 0xA4: return "AltLeft"; case 0xA5: return "AltRight"; case 0x12: return "AltLeft";
      case 0x25: return "ArrowLeft"; case 0x26: return "ArrowUp"; case 0x27: return "ArrowRight"; case 0x28: return "ArrowDown";
      case 0xC0: return "Backquote"; case 0xBA: return "Semicolon"; case 0xBC: return "Comma"; case 0xBE: return "Period";
      case 0xBF: return "Slash"; case 0xDE: return "Quote"; case 0xDB: return "BracketLeft"; case 0xDD: return "BracketRight";
      case 0xDC: return "Backslash"; case 0xE2: return "IntlBackslash"; case 0xBD: return "Minus"; case 0xBB: return "Equal";
    }
    return "VK" + vk.ToString("X2");
  }

  static IntPtr OnKey(int code, IntPtr wp, IntPtr lp) {
    if (code >= 0) {
      var k = (KB)Marshal.PtrToStructure(lp, typeof(KB));
      int m = wp.ToInt32();
      if (m == 0x100 || m == 0x104) Press(Name(k.vk), true);
      else if (m == 0x101 || m == 0x105) Press(Name(k.vk), false);
    }
    return CallNextHookEx(IntPtr.Zero, code, wp, lp);
  }

  static IntPtr OnMouse(int code, IntPtr wp, IntPtr lp) {
    if (code >= 0) {
      int m = wp.ToInt32();
      var s = (MS)Marshal.PtrToStructure(lp, typeof(MS));
      string x = ((s.data >> 16) & 0xFFFF) == 1 ? "Mouse3" : "Mouse4";
      switch (m) {
        case 0x201: Press("Mouse0", true); break; case 0x202: Press("Mouse0", false); break;
        case 0x204: Press("Mouse2", true); break; case 0x205: Press("Mouse2", false); break;
        case 0x207: Press("Mouse1", true); break; case 0x208: Press("Mouse1", false); break;
        case 0x20B: Press(x, true); break; case 0x20C: Press(x, false); break;
        case 0x20A: { double t = Now(); if (Front()) Line(t, "tap", ((short)(s.data >> 16)) > 0 ? "WheelUp" : "WheelDown"); break; }
      }
    }
    return CallNextHookEx(IntPtr.Zero, code, wp, lp);
  }

  public static void Run(string path, string process, int seconds, string[] demos) {
    target = process;
    keysPath = path; outDir = Path.GetDirectoryName(path); demoDirs = demos; since = DateTime.UtcNow;
    w = new StreamWriter(path, false, new UTF8Encoding(false)); w.AutoFlush = true;
    t0 = Stopwatch.GetTimestamp();
    w.WriteLine("# rlr-teclas 1");
    w.WriteLine("# inicio " + DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"));
    w.WriteLine("# janela " + process);
    w.WriteLine("ms\tevento\ttecla");
    IntPtr mod = GetModuleHandle(null);
    if (SetWindowsHookEx(13, kbProc, mod, 0) == IntPtr.Zero || SetWindowsHookEx(14, msProc, mod, 0) == IntPtr.Zero)
      throw new Exception("nao consegui ouvir o teclado (hook)");
    SetTimer(IntPtr.Zero, IntPtr.Zero, 250, IntPtr.Zero);
    long end = seconds > 0 ? t0 + (long)seconds * Stopwatch.Frequency : long.MaxValue;
    MSG msg;
    while (Stopwatch.GetTimestamp() < end && GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) {
      Front();
      if (++polls % 4 == 0) try { Replays(); } catch (Exception e) { Console.WriteLine("replay: " + e.Message); }
    }
    w.Close();
  }
}
"@

$tagame = Join-Path ([Environment]::GetFolderPath("MyDocuments")) "My Games\Rocket League\TAGame"
if (-not $Demos) { $Demos = @((Join-Path $tagame "DemosEpic"), (Join-Path $tagame "Demos")) }
$file = Join-Path $Out ("teclas-" + (Get-Date -Format "yyyy-MM-dd_HH-mm-ss") + ".tsv")
Write-Host "RLR teclas: gravando so enquanto o $Process estiver na frente."
Write-Host "Arquivo: $file"
Write-Host "Salve o replay no jogo com esta janela aberta: ela junta replay + teclas num jogo-....rlr."
Write-Host "Feche esta janela (ou Ctrl+C) pra parar."
[RlrTeclas]::Run($file, $Process, $Seconds, $Demos)
Write-Host "Parou. Linhas gravadas: $([RlrTeclas]::Count)"
