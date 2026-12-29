'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, X } from 'lucide-react';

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
  paymentStatus: string;
  paymentMethod: string;
}

interface Props {
  receipt: ReceiptPayload | null;
  onClose: () => void;
}

export function ThermalReceiptModal({ receipt, onClose }: Props) {
  const [qrSvg, setQrSvg] = useState<string>('');

  useEffect(() => {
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
  const etaFormatted = receipt.estimatedTime
    ? new Date(receipt.estimatedTime).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'TBA';
  const dateFormatted = new Date(receipt.sessionDate).toLocaleDateString();
  const printedAtFormatted = new Date(receipt.printedAt).toLocaleString();

  function handlePrint80mm() {
    if (!receipt) return;
    const printWin = window.open('', '_blank', 'width=360,height=680');
    if (!printWin) return;

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${receipt.receiptNumber}</title>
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
    <div class="title">${receipt.clinicName}</div>
    <div class="small">${receipt.branchName}</div>
    ${receipt.clinicAddress ? `<div class="small">${receipt.clinicAddress}</div>` : ''}
    ${receipt.clinicPhone ? `<div class="small">Tel: ${receipt.clinicPhone}</div>` : ''}
  </div>

  <div class="divider"></div>
  <div class="center bold">${isChit ? 'PATIENT CHANNELING CHIT' : 'PAYMENT RECEIPT'}</div>
  ${
    receipt.isDuplicate
      ? `<div class="duplicate">*** DUPLICATE COPY (Reprint #${receipt.printCount}) ***</div>`
      : ''
  }
  <div class="divider"></div>

  <div class="row"><span>Receipt No:</span><span class="bold">${receipt.receiptNumber}</span></div>
  <div class="row"><span>Chit Ref:</span><span>${receipt.channelChitNumber}</span></div>
  <div class="row"><span>Date:</span><span>${dateFormatted}</span></div>
  <div class="row"><span>Doctor:</span><span class="bold">${receipt.doctorName}</span></div>
  <div class="row"><span>Session:</span><span>${receipt.sessionLabel}</span></div>

  <div class="divider"></div>
  <div class="row"><span>Patient:</span><span class="bold">${receipt.patientName}</span></div>
  <div class="row"><span>Patient ID:</span><span>${receipt.patientCode}</span></div>
  <div class="row"><span>Mobile:</span><span>${receipt.patientMobile}</span></div>

  ${
    isChit
      ? `<div class="queue-box">
          <div class="small bold">QUEUE NUMBER</div>
          <div class="queue-num">#${receipt.queueNumber ?? '-'}</div>
          <div class="small">Approx. ETA: ${etaFormatted}</div>
        </div>`
      : ''
  }

  <div class="divider"></div>
  <div class="row"><span>Doctor Fee:</span><span>${receipt.currency} ${receipt.doctorFee.toLocaleString()}</span></div>
  <div class="row"><span>Clinic Charge:</span><span>${receipt.currency} ${receipt.clinicServiceFee.toLocaleString()}</span></div>
  ${
    receipt.discountAmount > 0
      ? `<div class="row"><span>Discount:</span><span>-${receipt.currency} ${receipt.discountAmount.toLocaleString()}</span></div>`
      : ''
  }
  <div class="divider"></div>
  <div class="row bold"><span>TOTAL PAYABLE:</span><span>${receipt.currency} ${receipt.totalPayable.toLocaleString()}</span></div>
  <div class="row"><span>Payment:</span><span>${receipt.paymentStatus} (${receipt.paymentMethod})</span></div>

  ${
    isChit && qrSvg
      ? `<div class="divider"></div>
         <div class="center small bold">SCAN AT RECEPTION ON ARRIVAL</div>
         <div class="qr">${qrSvg}</div>
         <div class="center small bold">${receipt.qrToken}</div>`
      : ''
  }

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
            <h3 className="text-sm font-bold text-slate-900">
              80 mm Thermal Preview — {isChit ? 'Channeling Chit' : 'Payment Receipt'}
            </h3>
            <p className="text-xs text-slate-500">
              {receipt.receiptNumber} {receipt.isDuplicate ? `(Duplicate #${receipt.printCount})` : '(Original)'}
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
