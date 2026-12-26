import * as XLSX from 'xlsx';
import { foldAscii } from './ghostParser';
import { decodeTextBuffer, fixTurkishMojibake, parseNumber } from './parser';

export type GwTxType = 'Deposit' | 'Withdraw';

export interface GwTransaction {
  id: string;
  userKey: string;
  loginName: string;
  email: string;
  agent: string;
  type: GwTxType;
  category: string;
  isDirect: boolean;
  amount: number; // Always positive
  timestamp: number; // Epoch ms (local calendar)
  dateIso: string; // YYYY-MM-DD
  dateTimeLabel: string; // DD.MM.YYYY HH:MM
  rawDate: string;
  fixedHour24: boolean;
}

export interface GwParseMeta {
  fileName: string;
  fileSize: number;
  rowCount: number;
  depositCount: number;
  withdrawCount: number;
  fixedHour24Count: number;
  skippedCount: number;
  duplicateCount: number;
  detectedKind: 'deposit' | 'withdraw' | 'mixed';
}

export interface GwParsedFile {
  meta: GwParseMeta;
  transactions: GwTransaction[];
}

export type GwSegmentTag =
  | 'last_withdraw'
  | 'net_winner'
  | 'high_withdraw_ratio'
  | 'single_dep_withdrew'
  | 'single_dep_no_wd'
  | 'cooling_regular'
  | 'rare_dormant'
  | 'serial_depositor'
  | 'vip_loss'
  | 'steady_loser';

export type GwTier = 'high' | 'recommended' | 'review' | 'blocked';

export interface GwAlgorithmConfig {
  /** Base percentage of net loss suggested as luck bonus (e.g. 5 = 5%) */
  baseLossRatePct: number;
  /** Max cashout rule multiplier (site rule: 3x) */
  cashoutMultiplier: number;
  /** Extra multiplier % applied to serial (same-day multi-deposit) players */
  serialBoostPct: number;
  /** Extra multiplier % applied to dormant net-losing players */
  dormantBoostPct: number;
  /** Bonus cap as % of max single deposit for non-serial multi-deposit players */
  singleDepositCapPct: number;
  /** Bonus cap as % of max single deposit for single-deposit (no withdraw) players */
  singleDepNoWdCapPct: number;
  /** Bonus cap as % of max SAME-DAY total deposit for serial depositors */
  serialDailyCapPct: number;
  /** Block bonus if withdraw / deposit ratio exceeds this % (even if last tx is Deposit) */
  maxWithdrawRatioPct: number;
  /** Minimum net loss (TL) required to suggest a bonus */
  minLossThreshold: number;
  /** Minimum suggested bonus (TL); below this becomes 0 */
  minBonus: number;
  /** Absolute maximum suggested bonus (TL) safety cap */
  maxBonus: number;
  /** Round bonus down to multiples of this amount (TL) */
  roundStep: number;
  /** Days since last deposit (relative to file max date) to count as dormant */
  dormantDaysThreshold: number;
  /** Max deposit count considered infrequent / rare */
  rareMaxDeposits: number;
  /** Same-day deposit count threshold to mark a day as serial */
  serialMinDailyCount: number;
  /** Net loss threshold (TL) for VIP loss highlight */
  vipLossThreshold: number;
  /** Allow bonus suggestion for single-deposit players who never withdrew */
  allowSingleDepNoWd: boolean;
}

export const DEFAULT_GW_CONFIG: GwAlgorithmConfig = {
  baseLossRatePct: 2.5,
  cashoutMultiplier: 3,
  serialBoostPct: 10,
  dormantBoostPct: 10,
  singleDepositCapPct: 25,
  singleDepNoWdCapPct: 15,
  serialDailyCapPct: 15,
  maxWithdrawRatioPct: 70,
  minLossThreshold: 1000,
  minBonus: 100,
  maxBonus: 1500,
  roundStep: 50,
  dormantDaysThreshold: 7,
  rareMaxDeposits: 2,
  serialMinDailyCount: 2,
  vipLossThreshold: 25000,
  allowSingleDepNoWd: true,
};

export interface GwDailyDeposit {
  dateIso: string;
  count: number;
  total: number;
}

export interface GwPlayerAnalysis {
  userKey: string;
  loginName: string;
  email: string;
  primaryAgent: string;
  totalDeposit: number;
  totalWithdraw: number;
  netLoss: number; // totalDeposit - totalWithdraw (positive = player lost)
  withdrawRatioPct: number; // totalWithdraw / totalDeposit * 100
  depositCount: number;
  withdrawCount: number;
  directDepositCount: number;
  directWithdrawCount: number;
  activeDepositDays: number;
  avgDeposit: number;
  medianDeposit: number;
  maxSingleDeposit: number;
  maxDailyDepositSum: number;
  maxDailyDepositCount: number;
  maxDailyDepositDate: string;
  serialDays: number;
  isSerialDepositor: boolean;
  avgDaysBetweenDepositDays: number | null;
  lastTxType: GwTxType;
  lastTxDate: string;
  lastTxIso: string;
  lastTxTimestamp: number;
  lastDepositDate: string | null;
  lastDepositIso: string | null;
  lastWithdrawDate: string | null;
  daysSinceLastDeposit: number | null;
  dailyDeposits: GwDailyDeposit[];
  topMethods: string[];
  // Decision outputs
  tier: GwTier;
  blockReason: string | null;
  segments: GwSegmentTag[];
  effectiveCapSource: 'single_dep_no_wd' | 'single_deposit' | 'serial_daily' | 'global_max';
  effectiveCapAmount: number;
  rawCalculatedBonus: number;
  recommendedBonus: number;
  maxCashout: number;
  priorityScore: number; // 0-100
  reasons: string[];
}

export interface GwAnalysisSummary {
  dateRangeStartIso: string;
  dateRangeEndIso: string;
  dateRangeStartLabel: string;
  dateRangeEndLabel: string;
  spanDays: number;
  totalTransactions: number;
  totalDepositRows: number;
  totalWithdrawRows: number;
  totalDepositAmount: number;
  totalWithdrawAmount: number;
  totalNetLoss: number;
  fixedHour24Count: number;
  duplicateRowsRemoved: number;
  skippedRows: number;
  uniqueUsers: number;
  eligibleCount: number;
  highPriorityCount: number;
  blockedLastWithdrawCount: number;
  serialDepositorCount: number;
  singleDepNoWdCount: number;
  singleDepWithdrewCount: number;
  rareDormantCount: number;
  coolingRegularCount: number;
  totalRecommendedBonus: number;
  totalMaxCashoutExposure: number;
  agents: string[];
}

export interface GwAnalysisResult {
  summary: GwAnalysisSummary;
  players: GwPlayerAnalysis[];
}

function normalizeHeader(value: string): string {
  return foldAscii(value).replace(/[^a-z0-9]+/g, ' ').trim();
}

function normalizeUserDisplay(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

function normalizeUserKey(loginName: string, email: string): string {
  const cleanLogin = normalizeUserDisplay(loginName);
  if (cleanLogin) return foldAscii(cleanLogin);
  const cleanEmail = email.trim().toLowerCase();
  return cleanEmail ? `email:${cleanEmail}` : '';
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toDateIso(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function toDateTimeLabel(y: number, m: number, d: number, hh: number, mm: number): string {
  return `${pad2(d)}.${pad2(m)}.${y} ${pad2(hh)}:${pad2(mm)}`;
}

export function formatIsoToTrDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function formatGwAmount(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(safe));
}

interface ParsedDateResult {
  timestamp: number;
  dateIso: string;
  dateTimeLabel: string;
  fixedHour24: boolean;
}

/**
 * Parses timestamps from exported transaction CSV/XLSX files.
 * Handles:
 * - US "MM/DD/YYYY, HH:MM:SS" including the midnight quirk "24:MM:SS" -> same day "00:MM:SS"
 * - ISO "YYYY-MM-DD HH:MM:SS" / "YYYY-MM-DDTHH:MM:SS"
 * - Turkish/European "DD.MM.YYYY HH:MM:SS"
 * - Excel serial date numbers
 */
function parseTransactionDate(raw: unknown): ParsedDateResult | null {
  if (raw == null) return null;

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (!parsed) return null;
    const hh = parsed.H === 24 ? 0 : parsed.H;
    const fixedHour24 = parsed.H === 24;
    const dt = new Date(parsed.y, parsed.m - 1, parsed.d, hh, parsed.M, Math.floor(parsed.S));
    if (Number.isNaN(dt.getTime())) return null;
    return {
      timestamp: dt.getTime(),
      dateIso: toDateIso(parsed.y, parsed.m, parsed.d),
      dateTimeLabel: toDateTimeLabel(parsed.y, parsed.m, parsed.d, hh, parsed.M),
      fixedHour24,
    };
  }

  const text = String(raw).trim();
  if (!text) return null;

  // 1. US format: MM/DD/YYYY, HH:MM:SS (with optional seconds & AM/PM)
  const usMatch = text.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?$/i
  );
  if (usMatch) {
    let a = Number(usMatch[1]);
    let b = Number(usMatch[2]);
    const y = Number(usMatch[3]);
    let hh = Number(usMatch[4]);
    const mm = Number(usMatch[5]);
    const ss = Number(usMatch[6] ?? 0);
    const ampm = usMatch[7]?.toUpperCase();
    let fixedHour24 = false;

    if (hh === 24) {
      hh = 0;
      fixedHour24 = true;
    } else if (ampm === 'PM' && hh < 12) {
      hh += 12;
    } else if (ampm === 'AM' && hh === 12) {
      hh = 0;
    }

    // If first part > 12, it must be DD/MM/YYYY
    let mo = a;
    let d = b;
    if (a > 12 && b <= 12) {
      d = a;
      mo = b;
    }
    const dt = new Date(y, mo - 1, d, hh, mm, ss);
    if (Number.isNaN(dt.getTime())) return null;
    return {
      timestamp: dt.getTime(),
      dateIso: toDateIso(y, mo, d),
      dateTimeLabel: toDateTimeLabel(y, mo, d, hh, mm),
      fixedHour24,
    };
  }

  // 2. TR / EU format: DD.MM.YYYY HH:MM:SS
  const trMatch = text.match(
    /^(\d{1,2})\.(\d{1,2})\.(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/
  );
  if (trMatch) {
    const d = Number(trMatch[1]);
    const mo = Number(trMatch[2]);
    const y = Number(trMatch[3]);
    let hh = Number(trMatch[4]);
    const mm = Number(trMatch[5]);
    const ss = Number(trMatch[6] ?? 0);
    let fixedHour24 = false;
    if (hh === 24) {
      hh = 0;
      fixedHour24 = true;
    }
    const dt = new Date(y, mo - 1, d, hh, mm, ss);
    if (Number.isNaN(dt.getTime())) return null;
    return {
      timestamp: dt.getTime(),
      dateIso: toDateIso(y, mo, d),
      dateTimeLabel: toDateTimeLabel(y, mo, d, hh, mm),
      fixedHour24,
    };
  }

  // 3. ISO format: YYYY-MM-DD[ T]HH:MM:SS
  const isoMatch = text.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/
  );
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const mo = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    let hh = Number(isoMatch[4]);
    const mm = Number(isoMatch[5]);
    const ss = Number(isoMatch[6] ?? 0);
    let fixedHour24 = false;
    if (hh === 24) {
      hh = 0;
      fixedHour24 = true;
    }
    const dt = new Date(y, mo - 1, d, hh, mm, ss);
    if (Number.isNaN(dt.getTime())) return null;
    return {
      timestamp: dt.getTime(),
      dateIso: toDateIso(y, mo, d),
      dateTimeLabel: toDateTimeLabel(y, mo, d, hh, mm),
      fixedHour24,
    };
  }

  // 4. Date-only fallback
  const fallback = new Date(text);
  if (!Number.isNaN(fallback.getTime())) {
    const y = fallback.getFullYear();
    const mo = fallback.getMonth() + 1;
    const d = fallback.getDate();
    const hh = fallback.getHours();
    const mm = fallback.getMinutes();
    return {
      timestamp: fallback.getTime(),
      dateIso: toDateIso(y, mo, d),
      dateTimeLabel: toDateTimeLabel(y, mo, d, hh, mm),
      fixedHour24: false,
    };
  }

  return null;
}

function classifyTxType(rawType: string, rawCategory: string, rawAmount: number): GwTxType | null {
  const t = foldAscii(rawType);
  const c = foldAscii(rawCategory);
  if (t.includes('deposit') || t.includes('yatir') || t === 'in') return 'Deposit';
  if (t.includes('withdraw') || t.includes('cekim') || t === 'out') return 'Withdraw';
  if (c.includes('deposit') || c.includes('yatir')) return 'Deposit';
  if (c.includes('withdraw') || c.includes('cekim')) return 'Withdraw';
  if (rawAmount < 0) return 'Withdraw';
  if (rawAmount > 0) return 'Deposit';
  return null;
}

function cleanMethodLabel(category: string): string {
  const trimmed = category.trim();
  const match = trimmed.match(/^Payment\s*\((.+)\)$/i);
  const inner = match ? match[1].trim() : trimmed;
  return inner
    .replace(/^(Deposit|Withdraw)\s+with\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isGenericAgent(agent: string): boolean {
  const norm = foldAscii(agent).trim();
  return !norm || norm === 'agent' || norm === 'system' || norm === 'admin' || norm === '-';
}

function findColumnIndex(headers: string[], aliases: string[]): number {
  for (const alias of aliases) {
    const idx = headers.indexOf(alias);
    if (idx !== -1) return idx;
  }
  for (const alias of aliases) {
    const idx = headers.findIndex((h) => h.includes(alias));
    if (idx !== -1) return idx;
  }
  return -1;
}

function extractTransactionsFromWorkbook(
  workbook: XLSX.WorkBook,
  fileName: string,
  fileSize: number
): GwParsedFile {
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('Dosyada çalışma sayfası bulunamadı.');
  }

  const sheet = workbook.Sheets[sheetName];
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });

  if (grid.length === 0) {
    throw new Error('Dosya boş görünüyor.');
  }

  let headerIdx = -1;
  let idCol = -1;
  let loginCol = -1;
  let emailCol = -1;
  let agentCol = -1;
  let typeCol = -1;
  let categoryCol = -1;
  let amountCol = -1;
  let dateCol = -1;

  for (let i = 0; i < Math.min(grid.length, 20); i++) {
    const row = Array.isArray(grid[i]) ? grid[i] : [];
    const normHeaders = row.map((cell) => normalizeHeader(String(cell ?? '')));
    const lIdx = findColumnIndex(normHeaders, [
      'login name',
      'login',
      'username',
      'user name',
      'kullanici adi',
      'kullanici',
      'uye',
      'player',
    ]);
    const aIdx = findColumnIndex(normHeaders, [
      'amount',
      'tutar',
      'miktar',
      'total',
      'value',
    ]);
    const dIdx = findColumnIndex(normHeaders, ['date', 'tarih', 'time', 'created at', 'timestamp']);

    if ((lIdx !== -1 || findColumnIndex(normHeaders, ['e mail', 'email', 'mail']) !== -1) && aIdx !== -1 && dIdx !== -1) {
      headerIdx = i;
      idCol = findColumnIndex(normHeaders, ['id', 'tx id', 'transaction id', 'islem id']);
      loginCol = lIdx;
      emailCol = findColumnIndex(normHeaders, ['e mail', 'email', 'mail', 'eposta']);
      agentCol = findColumnIndex(normHeaders, ['agent', 'temsilci', 'rep', 'representative', 'manager']);
      typeCol = findColumnIndex(normHeaders, ['type', 'islem tipi', 'tip', 'tur', 'direction']);
      categoryCol = findColumnIndex(normHeaders, ['category', 'kategori', 'method', 'yontem', 'provider', 'saglayici']);
      amountCol = aIdx;
      dateCol = dIdx;
      break;
    }
  }

  if (headerIdx === -1) {
    throw new Error(
      'Beklenen sütunlar (LOGIN NAME / E-MAIL, AMOUNT, DATE) bulunamadı. Lütfen yatırım veya çekim işlem dosyasını kontrol edin.'
    );
  }

  const seenIds = new Set<string>();
  const transactions: GwTransaction[] = [];
  let depositCount = 0;
  let withdrawCount = 0;
  let fixedHour24Count = 0;
  let skippedCount = 0;
  let duplicateCount = 0;

  for (let i = headerIdx + 1; i < grid.length; i++) {
    const row = Array.isArray(grid[i]) ? grid[i] : [];
    if (row.length === 0) continue;

    const rawLogin = loginCol !== -1 ? fixTurkishMojibake(String(row[loginCol] ?? '')) : '';
    const rawEmail = emailCol !== -1 ? fixTurkishMojibake(String(row[emailCol] ?? '')).trim() : '';
    const userKey = normalizeUserKey(rawLogin, rawEmail);
    if (!userKey) {
      skippedCount++;
      continue;
    }

    const rawAmount = parseNumber(row[amountCol]);
    if (!Number.isFinite(rawAmount) || rawAmount === 0) {
      skippedCount++;
      continue;
    }

    const parsedDate = parseTransactionDate(row[dateCol]);
    if (!parsedDate) {
      skippedCount++;
      continue;
    }

    const rawType = typeCol !== -1 ? fixTurkishMojibake(String(row[typeCol] ?? '')) : '';
    const rawCategory = categoryCol !== -1 ? fixTurkishMojibake(String(row[categoryCol] ?? '')) : '';
    const txType = classifyTxType(rawType, rawCategory, rawAmount);
    if (!txType) {
      skippedCount++;
      continue;
    }

    const rawId = idCol !== -1 ? String(row[idCol] ?? '').trim() : '';
    const dedupeKey = rawId ? `${txType}:${rawId}` : `${txType}:${userKey}:${parsedDate.timestamp}:${Math.abs(rawAmount)}`;
    if (rawId && seenIds.has(dedupeKey)) {
      duplicateCount++;
      continue;
    }
    seenIds.add(dedupeKey);

    if (parsedDate.fixedHour24) fixedHour24Count++;
    if (txType === 'Deposit') depositCount++;
    else withdrawCount++;

    const cleanLogin = normalizeUserDisplay(rawLogin) || rawEmail;
    const rawAgent = agentCol !== -1 ? fixTurkishMojibake(String(row[agentCol] ?? '')).trim() : '';
    const isDirect = foldAscii(rawCategory).includes('direct');

    transactions.push({
      id: rawId || `row-${i}`,
      userKey,
      loginName: cleanLogin,
      email: rawEmail,
      agent: rawAgent,
      type: txType,
      category: rawCategory.trim(),
      isDirect,
      amount: Math.abs(rawAmount),
      timestamp: parsedDate.timestamp,
      dateIso: parsedDate.dateIso,
      dateTimeLabel: parsedDate.dateTimeLabel,
      rawDate: String(row[dateCol] ?? ''),
      fixedHour24: parsedDate.fixedHour24,
    });
  }

  if (transactions.length === 0) {
    throw new Error('Dosyada geçerli yatırım veya çekim satırı bulunamadı.');
  }

  const detectedKind: 'deposit' | 'withdraw' | 'mixed' =
    depositCount > 0 && withdrawCount > 0
      ? 'mixed'
      : depositCount > 0
        ? 'deposit'
        : 'withdraw';

  return {
    meta: {
      fileName,
      fileSize,
      rowCount: transactions.length,
      depositCount,
      withdrawCount,
      fixedHour24Count,
      skippedCount,
      duplicateCount,
      detectedKind,
    },
    transactions,
  };
}

/**
 * Parses an ArrayBuffer/Uint8Array (shared between browser File upload and Node tests).
 */
export function parseTransactionsBuffer(
  data: ArrayBuffer | Uint8Array,
  fileName: string,
  fileSize = data.byteLength
): GwParsedFile {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const workbook =
    ext === 'csv' || ext === 'txt'
      ? XLSX.read(decodeTextBuffer(data), { type: 'string', raw: true })
      : XLSX.read(data, { type: 'array', raw: true, codepage: 65001 });
  return extractTransactionsFromWorkbook(workbook, fileName, fileSize);
}

/**
 * Parses an uploaded transaction file (.csv, .xlsx, .xls, .ods) entirely client-side.
 */
export async function parseTransactionsFile(file: File): Promise<GwParsedFile> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!['csv', 'xlsx', 'xls', 'ods', 'txt'].includes(ext)) {
    throw new Error(`Desteklenmeyen dosya türü (.${ext}). Lütfen .csv, .xlsx veya .xls yükleyin.`);
  }
  const buffer = await file.arrayBuffer();
  return parseTransactionsBuffer(buffer, file.name, file.size);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function diffCalendarDays(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.max(0, Math.round((b - a) / 86400000));
}

function roundDownToStep(value: number, step: number): number {
  if (value <= 0) return 0;
  const safeStep = Math.max(1, step);
  return Math.floor(value / safeStep) * safeStep;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Main algorithmic engine: merges deposit & withdraw files, computes per-user
 * behavioral metrics, flags risk/lifecycle segments, and recommends GW bonus + 3x max cashout.
 */
export function analyzeGwTransactions(
  parsedFiles: GwParsedFile[],
  config: GwAlgorithmConfig = DEFAULT_GW_CONFIG
): GwAnalysisResult {
  // Deduplicate across uploaded files by transaction ID
  const seen = new Set<string>();
  const allTx: GwTransaction[] = [];
  let duplicateRowsRemoved = 0;
  let fixedHour24Count = 0;
  let skippedRows = 0;

  for (const file of parsedFiles) {
    fixedHour24Count += file.meta.fixedHour24Count;
    skippedRows += file.meta.skippedCount;
    duplicateRowsRemoved += file.meta.duplicateCount;
    for (const tx of file.transactions) {
      const key = `${tx.type}:${tx.id}`;
      if (tx.id && !tx.id.startsWith('row-')) {
        if (seen.has(key)) {
          duplicateRowsRemoved++;
          continue;
        }
        seen.add(key);
      }
      allTx.push(tx);
    }
  }

  if (allTx.length === 0) {
    return {
      summary: {
        dateRangeStartIso: '',
        dateRangeEndIso: '',
        dateRangeStartLabel: '-',
        dateRangeEndLabel: '-',
        spanDays: 0,
        totalTransactions: 0,
        totalDepositRows: 0,
        totalWithdrawRows: 0,
        totalDepositAmount: 0,
        totalWithdrawAmount: 0,
        totalNetLoss: 0,
        fixedHour24Count,
        duplicateRowsRemoved,
        skippedRows,
        uniqueUsers: 0,
        eligibleCount: 0,
        highPriorityCount: 0,
        blockedLastWithdrawCount: 0,
        serialDepositorCount: 0,
        singleDepNoWdCount: 0,
        singleDepWithdrewCount: 0,
        rareDormantCount: 0,
        coolingRegularCount: 0,
        totalRecommendedBonus: 0,
        totalMaxCashoutExposure: 0,
        agents: [],
      },
      players: [],
    };
  }

  // Chronological order (tie-break by numeric ID when available)
  allTx.sort((a, b) => {
    if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
    const idA = Number(a.id);
    const idB = Number(b.id);
    if (Number.isFinite(idA) && Number.isFinite(idB) && idA !== idB) return idA - idB;
    return a.id.localeCompare(b.id);
  });

  const minIso = allTx.reduce((min, tx) => (tx.dateIso < min ? tx.dateIso : min), allTx[0].dateIso);
  const maxIso = allTx.reduce((max, tx) => (tx.dateIso > max ? tx.dateIso : max), allTx[0].dateIso);
  const spanDays = diffCalendarDays(minIso, maxIso) + 1;

  // Group transactions by normalized userKey
  const byUser = new Map<string, GwTransaction[]>();
  let totalDepositRows = 0;
  let totalWithdrawRows = 0;
  let totalDepositAmount = 0;
  let totalWithdrawAmount = 0;

  for (const tx of allTx) {
    if (tx.type === 'Deposit') {
      totalDepositRows++;
      totalDepositAmount += tx.amount;
    } else {
      totalWithdrawRows++;
      totalWithdrawAmount += tx.amount;
    }
    const bucket = byUser.get(tx.userKey);
    if (bucket) bucket.push(tx);
    else byUser.set(tx.userKey, [tx]);
  }

  const players: GwPlayerAnalysis[] = [];
  const agentSet = new Set<string>();

  for (const [userKey, txs] of byUser.entries()) {
    const lastTx = txs[txs.length - 1];

    // Pick best display name, email, and primary non-generic agent (most recent)
    let loginName = lastTx.loginName;
    let email = lastTx.email;
    let primaryAgent = '';

    for (let i = txs.length - 1; i >= 0; i--) {
      if (!email && txs[i].email) email = txs[i].email;
      if (!primaryAgent && !isGenericAgent(txs[i].agent)) {
        primaryAgent = txs[i].agent.trim();
      }
      if (txs[i].loginName && loginName.includes('@') && !txs[i].loginName.includes('@')) {
        loginName = txs[i].loginName;
      }
    }
    if (!primaryAgent) primaryAgent = 'Atanmamış';
    agentSet.add(primaryAgent);

    let totalDeposit = 0;
    let totalWithdraw = 0;
    let depositCount = 0;
    let withdrawCount = 0;
    let directDepositCount = 0;
    let directWithdrawCount = 0;
    let maxSingleDeposit = 0;
    let lastDepositTx: GwTransaction | null = null;
    let lastWithdrawTx: GwTransaction | null = null;
    const depositAmounts: number[] = [];
    const dailyMap = new Map<string, GwDailyDeposit>();
    const methodCounts = new Map<string, number>();

    for (const tx of txs) {
      if (tx.type === 'Deposit') {
        totalDeposit += tx.amount;
        depositCount++;
        if (tx.isDirect) directDepositCount++;
        if (tx.amount > maxSingleDeposit) maxSingleDeposit = tx.amount;
        depositAmounts.push(tx.amount);
        lastDepositTx = tx;

        const existingDay = dailyMap.get(tx.dateIso);
        if (existingDay) {
          existingDay.count++;
          existingDay.total += tx.amount;
        } else {
          dailyMap.set(tx.dateIso, {
            dateIso: tx.dateIso,
            count: 1,
            total: tx.amount,
          });
        }
      } else {
        totalWithdraw += tx.amount;
        withdrawCount++;
        if (tx.isDirect) directWithdrawCount++;
        lastWithdrawTx = tx;
      }

      const method = cleanMethodLabel(tx.category);
      if (method) {
        methodCounts.set(method, (methodCounts.get(method) ?? 0) + 1);
      }
    }

    const dailyDeposits = Array.from(dailyMap.values()).sort((a, b) =>
      b.dateIso.localeCompare(a.dateIso)
    );
    const activeDepositDays = dailyDeposits.length;
    const serialDays = dailyDeposits.filter((d) => d.count >= config.serialMinDailyCount).length;

    let maxDailyDepositSum = 0;
    let maxDailyDepositCount = 0;
    let maxDailyDepositDate = '';
    for (const day of dailyDeposits) {
      if (day.total > maxDailyDepositSum) {
        maxDailyDepositSum = day.total;
        maxDailyDepositDate = day.dateIso;
      }
      if (day.count > maxDailyDepositCount) {
        maxDailyDepositCount = day.count;
      }
    }

    const isSerialDepositor = serialDays > 0;
    const avgDeposit = depositCount > 0 ? totalDeposit / depositCount : 0;
    const medianDeposit = median(depositAmounts);

    // Average cadence between active deposit days
    let avgDaysBetweenDepositDays: number | null = null;
    if (dailyDeposits.length >= 2) {
      const ascDays = [...dailyDeposits].reverse();
      let gapSum = 0;
      for (let i = 1; i < ascDays.length; i++) {
        gapSum += diffCalendarDays(ascDays[i - 1].dateIso, ascDays[i].dateIso);
      }
      avgDaysBetweenDepositDays = gapSum / (ascDays.length - 1);
    }

    const netLoss = totalDeposit - totalWithdraw;
    const withdrawRatioPct = totalDeposit > 0 ? (totalWithdraw / totalDeposit) * 100 : withdrawCount > 0 ? 100 : 0;
    const daysSinceLastDeposit = lastDepositTx ? diffCalendarDays(lastDepositTx.dateIso, maxIso) : null;

    const topMethods = Array.from(methodCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([m]) => m);

    // Lifecycle & behavioral segment tags
    const segments: GwSegmentTag[] = [];
    if (lastTx.type === 'Withdraw') segments.push('last_withdraw');
    if (netLoss <= 0) segments.push('net_winner');
    if (totalDeposit > 0 && withdrawRatioPct >= config.maxWithdrawRatioPct && netLoss > 0) {
      segments.push('high_withdraw_ratio');
    }
    if (depositCount === 1 && withdrawCount >= 1) segments.push('single_dep_withdrew');
    if (depositCount === 1 && withdrawCount === 0) segments.push('single_dep_no_wd');
    if (isSerialDepositor) segments.push('serial_depositor');
    if (netLoss >= config.vipLossThreshold) segments.push('vip_loss');

    const isDormant =
      daysSinceLastDeposit !== null && daysSinceLastDeposit >= config.dormantDaysThreshold;
    const isRare = depositCount > 0 && depositCount <= config.rareMaxDeposits;

    if (activeDepositDays >= 3 && isDormant && netLoss > 0 && lastTx.type !== 'Withdraw') {
      segments.push('cooling_regular');
    } else if (isRare && isDormant && netLoss > 0 && lastTx.type !== 'Withdraw') {
      segments.push('rare_dormant');
    } else if (netLoss >= config.minLossThreshold && lastTx.type !== 'Withdraw' && !isRare) {
      segments.push('steady_loser');
    }

    // --- Hard Safety Gates ---
    let blockReason: string | null = null;
    if (lastTx.type === 'Withdraw') {
      blockReason = 'Son işlemi çekim olduğu için bonus önerilmez.';
    } else if (depositCount === 0) {
      blockReason = 'Bu tarihler arasında yatırımı yok.';
    } else if (netLoss <= 0) {
      blockReason = 'Zararda değil (kârda veya başa baş).';
    } else if (depositCount === 1 && withdrawCount >= 1) {
      blockReason = 'Tek yatırım yapıp parasını çekmiş.';
    } else if (withdrawRatioPct >= config.maxWithdrawRatioPct) {
      blockReason = `Yatırdığının %${Math.round(withdrawRatioPct)}'ini zaten çekmiş (sınır %${config.maxWithdrawRatioPct}).`;
    } else if (netLoss < config.minLossThreshold) {
      blockReason = `Kaybı düşük (${formatGwAmount(netLoss)} TL, en az ${formatGwAmount(config.minLossThreshold)} TL olmalı).`;
    } else if (depositCount === 1 && withdrawCount === 0 && !config.allowSingleDepNoWd) {
      blockReason = 'Tek yatırımlı oyuncular ayarlardan kapalı.';
    }

    // --- Recommendation Formula & Session Capacity Cap ---
    const reasons: string[] = [];
    let effectiveCapSource: GwPlayerAnalysis['effectiveCapSource'] = 'single_deposit';
    let effectiveCapAmount = maxSingleDeposit * (config.singleDepositCapPct / 100);

    if (isSerialDepositor) {
      effectiveCapSource = 'serial_daily';
      effectiveCapAmount = maxDailyDepositSum * (config.serialDailyCapPct / 100);
    } else if (depositCount === 1 && withdrawCount === 0) {
      effectiveCapSource = 'single_dep_no_wd';
      effectiveCapAmount = maxSingleDeposit * (config.singleDepNoWdCapPct / 100);
    }

    let rawCalculatedBonus = 0;
    let recommendedBonus = 0;
    let maxCashout = 0;
    let tier: GwTier = 'blocked';

    if (!blockReason) {
      rawCalculatedBonus = netLoss * (config.baseLossRatePct / 100);
      reasons.push(
        `Toplam kaybı ${formatGwAmount(netLoss)} TL, bunun %${config.baseLossRatePct}'i = ${formatGwAmount(rawCalculatedBonus)} TL.`
      );

      if (isSerialDepositor && config.serialBoostPct > 0) {
        rawCalculatedBonus *= 1 + config.serialBoostPct / 100;
        reasons.push(
          `Aynı gün birden fazla yatırım yaptığı için +%${config.serialBoostPct} eklendi (${serialDays} gün, en yoğun günde ${maxDailyDepositCount} kez / ${formatGwAmount(maxDailyDepositSum)} TL).`
        );
      }

      if (isDormant && config.dormantBoostPct > 0 && daysSinceLastDeposit !== null) {
        rawCalculatedBonus *= 1 + config.dormantBoostPct / 100;
        reasons.push(
          `${daysSinceLastDeposit} gündür yatırım yapmıyor, geri döndürmek için +%${config.dormantBoostPct} eklendi.`
        );
      }

      // Apply session capacity cap (prevents giving 1K bonus to a single 1K depositor,
      // while allowing higher bonus to a 10x1K same-day serial depositor!)
      let capped = rawCalculatedBonus;
      if (capped > effectiveCapAmount) {
        capped = effectiveCapAmount;
        if (effectiveCapSource === 'serial_daily') {
          reasons.push(
            `Aynı gün en çok ${formatGwAmount(maxDailyDepositSum)} TL yatırmış; en fazla %${config.serialDailyCapPct}'i (${formatGwAmount(effectiveCapAmount)} TL) verildi.`
          );
        } else if (effectiveCapSource === 'single_dep_no_wd') {
          reasons.push(
            `Tek seferde ${formatGwAmount(maxSingleDeposit)} TL yatırmış; yüksek vermemek için en fazla %${config.singleDepNoWdCapPct}'i (${formatGwAmount(effectiveCapAmount)} TL) verildi.`
          );
        } else {
          reasons.push(
            `En yüksek tek yatırımı ${formatGwAmount(maxSingleDeposit)} TL; en fazla %${config.singleDepositCapPct}'i (${formatGwAmount(effectiveCapAmount)} TL) verildi.`
          );
        }
      }

      if (capped > config.maxBonus) {
        capped = config.maxBonus;
        effectiveCapSource = 'global_max';
        effectiveCapAmount = config.maxBonus;
        reasons.push(`En yüksek bonus sınırı ${formatGwAmount(config.maxBonus)} TL olduğu için bu tutarda bırakıldı.`);
      }

      const rounded = roundDownToStep(capped, config.roundStep);
      if (rounded < config.minBonus) {
        blockReason = `Çıkan tutar çok düşük (${formatGwAmount(rounded)} TL, en az ${formatGwAmount(config.minBonus)} TL olmalı).`;
        recommendedBonus = 0;
        maxCashout = 0;
        tier = 'review';
        reasons.push(blockReason);
      } else {
        recommendedBonus = rounded;
        maxCashout = recommendedBonus * config.cashoutMultiplier;
        reasons.push(
          `${formatGwAmount(recommendedBonus)} TL verilirse en fazla ${formatGwAmount(maxCashout)} TL çekebilir (${config.cashoutMultiplier} kat kuralı).`
        );
      }
    } else {
      reasons.push(blockReason);
    }

    // Priority Score (0–100) for ranking outreach order
    let priorityScore = 0;
    if (recommendedBonus > 0) {
      // Loss weight (0–35, logarithmic so one whale doesn't flatten everyone)
      const lossScore = clamp((Math.log10(Math.max(100, netLoss)) - 2) / 3.5, 0, 1) * 35;
      // Serial & regularity weight (0–25)
      const serialPart = isSerialDepositor ? 12 + Math.min(8, serialDays * 2) : 0;
      const cadencePart = Math.min(5, activeDepositDays);
      const engagementScore = Math.min(25, serialPart + cadencePart);
      // Dormancy / win-back urgency (0–25)
      let dormancyScore = 8;
      if (daysSinceLastDeposit !== null) {
        if (daysSinceLastDeposit >= 5 && daysSinceLastDeposit <= 16) dormancyScore = 25;
        else if (daysSinceLastDeposit > 16) dormancyScore = 20;
        else if (daysSinceLastDeposit >= 2) dormancyScore = 15;
        else dormancyScore = 10;
      }
      // Loss severity / low withdrawal ratio (0–15)
      const severityScore = clamp(1 - withdrawRatioPct / 100, 0, 1) * 15;
      priorityScore = Math.round(clamp(lossScore + engagementScore + dormancyScore + severityScore, 1, 100));

      if (
        priorityScore >= 70 ||
        netLoss >= config.vipLossThreshold ||
        segments.includes('cooling_regular')
      ) {
        tier = 'high';
      } else if (priorityScore >= 45 || isSerialDepositor) {
        tier = 'recommended';
      } else {
        tier = 'review';
      }
    }

    players.push({
      userKey,
      loginName,
      email,
      primaryAgent,
      totalDeposit,
      totalWithdraw,
      netLoss,
      withdrawRatioPct,
      depositCount,
      withdrawCount,
      directDepositCount,
      directWithdrawCount,
      activeDepositDays,
      avgDeposit,
      medianDeposit,
      maxSingleDeposit,
      maxDailyDepositSum,
      maxDailyDepositCount,
      maxDailyDepositDate,
      serialDays,
      isSerialDepositor,
      avgDaysBetweenDepositDays,
      lastTxType: lastTx.type,
      lastTxDate: lastTx.dateTimeLabel,
      lastTxIso: lastTx.dateIso,
      lastTxTimestamp: lastTx.timestamp,
      lastDepositDate: lastDepositTx?.dateTimeLabel ?? null,
      lastDepositIso: lastDepositTx?.dateIso ?? null,
      lastWithdrawDate: lastWithdrawTx?.dateTimeLabel ?? null,
      daysSinceLastDeposit,
      dailyDeposits,
      topMethods,
      tier,
      blockReason,
      segments,
      effectiveCapSource,
      effectiveCapAmount,
      rawCalculatedBonus,
      recommendedBonus,
      maxCashout,
      priorityScore,
      reasons,
    });
  }

  // Default sort: priority score desc, then net loss desc
  players.sort((a, b) => b.priorityScore - a.priorityScore || b.netLoss - a.netLoss);

  const eligiblePlayers = players.filter((p) => p.recommendedBonus > 0);
  const summary: GwAnalysisSummary = {
    dateRangeStartIso: minIso,
    dateRangeEndIso: maxIso,
    dateRangeStartLabel: formatIsoToTrDate(minIso),
    dateRangeEndLabel: formatIsoToTrDate(maxIso),
    spanDays,
    totalTransactions: allTx.length,
    totalDepositRows,
    totalWithdrawRows,
    totalDepositAmount,
    totalWithdrawAmount,
    totalNetLoss: totalDepositAmount - totalWithdrawAmount,
    fixedHour24Count,
    duplicateRowsRemoved,
    skippedRows,
    uniqueUsers: players.length,
    eligibleCount: eligiblePlayers.length,
    highPriorityCount: players.filter((p) => p.tier === 'high').length,
    blockedLastWithdrawCount: players.filter((p) => p.lastTxType === 'Withdraw').length,
    serialDepositorCount: players.filter((p) => p.isSerialDepositor).length,
    singleDepNoWdCount: players.filter((p) => p.segments.includes('single_dep_no_wd')).length,
    singleDepWithdrewCount: players.filter((p) => p.segments.includes('single_dep_withdrew')).length,
    rareDormantCount: players.filter((p) => p.segments.includes('rare_dormant')).length,
    coolingRegularCount: players.filter((p) => p.segments.includes('cooling_regular')).length,
    totalRecommendedBonus: eligiblePlayers.reduce((sum, p) => sum + p.recommendedBonus, 0),
    totalMaxCashoutExposure: eligiblePlayers.reduce((sum, p) => sum + p.maxCashout, 0),
    agents: Array.from(agentSet).sort((a, b) => {
      if (a === 'Atanmamış') return 1;
      if (b === 'Atanmamış') return -1;
      return a.localeCompare(b, 'tr-TR');
    }),
  };

  return { summary, players };
}

export const SEGMENT_LABELS: Record<GwSegmentTag, string> = {
  last_withdraw: 'Son İşlem Çekim',
  net_winner: 'Kârda / Başa Baş',
  high_withdraw_ratio: 'Çoğunu Çekmiş',
  single_dep_withdrew: 'Tek Yatırım · Çekti',
  single_dep_no_wd: 'Tek Yatırım · Çekmedi',
  cooling_regular: 'Eskiden Aktifti · Durdu',
  rare_dormant: 'Seyrek / Gelmiyor',
  serial_depositor: 'Seri Yatırımcı',
  vip_loss: 'Yüksek Kayıp',
  steady_loser: 'Düzenli Kayıp',
};

function escapeCsvCell(value: string | number): string {
  const s = String(value);
  if (s.includes(';') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Exports analyzed players as a semicolon-separated UTF-8 BOM CSV for Turkish Excel.
 */
export function buildGwCsv(players: GwPlayerAnalysis[]): string {
  const headers = [
    'Oyuncu',
    'E-posta',
    'Temsilci',
    'Öncelik Skoru',
    'Önerilen GW (TL)',
    'Maks Çekim (3x TL)',
    'Toplam Yatırım (TL)',
    'Yatırım Adedi',
    'Toplam Çekim (TL)',
    'Çekim Adedi',
    'Net Kayıp (TL)',
    'Çekim Oranı (%)',
    'Aktif Gün',
    'Seri Gün Sayısı',
    'Maks Aynı Gün Yatırım (Adet)',
    'Maks Aynı Gün Toplam (TL)',
    'En Yüksek Tek Yatırım (TL)',
    'Ortalama Yatırım (TL)',
    'Son İşlem Tipi',
    'Son İşlem Tarihi',
    'Son Yatırımdan Geçen Gün',
    'Etiketler',
    'Gerekçe / Not',
  ];

  const lines = [headers.map(escapeCsvCell).join(';')];
  for (const p of players) {
    lines.push(
      [
        p.loginName,
        p.email,
        p.primaryAgent,
        p.priorityScore,
        p.recommendedBonus,
        p.maxCashout,
        Math.round(p.totalDeposit),
        p.depositCount,
        Math.round(p.totalWithdraw),
        p.withdrawCount,
        Math.round(p.netLoss),
        Math.round(p.withdrawRatioPct),
        p.activeDepositDays,
        p.serialDays,
        p.maxDailyDepositCount,
        Math.round(p.maxDailyDepositSum),
        Math.round(p.maxSingleDeposit),
        Math.round(p.avgDeposit),
        p.lastTxType === 'Withdraw' ? 'Çekim' : 'Yatırım',
        p.lastTxDate,
        p.daysSinceLastDeposit ?? '',
        p.segments.map((s) => SEGMENT_LABELS[s]).join(', '),
        p.reasons.join(' | '),
      ]
        .map(escapeCsvCell)
        .join(';')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

function formatAtHandle(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  return clean.startsWith('@') ? clean : `@${clean}`;
}

/**
 * Builds clean 3-column rows for GW-recommended players:
 * [@oyuncu, GW miktarı, @temsilci]
 */
export function buildGwRecommendedRows(
  players: GwPlayerAnalysis[]
): Array<[string, string | number, string]> {
  const eligible = players
    .filter((p) => p.recommendedBonus > 0)
    .sort((a, b) => b.recommendedBonus - a.recommendedBonus || b.priorityScore - a.priorityScore);

  const rows: Array<[string, string | number, string]> = [
    ['Oyuncu', 'GW Miktarı', 'Temsilci'],
  ];

  for (const p of eligible) {
    rows.push([
      p.loginName.trim(),
      p.recommendedBonus,
      p.primaryAgent === 'Atanmamış' ? 'Temsilcisiz' : formatAtHandle(p.primaryAgent),
    ]);
  }

  return rows;
}

/**
 * Downloads a real 3-column .xlsx workbook of GW-recommended players
 * in the format: @oyuncu | GW miktarı | @temsilci
 */
export function downloadGwRecommendedXlsx(
  players: GwPlayerAnalysis[],
  filename: string
): void {
  const rows = buildGwRecommendedRows(players);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 28 }, { wch: 14 }, { wch: 24 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'GW Önerilenler');
  XLSX.writeFile(wb, filename);
}

/**
 * Generates an emoji-formatted Slack message grouped by representative for GW approval.
 */
export function buildGwSlackReport(
  players: GwPlayerAnalysis[],
  summary: GwAnalysisSummary,
  cashoutMultiplier: number
): string {
  const eligible = players.filter((p) => p.recommendedBonus > 0);
  const totalBonus = eligible.reduce((s, p) => s + p.recommendedBonus, 0);
  const totalMax = eligible.reduce((s, p) => s + p.maxCashout, 0);

  const lines: string[] = [
    `🎁 *ŞANS BONUSU (GW) ÖNERİ LİSTESİ*`,
    `📅 Tarih Aralığı: *${summary.dateRangeStartLabel} – ${summary.dateRangeEndLabel}* (${summary.spanDays} gün)`,
    `👥 Uygun Oyuncu: *${eligible.length}*  |  💰 Toplam Öneri: *${formatGwAmount(totalBonus)} TL*  |  🎯 ${cashoutMultiplier}x Maks Çekim: *${formatGwAmount(totalMax)} TL*`,
    '',
  ];

  if (eligible.length === 0) {
    lines.push('Seçili filtreye göre GW önerilen oyuncu bulunamadı.');
    return lines.join('\n');
  }

  const byRep = new Map<string, GwPlayerAnalysis[]>();
  for (const p of eligible) {
    const rep = p.primaryAgent || 'Atanmamış';
    const arr = byRep.get(rep);
    if (arr) arr.push(p);
    else byRep.set(rep, [p]);
  }

  const sortedReps = Array.from(byRep.entries()).sort(([a], [b]) => {
    if (a === 'Atanmamış') return 1;
    if (b === 'Atanmamış') return -1;
    return a.localeCompare(b, 'tr-TR');
  });

  for (const [rep, list] of sortedReps) {
    const repSum = list.reduce((s, p) => s + p.recommendedBonus, 0);
    lines.push(`━━━━━━━━━━━━━━━━━━━━`);
    lines.push(`👤 *${rep === 'Atanmamış' ? 'Temsilcisi Olmayanlar' : '@' + rep}* (${list.length} kişi · ${formatGwAmount(repSum)} TL)`);
    for (const p of list) {
      const badges: string[] = [];
      if (p.isSerialDepositor) badges.push('⚡Seri');
      if (p.segments.includes('cooling_regular')) badges.push('🧊Soğuyan');
      if (p.segments.includes('single_dep_no_wd')) badges.push('1️⃣TekYat');
      if (p.segments.includes('vip_loss')) badges.push('🔥VIP');
      const badgeStr = badges.length > 0 ? ` [${badges.join(' ')}]` : '';
      lines.push(
        `• *${p.loginName}* — GW: *${formatGwAmount(p.recommendedBonus)} TL* (Maks ${formatGwAmount(p.maxCashout)} TL) · Kayıp: ${formatGwAmount(p.netLoss)} TL (${p.depositCount}Y/${p.withdrawCount}Ç)${badgeStr}`
      );
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}
