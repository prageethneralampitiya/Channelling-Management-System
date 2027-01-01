import QRCode from 'qrcode';
import {
  PrintTemplateConfig,
  mergePrintTemplate,
} from './printTemplate';
import type { ReceiptCopyInfo, ReceiptPayload } from '@/components/ThermalReceiptModal';

const DEFAULT_SETHSA_LOGO_PATH = '/sethsa-logo.png';

function formatMoney2(value: number): string {
  return Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDateNice(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatBookedTimeOnly(receipt: ReceiptPayload): string {
  const raw = receipt.bookedAt || receipt.printedAt;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatSessionTimeRangeOnly(receipt: ReceiptPayload): string {
  const start = formatShortTime(receipt.sessionStartTime);
  const end = formatShortTime(receipt.sessionEndTime);
  if (start && end) return `${start} - ${end}`;
  if (start) return start;
  return receipt.sessionLabel || '';
}

function getCopyBannerLabel(tpl: PrintTemplateConfig, copyInfo?: ReceiptCopyInfo): string {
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

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawDashedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y: number,
  x2: number,
  width = 2,
) {
  ctx.save();
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = width;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawSolidLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y: number,
  x2: number,
  width = 4,
) {
  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(x1, y - Math.floor(width / 2), x2 - x1, width);
  ctx.restore();
}

function drawRow(
  ctx: CanvasRenderingContext2D,
  leftText: string,
  rightText: string,
  xLeft: number,
  xRight: number,
  y: number,
  leftFont: string,
  rightFont: string,
) {
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.font = leftFont;
  ctx.fillText(leftText, xLeft, y);

  ctx.textAlign = 'right';
  ctx.font = rightFont;
  ctx.fillText(rightText, xRight, y);
}

/**
 * Converts a high-contrast monochrome HTML Canvas into ESC/POS `GS v 0` raster bytes,
 * sliced into 256px strips for universal compatibility with Xprinter XP-80 / XP-58 printers.
 */
function canvasToEscPosRaster(canvas: HTMLCanvasElement): number[] {
  const width = canvas.width;
  const height = canvas.height;
  const bytesPerRow = Math.ceil(width / 8);
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  const imgData = ctx.getImageData(0, 0, width, height).data;

  const bytes: number[] = [];
  bytes.push(0x1b, 0x40); // ESC @ init
  bytes.push(0x1b, 0x33, 0x00); // ESC 3 0 — zero line spacing so raster strips have ZERO gaps
  bytes.push(0x1b, 0x61, 0x01); // Center align

  const xL = bytesPerRow & 0xff;
  const xH = (bytesPerRow >> 8) & 0xff;
  const yL = height & 0xff;
  const yH = (height >> 8) & 0xff;

  // Single unified GS v 0 raster command (no horizontal strip seams on Xprinter XP-80)
  bytes.push(0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH);

  for (let py = 0; py < height; py++) {
    for (let bx = 0; bx < bytesPerRow; bx++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const px = bx * 8 + bit;
        if (px < width) {
          const idx = (py * width + px) * 4;
          const r = imgData[idx];
          const g = imgData[idx + 1];
          const b = imgData[idx + 2];
          const a = imgData[idx + 3];
          const lum = a < 40 ? 255 : 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum < 175) {
            byte |= 0x80 >> bit;
          }
        }
      }
      bytes.push(byte);
    }
  }

  bytes.push(0x1b, 0x32); // ESC 2 — restore default line spacing
  bytes.push(0x1b, 0x64, 0x04); // Feed 4 lines before cut
  bytes.push(0x1d, 0x56, 0x42, 0x00); // GS V 66 0 — partial auto-cut
  return bytes;
}

/**
 * Renders the exact Modern 80mm / 58mm Receipt design (with logo, boxes, bold typography,
 * and QR code) to a 203-DPI monochrome Canvas and encodes it as ESC/POS raster bytes
 * so Xprinter XP-80 prints the exact preview design silently with auto-cut!
 */
export async function buildModernEscPosRasterBytes(
  receipt: ReceiptPayload,
  copyInfo?: ReceiptCopyInfo,
): Promise<number[]> {
  if (typeof document === 'undefined') return [];

  const tpl = mergePrintTemplate(receipt.printConfig?.templateConfig);
  const isChit = receipt.type === 'CHANNELING_CHIT';
  const isOfficeCopy = (copyInfo?.copyIndex ?? 1) >= 2;
  const isCompact = (isOfficeCopy ? tpl.officeLayout : tpl.customerLayout) === 'COMPACT';
  const fields = isOfficeCopy ? tpl.officeFields : tpl.customerFields;
  const is58mm = receipt.printer?.paperWidthMm === 58;

  // Safe universal 203 DPI dot width: 512px for 80mm (fits BOTH 512-dot & 576-dot Xprinter XP-80
  // with zero right-edge clipping!), 384px for 58mm
  const W = is58mm ? 384 : 512;
  const S = is58mm ? 0.67 : 512 / 576;
  const PAD = Math.round((isCompact ? 12 : 18) * S);
  const L = PAD;
  const R = W - PAD;
  const CONTENT_W = R - L;

  // Match HTML auto-split logic for clinic title + subtitle + location
  const rawTitle = tpl.headerTitle.trim() || receipt.clinicName;
  const rawSubtitle = tpl.headerSubtitle.trim();
  let headerTitle = rawTitle;
  let headerSubtitle = rawSubtitle;
  if (!headerSubtitle) {
    const words = rawTitle.trim().split(/\s+/);
    if (words.length >= 2) {
      headerTitle = words[0];
      headerSubtitle = words.slice(1).join(' ');
    }
  }
  const normalizeCmp = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
  const rawBranch = (receipt.branchName || '').trim();
  const headerLocation =
    rawBranch &&
    normalizeCmp(rawBranch) !== normalizeCmp(rawTitle) &&
    normalizeCmp(rawBranch) !== normalizeCmp(headerTitle) &&
    normalizeCmp(rawBranch) !== normalizeCmp(headerSubtitle)
      ? rawBranch
      : '';

  const rawLogo =
    tpl.logoDataUrl.trim() ||
    (tpl.billDesign === 'MODERN_WITH_LOGO' ? DEFAULT_SETHSA_LOGO_PATH : '');
  const resolvedLogo =
    rawLogo.startsWith('/') && typeof window !== 'undefined'
      ? `${window.location.origin}${rawLogo}`
      : rawLogo;
  const showLogo =
    tpl.billDesign === 'MODERN_WITH_LOGO' && Boolean(resolvedLogo) && !isCompact;

  const logoImg = showLogo ? await loadImage(resolvedLogo) : null;

  const shouldShowQr = Boolean(
    receipt.qrToken && (isChit ? fields.showQrOnChit : fields.showQrOnReceipt),
  );
  let qrCanvas: HTMLCanvasElement | null = null;
  if (shouldShowQr) {
    try {
      qrCanvas = document.createElement('canvas');
      await QRCode.toCanvas(qrCanvas, receipt.qrToken, {
        width: Math.round((isCompact ? 160 : 210) * S),
        margin: 1,
        color: { dark: '#000000', light: '#ffffff' },
      });
    } catch {
      qrCanvas = null;
    }
  }

  const copyLabel = getCopyBannerLabel(tpl, copyInfo);
  const docHeading = copyLabel
    ? `${isChit ? 'CHANNELING CHIT' : 'PAYMENT RECEIPT'} - ${copyLabel}`
    : isChit
      ? 'CHANNELING CHIT'
      : 'PAYMENT RECEIPT';

  const dateFormatted = formatDateNice(receipt.sessionDate);
  const etaFormatted = receipt.estimatedTime
    ? new Date(receipt.estimatedTime).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'TBA';
  const paidAmount = receipt.paidAmount ?? (receipt.paymentStatus === 'PAID' ? receipt.totalPayable : 0);
  const balanceDue = receipt.balanceDue ?? Math.max(0, receipt.totalPayable - paidAmount);
  const footerText = tpl.footerText.trim() || receipt.receiptFooter || '';
  const systemCredit = tpl.systemCredit.trim();

  // Create generous tall canvas, then crop cleanly to exact used height
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = 2400;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, canvas.height);

  const font = (px: number, bold = false) =>
    `${bold ? '700 ' : ''}${Math.round(px * S)}px Arial, Helvetica, sans-serif`;

  const GAP = Math.round((isCompact ? 12 : 18) * S);
  const ROW_H = Math.round((isCompact ? 28 : 34) * S);
  let y = Math.round((isCompact ? 14 : 22) * S);

  // 1. HEADER (Logo + Title / Subtitle / Location / Phone)
  const titleSize = isCompact ? 34 : 52;
  const subSize = isCompact ? 20 : 25;
  const locSize = isCompact ? 20 : 25;
  const telSize = isCompact ? 19 : 23;

  const headerLines: Array<{ text: string; size: number; bold: boolean }> = [
    { text: headerTitle, size: titleSize, bold: true },
  ];
  if (headerSubtitle) headerLines.push({ text: headerSubtitle, size: subSize, bold: true });
  if (!isCompact && headerLocation) headerLines.push({ text: headerLocation, size: locSize, bold: true });
  if (!isCompact && fields.showBranchAddress && receipt.clinicAddress) {
    headerLines.push({ text: receipt.clinicAddress, size: 19, bold: false });
  }
  if (fields.showPhone && receipt.clinicPhone) {
    headerLines.push({ text: `Tel: ${receipt.clinicPhone}`, size: telSize, bold: false });
  }

  let textBlockH = 0;
  let maxTextW = 0;
  for (const hl of headerLines) {
    ctx.font = font(hl.size, hl.bold);
    maxTextW = Math.max(maxTextW, ctx.measureText(hl.text).width);
    textBlockH += Math.round((hl.size + 8) * S);
  }

  if (logoImg) {
    const logoW = Math.round(130 * S);
    const logoH = Math.round(80 * S);
    const logoGap = Math.round(14 * S);
    const totalW = Math.min(CONTENT_W, logoW + logoGap + maxTextW);
    const startX = Math.round((W - totalW) / 2);
    const scale = Math.min(logoW / logoImg.width, logoH / logoImg.height);
    const dw = logoImg.width * scale;
    const dh = logoImg.height * scale;
    const ly = y + Math.max(0, Math.round((textBlockH - dh) / 2));
    ctx.drawImage(logoImg, startX + (logoW - dw) / 2, ly, dw, dh);

    const textCenterX = startX + logoW + logoGap + (totalW - logoW - logoGap) / 2;
    let ty = y;
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const hl of headerLines) {
      ctx.font = font(hl.size, hl.bold);
      ctx.fillText(hl.text, textCenterX, ty, totalW - logoW - logoGap);
      ty += Math.round((hl.size + 8) * S);
    }
    y += Math.max(textBlockH, logoH) + Math.round(8 * S);
  } else {
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const hl of headerLines) {
      ctx.font = font(hl.size, hl.bold);
      ctx.fillText(hl.text, W / 2, y, CONTENT_W);
      y += Math.round((hl.size + 8) * S);
    }
    y += Math.round(6 * S);
  }

  // 2. SOLID DIVIDER + DOCUMENT HEADING
  drawSolidLine(ctx, L, y, R, Math.round(5 * S));
  y += Math.round(14 * S);

  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = font(isCompact ? 22 : 27, true);
  ctx.fillText(docHeading, W / 2, y, CONTENT_W);
  y += Math.round((isCompact ? 30 : 38) * S);

  // Duplicate bar (always shown on reprints, including 2-copy Customer/Doctor auto-cut)
  if (receipt.isDuplicate) {
    const barH = Math.round(40 * S);
    ctx.fillStyle = '#000000';
    ctx.fillRect(L, y, CONTENT_W, barH);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(22, true);
    ctx.fillText(`DUPLICATE COPY · REPRINT #${receipt.printCount}`, W / 2, y + barH / 2, CONTENT_W - 12);
    y += barH + Math.round(14 * S);
  }

  // Prominent Queue Number Hero Box (shown on BOTH Payment Receipts & Chits)
  if (fields.showQueueBox) {
    const qBoxPadY = Math.round((isCompact ? 10 : 14) * S);
    const qLblH = Math.round((isCompact ? 22 : 26) * S);
    const qNumH = Math.round((isCompact ? 54 : 74) * S);
    const qEtaH = fields.showEta ? Math.round(24 * S) : 0;
    const qBoxH = qBoxPadY * 2 + qLblH + qNumH + qEtaH;

    ctx.save();
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.round(5 * S);
    ctx.strokeRect(L, y, CONTENT_W, qBoxH);
    ctx.restore();

    let qy = y + qBoxPadY;
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = font(isCompact ? 19 : 22, true);
    ctx.fillText('QUEUE NUMBER', W / 2, qy);
    qy += qLblH;

    ctx.font = font(isCompact ? 50 : 70, true);
    ctx.fillText(`#${receipt.queueNumber ?? '-'}`, W / 2, qy);
    qy += qNumH;

    if (fields.showEta) {
      ctx.font = font(isCompact ? 18 : 20, false);
      ctx.fillText(`Approx. ETA: ${etaFormatted}`, W / 2, qy);
    }

    y += qBoxH + Math.round(14 * S);
  }

  // 3. RECEIPT META ROWS
  const normalF = font(isCompact ? 21 : 24, false);
  const boldF = font(isCompact ? 21 : 24, true);

  drawRow(ctx, 'Receipt No', receipt.receiptNumber, L, R, y, normalF, boldF);
  y += ROW_H;
  drawRow(ctx, 'Date', dateFormatted, L, R, y, normalF, boldF);
  y += ROW_H;
  if (fields.showPrintedTime) {
    drawRow(ctx, 'Booked', formatBookedTimeOnly(receipt), L, R, y, normalF, normalF);
    y += ROW_H;
  }
  if (fields.showSessionLabel) {
    drawRow(ctx, 'Session Time', formatSessionTimeRangeOnly(receipt), L, R, y, normalF, boldF);
    y += ROW_H;
  }

  y += Math.round(8 * S);

  // 4. PATIENT BOX (Solid black border)
  const boxPadX = Math.round(16 * S);
  const boxPadY = Math.round((isCompact ? 12 : 16) * S);
  const bigValF = font(isCompact ? 24 : 28, true);
  const boxRowH = Math.round((isCompact ? 32 : 38) * S);

  const boxRows: Array<{ label: string; value: string; valFont: string }> = [
    { label: 'Patient', value: receipt.patientName, valFont: bigValF },
  ];
  if (fields.showPatientId) {
    boxRows.push({ label: 'Patient ID', value: receipt.patientCode, valFont: normalF });
  }
  if (fields.showPatientMobile) {
    boxRows.push({ label: 'Mobile', value: receipt.patientMobile, valFont: normalF });
  }
  boxRows.push({ label: 'Doctor', value: receipt.doctorName, valFont: bigValF });

  const boxH = boxPadY * 2 + boxRows.length * boxRowH;

  ctx.save();
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.round(4 * S);
  ctx.strokeRect(L, y, CONTENT_W, boxH);
  ctx.restore();

  let by = y + boxPadY;
  for (const br of boxRows) {
    drawRow(ctx, br.label, br.value, L + boxPadX, R - boxPadX, by, normalF, br.valFont);
    by += boxRowH;
  }

  y += boxH + GAP;

  // 5. FEE BREAKDOWN
  if (fields.showFeeBreakdown) {
    drawRow(ctx, 'Doctor Fee', formatMoney2(receipt.doctorFee), L, R, y, normalF, normalF);
    y += ROW_H;
    drawRow(ctx, 'Clinic Charge', formatMoney2(receipt.clinicServiceFee), L, R, y, normalF, normalF);
    y += ROW_H;
    if (receipt.discountAmount > 0) {
      drawRow(ctx, 'Discount', `-${formatMoney2(receipt.discountAmount)}`, L, R, y, normalF, normalF);
      y += ROW_H;
    }
    y += Math.round(6 * S);
  }

  // 6. TOTAL BAR (Top & bottom bold solid black lines)
  drawSolidLine(ctx, L, y, R, Math.round(5 * S));
  y += Math.round((isCompact ? 12 : 16) * S);

  const totalBarH = Math.round((isCompact ? 38 : 48) * S);
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = font(isCompact ? 24 : 30, true);
  ctx.fillText(`TOTAL (${receipt.currency})`, L, y + totalBarH / 2);

  ctx.textAlign = 'right';
  ctx.font = font(isCompact ? 34 : 44, true);
  ctx.fillText(formatMoney2(receipt.totalPayable), R, y + totalBarH / 2);

  y += totalBarH + Math.round((isCompact ? 12 : 16) * S);
  drawSolidLine(ctx, L, y, R, Math.round(5 * S));
  y += Math.round(16 * S);

  // Balance due (if partial/unpaid)
  if (balanceDue > 0) {
    drawRow(ctx, 'Paid', formatMoney2(paidAmount), L, R, y, normalF, normalF);
    y += ROW_H;
    drawRow(
      ctx,
      'Balance Due',
      `${receipt.currency} ${formatMoney2(balanceDue)}`,
      L,
      R,
      y,
      boldF,
      boldF,
    );
    y += ROW_H + Math.round(4 * S);
  }

  // 7. PAYMENT STATUS ROW
  if (fields.showPaymentMethod) {
    drawRow(ctx, receipt.paymentStatus, receipt.paymentMethod, L, R, y, boldF, boldF);
    y += ROW_H + Math.round(8 * S);
  }

  // 8. QR CODE (Chits / when enabled)
  if (qrCanvas) {
    drawDashedLine(ctx, L, y, R, Math.round(2 * S));
    y += Math.round(14 * S);
    if (!isCompact) {
      ctx.fillStyle = '#000000';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.font = font(19, true);
      ctx.fillText('SCAN AT RECEPTION ON ARRIVAL', W / 2, y);
      y += Math.round(28 * S);
    }
    ctx.drawImage(qrCanvas, Math.round((W - qrCanvas.width) / 2), y);
    y += qrCanvas.height + Math.round(8 * S);
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = font(20, true);
    ctx.fillText(receipt.qrToken, W / 2, y);
    y += Math.round(32 * S);
  }

  // 9. GREETING FOOTER
  if (fields.showFooter && footerText) {
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = font(isCompact ? 21 : 25, true);
    ctx.fillText(footerText, W / 2, y, CONTENT_W);
    y += Math.round(38 * S);
  }

  // 10. SYSTEM CREDIT
  if (!isCompact && systemCredit) {
    drawDashedLine(ctx, L, y, R, Math.round(2 * S));
    y += Math.round(16 * S);
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = font(21, false);
    ctx.fillText('System by', W / 2, y);
    y += Math.round(28 * S);
    ctx.font = font(22, true);
    ctx.fillText(systemCredit, W / 2, y, CONTENT_W);
    y += Math.round(34 * S);
  }

  const finalH = Math.min(canvas.height, y + Math.round(20 * S));
  const cropped = document.createElement('canvas');
  cropped.width = W;
  cropped.height = finalH;
  const cctx = cropped.getContext('2d');
  if (!cctx) return [];
  cctx.fillStyle = '#ffffff';
  cctx.fillRect(0, 0, W, finalH);
  cctx.drawImage(canvas, 0, 0, W, finalH, 0, 0, W, finalH);

  return canvasToEscPosRaster(cropped);
}
