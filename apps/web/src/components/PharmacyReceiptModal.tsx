'use client';

import { Printer, X } from 'lucide-react';

export interface PharmacyReceiptPayload {
  saleId: string;
  saleNumber: string;
  printCount: number;
  isDuplicate: boolean;
  printedAt: string;
  createdAt: string;
  clinicName: string;
  clinicPhone?: string;
  clinicAddress?: string;
  branchName: string;
  receiptFooter?: string;
  currency: string;
  patientName: string;
  appointmentRef?: string | null;
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  items: {
    name: string;
    batchNumber: string;
    quantity: number;
    baseUnit: string;
    unitPrice: number;
    lineTotal: number;
  }[];
}

interface Props {
  receipt: PharmacyReceiptPayload | null;
  onClose: () => void;
}

export function PharmacyReceiptModal({ receipt, onClose }: Props) {
  if (!receipt) return null;

  const dateFormatted = new Date(receipt.createdAt).toLocaleString();
  const printedAtFormatted = new Date(receipt.printedAt).toLocaleString();

  function handlePrint80mm() {
    if (!receipt) return;
    const printWin = window.open('', '_blank', 'width=360,height=680');
    if (!printWin) return;

    const itemRows = receipt.items
      .map(
        (it) => `
        <div style="margin:4px 0;">
          <div class="bold">${it.name}</div>
          <div class="row small">
            <span>${it.quantity} ${it.baseUnit} x ${receipt.currency} ${it.unitPrice.toLocaleString()} (B:${it.batchNumber})</span>
            <span class="bold">${receipt.currency} ${it.lineTotal.toLocaleString()}</span>
          </div>
        </div>`,
      )
      .join('');

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${receipt.saleNumber}</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      width: 80mm;
      margin: 0;
      padding: 4mm;
      font-family: 'Courier New', Courier, monospace;
      font-size: 12px;
      color: #000;
      background: #fff;
    }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .title { font-size: 14px; font-weight: bold; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; margin: 2px 0; }
    .duplicate {
      border: 1px solid #000;
      padding: 2px 4px;
      margin: 4px 0;
      font-weight: bold;
      text-align: center;
      font-size: 11px;
    }
    .small { font-size: 10px; }
  </style>
</head>
<body>
  <div class="center">
    <div class="title">${receipt.clinicName}</div>
    <div class="small">${receipt.branchName} — PHARMACY</div>
    ${receipt.clinicAddress ? `<div class="small">${receipt.clinicAddress}</div>` : ''}
    ${receipt.clinicPhone ? `<div class="small">Tel: ${receipt.clinicPhone}</div>` : ''}
  </div>

  <div class="divider"></div>
  <div class="center bold">PHARMACY RECEIPT</div>
  ${
    receipt.isDuplicate
      ? `<div class="duplicate">*** DUPLICATE COPY (Reprint #${receipt.printCount}) ***</div>`
      : ''
  }
  <div class="divider"></div>

  <div class="row"><span>Receipt No:</span><span class="bold">${receipt.saleNumber}</span></div>
  <div class="row"><span>Date:</span><span>${dateFormatted}</span></div>
  <div class="row"><span>Patient:</span><span class="bold">${receipt.patientName}</span></div>
  ${receipt.appointmentRef ? `<div class="row"><span>Appt Ref:</span><span>${receipt.appointmentRef}</span></div>` : ''}

  <div class="divider"></div>
  ${itemRows}
  <div class="divider"></div>

  <div class="row"><span>Subtotal:</span><span>${receipt.currency} ${receipt.subtotal.toLocaleString()}</span></div>
  ${
    receipt.discountAmount > 0
      ? `<div class="row"><span>Discount:</span><span>-${receipt.currency} ${receipt.discountAmount.toLocaleString()}</span></div>`
      : ''
  }
  <div class="row bold"><span>TOTAL PAID:</span><span>${receipt.currency} ${receipt.totalAmount.toLocaleString()}</span></div>
  <div class="row"><span>Payment:</span><span>${receipt.paymentStatus} (${receipt.paymentMethod})</span></div>

  <div class="divider"></div>
  <div class="center small">${receipt.receiptFooter || ''}</div>
  <div class="center small" style="margin-top:4px;">Printed: ${printedAtFormatted}</div>

  <script>
    window.onload = function() {
      window.focus();
      window.print();
    };
  </script>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">80 mm Pharmacy Receipt</h3>
            <p className="text-xs text-slate-500">
              {receipt.saleNumber}{' '}
              {receipt.isDuplicate ? `(Duplicate #${receipt.printCount})` : '(Original)'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 font-mono text-xs text-slate-900">
          <div className="text-center">
            <div className="text-sm font-bold">{receipt.clinicName}</div>
            <div className="text-[11px]">{receipt.branchName} — PHARMACY</div>
            {receipt.clinicPhone && <div className="text-[11px]">Tel: {receipt.clinicPhone}</div>}
          </div>

          <div className="my-2 border-t border-dashed border-slate-400" />
          <div className="text-center font-bold">PHARMACY RECEIPT</div>
          {receipt.isDuplicate && (
            <div className="my-1 border border-slate-900 py-0.5 text-center text-[10px] font-bold">
              *** DUPLICATE COPY (Reprint #{receipt.printCount}) ***
            </div>
          )}
          <div className="my-2 border-t border-dashed border-slate-400" />

          <div className="space-y-0.5">
            <div className="flex justify-between">
              <span>Receipt:</span>
              <span className="font-bold">{receipt.saleNumber}</span>
            </div>
            <div className="flex justify-between">
              <span>Patient:</span>
              <span className="font-bold">{receipt.patientName}</span>
            </div>
            {receipt.appointmentRef && (
              <div className="flex justify-between">
                <span>Appt Ref:</span>
                <span>{receipt.appointmentRef}</span>
              </div>
            )}
          </div>

          <div className="my-2 border-t border-dashed border-slate-400" />
          <div className="space-y-2">
            {receipt.items.map((it, idx) => (
              <div key={idx}>
                <div className="font-bold">{it.name}</div>
                <div className="flex justify-between text-[11px] text-slate-600">
                  <span>
                    {it.quantity} {it.baseUnit} × {receipt.currency} {it.unitPrice.toLocaleString()} (B:{it.batchNumber})
                  </span>
                  <span className="font-semibold text-slate-900">
                    {receipt.currency} {it.lineTotal.toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="my-2 border-t border-dashed border-slate-400" />
          <div className="space-y-0.5">
            <div className="flex justify-between">
              <span>Subtotal:</span>
              <span>
                {receipt.currency} {receipt.subtotal.toLocaleString()}
              </span>
            </div>
            {receipt.discountAmount > 0 && (
              <div className="flex justify-between">
                <span>Discount:</span>
                <span>
                  -{receipt.currency} {receipt.discountAmount.toLocaleString()}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-dashed border-slate-400 pt-1 font-bold">
              <span>TOTAL PAID:</span>
              <span>
                {receipt.currency} {receipt.totalAmount.toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between text-[11px]">
              <span>Payment:</span>
              <span>
                {receipt.paymentStatus} ({receipt.paymentMethod})
              </span>
            </div>
          </div>

          <div className="mt-2 border-t border-dashed border-slate-400 pt-2 text-center text-[10px] text-slate-600">
            {receipt.receiptFooter}
          </div>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={handlePrint80mm}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" /> Print 80 mm
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
