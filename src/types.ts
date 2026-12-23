export type RoundingMode = 'round' | 'floor' | 'decimals';

export type SortMode = 'amount' | 'alpha' | 'template';

export type FlowDirection = 'deposit' | 'withdraw' | 'ignored' | 'unknown';

export interface MappingRule {
  id: string;
  keyword: string;
  targetName: string;
  enabled: boolean;
  matchType: 'contains' | 'exact';
}

export interface IgnoredPattern {
  id: string;
  keyword: string;
  enabled: boolean;
}

/**
 * Wash/balancing "Hayali" entry. Always explicitly confirmed by the operator.
 * Net invariant: Δ Toplam Giriş = 0, Δ Toplam Çıkış = 0, Δ Gün Sonu Net = 0.
 */
export interface HayaliEntry {
  id: string;
  amount: number;
  depositSource: string;
  withdrawSource: string;
  note?: string;
  source: 'manual' | 'whatsapp';
}

/**
 * Reallocation transfer between two providers on the same side.
 * Net invariant: Δ Toplam = 0.
 */
export interface ManualAdjustment {
  id: string;
  direction: 'deposit' | 'withdraw';
  fromProvider: string;
  toProvider: string;
  amount: number;
  note?: string;
  source?: 'manual' | 'whatsapp';
}

/**
 * Explicit deduction/exclusion for duplicate approvals, wrong-user deposits, or test transactions.
 *  - deposit:  subtracts from provider (IN) -> Δ Toplam Giriş = -X, Δ Net = -X
 *  - withdraw: subtracts from provider (OUT) -> Δ Toplam Çıkış = -X, Δ Net = +X
 *  - both:     subtracts from provider (IN & OUT) -> Δ Giriş = -X, Δ Çıkış = -X, Δ Net = 0
 */
export interface DeductionEntry {
  id: string;
  direction: 'deposit' | 'withdraw' | 'both';
  provider: string;
  amount: number;
  note?: string;
  source?: 'manual' | 'whatsapp';
}

export interface ReportSettings {
  brandName: string;
  rounding: RoundingMode;
  sortMode: SortMode;
  includeDirect: boolean;
  mapDirectDepositToBankTurk: boolean;
  directDepositTarget: string;
  directWithdrawLabel: string;
  hayaliName: string;
  hideZeroEntries: boolean;
  hayaliEntries: HayaliEntry[];
  adjustments: ManualAdjustment[];
  deductions: DeductionEntry[];
  rules: MappingRule[];
  ignoredPatterns: IgnoredPattern[];
  templateOrder: string[];
}

export interface SummaryMetrics {
  totalIn?: number;
  totalInDeposit?: number;
  totalInOthers?: number;
  totalOut?: number;
  totalOutWithdraw?: number;
  totalOutOthers?: number;
  profit?: number;
  fee?: number;
  lastProfit?: number;
  lastProfitPayment?: number;
  lastProfitOthers?: number;
}

export interface RawTransactionRow {
  id: string;
  rowIndex: number;
  title: string;
  inAmount: number;
  outAmount: number;
  profit: number;
}

export interface ClassifiedRow extends RawTransactionRow {
  direction: FlowDirection;
  provider: string;
  effectiveAmount: number;
  ignoreReason?: string;
  matchedRule?: string;
  isAutoDetected: boolean;
}

export interface ProviderGroup {
  name: string;
  total: number;
  rowCount: number;
  rows: ClassifiedRow[];
  isManual?: boolean;
}

export interface ParsedFileResult {
  fileName: string;
  fileSize: number;
  parsedAt: string;
  summary: SummaryMetrics;
  rows: RawTransactionRow[];
}

export interface ReportWarning {
  id: string;
  level: 'info' | 'warning' | 'error';
  message: string;
}

export interface ProcessedReport {
  deposits: ProviderGroup[];
  withdraws: ProviderGroup[];
  rawDeposits: ProviderGroup[];
  rawWithdraws: ProviderGroup[];
  ignoredRows: ClassifiedRow[];
  classifiedRows: ClassifiedRow[];
  totalDeposit: number;
  totalWithdraw: number;
  net: number;
  ignoredInTotal: number;
  ignoredOutTotal: number;
  warnings: ReportWarning[];
  hayaliDepositTotal: number;
  hayaliWithdrawTotal: number;
  deductionDepositTotal: number;
  deductionWithdrawTotal: number;
  hasUnreviewedDirectWithdraw: boolean;
  directWithdrawRawAmount: number;
}

export interface ParsedWhatsappItem {
  id: string;
  selected: boolean;
  rawLine: string;
  timestamp?: string;
  sender?: string;
  kind: 'hayali' | 'transfer' | 'deduct';
  amount: number;
  // For kind === 'hayali'
  depositSource: string;
  withdrawSource: string;
  // For kind === 'transfer'
  direction: 'deposit' | 'withdraw';
  fromProvider: string;
  toProvider: string;
  // For kind === 'deduct'
  deductDirection: 'deposit' | 'withdraw' | 'both';
  deductProvider: string;
  // Review state
  needsReview: boolean;
  reason?: string;
}

export interface SavedReportHistoryItem {
  id: string;
  createdAt: string;
  reportDate: string; // DD.MM.YYYY
  brandName: string;
  sourceFile: string;
  totalDeposit: number;
  totalWithdraw: number;
  net: number;
  text: string;
}

export type ActiveTab = 'report' | 'adjustments' | 'rules' | 'raw' | 'history';
