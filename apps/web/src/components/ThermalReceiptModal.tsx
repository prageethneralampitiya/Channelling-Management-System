'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, Usb, X } from 'lucide-react';
import { PrintTemplateConfig, mergePrintTemplate } from '@/lib/printTemplate';
import { buildModernEscPosRasterBytes } from '@/lib/escPosRaster';

export interface ReceiptPrinterConfig {
  name: string;
  paperWidthMm: number;
  bridgeUrl: string;
  connectionType: string;
}

export interface ReceiptPrintConfig {
  copies: number;
  copyMode: 'AUTO_CUT' | 'AUTO_DELAY' | 'WAIT_CONFIRM';
  delaySeconds: number;
  templateConfig?: Partial<PrintTemplateConfig> | null;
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
  sessionStartTime?: string;
  sessionEndTime?: string;
  bookedAt?: string;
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

function getCopyBannerLabel(
  tpl: PrintTemplateConfig,
  copyInfo?: ReceiptCopyInfo,
): string {
  if (!copyInfo || copyInfo.totalCopies <= 1) return '';
  if (copyInfo.copyIndex === 1) {
    return copyInfo.totalCopies === 2
      ? tpl.customerCopyTitle
      : `${tpl.customerCopyTitle} (1/${copyInfo.totalCopies})`;
  }
  if (copyInfo.copyIndex === 2) {
    return copyInfo.totalCopies === 2
      ? tpl.officeCopyTitle
      : `${tpl.officeCopyTitle} (2/${copyInfo.totalCopies})`;
  }
  return `${tpl.officeCopyTitle} (${copyInfo.copyIndex}/${copyInfo.totalCopies})`;
}

function encodeBytesBase64(bytes: number[]): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * ESC/POS builder supporting per-clinic Super Admin customization:
 * - Copy 1 (Customer Copy) defaults to STANDARD (full, comfortable, readable)
 * - Copy 2+ (Doctor's / Office Copy) defaults to COMPACT (mini roll-saver)
 * - Every field can be toggled ON/OFF by Super Admin per clinic.
 */
function buildEscPosBytes(receipt: ReceiptPayload, copyInfo?: ReceiptCopyInfo): number[] {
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
    bytes.push(0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00); // Model 2
    bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize); // Module size
    bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31); // Error correction M
    const storeLen = dataBytes.length + 3;
    const pL = storeLen & 0xff;
    const pH = (storeLen >> 8) & 0xff;
    bytes.push(0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30, ...dataBytes); // Store data
    bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30); // Print QR
  };

  const tpl = mergePrintTemplate(receipt.printConfig?.templateConfig);
  const isChit = receipt.type === 'CHANNELING_CHIT';
  const isOfficeCopy = (copyInfo?.copyIndex ?? 1) >= 2;
  const isCompact = (isOfficeCopy ? tpl.officeLayout : tpl.customerLayout) === 'COMPACT';
  const fields = isOfficeCopy ? tpl.officeFields : tpl.customerFields;
  const is58mm = receipt.printer?.paperWidthMm === 58;
  const width = is58mm ? 32 : 42;
  const sep = '-'.repeat(width);
  const copyLabel = getCopyBannerLabel(tpl, copyInfo);
  const headerTitle = tpl.headerTitle.trim() || receipt.clinicName;
  const footerText = tpl.footerText.trim() || receipt.receiptFooter || '';
  const etaFormatted = receipt.estimatedTime
    ? new Date(receipt.estimatedTime).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'TBA';
  const dateFormatted = new Date(receipt.sessionDate).toLocaleDateString();
  const printedTimeShort = new Date(receipt.printedAt).toLocaleString([], {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const printedTimeFull = new Date(receipt.printedAt).toLocaleString();
  const shouldShowQr = Boolean(
    receipt.qrToken && (isChit ? fields.showQrOnChit : fields.showQrOnReceipt),
  );

  bytes.push(0x1b, 0x40); // ESC @ init
  align(1);
  bold(true);
  line(headerTitle);
  bold(false);
  if (tpl.headerSubtitle.trim()) line(tpl.headerSubtitle.trim());
  if (!isCompact) {
    line(receipt.branchName);
    if (fields.showBranchAddress && receipt.clinicAddress) line(receipt.clinicAddress);
    if (fields.showPhone && receipt.clinicPhone) line(`Tel: ${receipt.clinicPhone}`);
    line(sep);
  } else if (fields.showPhone && receipt.clinicPhone) {
    line(`${receipt.branchName} | ${receipt.clinicPhone}`);
  }

  bold(true);
  line(
    copyLabel
      ? `${isChit ? 'CHANNELING CHIT' : 'PAYMENT RECEIPT'} - ${copyLabel}`
      : isChit
        ? 'PATIENT CHANNELING CHIT'
        : 'PAYMENT RECEIPT',
  );
  if (receipt.isDuplicate && !copyLabel) line(`*** DUPLICATE COPY #${receipt.printCount} ***`);
  bold(false);
  line(sep);

  align(0);
  if (isCompact) {
    line(`Inv : ${receipt.receiptNumber}${fields.showPrintedTime ? `  ${printedTimeShort}` : ''}`);
    line(`Dr  : ${receipt.doctorName}`);
    line(`Pt  : ${receipt.patientName}`);
    if (fields.showPatientId || fields.showPatientMobile) {
      const parts = [
        fields.showPatientId ? receipt.patientCode : '',
        fields.showPatientMobile ? receipt.patientMobile : '',
      ].filter(Boolean);
      line(`ID  : ${parts.join(' | ')}`);
    }
  } else {
    line(`Invoice : ${receipt.receiptNumber}`);
    line(`Chit Ref: ${receipt.channelChitNumber}`);
    line(`Date    : ${dateFormatted}`);
    if (fields.showPrintedTime) line(`Booked  : ${formatBookedTimeOnly(receipt)}`);
    line(`Doctor  : ${receipt.doctorName}`);
    if (fields.showSessionLabel) line(`Time    : ${formatSessionTimeRangeOnly(receipt)}`);
    line(sep);
    line(`Patient : ${receipt.patientName}`);
    if (fields.showPatientId) line(`Pt ID   : ${receipt.patientCode}`);
    if (fields.showPatientMobile) line(`Mobile  : ${receipt.patientMobile}`);
  }

  if (fields.showQueueBox) {
    align(1);
    line(sep);
    if (!isCompact) line('QUEUE NUMBER');
    bold(true);
    textSize(0x11);
    line(`QUEUE #${receipt.queueNumber ?? '-'}`);
    textSize(0x00);
    bold(false);
    if (fields.showEta) {
      line(
        fields.showSessionLabel && isCompact
          ? `ETA: ${etaFormatted} (${receipt.sessionLabel})`
          : `Approx. ETA: ${etaFormatted}`,
      );
    }
    align(0);
  }

  line(sep);
  if (fields.showFeeBreakdown) {
    if (isCompact) {
      line(
        `Dr:${receipt.doctorFee.toLocaleString()} + Cln:${receipt.clinicServiceFee.toLocaleString()}${
          receipt.discountAmount > 0 ? ` -Disc:${receipt.discountAmount.toLocaleString()}` : ''
        }`,
      );
    } else {
      line(`Doctor Fee   : ${receipt.currency} ${receipt.doctorFee.toLocaleString()}`);
      line(`Clinic Charge: ${receipt.currency} ${receipt.clinicServiceFee.toLocaleString()}`);
      if (receipt.discountAmount > 0) {
        line(`Discount     : -${receipt.currency} ${receipt.discountAmount.toLocaleString()}`);
      }
      line(sep);
    }
  }
  bold(true);
  line(
    isCompact
      ? `TOTAL: ${receipt.currency} ${receipt.totalPayable.toLocaleString()} [${receipt.paymentStatus}]`
      : `TOTAL PAYABLE: ${receipt.currency} ${receipt.totalPayable.toLocaleString()}`,
  );
  bold(false);
  if ((receipt.balanceDue ?? 0) > 0) {
    if (isCompact) {
      line(
        `Paid:${(receipt.paidAmount ?? 0).toLocaleString()} | Due:${receipt.currency} ${(receipt.balanceDue ?? 0).toLocaleString()}`,
      );
    } else {
      line(`Paid         : ${receipt.currency} ${(receipt.paidAmount ?? 0).toLocaleString()}`);
      bold(true);
      line(`Balance Due  : ${receipt.currency} ${(receipt.balanceDue ?? 0).toLocaleString()}`);
      bold(false);
    }
  }
  if (fields.showPaymentMethod) {
    line(
      isCompact
        ? `Pay : ${receipt.paymentMethod}`
        : `Payment      : ${receipt.paymentStatus} (${receipt.paymentMethod})`,
    );
  }

  if (shouldShowQr) {
    line(sep);
    align(1);
    if (!isCompact) {
      bold(true);
      line('SCAN AT RECEPTION ON ARRIVAL');
      bold(false);
    }
    pushQrCode(receipt.qrToken, isCompact ? (is58mm ? 3 : 4) : is58mm ? 5 : 6);
    line('');
    bold(true);
    line(receipt.qrToken);
    bold(false);
  }

  if (fields.showFooter && footerText) {
    line(sep);
    align(1);
    bold(true);
    line(footerText);
    bold(false);
  }
  if (!isCompact && tpl.systemCredit.trim()) {
    line(sep);
    align(1);
    line('System by');
    bold(true);
    line(tpl.systemCredit.trim());
    bold(false);
  }

  line(isCompact ? '\n\n' : '\n\n\n');
  bytes.push(0x1d, 0x56, 0x42, 0x00); // GS V 66 0 auto-cut
  return bytes;
}

function resolveModernHeaderParts(
  receipt: ReceiptPayload,
  tpl: PrintTemplateConfig,
): { title: string; subtitle: string; location: string } {
  const rawTitle = tpl.headerTitle.trim();
  const rawSubtitle = tpl.headerSubtitle.trim();
  const rawLocation = tpl.headerLocation.trim();
  const clinicName = (receipt.clinicName || '').trim();
  const branchName = (receipt.branchName || '').trim();

  let title = rawTitle || clinicName;
  let subtitle = rawSubtitle;

  // If no custom headerTitle was set and clinicName ends with a known suffix
  // (e.g. "SETHSA CHANNELING CENTER"), split cleanly into "SETHSA" + "CHANNELING CENTER"
  if (!rawTitle && clinicName) {
    const suffixMatch = clinicName.match(
      /^(.+?)\s+(CHANNELING\s+CENT(?:ER|RE)|MEDICAL\s+CENT(?:ER|RE)|HEALTH\s+CENT(?:ER|RE)|CLINIC)$/i,
    );
    if (suffixMatch) {
      title = suffixMatch[1].trim();
      if (!rawSubtitle) {
        subtitle = suffixMatch[2].trim().toUpperCase();
      }
    }
  }

  // Never repeat subtitle if title already contains it
  if (subtitle && title.toLowerCase().includes(subtitle.toLowerCase())) {
    subtitle = '';
  }

  // Never repeat branchName as location if it duplicates clinicName or title
  let location = rawLocation;
  if (!location && branchName) {
    const bLow = branchName.toLowerCase();
    const cLow = clinicName.toLowerCase();
    const tLow = title.toLowerCase();
    const combinedLow = `${tLow} ${subtitle.toLowerCase()}`.trim();
    if (bLow !== cLow && bLow !== tLow && bLow !== combinedLow) {
      location = branchName;
    }
  }

  return { title, subtitle, location };
}

function buildEscPosBase64(receipt: ReceiptPayload, copyInfo?: ReceiptCopyInfo): string {
  return encodeBytesBase64(buildEscPosBytes(receipt, copyInfo));
}

function formatSessionTimeRangeOnly(receipt: ReceiptPayload): string {
  const fmt = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
  };
  const start = fmt(receipt.sessionStartTime);
  const end = fmt(receipt.sessionEndTime);
  if (start && end) return `${start} - ${end}`;
  if (start) return start;
  return (receipt.sessionLabel || '').trim();
}

function formatBookedTimeOnly(receipt: ReceiptPayload): string {
  const iso = receipt.bookedAt || receipt.printedAt;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatMoney2(n: number): string {
  return Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function buildReceiptHtml(
  receipt: ReceiptPayload,
  qrSvg: string,
  autoPrintOnLoad: boolean,
  copyInfo?: ReceiptCopyInfo,
): string {
  const tpl = mergePrintTemplate(receipt.printConfig?.templateConfig);
  const isChit = receipt.type === 'CHANNELING_CHIT';
  const isOfficeCopy = (copyInfo?.copyIndex ?? 1) >= 2;
  const isCompact = (isOfficeCopy ? tpl.officeLayout : tpl.customerLayout) === 'COMPACT';
  const fields = isOfficeCopy ? tpl.officeFields : tpl.customerFields;
  const copyLabel = getCopyBannerLabel(tpl, copyInfo);
  const { title: headerTitle, subtitle: headerSubtitle, location: headerLocation } =
    resolveModernHeaderParts(receipt, tpl);
  const footerText = tpl.footerText.trim() || receipt.receiptFooter || 'Thank you. Get well soon!';
  const systemCredit = tpl.systemCredit.trim();
  const paperWidthMm = receipt.printer?.paperWidthMm === 58 ? 58 : 80;
  const balanceDue = receipt.balanceDue ?? 0;
  const paidAmount = receipt.paidAmount ?? 0;
  const etaFormatted = receipt.estimatedTime
    ? new Date(receipt.estimatedTime).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'TBA';
  const dateFormatted = new Date(receipt.sessionDate).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const printedTimeShort = new Date(receipt.printedAt).toLocaleString([], {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const printedTimeFull = new Date(receipt.printedAt).toLocaleString();
  const shouldShowQr = Boolean(
    qrSvg && (isChit ? fields.showQrOnChit : fields.showQrOnReceipt),
  );

  // Modern 80mm Medical Center Receipt Design (With Logo or Without Logo)
  if (tpl.billDesign === 'MODERN_WITH_LOGO' || tpl.billDesign === 'MODERN_NO_LOGO') {
    const rawLogo = tpl.logoDataUrl?.trim() || '';
    const resolvedLogo =
      rawLogo.startsWith('/') && typeof window !== 'undefined'
        ? `${window.location.origin}${rawLogo}`
        : rawLogo;
    const showLogo =
      tpl.billDesign === 'MODERN_WITH_LOGO' && Boolean(resolvedLogo) && !isCompact;
    const widthCss = paperWidthMm === 58 ? '58mm' : '80mm';
    const docHeading = copyLabel
      ? `${isChit ? 'CHANNELING CHIT' : 'PAYMENT RECEIPT'} · ${copyLabel}`
      : isChit
        ? 'CHANNELING CHIT'
        : 'PAYMENT RECEIPT';

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(receipt.receiptNumber)}</title>
  <style>
    @page { size: ${widthCss} auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      width: ${widthCss};
      margin: 0;
      padding: ${isCompact ? '8px 10px 10px' : '14px 15px 16px'};
      background: #ffffff;
      color: #000000;
      font-family: Arial, Helvetica, sans-serif;
      font-size: ${isCompact ? '11.5px' : '13px'};
      line-height: ${isCompact ? '1.3' : '1.4'};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .wrap { display: flex; flex-direction: column; gap: ${isCompact ? '6px' : '10px'}; }
    .hdr { display: flex; align-items: center; justify-content: center; gap: 8px; }
    .hdr-logo { width: 76px; height: 44px; object-fit: contain; flex-shrink: 0; }
    .hdr-text { text-align: center; }
    .hdr-title { margin: 0; font-size: ${isCompact ? '18px' : '28px'}; line-height: 1.1; letter-spacing: 1px; font-weight: 800; }
    .hdr-sub { font-size: ${isCompact ? '11px' : '13px'}; font-weight: 700; white-space: nowrap; }
    .hdr-loc { font-size: ${isCompact ? '11px' : '14px'}; font-weight: 700; }
    .hdr-tel { font-size: ${isCompact ? '11px' : '13px'}; white-space: nowrap; }
    .solid-line { border-top: 2px solid #000; }
    .doc-title { text-align: center; font-size: ${isCompact ? '12px' : '14px'}; font-weight: 700; letter-spacing: 2px; }
    .dup-bar {
      background: #000 !important;
      color: #fff !important;
      text-align: center;
      font-weight: 700;
      padding: 4px 0;
      font-size: 11px;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .dup-svg { display: block; width: 100%; height: 24px; }
    .col { display: flex; flex-direction: column; gap: ${isCompact ? '2px' : '3px'}; }
    .row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
    .box { border: 2px solid #000; padding: ${isCompact ? '5px 7px' : '7px 9px'}; display: flex; flex-direction: column; gap: ${isCompact ? '2px' : '3px'}; }
    .big-val { font-size: ${isCompact ? '13px' : '15px'}; font-weight: 700; }
    .queue-hero {
      border: 2.5px solid #000;
      padding: ${isCompact ? '4px 8px' : '7px 10px'};
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1px;
    }
    .queue-hero-lbl {
      font-size: ${isCompact ? '10px' : '11.5px'};
      font-weight: 800;
      letter-spacing: 2px;
      text-transform: uppercase;
    }
    .queue-hero-num {
      font-size: ${isCompact ? '28px' : '40px'};
      font-weight: 900;
      line-height: 1;
      letter-spacing: 1px;
    }
    .queue-hero-eta {
      font-size: ${isCompact ? '10px' : '11px'};
      font-weight: 600;
    }
    .total-bar {
      border-top: 2px solid #000;
      border-bottom: 2px solid #000;
      padding: ${isCompact ? '4px 0' : '6px 0'};
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-weight: 700;
    }
    .total-lbl { font-size: ${isCompact ? '13px' : '16px'}; }
    .total-amt { font-size: ${isCompact ? '18px' : '24px'}; }
    .pay-row { display: flex; justify-content: space-between; font-weight: 700; }
    .greeting { text-align: center; font-weight: 700; margin-top: 2px; }
    .credit { border-top: 1px dashed #000; padding-top: 7px; text-align: center; font-size: 11.5px; }
    .credit-brand { font-weight: 700; white-space: nowrap; }
    .qr { display: flex; flex-direction: column; align-items: center; gap: 2px; border-top: 1px dashed #000; padding-top: 6px; }
    .qr svg { width: ${isCompact ? '84px' : '118px'}; height: ${isCompact ? '84px' : '118px'}; }
    .small { font-size: 10.5px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hdr">
      ${showLogo ? `<img src="${escapeHtml(resolvedLogo)}" alt="Clinic logo" class="hdr-logo" />` : ''}
      <div class="hdr-text">
        <h1 class="hdr-title">${escapeHtml(headerTitle)}</h1>
        ${headerSubtitle ? `<div class="hdr-sub">${escapeHtml(headerSubtitle)}</div>` : ''}
        ${!isCompact && headerLocation ? `<div class="hdr-loc">${escapeHtml(headerLocation)}</div>` : ''}
        ${!isCompact && fields.showBranchAddress && receipt.clinicAddress ? `<div class="small">${escapeHtml(receipt.clinicAddress)}</div>` : ''}
        ${fields.showPhone && receipt.clinicPhone ? `<div class="hdr-tel">Tel: ${escapeHtml(receipt.clinicPhone)}</div>` : ''}
      </div>
    </div>

    <div class="solid-line"></div>
    <div class="doc-title">${escapeHtml(docHeading)}</div>
    ${
      receipt.isDuplicate && !copyLabel
        ? `<svg class="dup-svg" viewBox="0 0 300 24" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="0" y="0" width="300" height="24" fill="#000000" />
            <text x="150" y="16" text-anchor="middle" fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="11.5" font-weight="700">DUPLICATE COPY · REPRINT #${receipt.printCount}</text>
          </svg>`
        : ''
    }

    ${
      fields.showQueueBox
        ? `<div class="queue-hero">
            <div class="queue-hero-lbl">QUEUE NUMBER</div>
            <div class="queue-hero-num">#${receipt.queueNumber ?? '-'}</div>
            ${fields.showEta ? `<div class="queue-hero-eta">Approx. ETA: ${escapeHtml(etaFormatted)}</div>` : ''}
          </div>`
        : ''
    }

    <div class="col">
      <div class="row"><span>Receipt No</span><strong>${escapeHtml(receipt.receiptNumber)}</strong></div>
      <div class="row"><span>Date</span><strong>${escapeHtml(dateFormatted)}</strong></div>
      ${
        fields.showPrintedTime
          ? `<div class="row"><span>Booked</span><span>${escapeHtml(formatBookedTimeOnly(receipt))}</span></div>`
          : ''
      }
      ${
        fields.showSessionLabel
          ? `<div class="row"><span>Session Time</span><strong>${escapeHtml(formatSessionTimeRangeOnly(receipt))}</strong></div>`
          : ''
      }
    </div>

    <div class="box">
      <div class="row"><span>Patient</span><strong class="big-val">${escapeHtml(receipt.patientName)}</strong></div>
      ${fields.showPatientId ? `<div class="row"><span>Patient ID</span><span>${escapeHtml(receipt.patientCode)}</span></div>` : ''}
      ${fields.showPatientMobile ? `<div class="row"><span>Mobile</span><span>${escapeHtml(receipt.patientMobile)}</span></div>` : ''}
      <div class="row"><span>Doctor</span><strong class="big-val">${escapeHtml(receipt.doctorName)}</strong></div>
    </div>

    ${
      fields.showFeeBreakdown
        ? `<div class="col">
            <div class="row"><span>Doctor Fee</span><span>${formatMoney2(receipt.doctorFee)}</span></div>
            <div class="row"><span>Clinic Charge</span><span>${formatMoney2(receipt.clinicServiceFee)}</span></div>
            ${
              receipt.discountAmount > 0
                ? `<div class="row"><span>Discount</span><span>-${formatMoney2(receipt.discountAmount)}</span></div>`
                : ''
            }
          </div>`
        : ''
    }

    <div class="total-bar">
      <span class="total-lbl">TOTAL (${escapeHtml(receipt.currency)})</span>
      <span class="total-amt">${formatMoney2(receipt.totalPayable)}</span>
    </div>

    ${
      balanceDue > 0
        ? `<div class="col small">
            <div class="row"><span>Paid</span><span>${formatMoney2(paidAmount)}</span></div>
            <div class="row"><strong>Balance Due</strong><strong>${escapeHtml(receipt.currency)} ${formatMoney2(balanceDue)}</strong></div>
          </div>`
        : ''
    }

    ${
      fields.showPaymentMethod
        ? `<div class="pay-row"><span>${escapeHtml(receipt.paymentStatus)}</span><span>${escapeHtml(receipt.paymentMethod)}</span></div>`
        : ''
    }

    ${
      shouldShowQr
        ? `<div class="qr">
            ${!isCompact ? '<div class="small"><strong>SCAN AT RECEPTION ON ARRIVAL</strong></div>' : ''}
            ${qrSvg}
            <div class="small"><strong>${escapeHtml(receipt.qrToken)}</strong></div>
          </div>`
        : ''
    }

    ${fields.showFooter && footerText ? `<div class="greeting">${escapeHtml(footerText)}</div>` : ''}

    ${
      !isCompact && systemCredit
        ? `<div class="credit">
            <div>System by</div>
            <div class="credit-brand">${escapeHtml(systemCredit)}</div>
          </div>`
        : ''
    }
  </div>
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
      padding: ${isCompact ? '2mm 3mm' : '4mm'};
      font-family: 'Courier New', Courier, monospace;
      font-size: ${isCompact ? (paperWidthMm === 58 ? '10px' : '11px') : paperWidthMm === 58 ? '10.5px' : '12px'};
      line-height: ${isCompact ? '1.25' : '1.38'};
      color: #000;
      background: #fff;
    }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .title { font-size: ${isCompact ? '13px' : '15px'}; font-weight: bold; }
    .divider { border-top: 1px dashed #000; margin: ${isCompact ? '3px 0' : '6px 0'}; }
    .row { display: flex; justify-content: space-between; gap: 4px; margin: ${isCompact ? '1px 0' : '2px 0'}; }
    .queue-bar {
      border: ${isCompact ? '1.5px' : '2px'} solid #000;
      padding: ${isCompact ? '2px 4px' : '6px'};
      margin: ${isCompact ? '4px 0' : '8px 0'};
      text-align: center;
    }
    .queue-num { font-size: ${isCompact ? '22px' : '30px'}; font-weight: bold; line-height: 1.1; }
    .badge {
      border: 1px solid #000;
      padding: ${isCompact ? '1px 4px' : '2px 4px'};
      margin: ${isCompact ? '2px 0' : '4px 0'};
      font-weight: bold;
      text-align: center;
      font-size: ${isCompact ? '10px' : '11px'};
    }
    .qr { display: flex; justify-content: center; margin: ${isCompact ? '3px 0 1px' : '8px 0 4px'}; }
    .qr svg { width: ${isCompact ? '90px' : '128px'}; height: ${isCompact ? '90px' : '128px'}; }
    .small { font-size: ${isCompact ? '9.5px' : '10.5px'}; }
  </style>
</head>
<body>
  <div class="center">
    <div class="title">${escapeHtml(headerTitle)}</div>
    ${tpl.headerSubtitle.trim() ? `<div class="small">${escapeHtml(tpl.headerSubtitle.trim())}</div>` : ''}
    ${
      isCompact
        ? `<div class="small">${escapeHtml(receipt.branchName)}${fields.showPhone && receipt.clinicPhone ? ` · ${escapeHtml(receipt.clinicPhone)}` : ''}</div>`
        : `<div class="small">${escapeHtml(receipt.branchName)}</div>
           ${fields.showBranchAddress && receipt.clinicAddress ? `<div class="small">${escapeHtml(receipt.clinicAddress)}</div>` : ''}
           ${fields.showPhone && receipt.clinicPhone ? `<div class="small">Tel: ${escapeHtml(receipt.clinicPhone)}</div>` : ''}`
    }
  </div>

  ${!isCompact ? '<div class="divider"></div>' : ''}
  <div class="badge">${
    copyLabel
      ? `${isChit ? 'CHANNELING CHIT' : 'PAYMENT RECEIPT'} — ${escapeHtml(copyLabel)}`
      : isChit
        ? 'PATIENT CHANNELING CHIT'
        : 'PAYMENT RECEIPT'
  }</div>
  ${
    receipt.isDuplicate && !copyLabel
      ? `<div class="center small bold">*** DUPLICATE COPY (Reprint #${receipt.printCount}) ***</div>`
      : ''
  }

  ${
    isCompact
      ? `<div class="row"><span>Inv: <span class="bold">${escapeHtml(receipt.receiptNumber)}</span></span>${fields.showPrintedTime ? `<span>${escapeHtml(printedTimeShort)}</span>` : ''}</div>
         <div class="row"><span>Dr: <span class="bold">${escapeHtml(receipt.doctorName)}</span></span></div>
         <div class="row"><span>Pt: <span class="bold">${escapeHtml(receipt.patientName)}</span></span></div>
         ${
           fields.showPatientId || fields.showPatientMobile
             ? `<div class="row small"><span>${fields.showPatientId ? `ID: ${escapeHtml(receipt.patientCode)}` : ''}</span><span>${fields.showPatientMobile ? escapeHtml(receipt.patientMobile) : ''}</span></div>`
             : ''
         }`
      : `<div class="divider"></div>
         <div class="row"><span>Invoice No:</span><span class="bold">${escapeHtml(receipt.receiptNumber)}</span></div>
         <div class="row"><span>Chit Ref:</span><span>${escapeHtml(receipt.channelChitNumber)}</span></div>
         <div class="row"><span>Date:</span><span>${escapeHtml(dateFormatted)}</span></div>
         ${fields.showPrintedTime ? `<div class="row"><span>Booked:</span><span>${escapeHtml(formatBookedTimeOnly(receipt))}</span></div>` : ''}
         <div class="row"><span>Doctor:</span><span class="bold">${escapeHtml(receipt.doctorName)}</span></div>
         ${fields.showSessionLabel ? `<div class="row"><span>Session Time:</span><span>${escapeHtml(formatSessionTimeRangeOnly(receipt))}</span></div>` : ''}
         <div class="divider"></div>
         <div class="row"><span>Patient:</span><span class="bold">${escapeHtml(receipt.patientName)}</span></div>
         ${fields.showPatientId ? `<div class="row"><span>Patient ID:</span><span>${escapeHtml(receipt.patientCode)}</span></div>` : ''}
         ${fields.showPatientMobile ? `<div class="row"><span>Mobile:</span><span>${escapeHtml(receipt.patientMobile)}</span></div>` : ''}`
  }

  ${
    fields.showQueueBox
      ? `<div class="queue-bar">
          ${!isCompact ? '<div class="small bold">QUEUE NUMBER</div>' : ''}
          <div class="queue-num">${isCompact ? `QUEUE #${receipt.queueNumber ?? '-'}` : `#${receipt.queueNumber ?? '-'}`}</div>
          ${
            fields.showEta
              ? `<div class="small">${
                  isCompact && fields.showSessionLabel
                    ? `ETA: ${escapeHtml(etaFormatted)} · ${escapeHtml(receipt.sessionLabel)}`
                    : `Approx. ETA: ${escapeHtml(etaFormatted)}`
                }</div>`
              : ''
          }
        </div>`
      : ''
  }

  <div class="divider"></div>
  ${
    fields.showFeeBreakdown
      ? isCompact
        ? `<div class="row small"><span>Dr:${receipt.doctorFee.toLocaleString()} + Cln:${receipt.clinicServiceFee.toLocaleString()}${receipt.discountAmount > 0 ? ` -Disc:${receipt.discountAmount.toLocaleString()}` : ''}</span></div>`
        : `<div class="row"><span>Doctor Fee:</span><span>${escapeHtml(receipt.currency)} ${receipt.doctorFee.toLocaleString()}</span></div>
           <div class="row"><span>Clinic Charge:</span><span>${escapeHtml(receipt.currency)} ${receipt.clinicServiceFee.toLocaleString()}</span></div>
           ${receipt.discountAmount > 0 ? `<div class="row"><span>Discount:</span><span>-${escapeHtml(receipt.currency)} ${receipt.discountAmount.toLocaleString()}</span></div>` : ''}
           <div class="divider"></div>`
      : ''
  }
  <div class="row bold">
    <span>${isCompact ? 'TOTAL:' : 'TOTAL PAYABLE:'}</span>
    <span>${escapeHtml(receipt.currency)} ${receipt.totalPayable.toLocaleString()}${isCompact ? ` [${escapeHtml(receipt.paymentStatus)}]` : ''}</span>
  </div>
  ${
    balanceDue > 0
      ? `<div class="row small"><span>Paid:</span><span>${escapeHtml(receipt.currency)} ${paidAmount.toLocaleString()}</span></div>
         <div class="row small bold"><span>BALANCE DUE:</span><span>${escapeHtml(receipt.currency)} ${balanceDue.toLocaleString()}</span></div>`
      : ''
  }
  ${
    fields.showPaymentMethod
      ? `<div class="row small"><span>Payment:</span><span>${isCompact ? escapeHtml(receipt.paymentMethod) : `${escapeHtml(receipt.paymentStatus)} (${escapeHtml(receipt.paymentMethod)})`}</span></div>`
      : ''
  }

  ${
    shouldShowQr
      ? `<div class="divider"></div>
         ${!isCompact ? '<div class="center small bold">SCAN AT RECEPTION ON ARRIVAL</div>' : ''}
         <div class="qr">${qrSvg}</div>
         <div class="center small bold">${escapeHtml(receipt.qrToken)}</div>`
      : ''
  }

  ${
    fields.showFooter && footerText
      ? `<div class="divider"></div>
         <div class="center small">${escapeHtml(footerText)}</div>`
      : ''
  }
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

export async function checkPrintBridgeHealth(
  bridgeUrl = 'http://localhost:9100',
): Promise<{ ok: boolean; printer?: string }> {
  const cleanUrl = bridgeUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 600);
  try {
    const res = await fetch(`${cleanUrl}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) return { ok: false };
    const data = await res.json().catch(() => ({}));
    return { ok: true, printer: data?.printer };
  } catch {
    clearTimeout(timeout);
    return { ok: false };
  }
}

async function sendToEscPosBridge(
  bridgeUrl: string,
  body: Record<string, any>,
): Promise<{ ok: boolean; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${bridgeUrl}/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(body),
    });
    clearTimeout(timeout);
    if (res.ok) return { ok: true };
    const data = await res.json().catch(() => ({}));
    return { ok: false, error: data?.error || `Bridge responded ${res.status}` };
  } catch (err: any) {
    clearTimeout(timeout);
    return { ok: false, error: err?.message || 'Bridge print request timed out' };
  }
}

async function buildSmartEscPosBytes(
  receipt: ReceiptPayload,
  copyInfo?: ReceiptCopyInfo,
): Promise<number[]> {
  const tpl = mergePrintTemplate(receipt.printConfig?.templateConfig);
  if (tpl.billDesign === 'MODERN_WITH_LOGO' || tpl.billDesign === 'MODERN_NO_LOGO') {
    try {
      const raster = await buildModernEscPosRasterBytes(receipt, copyInfo);
      if (raster.length > 0) return raster;
    } catch {
      // Fallback to text ESC/POS if canvas rendering fails
    }
  }
  return buildEscPosBytes(receipt, copyInfo);
}

/**
 * Prints a thermal receipt directly with zero preview modal:
 * 1. Checks if the local ESC/POS print bridge is running (fast 600ms /health check).
 *    If running, sends raw ESC/POS with a 15s timeout and NEVER opens Chrome's print dialog.
 * 2. Only if no bridge is running, falls back to hidden-iframe browser print
 *    (which is 100% silent when Chrome is opened via Start-Reception-AutoPrint.bat).
 */
export async function printReceiptDirect(
  receipt: ReceiptPayload,
  copyInfo?: ReceiptCopyInfo,
): Promise<{ mode: 'bridge' | 'browser'; printerName?: string }> {
  const paperWidthMm = receipt.printer?.paperWidthMm === 58 ? 58 : 80;
  const bridgeUrl = (receipt.printer?.bridgeUrl || 'http://localhost:9100').replace(/\/+$/, '');
  const printerName = receipt.printer?.name || `Thermal ${paperWidthMm}mm`;

  // Step 1: Fast health check — if local ESC/POS bridge is running, use it exclusively (no Chrome dialog!)
  const health = await checkPrintBridgeHealth(bridgeUrl);
  if (health.ok) {
    const escBytes = await buildSmartEscPosBytes(receipt, copyInfo);
    const sent = await sendToEscPosBridge(bridgeUrl, {
      printerName,
      paperWidthMm,
      connectionType: receipt.printer?.connectionType || 'USB_ESC_POS',
      rawEscPosBase64: encodeBytesBase64(escBytes),
      qrToken: receipt.qrToken,
      receiptNumber: receipt.receiptNumber,
      copyIndex: copyInfo?.copyIndex ?? 1,
      totalCopies: copyInfo?.totalCopies ?? 1,
    });
    if (!sent.ok) {
      throw new Error(
        `Xprinter Bridge error: ${sent.error}. Check that your Xprinter is powered on and connected via USB.`,
      );
    }
    return { mode: 'bridge', printerName: health.printer || printerName };
  }

  // Step 2: Hidden-iframe direct browser print (silent when Chrome runs with --kiosk-printing)
  let qrSvg = '';
  if (receipt.qrToken) {
    try {
      qrSvg = await QRCode.toString(receipt.qrToken, {
        type: 'svg',
        width: 128,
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

/**
 * Sends all copies back-to-back for auto-cutter thermal printers (e.g. Customer Copy + Doctor's Copy).
 * - Via local ESC/POS bridge: combines each copy (each ending with GS V 66 0 auto-cut) into ONE fast raw job
 *   so the Xprinter prints Copy 1 -> CUT -> immediately prints Copy 2 -> CUT with ZERO Chrome dialog.
 * - Via browser --kiosk-printing fallback: prints Copy 1 then Copy 2 as separate print jobs so the driver cuts each one.
 */
export async function printReceiptBatchAutoCut(
  receipt: ReceiptPayload,
  totalCopies: number,
): Promise<{ mode: 'bridge' | 'browser'; printerName?: string }> {
  const copies = Math.max(1, totalCopies);
  if (copies === 1) {
    return printReceiptDirect(receipt);
  }

  const paperWidthMm = receipt.printer?.paperWidthMm === 58 ? 58 : 80;
  const bridgeUrl = (receipt.printer?.bridgeUrl || 'http://localhost:9100').replace(/\/+$/, '');
  const printerName = receipt.printer?.name || `Thermal ${paperWidthMm}mm`;

  // Combine all copies into one ESC/POS stream where every copy ends with GS V 66 0 auto-cut
  const health = await checkPrintBridgeHealth(bridgeUrl);
  if (health.ok) {
    const combinedBytes: number[] = [];
    for (let i = 1; i <= copies; i++) {
      const copyBytes = await buildSmartEscPosBytes(receipt, {
        copyIndex: i,
        totalCopies: copies,
      });
      combinedBytes.push(...copyBytes);
    }
    const sent = await sendToEscPosBridge(bridgeUrl, {
      printerName,
      paperWidthMm,
      connectionType: receipt.printer?.connectionType || 'USB_ESC_POS',
      rawEscPosBase64: encodeBytesBase64(combinedBytes),
      qrToken: receipt.qrToken,
      receiptNumber: receipt.receiptNumber,
      copyIndex: 1,
      totalCopies: copies,
    });
    if (!sent.ok) {
      throw new Error(
        `Xprinter Bridge error: ${sent.error}. Check that your Xprinter is powered on and connected via USB.`,
      );
    }
    return { mode: 'bridge', printerName: health.printer || printerName };
  }

  // Fallback for browser --kiosk-printing: dispatch separate print jobs sequentially so driver auto-cuts each copy
  let qrSvg = '';
  if (receipt.qrToken) {
    try {
      qrSvg = await QRCode.toString(receipt.qrToken, {
        type: 'svg',
        width: 128,
        margin: 1,
      });
    } catch {
      qrSvg = '';
    }
  }

  for (let i = 1; i <= copies; i++) {
    const html = buildReceiptHtml(receipt, qrSvg, false, { copyIndex: i, totalCopies: copies });
    printHtmlViaHiddenIframe(html);
    if (i < copies) {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }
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
      const escBytes = await buildSmartEscPosBytes(receipt);
      const res = await fetch(`${bridgeUrl}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          printerName: receipt.printer?.name || `Thermal ${paperWidthMm}mm`,
          paperWidthMm,
          connectionType: receipt.printer?.connectionType || 'USB_ESC_POS',
          rawEscPosBase64: encodeBytesBase64(escBytes),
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

        {/* Exact 80mm / 58mm Thermal Paper Preview */}
        <div className="flex justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-100 p-2">
          <iframe
            title="Thermal receipt preview"
            srcDoc={buildReceiptHtml(receipt, qrSvg, false)}
            className="h-[60vh] w-[320px] rounded border border-slate-200 bg-white shadow-sm"
          />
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
