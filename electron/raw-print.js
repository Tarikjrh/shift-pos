import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';

// ----------------------------------------------------------------------

/**
 * Sends raw bytes (ESC/POS) to a printer, bypassing its driver:
 *  - network printers: TCP straight to host:port (9100 on most thermal printers);
 *  - macOS / Linux: CUPS `lp -o raw`;
 *  - Windows: the spooler's RAW datatype through winspool.drv (PowerShell, no native module).
 */

function run(command, args, { timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout, windowsHide: true }, (error, stdout, stderr) => {
      if (error) reject(new Error((stderr || error.message).toString().trim()));
      else resolve(stdout.toString());
    });
  });
}

export function sendToNetworkPrinter(host, port, bytes, { timeout = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    socket.setTimeout(timeout);
    socket.on('connect', () => socket.end(Buffer.from(bytes)));
    socket.on('timeout', () => socket.destroy(new Error(`The printer at ${host} did not answer.`)));
    socket.on('error', (error) =>
      reject(new Error(`Could not reach the printer at ${host}:${port} (${error.message}).`))
    );
    socket.on('close', (hadError) => {
      if (!hadError) resolve();
    });
  });
}

const WINDOWS_RAW_PRINT = String.raw`
param([string]$Printer, [string]$Path)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class ShiftPosRawPrint {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool OpenPrinter(string name, out IntPtr handle, IntPtr defaults);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr handle);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern int StartDocPrinter(IntPtr handle, int level, DOCINFO info);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool WritePrinter(IntPtr handle, byte[] bytes, int count, out int written);
  public static void Send(string printer, byte[] bytes) {
    IntPtr handle;
    if (!OpenPrinter(printer, out handle, IntPtr.Zero)) throw new Win32Exception();
    try {
      if (StartDocPrinter(handle, 1, new DOCINFO { pDocName = "Shift POS", pDataType = "RAW" }) == 0)
        throw new Win32Exception();
      try {
        StartPagePrinter(handle);
        int written;
        if (!WritePrinter(handle, bytes, bytes.Length, out written) || written != bytes.Length)
          throw new Win32Exception();
        EndPagePrinter(handle);
      } finally { EndDocPrinter(handle); }
    } finally { ClosePrinter(handle); }
  }
}
"@
if (-not $Printer) { $Printer = (Get-CimInstance Win32_Printer | Where-Object Default | Select-Object -First 1).Name }
if (-not $Printer) { throw 'No default printer is set.' }
[ShiftPosRawPrint]::Send($Printer, [IO.File]::ReadAllBytes($Path))
`;

/** printerName '' = the system default printer. */
export async function sendToSystemPrinter(printerName, bytes) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'shiftpos-'));
  const job = path.join(dir, 'job.bin');
  try {
    await fs.writeFile(job, Buffer.from(bytes));

    if (process.platform === 'win32') {
      const script = path.join(dir, 'raw-print.ps1');
      await fs.writeFile(script, WINDOWS_RAW_PRINT, 'utf8');
      await run('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        script,
        '-Printer',
        printerName,
        '-Path',
        job,
      ]);
    } else {
      const args = printerName ? ['-d', printerName] : [];
      await run('lp', [...args, '-o', 'raw', '-t', 'Shift POS', job]);
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** Where raw bytes go for these settings: the network printer when set, else the named one. */
export function sendRaw(settings, bytes) {
  if (settings.printerHost) {
    return sendToNetworkPrinter(settings.printerHost, settings.printerPort, bytes);
  }
  return sendToSystemPrinter(settings.printerName, bytes);
}
