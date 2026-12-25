import * as XLSX from 'xlsx';
import {
  ClassifiedRow,
  FlowDirection,
  ParsedFileResult,
  ProcessedReport,
  ProviderGroup,
  RawTransactionRow,
  ReportSettings,
  ReportWarning,
  RoundingMode,
  SortMode,
  SummaryMetrics,
} from '../types';

/**
 * Normalizes Turkish characters and whitespace for reliable case-insensitive matching.
 */
function normalizeText(value: string): string {
  return value
    .trim()
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const TURKISH_MOJIBAKE_PAIRS: Array<[string, string]> = [
  // Lowercase Turkish (UTF-8 misread as Windows-1252 or Latin-1)
  ['\u00C5\u0178', 'ş'], // ÅŸ
  ['\u00C5\u009F', 'ş'], // Å\x9F
  ['\u00C4\u00B1', 'ı'], // Ä±
  ['\u00C3\u00A7', 'ç'], // Ã§
  ['\u00C4\u0178', 'ğ'], // ÄŸ
  ['\u00C4\u009F', 'ğ'], // Ä\x9F
  ['\u00C3\u00B6', 'ö'], // Ã¶
  ['\u00C3\u00BC', 'ü'], // Ã¼
  // Uppercase Turkish (UTF-8 misread as Windows-1252 or Latin-1)
  ['\u00C5\u017E', 'Ş'], // Åž
  ['\u00C5\u009E', 'Ş'], // Å\x9E
  ['\u00C4\u00B0', 'İ'], // Ä°
  ['\u00C3\u2021', 'Ç'], // Ã‡
  ['\u00C3\u0087', 'Ç'], // Ã\x87
  ['\u00C4\u017E', 'Ğ'], // Äž
  ['\u00C4\u009E', 'Ğ'], // Ä\x9E
  ['\u00C3\u2013', 'Ö'], // Ã–
  ['\u00C3\u0096', 'Ö'], // Ã\x96
  ['\u00C3\u0153', 'Ü'], // Ãœ
  ['\u00C3\u009C', 'Ü'], // Ã\x9C
  // Extra common broken symbols in TR Excel exports
  ['\u00E2\u201A\u00BA', '₺'],
  ['\u00C2\u00A0', ' '],
  ['\u00C3\u00A2', 'â'],
  ['\u00C3\u00AE', 'î'],
  ['\u00C3\u00BB', 'û'],
];

/**
 * Repairs UTF-8 Turkish text that was wrongly decoded as Latin-1 / Windows-1252
 * (e.g. "ÅŸ" -> "ş", "Ä±" -> "ı", "Ã§" -> "ç").
 */
export function fixTurkishMojibake(text: string): string {
  if (!text || !/[\u00C2-\u00C5\u00E2]/.test(text)) return text;
  let fixed = text;
  for (const [broken, clean] of TURKISH_MOJIBAKE_PAIRS) {
    if (fixed.includes(broken)) {
      fixed = fixed.split(broken).join(clean);
    }
  }
  return fixed;
}

/**
 * Decodes raw CSV/TXT bytes safely: prefers strict UTF-8, falls back to Windows-1254 (Turkish),
 * and strips any leading UTF-8 BOM.
 */
export function decodeTextBuffer(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let text = '';
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      text = new TextDecoder('windows-1254').decode(bytes);
    } catch {
      text = new TextDecoder('utf-8').decode(bytes);
    }
  }
  return fixTurkishMojibake(text.replace(/^\uFEFF/, ''));
}

/**
 * Parses numeric values from CSV/XLSX cells, supporting both US (1234.56 / 1,234.56)
 * and TR (1.234,56) formatting.
 */
export function parseNumber(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (raw == null) return 0;

  let text = String(raw).trim();
  if (!text) return 0;

  // Strip currency symbols and spaces
  text = text.replace(/[₺$€£\s]/g, '');

  const hasComma = text.includes(',');
  const hasDot = text.includes('.');

  if (hasComma && hasDot) {
    // Whichever appears last is the decimal separator
    if (text.lastIndexOf(',') > text.lastIndexOf('.')) {
      text = text.replace(/\./g, '').replace(',', '.');
    } else {
      text = text.replace(/,/g, '');
    }
  } else if (hasComma && !hasDot) {
    // Could be decimal comma (123,45) or thousands comma (1,234,567)
    const parts = text.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      text = text.replace(',', '.');
    } else {
      text = text.replace(/,/g, '');
    }
  }

  const num = Number(text);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Robustly splits a CSV text into a 2D array of string cells, handling quotes,
 * UTF-8 BOM, and auto-detecting comma vs semicolon delimiter.
 */
function parseCsvToGrid(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/);

  // Detect delimiter from first non-empty lines
  let commaCount = 0;
  let semicolonCount = 0;
  let tabCount = 0;
  for (const line of lines.slice(0, 10)) {
    if (!line.trim()) continue;
    commaCount += (line.match(/,/g) || []).length;
    semicolonCount += (line.match(/;/g) || []).length;
    tabCount += (line.match(/\t/g) || []).length;
  }

  const delimiter =
    semicolonCount > commaCount && semicolonCount >= tabCount
      ? ';'
      : tabCount > commaCount && tabCount > semicolonCount
        ? '\t'
        : ',';

  const rows: string[][] = [];
  for (const line of lines) {
    if (!line.trim()) {
      rows.push([]);
      continue;
    }

    const cells: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    rows.push(cells);
  }

  return rows;
}

/**
 * Extracts summary header metrics and transaction rows from any 2D spreadsheet grid.
 */
function extractFromGrid(
  grid: string[][],
  fileName: string,
  fileSize: number
): ParsedFileResult {
  const summary: SummaryMetrics = {};
  const rows: RawTransactionRow[] = [];

  // 1. Attempt to locate the summary header row (TOTAL IN, TOTAL IN DEPOSIT, ...)
  for (let i = 0; i < Math.min(grid.length, 15); i++) {
    const header = grid[i].map((c) => normalizeText(String(c ?? '')));
    if (header.includes('total in') || header.includes('total in deposit')) {
      const valueRow = grid[i + 1] ?? [];
      const getVal = (name: string): number | undefined => {
        const idx = header.indexOf(name);
        if (idx === -1 || valueRow[idx] == null || String(valueRow[idx]).trim() === '') {
          return undefined;
        }
        return parseNumber(valueRow[idx]);
      };

      summary.totalIn = getVal('total in');
      summary.totalInDeposit = getVal('total in deposit');
      summary.totalInOthers = getVal('total in others');
      summary.totalOut = getVal('total out');
      summary.totalOutWithdraw = getVal('total out withdraw');
      summary.totalOutOthers = getVal('total out others');
      summary.profit = getVal('profit');
      summary.fee = getVal('fee');
      summary.lastProfit = getVal('last profit');
      summary.lastProfitPayment = getVal('last profit payment');
      summary.lastProfitOthers = getVal('last profit others');
      break;
    }
  }

  // 2. Locate the detail table header row (TITLE, IN, OUT, PROFIT)
  let detailHeaderIdx = -1;
  let titleCol = -1;
  let inCol = -1;
  let outCol = -1;
  let profitCol = -1;

  for (let i = 0; i < grid.length; i++) {
    const row = grid[i].map((c) => normalizeText(String(c ?? '')));
    const tIdx = row.findIndex((c) => c === 'title' || c === 'başlık' || c === 'açıklama' || c === 'description' || c === 'method' || c === 'payment');
    const iIdx = row.findIndex((c) => c === 'in' || c === 'giriş' || c === 'deposit' || c === 'yatırım');
    const oIdx = row.findIndex((c) => c === 'out' || c === 'çıkış' || c === 'withdraw' || c === 'çekim');
    const pIdx = row.findIndex((c) => c === 'profit' || c === 'net' || c === 'kar' || c === 'kâr');

    if (tIdx !== -1 && (iIdx !== -1 || oIdx !== -1)) {
      detailHeaderIdx = i;
      titleCol = tIdx;
      inCol = iIdx;
      outCol = oIdx;
      profitCol = pIdx;
      break;
    }
  }

  if (detailHeaderIdx === -1) {
    throw new Error(
      'Dosyada beklenen başlık satırı (TITLE, IN, OUT, PROFIT) bulunamadı. Lütfen panelden indirilen CSV veya Excel dosyasını kontrol edin.'
    );
  }

  for (let i = detailHeaderIdx + 1; i < grid.length; i++) {
    const row = grid[i];
    if (!row || row.length === 0) continue;

    const title = String(row[titleCol] ?? '').trim();
    if (!title) continue;

    const inAmount = inCol !== -1 ? parseNumber(row[inCol]) : 0;
    const outAmount = outCol !== -1 ? parseNumber(row[outCol]) : 0;
    const profit =
      profitCol !== -1 ? parseNumber(row[profitCol]) : inAmount + outAmount;

    rows.push({
      id: `row-${i}-${title.slice(0, 12)}`,
      rowIndex: i + 1,
      title,
      inAmount,
      outAmount,
      profit,
    });
  }

  if (rows.length === 0) {
    throw new Error('Dosyada işlenecek işlem satırı bulunamadı.');
  }

  return {
    fileName,
    fileSize,
    parsedAt: new Date().toISOString(),
    summary,
    rows,
  };
}

/**
 * Parses raw CSV text into a structured ParsedFileResult.
 */
export function parseCsvText(
  text: string,
  fileName: string,
  fileSize = text.length
): ParsedFileResult {
  const grid = parseCsvToGrid(text);
  return extractFromGrid(grid, fileName, fileSize);
}

/**
 * Parses an uploaded File (.csv, .xlsx, .xls) entirely client-side.
 */
export async function parseUploadedFile(file: File): Promise<ParsedFileResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';

  if (ext === 'csv' || ext === 'txt') {
    const buffer = await file.arrayBuffer();
    const text = decodeTextBuffer(buffer);
    return parseCsvText(text, file.name, file.size);
  }

  if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('Excel dosyasında çalışma sayfası bulunamadı.');
    }
    const worksheet = workbook.Sheets[firstSheetName];
    const grid = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
      header: 1,
      raw: true,
      defval: '',
    });
    const stringGrid = grid.map((r) =>
      Array.isArray(r)
        ? r.map((cell) => (cell == null ? '' : fixTurkishMojibake(String(cell))))
        : []
    );
    return extractFromGrid(stringGrid, file.name, file.size);
  }

  throw new Error(
    `Desteklenmeyen dosya türü (.${ext}). Lütfen .csv, .xlsx veya .xls dosyası yükleyin.`
  );
}

/**
 * Extracts a clean fallback provider name when no explicit rule matches.
 * e.g. "Deposit with SuperPay Bank Transfer" -> "Superpay"
 */
function autoExtractProvider(title: string): string {
  const cleaned = title
    .trim()
    .replace(/^(deposit|withdraw)\s+with\s+/i, '')
    .replace(/^(deposit|withdraw)\s+/i, '')
    .trim();

  if (!cleaned) return 'Diğer';

  const firstToken = cleaned.split(/\s+/)[0];
  return (
    firstToken.charAt(0).toLocaleUpperCase('tr-TR') +
    firstToken.slice(1).toLocaleLowerCase('tr-TR')
  );
}

/**
 * Determines direction, mapped provider name, and ignore status for each row.
 */
export function classifyRows(
  rows: RawTransactionRow[],
  settings: ReportSettings
): ClassifiedRow[] {
  return rows.map((row) => {
    const normTitle = normalizeText(row.title);

    // 1. Check ignored patterns (Deposit Other, Withdraw Other, custom ignores)
    const matchedIgnore = settings.ignoredPatterns.find(
      (p) => p.enabled && p.keyword.trim() !== '' && normTitle.includes(normalizeText(p.keyword))
    );
    if (matchedIgnore) {
      return {
        ...row,
        direction: 'ignored' as FlowDirection,
        provider: 'Yoksayıldı',
        effectiveAmount: 0,
        ignoreReason: `"${matchedIgnore.keyword}" kuralı ile hariç tutuldu`,
        isAutoDetected: false,
      };
    }

    // 2. Check optional Direct Deposit / Direct Withdraw exclusion
    const isDirect =
      normTitle === 'direct deposit' || normTitle === 'direct withdraw';
    if (isDirect && !settings.includeDirect) {
      return {
        ...row,
        direction: 'ignored' as FlowDirection,
        provider: 'Direct',
        effectiveAmount: 0,
        ignoreReason: 'Direct satırları gizlendi',
        isAutoDetected: false,
      };
    }

    // 3. Determine direction
    let direction: FlowDirection = 'unknown';
    let effectiveAmount = 0;

    if (normTitle.startsWith('deposit') || normTitle === 'direct deposit') {
      direction = 'deposit';
      effectiveAmount = row.inAmount !== 0 ? Math.abs(row.inAmount) : Math.abs(row.profit);
    } else if (normTitle.startsWith('withdraw') || normTitle === 'direct withdraw') {
      direction = 'withdraw';
      effectiveAmount = row.outAmount !== 0 ? Math.abs(row.outAmount) : Math.abs(row.profit);
    } else if (row.inAmount > 0 && row.outAmount === 0) {
      direction = 'deposit';
      effectiveAmount = Math.abs(row.inAmount);
    } else if (row.outAmount !== 0 && row.inAmount === 0) {
      direction = 'withdraw';
      effectiveAmount = Math.abs(row.outAmount);
    } else if (row.inAmount > 0) {
      direction = 'deposit';
      effectiveAmount = Math.abs(row.inAmount);
    }

    // 4. Transparent Direct Deposit / Direct Withdraw labeling (NO auto-Hayali!)
    if (normTitle === 'direct deposit') {
      const target = settings.mapDirectDepositToBankTurk
        ? settings.directDepositTarget.trim() || 'BankTürk'
        : 'Direct Deposit';
      return {
        ...row,
        direction,
        provider: target,
        effectiveAmount,
        matchedRule: settings.mapDirectDepositToBankTurk
          ? `Direct Deposit → ${target}`
          : 'Ham Direct Deposit',
        isAutoDetected: false,
      };
    }
    if (normTitle === 'direct withdraw') {
      const target = settings.directWithdrawLabel.trim() || 'BankTürk';
      return {
        ...row,
        direction,
        provider: target,
        effectiveAmount,
        matchedRule: `Direct Withdraw → ${target}`,
        isAutoDetected: false,
      };
    }

    // 5. Match mapping rules
    const matchedRule = settings.rules.find((rule) => {
      if (!rule.enabled || !rule.keyword.trim()) return false;
      const kw = normalizeText(rule.keyword);
      return rule.matchType === 'exact' ? normTitle === kw : normTitle.includes(kw);
    });

    if (matchedRule) {
      return {
        ...row,
        direction,
        provider: matchedRule.targetName.trim() || autoExtractProvider(row.title),
        effectiveAmount,
        matchedRule: matchedRule.keyword,
        isAutoDetected: false,
      };
    }

    // 6. Fallback automatic grouping
    return {
      ...row,
      direction,
      provider: autoExtractProvider(row.title),
      effectiveAmount,
      isAutoDetected: true,
    };
  });
}

function addToGroupMap(
  map: Map<string, ProviderGroup>,
  name: string,
  amount: number,
  row?: ClassifiedRow,
  isManual = false
) {
  const existing = map.get(name);
  if (existing) {
    existing.total += amount;
    if (row) {
      existing.rowCount += 1;
      existing.rows.push(row);
    }
    if (isManual) existing.isManual = true;
  } else {
    map.set(name, {
      name,
      total: amount,
      rowCount: row ? 1 : 0,
      rows: row ? [row] : [],
      isManual,
    });
  }
}

function sortGroups(
  groups: ProviderGroup[],
  sortMode: SortMode,
  templateOrder: string[],
  hayaliName = 'Hayali'
): ProviderGroup[] {
  const orderMap = new Map(
    templateOrder.map((name, idx) => [normalizeText(name), idx])
  );
  const normHayali = normalizeText(hayaliName || 'Hayali');
  const isBankTurk = (name: string) =>
    normalizeText(name).replace(/ü/g, 'u') === 'bankturk';

  return [...groups].sort((a, b) => {
    const aIsBankTurk = isBankTurk(a.name);
    const bIsBankTurk = isBankTurk(b.name);
    if (aIsBankTurk !== bIsBankTurk) return aIsBankTurk ? -1 : 1;

    const aIsHayali = normalizeText(a.name) === normHayali;
    const bIsHayali = normalizeText(b.name) === normHayali;
    if (aIsHayali !== bIsHayali) return aIsHayali ? 1 : -1;

    if (sortMode === 'amount') {
      return b.total - a.total || a.name.localeCompare(b.name, 'tr-TR');
    }
    if (sortMode === 'alpha') {
      return a.name.localeCompare(b.name, 'tr-TR');
    }
    // Template order first, then descending by amount
    const idxA = orderMap.get(normalizeText(a.name)) ?? 999;
    const idxB = orderMap.get(normalizeText(b.name)) ?? 999;
    if (idxA !== idxB) return idxA - idxB;
    return b.total - a.total;
  });
}

/**
 * Aggregates classified rows into deposit/withdraw provider groups and totals.
 */
export function buildProcessedReport(
  rows: RawTransactionRow[],
  settings: ReportSettings
): ProcessedReport {
  const classifiedRows = classifyRows(rows, settings);

  const depositMap = new Map<string, ProviderGroup>();
  const withdrawMap = new Map<string, ProviderGroup>();
  const ignoredRows: ClassifiedRow[] = [];

  let ignoredInTotal = 0;
  let ignoredOutTotal = 0;
  let directWithdrawRawAmount = 0;

  for (const row of classifiedRows) {
    if (row.direction === 'ignored') {
      ignoredRows.push(row);
      ignoredInTotal += Math.abs(row.inAmount);
      ignoredOutTotal += Math.abs(row.outAmount);
      continue;
    }

    if (row.direction === 'unknown') {
      ignoredRows.push({
        ...row,
        ignoreReason: 'Giriş/çıkış yönü belirlenemedi',
      });
      continue;
    }

    if (normalizeText(row.title) === 'direct withdraw') {
      directWithdrawRawAmount += row.effectiveAmount;
    }

    const targetMap = row.direction === 'withdraw' ? withdrawMap : depositMap;
    addToGroupMap(targetMap, row.provider, row.effectiveAmount, row);
  }

  const hayaliLabel = settings.hayaliName.trim() || 'Hayali';

  // Snapshot raw pre-adjustment balances for validation and transparency
  const rawDeposits = sortGroups(
    Array.from(depositMap.values()).map((g) => ({ ...g, rows: [...g.rows] })),
    settings.sortMode,
    settings.templateOrder,
    hayaliLabel
  );
  const rawWithdraws = sortGroups(
    Array.from(withdrawMap.values()).map((g) => ({ ...g, rows: [...g.rows] })),
    settings.sortMode,
    settings.templateOrder,
    hayaliLabel
  );

  const directWithdrawLabel = settings.directWithdrawLabel.trim() || 'BankTürk';
  let hayaliDepositTotal = 0;
  let hayaliWithdrawTotal = 0;

  // Apply explicit double-entry Hayali entries (Δ Toplam Giriş = 0, Δ Toplam Çıkış = 0, Δ Net = 0)
  for (const entry of settings.hayaliEntries) {
    const amount = Number(entry.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const depSource = entry.depositSource.trim() || settings.directDepositTarget || 'BankTürk';
    const wdSource = entry.withdrawSource.trim() || directWithdrawLabel;
    const tag = entry.source === 'whatsapp' ? 'WhatsApp' : 'Manuel';
    const noteSuffix = entry.note ? ` · ${entry.note}` : '';

    // Deposit side: deduct from depositSource, add to Hayali
    addToGroupMap(
      depositMap,
      depSource,
      -amount,
      {
        id: `hayali-dep-out-${entry.id}`,
        rowIndex: 0,
        title: `${hayaliLabel} düşümü (${tag})${noteSuffix}`,
        inAmount: -amount,
        outAmount: 0,
        profit: -amount,
        direction: 'deposit',
        provider: depSource,
        effectiveAmount: -amount,
        isAutoDetected: false,
      },
      true
    );
    addToGroupMap(
      depositMap,
      hayaliLabel,
      amount,
      {
        id: `hayali-dep-in-${entry.id}`,
        rowIndex: 0,
        title: `${depSource} kaynaklı ${hayaliLabel} (${tag})${noteSuffix}`,
        inAmount: amount,
        outAmount: 0,
        profit: amount,
        direction: 'deposit',
        provider: hayaliLabel,
        effectiveAmount: amount,
        isAutoDetected: false,
      },
      true
    );

    // Withdraw side: deduct from withdrawSource, add to Hayali
    addToGroupMap(
      withdrawMap,
      wdSource,
      -amount,
      {
        id: `hayali-wd-out-${entry.id}`,
        rowIndex: 0,
        title: `${hayaliLabel} düşümü (${tag})${noteSuffix}`,
        inAmount: 0,
        outAmount: amount,
        profit: amount,
        direction: 'withdraw',
        provider: wdSource,
        effectiveAmount: -amount,
        isAutoDetected: false,
      },
      true
    );
    addToGroupMap(
      withdrawMap,
      hayaliLabel,
      amount,
      {
        id: `hayali-wd-in-${entry.id}`,
        rowIndex: 0,
        title: `${wdSource} kaynaklı ${hayaliLabel} (${tag})${noteSuffix}`,
        inAmount: 0,
        outAmount: -amount,
        profit: -amount,
        direction: 'withdraw',
        provider: hayaliLabel,
        effectiveAmount: amount,
        isAutoDetected: false,
      },
      true
    );

    hayaliDepositTotal += amount;
    hayaliWithdrawTotal += amount;
  }

  // Apply explicit provider-to-provider transfers (Δ Toplam = 0)
  for (const adj of settings.adjustments) {
    const amount = Number(adj.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const from = adj.fromProvider.trim();
    const to = adj.toProvider.trim();
    if (!from || !to || from === to) continue;

    const targetMap = adj.direction === 'withdraw' ? withdrawMap : depositMap;
    const tag = adj.source === 'whatsapp' ? 'WhatsApp' : 'Manuel';
    const noteSuffix = adj.note ? ` · ${adj.note}` : '';

    addToGroupMap(
      targetMap,
      from,
      -amount,
      {
        id: `adj-out-${adj.id}`,
        rowIndex: 0,
        title: `Aktarım → ${to} (${tag})${noteSuffix}`,
        inAmount: adj.direction === 'deposit' ? -amount : 0,
        outAmount: adj.direction === 'withdraw' ? amount : 0,
        profit: -amount,
        direction: adj.direction,
        provider: from,
        effectiveAmount: -amount,
        isAutoDetected: false,
      },
      true
    );
    addToGroupMap(
      targetMap,
      to,
      amount,
      {
        id: `adj-in-${adj.id}`,
        rowIndex: 0,
        title: `Aktarım ← ${from} (${tag})${noteSuffix}`,
        inAmount: adj.direction === 'deposit' ? amount : 0,
        outAmount: adj.direction === 'withdraw' ? -amount : 0,
        profit: amount,
        direction: adj.direction,
        provider: to,
        effectiveAmount: amount,
        isAutoDetected: false,
      },
      true
    );
  }

  // Apply explicit deductions / exclusions (duplicate approvals, test entries, wrong member)
  let deductionDepositTotal = 0;
  let deductionWithdrawTotal = 0;

  for (const ded of settings.deductions) {
    const amount = Number(ded.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const provider = ded.provider.trim();
    if (!provider) continue;

    const tag = ded.source === 'whatsapp' ? 'WhatsApp' : 'Manuel';
    const noteSuffix = ded.note ? ` · ${ded.note}` : '';

    if (ded.direction === 'deposit' || ded.direction === 'both') {
      addToGroupMap(
        depositMap,
        provider,
        -amount,
        {
          id: `ded-dep-${ded.id}`,
          rowIndex: 0,
          title: `Düşüm / Hariç (${tag})${noteSuffix}`,
          inAmount: -amount,
          outAmount: 0,
          profit: -amount,
          direction: 'deposit',
          provider,
          effectiveAmount: -amount,
          isAutoDetected: false,
        },
        true
      );
      deductionDepositTotal += amount;
    }

    if (ded.direction === 'withdraw' || ded.direction === 'both') {
      addToGroupMap(
        withdrawMap,
        provider,
        -amount,
        {
          id: `ded-wd-${ded.id}`,
          rowIndex: 0,
          title: `Düşüm / Hariç (${tag})${noteSuffix}`,
          inAmount: 0,
          outAmount: amount,
          profit: amount,
          direction: 'withdraw',
          provider,
          effectiveAmount: -amount,
          isAutoDetected: false,
        },
        true
      );
      deductionWithdrawTotal += amount;
    }
  }

  // Generate transparent mathematical reconciliation warnings
  const warnings: ReportWarning[] = [];

  for (const group of depositMap.values()) {
    if (group.total < -0.01) {
      warnings.push({
        id: `neg-dep-${group.name}`,
        level: 'error',
        message: `Giriş tarafında "${group.name}" bakiyesi eksiye düştü (${formatAmount(group.total, settings.rounding)}). Lütfen Hayali, aktarım veya düşüm kaynağını kontrol edin.`,
      });
    }
  }
  for (const group of withdrawMap.values()) {
    if (group.total < -0.01) {
      warnings.push({
        id: `neg-wd-${group.name}`,
        level: 'error',
        message: `Çıkış tarafında "${group.name}" bakiyesi eksiye düştü (${formatAmount(group.total, settings.rounding)}). Lütfen Hayali, aktarım veya düşüm kaynağını kontrol edin.`,
      });
    }
  }

  // Compute informational reminder if Direct Withdraw rows exist inside BankTürk and Hayali < Direct Withdraw
  const remainingDirectWithdraw = Math.max(
    0,
    directWithdrawRawAmount - hayaliWithdrawTotal
  );
  const hasUnreviewedDirectWithdraw = remainingDirectWithdraw > 0.01;
  if (hasUnreviewedDirectWithdraw) {
    warnings.push({
      id: 'info-direct-withdraw',
      level: 'info',
      message: `${directWithdrawLabel} (Çıkış) içinde ${formatAmount(directWithdrawRawAmount, settings.rounding)} tutarında Direct Withdraw satırı var. Sistem otomatik Hayali eklemedi; Hayali olarak ayırmak isterseniz Müdahale & WhatsApp sekmesini kullanın.`,
    });
  }

  let deposits = Array.from(depositMap.values());
  let withdraws = Array.from(withdrawMap.values());

  if (settings.hideZeroEntries) {
    deposits = deposits.filter((g) => Math.abs(g.total) > 0.0001);
    withdraws = withdraws.filter((g) => Math.abs(g.total) > 0.0001);
  }

  deposits = sortGroups(deposits, settings.sortMode, settings.templateOrder, hayaliLabel);
  withdraws = sortGroups(withdraws, settings.sortMode, settings.templateOrder, hayaliLabel);

  const totalDeposit = deposits.reduce((acc, g) => acc + g.total, 0);
  const totalWithdraw = withdraws.reduce((acc, g) => acc + g.total, 0);
  const net = totalDeposit - totalWithdraw;

  return {
    deposits,
    withdraws,
    rawDeposits,
    rawWithdraws,
    ignoredRows,
    classifiedRows,
    totalDeposit,
    totalWithdraw,
    net,
    ignoredInTotal,
    ignoredOutTotal,
    warnings,
    hayaliDepositTotal,
    hayaliWithdrawTotal,
    deductionDepositTotal,
    deductionWithdrawTotal,
    hasUnreviewedDirectWithdraw,
    directWithdrawRawAmount,
  };
}

/**
 * Formats a numeric value using Turkish dot thousands separator according to rounding mode.
 */
export function formatAmount(value: number, rounding: RoundingMode): string {
  const safe = Number.isFinite(value) ? value : 0;

  if (rounding === 'decimals') {
    return new Intl.NumberFormat('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  }

  const adjusted = rounding === 'floor' ? Math.floor(safe) : Math.round(safe);
  return new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(adjusted);
}

/**
 * Converts YYYY-MM-DD (input[type="date"]) to DD.MM.YYYY for the TXT report.
 */
export function isoDateToTurkish(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getYesterdayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Renders the final plain-text daily report matching the user's exact template.
 */
export function generateReportText(
  report: ProcessedReport,
  settings: ReportSettings,
  isoDate: string
): string {
  const formattedDate = isoDateToTurkish(isoDate);
  const brand = settings.brandName.trim() || 'BetKazan';
  const fmt = (n: number) => formatAmount(n, settings.rounding);

  const lines: string[] = [];
  lines.push(`${brand} ${formattedDate}`);
  lines.push('');
  lines.push(`Toplam Giriş: ${fmt(report.totalDeposit)}`);
  lines.push('');

  if (report.deposits.length === 0) {
    lines.push('Giriş kaydı bulunmuyor.');
  } else {
    for (const group of report.deposits) {
      lines.push(`${group.name}: ${fmt(group.total)}`);
    }
  }

  lines.push('');
  lines.push(`Toplam Çıkış: ${fmt(report.totalWithdraw)}`);
  lines.push('');

  if (report.withdraws.length === 0) {
    lines.push('Çıkış kaydı bulunmuyor.');
  } else {
    for (const group of report.withdraws) {
      lines.push(`${group.name}: ${fmt(group.total)}`);
    }
  }

  lines.push('');
  lines.push(`Gün Sonu Net: ${fmt(report.net)}`);

  return lines.join('\n');
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildDownloadFilename(brandName: string, isoDate: string): string {
  const slug = (brandName || 'rapor')
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/[^a-z0-9ğüşıöç]+/gi, '-')
    .replace(/^-|-$/g, '');
  const datePart = isoDateToTurkish(isoDate).replace(/\./g, '-');
  return `${slug || 'rapor'}-${datePart}.txt`;
}
