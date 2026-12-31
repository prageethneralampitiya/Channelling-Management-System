'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, Usb, X } from 'lucide-react';

export interface ReceiptPrinterConfig {
  name: string;
  paperWidthMm: number;
  bridgeUrl: string;
  connectionType: string;
}

export interface ReceiptPrintConfig {
  copies: number;
  copyMode: 'AUTO_DELAY' | 'WAIT_CONFIRM';
  delaySeconds: number;
}

export interface ReceiptCopyInfo {
  copyIndex: number;
  totalCopies: number;
}

export interface ReceiptPayload {
  receiptNumber: string;
  type: 'CHANNELING_CHIT' | 'PAYMENT_RECEIPT';
  printCount: number;
  isDuplicate: boolean;
  printedAt: string;
  clinicName: string;
  clinicPhone?: string;
  clinicAddress?: string;
  branchName: string;
  receiptHeader?: string;
  receiptFooter?: string;
  currency: string;
  channelChitNumber: string;
  qrToken: string;
  patientName: string;
  patientMobile: string;
  patientCode: string;
  doctorName: string;
  sessionLabel: string;
  sessionDate: string;
  queueNumber: number | null;
  estimatedTime: string;
  doctorFee: number;
  clinicServiceFee: number;
  discountAmount: number;
  totalPayable: number;
  paidAmount?: number;
  balanceDue?: number;
  paymentStatus: string;
  paymentMethod: string;
  printer?: ReceiptPrinterConfig | null;
  printConfig?: ReceiptPrintConfig;
}

interface Props {
  receipt: ReceiptPayload | null;
  onClose: () => void;
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getCopyBannerLabel(copyInfo?: ReceiptCopyInfo): string {
  if (!copyInfo || copyInfo.totalCopies <= 1) return '';
  if (copyInfo.copyIndex === 1) {
    return `COPY 1 OF ${copyInfo.totalCopies} — PATIENT / CLINIC COPY`;
  }
  if (copyInfo.copyIndex === 2) {
    return `COPY 2 OF ${copyInfo.totalCopies} — DOCTOR / OFFICE COPY`;
  }
  return `COPY ${copyInfo.copyIndex} OF ${copyInfo.totalCopies} — OFFICE COPY`;
}

function buildEscPosBase64(receipt: ReceiptPayload, copyInfo?: ReceiptCopyInfo): string {
  const bytes: number[] = [];
  const pushText = (text: string) => {
    const clean = text.replace(/[\u2013\u2014]/g, '-');
    for (let i = 0; i < clean.length; i++) {
      const code = clean.charCodeAt(i);
      bytes.push(code < 128 ? code : 63);
    }
  };
  const line = (text = '') => {
    pushText(`${text}\n`);
  };
  const align = (mode: 0 | 1 | 2) => bytes.push(0x1b, 0x61, mode);
  const bold = (on: boolean) => bytes.push(0x1b, 0x45, on ? 1 : 0);
  const textSize = (size: 0x00 | 0x11) => bytes.push(0x1d, 0x21, size); // 0x11 = 2x width & height
  const pushQrCode = (data: string, moduleSize: number) => {
    const dataBytes: number[] = [];
    for (let i = 0; i < data.length; i++) {
      const code = data.charCodeAt(i);
      if (code < 128) dataBytes.push(code);
    }
    if (dataBytes.length === 0) return;
    // Standard ESC/POS QR Code (GS ( k) — supported by Xprinter, Epson, Rongta, Bixolon
    bytes.push(0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00); // Model 2
    bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize); // Module size (5 or 6)
    bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31); // Error correction M (49)
    const storeLen = dataBytes.length + 3;
    const pL = storeLen & 0xff;
    const pH = (storeLen >> 8) & 0xff;
    bytes.push(0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30, ...dataBytes); // Store data
    bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30); // Print QR
  };

  const isChit = receipt.type === 'CHANNELING_CHIT';
  const is58mm = receipt.printer?.paperWidthMm === 58;
  const width = is58mm ? 32 : 42;
  const sep = '-'.repeat(width);
  const copyLabel = getCopyBannerLabel(copyInfo);
  const etaFormatted = receipt.estimatedTime
    ? new Date(receipt.estimatedTime).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'TBA';

  bytes.push(0x1b, 0x40); // ESC @ init
  align(1);
  bold(true);
  line(receipt.clinicName);
  bold(false);
  line(receipt.branchName);
  if (receipt.clinicPhone) line(`Tel: ${receipt.clinicPhone}`);
  line(sep);
  bold(true);
  line(isChit ? 'PATIENT CHANNELING CHIT' : 'PAYMENT RECEIPT');
  if (copyLabel) line(copyLabel);
  if (receipt.isDuplicate) line(`*** DUPLICATE COPY #${receipt.printCount} ***`);
  bold(false);
  line(sep);

  align(0);
  line(`Receipt : ${receipt.receiptNumber}`);
  line(`Chit Ref: ${receipt.channelChitNumber}`);
  line(`Doctor  : ${receipt.doctorName}`);
  line(`Patient : ${receipt.patientName}`);
  line(`Mobile  : ${receipt.patientMobile}`);
  if (isChit) {
    align(1);
    line(sep);
    line('QUEUE NUMBER');
    bold(true);
    textSize(0x11);
    line(`#${receipt.queueNumber ?? '-'}`);
    textSize(0x00);
    bold(false);
    line(`Approx. ETA: ${etaFormatted}`);
    align(0);
  }
  line(sep);
  line(`Doctor Fee   : ${receipt.currency} ${receipt.doctorFee.toLocaleString()}`);
  line(`Clinic Charge: ${receipt.currency} ${receipt.clinicServiceFee.toLocaleString()}`);
  if (receipt.discountAmount > 0) {
    line(`Discount     : -${receipt.currency} ${receipt.discountAmount.toLocaleString()}`);
  }
  bold(true);
  line(`TOTAL        : ${receipt.currency} ${receipt.totalPayable.toLocaleString()}`);
  bold(false);
  if ((receipt.balanceDue ?? 0) > 0) {
    line(`Paid         : ${receipt.currency} ${(receipt.paidAmount ?? 0).toLocaleString()}`);
    line(`Balance Due  : ${receipt.currency} ${(receipt.balanceDue ?? 0).toLocaleString()}`);
  }
  line(`Status       : ${receipt.paymentStatus} (${receipt.paymentMethod})`);

  if (isChit && receipt.qrToken) {
    line(sep);
    align(1);
    bold(true);
    line('SCAN AT RECEPTION ON ARRIVAL');
    bold(false);
    pushQrCode(receipt.qrToken, is58mm ? 5 : 6);
    line('');
    bold(true);
    line(receipt.qrToken);
    bold(false);
  }

  line(sep);
  align(1);
  if (receipt.receiptFooter) line(receipt.receiptFooter);
  line('\n\n\n');
  bytes.push(0x1d, 0x56, 0x42, 0x00); // GS V 66 0 partial cut

  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function buildReceiptHtml(
  receipt: ReceiptPayload,
  qrSvg: string,
  autoPrintOnLoad: boolean,
  copyInfo?: ReceiptCopyInfo,
): string {
  const isChit = receipt.type === 'CHANNELING_CHIT';
  const copyLabel = getCopyBannerLabel(copyInfo);
  const paperWidthMm = receipt.printer?.paperWidthMm === 58 ? 58 : 80;
  const balanceDue = receipt.balanceDue ?? 0;
  const paidAmount = receipt.paidAmount ?? 0;
  const etaFormatted = receipt.estimatedTime
    ? new Date(receipt.estimatedTime).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'TBA';
  const dateFormatted = new Date(receipt.sessionDate).toLocaleDateString();
  const printedAtFormatted = new Date(receipt.printedAt).toLocaleString();

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(receipt.receiptNumber)}</title>
  <style>
    @page { size: ${paperWidthMm}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      width: ${paperWidthMm}mm;
      margin: 0;
      padding: 4mm;
      font-family: 'Courier New', Courier, monospace;
      font-size: ${paperWidthMm === 58 ? '10px' : '12px'};
      color: #000;
      background: #fff;
    }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .title { font-size: 14px; font-weight: bold; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; margin: 2px 0; }
    .queue-box {
      border: 2px solid #000;
      padding: 6px;
      margin: 8px 0;
      text-align: center;
    }
    .queue-num { font-size: 30px; font-weight: bold; line-height: 1.1; }
    .duplicate {
      border: 1px solid #000;
      padding: 2px 4px;
      margin: 4px 0;
      font-weight: bold;
      text-align: center;
      font-size: 11px;
    }
    .qr { display: flex; justify-content: center; margin: 8px 0 4px; }
    .small { font-size: 10px; }
  </style>
</head>
<body>
  <div class="center">
    <div class="title">${escapeHtml(receipt.clinicName)}</div>
    <div class="small">${escapeHtml(receipt.branchName)}</div>
    ${receipt.clinicAddress ? `<div class="small">${escapeHtml(receipt.clinicAddress)}</div>` : ''}
    ${receipt.clinicPhone ? `<div class="small">Tel: ${escapeHtml(receipt.clinicPhone)}</div>` : ''}
  </div>

  <div class="divider"></div>
  <div class="center bold">${isChit ? 'PATIENT CHANNELING CHIT' : 'PAYMENT RECEIPT'}</div>
  ${copyLabel ? `<div class="duplicate">${escapeHtml(copyLabel)}</div>` : ''}
  ${
    receipt.isDuplicate
      ? `<div class="duplicate">*** DUPLICATE COPY (Reprint #${receipt.printCount}) ***</div>`
      : ''
  }
  <div class="divider"></div>

  <div class="row"><span>Receipt No:</span><span class="bold">${escapeHtml(receipt.receiptNumber)}</span></div>
  <div class="row"><span>Chit Ref:</span><span>${escapeHtml(receipt.channelChitNumber)}</span></div>
  <div class="row"><span>Date:</span><span>${escapeHtml(dateFormatted)}</span></div>
  <div class="row"><span>Doctor:</span><span class="bold">${escapeHtml(receipt.doctorName)}</span></div>
  <div class="row"><span>Session:</span><span>${escapeHtml(receipt.sessionLabel)}</span></div>

  <div class="divider"></div>
  <div class="row"><span>Patient:</span><span class="bold">${escapeHtml(receipt.patientName)}</span></div>
  <div class="row"><span>Patient ID:</span><span>${escapeHtml(receipt.patientCode)}</span></div>
  <div class="row"><span>Mobile:</span><span>${escapeHtml(receipt.patientMobile)}</span></div>

  ${
    isChit
      ? `<div class="queue-box">
          <div class="small bold">QUEUE NUMBER</div>
          <div class="queue-num">#${receipt.queueNumber ?? '-'}</div>
          <div class="small">Approx. ETA: ${escapeHtml(etaFormatted)}</div>
        </div>`
      : ''
  }

  <div class="divider"></div>
  <div class="row"><span>Doctor Fee:</span><span>${escapeHtml(receipt.currency)} ${receipt.doctorFee.toLocaleString()}</span></div>
  <div class="row"><span>Clinic Charge:</span><span>${escapeHtml(receipt.currency)} ${receipt.clinicServiceFee.toLocaleString()}</span></div>
  ${
    receipt.discountAmount > 0
      ? `<div class="row"><span>Discount:</span><span>-${escapeHtml(receipt.currency)} ${receipt.discountAmount.toLocaleString()}</span></div>`
      : ''
  }
  <div class="divider"></div>
  <div class="row bold"><span>TOTAL PAYABLE:</span><span>${escapeHtml(receipt.currency)} ${receipt.totalPayable.toLocaleString()}</span></div>
  ${
    balanceDue > 0
      ? `<div class="row"><span>Paid:</span><span>${escapeHtml(receipt.currency)} ${paidAmount.toLocaleString()}</span></div>
         <div class="row bold"><span>BALANCE DUE:</span><span>${escapeHtml(receipt.currency)} ${balanceDue.toLocaleString()}</span></div>`
      : ''
  }
  <div class="row"><span>Payment:</span><span>${escapeHtml(receipt.paymentStatus)} (${escapeHtml(receipt.paymentMethod)})</span></div>

  ${
    isChit && qrSvg
      ? `<div class="divider"></div>
         <div class="center small bold">SCAN AT RECEPTION ON ARRIVAL</div>
         <div class="qr">${qrSvg}</div>
         <div class="center small bold">${escapeHtml(receipt.qrToken)}</div>`
      : ''
  }

  <div class="divider"></div>
  <div class="center small">${escapeHtml(receipt.receiptFooter || '')}</div>
  <div class="center small" style="margin-top:4px;">Printed: ${escapeHtml(printedAtFormatted)}</div>
  ${
    autoPrintOnLoad
      ? `<script>
    window.onload = function() {
      window.focus();
      window.print();
    };
  </script>`
      : ''
  }
</body>
</html>`;
}

function printHtmlViaHiddenIframe(html: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const cleanup = () => {
    try {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    } catch {
      // ignore cleanup errors
    }
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    cleanup();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const win = iframe.contentWindow;
  win.addEventListener('afterprint', () => {
    setTimeout(cleanup, 300);
  });

  // Trigger print once layout/SVG is painted
  setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      cleanup();
    }
  }, 80);

  // Safety cleanup if afterprint never fires
  setTimeout(cleanup, 60000);
}

/**
 * Prints a thermal receipt directly with zero preview modal:
 * 1. Tries the local ESC/POS print bridge first (fully silent USB/LAN printing).
 * 2. Falls back to printing via a hidden iframe (fully silent when Chrome runs with --kiosk-printing).
 */
export async function printReceiptDirect(
  receipt: ReceiptPayload,
  copyInfo?: ReceiptCopyInfo,
): Promise<{ mode: 'bridge' | 'browser'; printerName?: string }> {
  const paperWidthMm = receipt.printer?.paperWidthMm === 58 ? 58 : 80;
  const bridgeUrl = (receipt.printer?.bridgeUrl || 'http://localhost:9100').replace(/\/+$/, '');
  const printerName = receipt.printer?.name || `Thermal ${paperWidthMm}mm`;

  // Step 1: Try local ESC/POS bridge with a short timeout
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(`${bridgeUrl}/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        printerName,
        paperWidthMm,
        connectionType: receipt.printer?.connectionType || 'USB_ESC_POS',
        rawEscPosBase64: buildEscPosBase64(receipt, copyInfo),
        qrToken: receipt.qrToken,
        receiptNumber: receipt.receiptNumber,
        copyIndex: copyInfo?.copyIndex ?? 1,
        totalCopies: copyInfo?.totalCopies ?? 1,
      }),
    });
    clearTimeout(timeout);
    if (res.ok) {
      return { mode: 'bridge', printerName };
    }
  } catch {
    clearTimeout(timeout);
  }

  // Step 2: Hidden-iframe direct browser print (no preview modal, no popup blocker)
  let qrSvg = '';
  if (receipt.type === 'CHANNELING_CHIT' && receipt.qrToken) {
    try {
      qrSvg = await QRCode.toString(receipt.qrToken, {
        type: 'svg',
        width: 140,
        margin: 1,
      });
    } catch {
      qrSvg = '';
    }
  }

  const html = buildReceiptHtml(receipt, qrSvg, false, copyInfo);
  printHtmlViaHiddenIframe(html);
  return { mode: 'browser', printerName };
}

export function ThermalReceiptModal({ receipt, onClose }: Props) {
  const [qrSvg, setQrSvg] = useState<string>('');
  const [bridgeMsg, setBridgeMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [sendingBridge, setSendingBridge] = useState(false);

  useEffect(() => {
    setBridgeMsg(null);
    if (!receipt) return;
    QRCode.toString(receipt.qrToken, {
      type: 'svg',
      width: 140,
      margin: 1,
    })
      .then(setQrSvg)
      .catch(() => setQrSvg(''));
  }, [receipt]);

  if (!receipt) return null;

  const isChit = receipt.type === 'CHANNELING_CHIT';
  const paperWidthMm = receipt.printer?.paperWidthMm === 58 ? 58 : 80;
  const bridgeUrl = (receipt.printer?.bridgeUrl || 'http://localhost:9100').replace(/\/+$/, '');
  const balanceDue = receipt.balanceDue ?? 0;
  const paidAmount = receipt.paidAmount ?? 0;
  const etaFormatted = receipt.estimatedTime
    ? new Date(receipt.estimatedTime).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'TBA';
  const dateFormatted = new Date(receipt.sessionDate).toLocaleDateString();
  const printedAtFormatted = new Date(receipt.printedAt).toLocaleString();

  async function handleDirectEscPos() {
    if (!receipt) return;
    setSendingBridge(true);
    setBridgeMsg(null);
    try {
      const res = await fetch(`${bridgeUrl}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          printerName: receipt.printer?.name || `Thermal ${paperWidthMm}mm`,
          paperWidthMm,
          connectionType: receipt.printer?.connectionType || 'USB_ESC_POS',
          rawEscPosBase64: buildEscPosBase64(receipt),
          qrToken: receipt.qrToken,
          receiptNumber: receipt.receiptNumber,
        }),
      });
      if (!res.ok) {
        throw new Error(`Bridge responded ${res.status}`);
      }
      setBridgeMsg({
        type: 'ok',
        text: `Sent to ${receipt.printer?.name || 'ESC/POS bridge'} (${bridgeUrl}).`,
      });
    } catch {
      setBridgeMsg({
        type: 'err',
        text: `Print bridge not reachable at ${bridgeUrl}. Use Browser Print instead.`,
      });
    } finally {
      setSendingBridge(false);
    }
  }

  function handlePrint80mm() {
    if (!receipt) return;
    const html = buildReceiptHtml(receipt, qrSvg, false);
    printHtmlViaHiddenIframe(html);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {paperWidthMm} mm Thermal Preview — {isChit ? 'Channeling Chit' : 'Payment Receipt'}
            </h3>
            <p className="text-xs text-slate-500">
              {receipt.receiptNumber} {receipt.isDuplicate ? `(Duplicate #${receipt.printCount})` : '(Original)'}
              {receipt.printer?.name ? ` · ${receipt.printer.name}` : ''}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 80mm Thermal Paper Preview */}
        <div className="max-h-[65vh] overflow-y-auto rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 font-mono text-xs text-slate-900">
          <div className="text-center">
            <div className="text-sm font-bold">{receipt.clinicName}</div>
            <div className="text-[11px]">{receipt.branchName}</div>
            {receipt.clinicPhone && <div className="text-[11px]">Tel: {receipt.clinicPhone}</div>}
          </div>

          <div className="my-2 border-t border-dashed border-slate-400" />
          <div className="text-center font-bold">
            {isChit ? 'PATIENT CHANNELING CHIT' : 'PAYMENT RECEIPT'}
          </div>
          {receipt.isDuplicate && (
            <div className="my-1 border border-slate-900 py-0.5 text-center text-[10px] font-bold">
              *** DUPLICATE COPY (Reprint #{receipt.printCount}) ***
            </div>
          )}
          <div className="my-2 border-t border-dashed border-slate-400" />

          <div className="space-y-0.5">
            <div className="flex justify-between">
              <span>Receipt:</span>
              <span className="font-bold">{receipt.receiptNumber}</span>
            </div>
            <div className="flex justify-between">
              <span>Date:</span>
              <span>{dateFormatted}</span>
            </div>
            <div className="flex justify-between">
              <span>Doctor:</span>
              <span className="font-bold">{receipt.doctorName}</span>
            </div>
            <div className="flex justify-between">
              <span>Patient:</span>
              <span className="font-bold">{receipt.patientName}</span>
            </div>
            <div className="flex justify-between">
              <span>Mobile:</span>
              <span>{receipt.patientMobile}</span>
            </div>
          </div>

          {isChit && (
            <div className="my-3 border-2 border-slate-900 bg-white py-2 text-center">
              <div className="text-[10px] font-bold">QUEUE NUMBER</div>
              <div className="text-3xl font-black">#{receipt.queueNumber ?? '-'}</div>
              <div className="text-[10px]">Approx. ETA: {etaFormatted}</div>
            </div>
          )}

          <div className="my-2 border-t border-dashed border-slate-400" />
          <div className="space-y-0.5">
            <div className="flex justify-between">
              <span>Doctor Fee:</span>
              <span>
                {receipt.currency} {receipt.doctorFee.toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Clinic Charge:</span>
              <span>
                {receipt.currency} {receipt.clinicServiceFee.toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between border-t border-dashed border-slate-400 pt-1 font-bold">
              <span>TOTAL:</span>
              <span>
                {receipt.currency} {receipt.totalPayable.toLocaleString()}
              </span>
            </div>
            {balanceDue > 0 && (
              <>
                <div className="flex justify-between text-[11px]">
                  <span>Paid:</span>
                  <span>
                    {receipt.currency} {paidAmount.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between text-[11px] font-bold">
                  <span>Balance Due:</span>
                  <span>
                    {receipt.currency} {balanceDue.toLocaleString()}
                  </span>
                </div>
              </>
            )}
            <div className="flex justify-between text-[11px]">
              <span>Status:</span>
              <span>
                {receipt.paymentStatus} ({receipt.paymentMethod})
              </span>
            </div>
          </div>

          {isChit && qrSvg && (
            <div className="mt-3 border-t border-dashed border-slate-400 pt-2 text-center">
              <div className="text-[10px] font-bold">SCAN AT RECEPTION ON ARRIVAL</div>
              <div
                className="mx-auto my-1 flex justify-center"
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
              <div className="text-[10px] font-bold">{receipt.qrToken}</div>
            </div>
          )}

          <div className="mt-2 border-t border-dashed border-slate-400 pt-2 text-center text-[10px] text-slate-600">
            {receipt.receiptFooter}
          </div>
        </div>

        {bridgeMsg && (
          <div
            className={`mt-3 rounded-lg px-3 py-2 text-xs font-medium ${
              bridgeMsg.type === 'ok'
                ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            {bridgeMsg.text}
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handlePrint80mm}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" /> Print {paperWidthMm} mm
          </button>
          <button
            type="button"
            disabled={sendingBridge}
            onClick={handleDirectEscPos}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3 py-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
            title={`Send raw ESC/POS to ${bridgeUrl}`}
          >
            <Usb className="h-4 w-4" /> {sendingBridge ? 'Sending...' : 'Direct ESC/POS'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
