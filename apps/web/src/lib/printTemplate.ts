export interface PrintCopyFieldFlags {
  showBranchAddress: boolean;
  showPhone: boolean;
  showSessionLabel: boolean;
  showPatientId: boolean;
  showPatientMobile: boolean;
  showQueueBox: boolean;
  showEta: boolean;
  showFeeBreakdown: boolean;
  showPaymentMethod: boolean;
  showQrOnChit: boolean;
  showQrOnReceipt: boolean;
  showFooter: boolean;
  showPrintedTime: boolean;
}

export type BillDesignStyle = 'MODERN_WITH_LOGO' | 'MODERN_NO_LOGO' | 'CLASSIC_THERMAL';

export interface PrintTemplateConfig {
  billDesign: BillDesignStyle;
  logoDataUrl: string;
  headerTitle: string;
  headerSubtitle: string;
  headerLocation: string;
  footerText: string;
  systemCredit: string;
  customerCopyTitle: string;
  officeCopyTitle: string;
  customerLayout: 'STANDARD' | 'COMPACT';
  officeLayout: 'COMPACT' | 'STANDARD';
  customerFields: PrintCopyFieldFlags;
  officeFields: PrintCopyFieldFlags;
}

export const DEFAULT_CUSTOMER_FIELDS: PrintCopyFieldFlags = {
  showBranchAddress: false,
  showPhone: true,
  showSessionLabel: true,
  showPatientId: false,
  showPatientMobile: true,
  showQueueBox: true,
  showEta: true,
  showFeeBreakdown: true,
  showPaymentMethod: true,
  showQrOnChit: true,
  showQrOnReceipt: false,
  showFooter: true,
  showPrintedTime: true,
};

export const DEFAULT_OFFICE_FIELDS: PrintCopyFieldFlags = {
  showBranchAddress: false,
  showPhone: false,
  showSessionLabel: true,
  showPatientId: true,
  showPatientMobile: true,
  showQueueBox: true,
  showEta: true,
  showFeeBreakdown: false,
  showPaymentMethod: true,
  showQrOnChit: false,
  showQrOnReceipt: false,
  showFooter: false,
  showPrintedTime: true,
};

export const DEFAULT_PRINT_TEMPLATE: PrintTemplateConfig = {
  billDesign: 'MODERN_WITH_LOGO',
  logoDataUrl: '/sethsa-logo.png',
  headerTitle: '',
  headerSubtitle: 'CHANNELING CENTER',
  headerLocation: '',
  footerText: 'Thank you. Get well soon!',
  systemCredit: 'PRINT X ADS .LK | 070 143 4949',
  customerCopyTitle: 'CUSTOMER COPY',
  officeCopyTitle: "DOCTOR'S COPY",
  customerLayout: 'STANDARD',
  officeLayout: 'COMPACT',
  customerFields: { ...DEFAULT_CUSTOMER_FIELDS },
  officeFields: { ...DEFAULT_OFFICE_FIELDS },
};

export const PRINT_FIELD_OPTIONS: { key: keyof PrintCopyFieldFlags; label: string }[] = [
  { key: 'showBranchAddress', label: 'Branch Address' },
  { key: 'showPhone', label: 'Clinic Phone' },
  { key: 'showSessionLabel', label: 'Session & Time (e.g. Evening 5–8 PM)' },
  { key: 'showPatientId', label: 'Patient ID (PAT-...)' },
  { key: 'showPatientMobile', label: 'Patient Mobile' },
  { key: 'showQueueBox', label: 'Queue Number (#)' },
  { key: 'showEta', label: 'Approx. ETA Time' },
  { key: 'showFeeBreakdown', label: 'Fee Breakdown (Dr + Clinic)' },
  { key: 'showPaymentMethod', label: 'Payment Method' },
  { key: 'showQrOnChit', label: 'QR Code on Chit' },
  { key: 'showQrOnReceipt', label: 'QR Code on Receipt' },
  { key: 'showFooter', label: 'Footer Message' },
  { key: 'showPrintedTime', label: 'Booked Time (after Date)' },
];

export function mergePrintTemplate(raw?: Partial<PrintTemplateConfig> | null): PrintTemplateConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_PRINT_TEMPLATE,
      customerFields: { ...DEFAULT_CUSTOMER_FIELDS },
      officeFields: { ...DEFAULT_OFFICE_FIELDS },
    };
  }
  const validDesigns: BillDesignStyle[] = [
    'MODERN_WITH_LOGO',
    'MODERN_NO_LOGO',
    'CLASSIC_THERMAL',
  ];
  return {
    billDesign: validDesigns.includes(raw.billDesign as BillDesignStyle)
      ? (raw.billDesign as BillDesignStyle)
      : DEFAULT_PRINT_TEMPLATE.billDesign,
    logoDataUrl:
      typeof raw.logoDataUrl === 'string'
        ? raw.logoDataUrl
        : DEFAULT_PRINT_TEMPLATE.logoDataUrl,
    headerTitle: typeof raw.headerTitle === 'string' ? raw.headerTitle : '',
    headerSubtitle:
      typeof raw.headerSubtitle === 'string'
        ? raw.headerSubtitle
        : DEFAULT_PRINT_TEMPLATE.headerSubtitle,
    headerLocation: typeof raw.headerLocation === 'string' ? raw.headerLocation : '',
    footerText:
      typeof raw.footerText === 'string' ? raw.footerText : DEFAULT_PRINT_TEMPLATE.footerText,
    systemCredit:
      typeof raw.systemCredit === 'string'
        ? raw.systemCredit
        : DEFAULT_PRINT_TEMPLATE.systemCredit,
    customerCopyTitle:
      typeof raw.customerCopyTitle === 'string' && raw.customerCopyTitle.trim()
        ? raw.customerCopyTitle.trim()
        : DEFAULT_PRINT_TEMPLATE.customerCopyTitle,
    officeCopyTitle:
      typeof raw.officeCopyTitle === 'string' && raw.officeCopyTitle.trim()
        ? raw.officeCopyTitle.trim()
        : DEFAULT_PRINT_TEMPLATE.officeCopyTitle,
    customerLayout: raw.customerLayout === 'COMPACT' ? 'COMPACT' : 'STANDARD',
    officeLayout: raw.officeLayout === 'STANDARD' ? 'STANDARD' : 'COMPACT',
    customerFields: {
      ...DEFAULT_CUSTOMER_FIELDS,
      ...(raw.customerFields && typeof raw.customerFields === 'object' ? raw.customerFields : {}),
    },
    officeFields: {
      ...DEFAULT_OFFICE_FIELDS,
      ...(raw.officeFields && typeof raw.officeFields === 'object' ? raw.officeFields : {}),
    },
  };
}
