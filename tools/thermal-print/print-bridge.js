/**
 * Local Windows ESC/POS Thermal Print Bridge (Zero-Dependency)
 * Listens on http://localhost:9100/print and sends raw ESC/POS bytes
 * directly to your Windows 80mm/58mm USB or LAN thermal printer
 * with ZERO browser print dialog — even from https://sethsa.vercel.app!
 *
 * Usage:
 *   node print-bridge.js
 *   PRINTER_NAME="XP-80C" node print-bridge.js
 */

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const PORT = Number(process.env.PRINT_BRIDGE_PORT || 9100);
const DEFAULT_PRINTER = process.env.PRINTER_NAME || '';

// PowerShell helper using native Windows winspool.Drv RAW printing (works for USB & LAN thermal printers)
const PS_RAW_PRINT_SCRIPT = `
param([string]$PrinterName, [string]$FilePath)

$code = @"
using System;
using System.IO;
using System.Runtime.InteropServices;

public class RawPrinterHelper {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }

  [DllImport("winspool.Drv", EntryPoint = "OpenPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);

  [DllImport("winspool.Drv", EntryPoint = "ClosePrinter", SetLastError = true, ExactSpelling = true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);

  [DllImport("winspool.Drv", EntryPoint = "EndDocPrinter", SetLastError = true, ExactSpelling = true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint = "StartPagePrinter", SetLastError = true, ExactSpelling = true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint = "EndPagePrinter", SetLastError = true, ExactSpelling = true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint = "WritePrinter", SetLastError = true, ExactSpelling = true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);

  public static bool SendFileToPrinter(string printerName, string filePath) {
    byte[] bytes = File.ReadAllBytes(filePath);
    IntPtr hPrinter;
    if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) {
      throw new Exception("Could not open printer: " + printerName + " (Win32 error " + Marshal.GetLastWin32Error() + ")");
    }
    try {
      DOCINFOA di = new DOCINFOA();
      di.pDocName = "Clinic Thermal Receipt";
      di.pDataType = "RAW";
      if (!StartDocPrinter(hPrinter, 1, di)) throw new Exception("StartDocPrinter failed");
      try {
        if (!StartPagePrinter(hPrinter)) throw new Exception("StartPagePrinter failed");
        try {
          IntPtr unmanagedBytes = Marshal.AllocCoTaskMem(bytes.Length);
          try {
            Marshal.Copy(bytes, 0, unmanagedBytes, bytes.Length);
            int written = 0;
            if (!WritePrinter(hPrinter, unmanagedBytes, bytes.Length, out written)) {
              throw new Exception("WritePrinter failed");
            }
          } finally {
            Marshal.FreeCoTaskMem(unmanagedBytes);
          }
        } finally {
          EndPagePrinter(hPrinter);
        }
      } finally {
        EndDocPrinter(hPrinter);
      }
    } finally {
      ClosePrinter(hPrinter);
    }
    return true;
  }
}
"@

Add-Type -TypeDefinition $code -Language CSharp

if ([string]::IsNullOrWhiteSpace($PrinterName)) {
  $defaultPrinter = Get-CimInstance Win32_Printer | Where-Object { $_.Default -eq $true } | Select-Object -First 1
  if (-not $defaultPrinter) {
    throw "No default Windows printer found. Set your 80mm thermal printer as default or set PRINTER_NAME."
  }
  $PrinterName = $defaultPrinter.Name
}

[RawPrinterHelper]::SendFileToPrinter($PrinterName, $FilePath) | Out-Null
Write-Output "PRINTED_ON:$PrinterName"
`;

const psScriptPath = path.join(os.tmpdir(), 'cms-raw-escpos-print.ps1');
fs.writeFileSync(psScriptPath, PS_RAW_PRINT_SCRIPT, 'utf8');

function sendRawBytesToWindowsPrinter(buffer, requestedPrinterName) {
  return new Promise((resolve, reject) => {
    const tmpBin = path.join(
      os.tmpdir(),
      `cms-receipt-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`,
    );
    fs.writeFileSync(tmpBin, buffer);

    const targetPrinter = DEFAULT_PRINTER || requestedPrinterName || '';
    const args = [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      psScriptPath,
      '-PrinterName',
      targetPrinter,
      '-FilePath',
      tmpBin,
    ];

    execFile('powershell.exe', args, { timeout: 15000 }, (err, stdout, stderr) => {
      try {
        fs.unlinkSync(tmpBin);
      } catch {
        // ignore
      }
      if (err) {
        return reject(new Error(stderr || err.message || 'Raw print failed'));
      }
      resolve((stdout || '').trim());
    });
  });
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  // Required by Chrome when HTTPS (sethsa.vercel.app) calls http://localhost:9100
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

const server = http.createServer((req, res) => {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, port: PORT, printer: DEFAULT_PRINTER || 'Windows Default' }));
    return;
  }

  if (req.method === 'POST' && req.url === '/print') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString('utf8');
      if (body.length > 2 * 1024 * 1024) {
        req.destroy();
      }
    });

    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        if (!payload.rawEscPosBase64) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Missing rawEscPosBase64' }));
          return;
        }
        const buffer = Buffer.from(payload.rawEscPosBase64, 'base64');
        const printerArg =
          DEFAULT_PRINTER ||
          (payload.printerName && !payload.printerName.startsWith('Thermal ')
            ? payload.printerName
            : '');
        const output = await sendRawBytesToWindowsPrinter(buffer, printerArg);
        console.log(
          `[${new Date().toLocaleTimeString()}] Printed ${payload.receiptNumber || 'slip'} (copy ${payload.copyIndex || 1}/${payload.totalCopies || 1}) -> ${output}`,
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, output }));
      } catch (err) {
        console.error('[Print Bridge Error]', err.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: false, error: 'Not found' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('==============================================================');
  console.log(` Clinic ESC/POS Print Bridge running on http://localhost:${PORT}`);
  console.log(` Target Printer: ${DEFAULT_PRINTER || 'Windows Default Printer'}`);
  console.log(' Leave this window open on the reception PC for silent printing.');
  console.log('==============================================================');
});
