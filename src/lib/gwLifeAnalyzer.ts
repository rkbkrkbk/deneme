import * as XLSX from 'xlsx';
import {
  formatGwAmount,
  formatIsoToTrDate,
  GwAlgorithmConfig,
  GwDailyDeposit,
  GwParsedFile,
  GwTransaction,
} from './gwAnalyzer';

export interface GwLifeConfig extends GwAlgorithmConfig {
  /** Minimum number of days with >= serialMinDailyCount deposits to be a serial investor */
  serialMinDays: number;
  /** Block GW if player is profitable or break-even in their entire Life history */
  blockIfLifeProfitable: boolean;
  /** Block GW if Life withdraw/deposit ratio exceeds this % */
  maxLifeWithdrawRatioPct: number;
  /** Extra conservative % boost when Life net loss >= lifeMidLossThreshold */
  lifeMidBoostPct: number;
  lifeMidLossThreshold: number;
  /** Extra conservative % boost when Life net loss >= lifeHighLossThreshold */
  lifeHighBoostPct: number;
  lifeHighLossThreshold: number;
}

export const DEFAULT_GW_LIFE_CONFIG: GwLifeConfig = {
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
  serialMinDailyCount: 4, // günlük 3'ten fazla (en az 4 yatırım)
  serialMinDays: 2, // bunu 1 günden fazla yapan (en az 2 farklı gün)
  vipLossThreshold: 25000,
  allowSingleDepNoWd: true,
  blockIfLifeProfitable: true,
  maxLifeWithdrawRatioPct: 85,
  lifeMidBoostPct: 10,
  lifeMidLossThreshold: 50000,
  lifeHighBoostPct: 20,
  lifeHighLossThreshold: 150000,
};

export interface GwMonthlyStat {
  monthKey: string; // YYYY-MM
  label: string; // e.g. "Oca 26"
  deposit: number;
  withdraw: number;
  depositCount: number;
  withdrawCount: number;
  netLoss: number;
}

export type GwLifeTrend =
  | 'new'
  | 'rising'
  | 'steady'
  | 'falling'
  | 'comeback'
  | 'dormant';

export type GwBehaviorStyle =
  | 'serial_heavy'
  | 'big_ticket'
  | 'regular_steady'
  | 'rare_visitor'
  | 'one_timer';

export type GwLifeSegment =
  | 'period_last_wd'
  | 'after_period_wd'
  | 'life_winner'
  | 'period_winner'
  | 'high_wd_ratio'
  | 'single_dep_wd'
  | 'single_dep_no_wd'
  | 'serial_period'
  | 'life_vip_loss'
  | 'falling_regular'
  | 'comeback_player'
  | 'inactive_high_life';

export interface GwPeriodTxItem {
  id: string;
  type: 'Deposit' | 'Withdraw';
  amount: number;
  dateIso: string;
  dateTimeLabel: string;
}

export interface GwLifePlayerAnalysis {
  userKey: string;
  loginName: string;
  email: string;
  primaryAgent: string;

  // Life (entire uploaded dataset, e.g. 12 months)
  lifeDeposit: number;
  lifeWithdraw: number;
  lifeNetLoss: number;
  lifeWithdrawRatioPct: number;
  lifeDepositCount: number;
  lifeWithdrawCount: number;
  lifeActiveDays: number;
  lifeActiveMonthsCount: number;
  lifeMonthlyAvgDeposit: number;
  lifeSerialDays: number;
  lifeAvgDeposit: number;
  lifeMaxSingleDeposit: number;
  lifeMaxDailyDepositSum: number;
  lifeMaxDailyDepositCount: number;
  lifeMaxDailyDepositDate: string;
  lifeFirstDepositDate: string | null;
  lifeFirstDepositIso: string | null;
  lifeLastDepositDate: string | null;
  lifeLastDepositIso: string | null;
  lifeLastWithdrawDate: string | null;
  lifeLastWithdrawAmount: number;
  lifeLastTxType: 'Deposit' | 'Withdraw';
  lifeLastTxDate: string;
  lifeLastTxIso: string;
  lifeDaysSinceLastDeposit: number | null;
  lifeAvgGapDays: number | null;
  lifeLongestGapDays: number | null;
  lifeLongestGapFromIso: string | null;
  lifeLongestGapToIso: string | null;
  longestGapOngoing: boolean;
  gap15PlusCount: number;
  gap30PlusCount: number;
  gapLabel: string;
  lifePeakHourWindow: string; // e.g. "Akşam (18:00–24:00)"
  lifePeakWeekday: string; // e.g. "Cumartesi"
  lifeTenureDays: number; // days from first tx to dataset max date
  monthly: GwMonthlyStat[];
  monthly12: GwMonthlyStat[]; // Always 12 calendar months with full Turkish names
  lifeIsSerial: boolean;
  isSerialPlayer: boolean;

  // Selected Period (focus window)
  isActiveInPeriod: boolean;
  periodDeposit: number;
  periodWithdraw: number;
  periodNetLoss: number;
  periodWithdrawRatioPct: number;
  periodDepositCount: number;
  periodWithdrawCount: number;
  periodActiveDays: number;
  periodSerialDays: number;
  periodIsSerial: boolean;
  periodAvgDeposit: number;
  periodMaxSingleDeposit: number;
  periodMaxDailyDepositSum: number;
  periodMaxDailyDepositCount: number;
  periodMaxDailyDepositDate: string;
  periodLastTxType: 'Deposit' | 'Withdraw' | null;
  periodLastTxDate: string | null;
  periodDaysSinceLastDeposit: number | null;
  periodDailyDeposits: GwDailyDeposit[];
  periodTransactions: GwPeriodTxItem[];
  afterPeriodWithdraws: GwPeriodTxItem[];
  withdrewAfterPeriodEnd: boolean;

  // Behavioral insights (factual plain Turkish)
  trend: GwLifeTrend;
  trendNote: string;
  consistencyNote: string;
  paceChangePct: number | null;
  behaviorStyle: GwBehaviorStyle;
  behaviorLabel: string;
  quickSummary: string;
  factualNotes: string[];
  segments: GwLifeSegment[];

  // Decision outputs
  tier: 'high' | 'recommended' | 'review' | 'blocked';
  blockReason: string | null;
  recommendedBonus: number;
  maxCashout: number;
  priorityScore: number; // 0-100
  reasons: string[];
}

export interface GwLifeSummary {
  dataStartIso: string;
  dataEndIso: string;
  dataStartLabel: string;
  dataEndLabel: string;
  dataSpanDays: number;
  rawStartIso: string;
  rawEndIso: string;
  depositStartIso: string;
  depositEndIso: string;
  depositStartLabel: string;
  depositEndLabel: string;
  withdrawStartIso: string;
  withdrawEndIso: string;
  withdrawStartLabel: string;
  withdrawEndLabel: string;
  overlapStartIso: string;
  overlapEndIso: string;
  overlapStartLabel: string;
  overlapEndLabel: string;
  coverageMismatchDays: number;
  hasDepositCutoff: boolean;
  hasWithdrawCutoff: boolean;
  cutoffFileNames: string[];
  wdBeforeDepositStartCount: number;
  depBeforeWithdrawStartCount: number;
  usedCommonRange: boolean;
  falseLifeWinnerRiskCount: number;
  wdOnlyPlayersCount: number;
  rangeStartIso: string;
  rangeEndIso: string;
  rangeStartLabel: string;
  rangeEndLabel: string;
  rangeSpanDays: number;
  totalRows: number;
  totalDepositRows: number;
  totalWithdrawRows: number;
  fixedHour24Count: number;
  duplicateRowsRemoved: number;
  uniqueUsersTotal: number;
  activeInPeriodCount: number;
  inactiveInPeriodCount: number;
  eligibleCount: number;
  highPriorityCount: number;
  blockedPeriodLastWdCount: number;
  blockedLifeWinnerCount: number;
  fallingRegularCount: number;
  comebackCount: number;
  inactiveHighLifeCount: number;
  periodDepositTotal: number;
  periodWithdrawTotal: number;
  periodNetLossTotal: number;
  lifeDepositTotal: number;
  lifeWithdrawTotal: number;
  lifeNetLossTotal: number;
  totalRecommendedBonus: number;
  totalMaxCashoutExposure: number;
  agents: string[];
}

export interface GwLifePreparedData {
  dataStartIso: string;
  dataEndIso: string;
  dataSpanDays: number;
  depositStartIso: string;
  depositEndIso: string;
  withdrawStartIso: string;
  withdrawEndIso: string;
  overlapStartIso: string;
  overlapEndIso: string;
  coverageMismatchDays: number;
  hasDepositCutoff: boolean;
  hasWithdrawCutoff: boolean;
  cutoffFileNames: string[];
  wdBeforeDepositStartCount: number;
  depBeforeWithdrawStartCount: number;
  totalRows: number;
  totalDepositRows: number;
  totalWithdrawRows: number;
  fixedHour24Count: number;
  duplicateRowsRemoved: number;
  byUser: Map<string, GwTransaction[]>;
}

export interface GwLifeAnalyzeOptions {
  /** Restrict Life & Period stats to the overlapping date range covered by both deposits and withdrawals */
  useCommonRange?: boolean;
}

export interface GwLifeResult {
  summary: GwLifeSummary;
  players: GwLifePlayerAnalysis[];
}

const MONTH_FULL_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

const WEEKDAY_TR = [
  'Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi',
];

function isGenericAgent(agent: string): boolean {
  const norm = agent.trim().toLowerCase();
  return !norm || norm === 'agent' || norm === 'system' || norm === 'admin' || norm === '-';
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  return Math.max(
    0,
    Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000)
  );
}

export function addDaysIso(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function monthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return `${MONTH_FULL_TR[(m - 1) % 12]} ${y}`;
}

function build12MonthTimeline(endIso: string, monthMap: Map<string, GwMonthlyStat>): GwMonthlyStat[] {
  const [endY, endM] = endIso ? endIso.split('-').map(Number) : [new Date().getFullYear(), 12];
  const result: GwMonthlyStat[] = [];
  for (let offset = 11; offset >= 0; offset--) {
    const dt = new Date(Date.UTC(endY, endM - 1 - offset, 1));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    const existing = monthMap.get(key);
    if (existing) {
      result.push({
        ...existing,
        label: MONTH_FULL_TR[m - 1],
        netLoss: existing.deposit - existing.withdraw,
      });
    } else {
      result.push({
        monthKey: key,
        label: MONTH_FULL_TR[m - 1],
        deposit: 0,
        withdraw: 0,
        depositCount: 0,
        withdrawCount: 0,
        netLoss: 0,
      });
    }
  }
  return result;
}

function roundDownToStep(value: number, step: number): number {
  if (value <= 0) return 0;
  const safe = Math.max(1, step);
  return Math.floor(value / safe) * safe;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getHourWindowLabel(hour: number): string {
  if (hour >= 0 && hour < 6) return 'Gece (00:00–06:00)';
  if (hour >= 6 && hour < 12) return 'Sabah (06:00–12:00)';
  if (hour >= 12 && hour < 18) return 'Öğlen (12:00–18:00)';
  return 'Akşam (18:00–24:00)';
}

function isLikelyExportCutoff(rowCount: number): boolean {
  return rowCount >= 9995 && rowCount % 1000 === 0;
}

/**
 * Step 1 (runs once per file upload): merges, deduplicates, sorts chronologically,
 * computes coverage/truncation diagnostics, and groups all transactions by user
 * for instant date-range re-analysis even on 12-month multi-chunk exports.
 */
export function prepareGwLifeData(parsedFiles: GwParsedFile[]): GwLifePreparedData {
  const seen = new Set<string>();
  const allTx: GwTransaction[] = [];
  let duplicateRowsRemoved = 0;
  let fixedHour24Count = 0;
  let totalDepositRows = 0;
  let totalWithdrawRows = 0;
  let hasDepositCutoff = false;
  let hasWithdrawCutoff = false;
  const cutoffFileNames: string[] = [];

  for (const file of parsedFiles) {
    fixedHour24Count += file.meta.fixedHour24Count;
    duplicateRowsRemoved += file.meta.duplicateCount;
    const hitCap = isLikelyExportCutoff(file.meta.rowCount);
    if (hitCap) {
      cutoffFileNames.push(file.meta.fileName);
      if (file.meta.depositCount > 0 || file.meta.detectedKind === 'deposit' || file.meta.detectedKind === 'mixed') {
        hasDepositCutoff = true;
      }
      if (file.meta.withdrawCount > 0 || file.meta.detectedKind === 'withdraw' || file.meta.detectedKind === 'mixed') {
        hasWithdrawCutoff = true;
      }
    }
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
      if (tx.type === 'Deposit') totalDepositRows++;
      else totalWithdrawRows++;
    }
  }

  allTx.sort((a, b) => {
    if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
    const idA = Number(a.id);
    const idB = Number(b.id);
    if (Number.isFinite(idA) && Number.isFinite(idB) && idA !== idB) return idA - idB;
    return a.id.localeCompare(b.id);
  });

  let dataStartIso = '';
  let dataEndIso = '';
  let depositStartIso = '';
  let depositEndIso = '';
  let withdrawStartIso = '';
  let withdrawEndIso = '';

  for (const tx of allTx) {
    if (!dataStartIso || tx.dateIso < dataStartIso) dataStartIso = tx.dateIso;
    if (!dataEndIso || tx.dateIso > dataEndIso) dataEndIso = tx.dateIso;
    if (tx.type === 'Deposit') {
      if (!depositStartIso || tx.dateIso < depositStartIso) depositStartIso = tx.dateIso;
      if (!depositEndIso || tx.dateIso > depositEndIso) depositEndIso = tx.dateIso;
    } else {
      if (!withdrawStartIso || tx.dateIso < withdrawStartIso) withdrawStartIso = tx.dateIso;
      if (!withdrawEndIso || tx.dateIso > withdrawEndIso) withdrawEndIso = tx.dateIso;
    }
  }

  const dataSpanDays =
    dataStartIso && dataEndIso ? diffDaysIso(dataStartIso, dataEndIso) + 1 : 0;

  let overlapStartIso = '';
  let overlapEndIso = '';
  let coverageMismatchDays = 0;
  let wdBeforeDepositStartCount = 0;
  let depBeforeWithdrawStartCount = 0;

  if (depositStartIso && withdrawStartIso) {
    overlapStartIso = depositStartIso > withdrawStartIso ? depositStartIso : withdrawStartIso;
    overlapEndIso = depositEndIso < withdrawEndIso ? depositEndIso : withdrawEndIso;
    if (overlapStartIso > overlapEndIso) {
      overlapStartIso = '';
      overlapEndIso = '';
    }
    coverageMismatchDays =
      depositStartIso > withdrawStartIso
        ? diffDaysIso(withdrawStartIso, depositStartIso)
        : diffDaysIso(depositStartIso, withdrawStartIso);

    for (const tx of allTx) {
      if (tx.type === 'Withdraw' && tx.dateIso < depositStartIso) wdBeforeDepositStartCount++;
      if (tx.type === 'Deposit' && tx.dateIso < withdrawStartIso) depBeforeWithdrawStartCount++;
    }
  }

  const byUser = new Map<string, GwTransaction[]>();
  for (const tx of allTx) {
    const arr = byUser.get(tx.userKey);
    if (arr) arr.push(tx);
    else byUser.set(tx.userKey, [tx]);
  }

  return {
    dataStartIso,
    dataEndIso,
    dataSpanDays,
    depositStartIso,
    depositEndIso,
    withdrawStartIso,
    withdrawEndIso,
    overlapStartIso,
    overlapEndIso,
    coverageMismatchDays,
    hasDepositCutoff,
    hasWithdrawCutoff,
    cutoffFileNames,
    wdBeforeDepositStartCount,
    depBeforeWithdrawStartCount,
    totalRows: allTx.length,
    totalDepositRows,
    totalWithdrawRows,
    fixedHour24Count,
    duplicateRowsRemoved,
    byUser,
  };
}

/**
 * Step 2 (fast O(N) pass): computes full Life profile + selected Focus Date Range metrics
 * and conservative Life-aware GW recommendations with 3x max cashout rule.
 */
export function analyzeGwLife(
  prepared: GwLifePreparedData,
  rangeStartIso: string,
  rangeEndIso: string,
  config: GwLifeConfig = DEFAULT_GW_LIFE_CONFIG,
  options?: GwLifeAnalyzeOptions
): GwLifeResult {
  const canUseCommonRange =
    Boolean(prepared.overlapStartIso && prepared.overlapEndIso) &&
    prepared.overlapStartIso <= prepared.overlapEndIso;
  const usedCommonRange = Boolean(options?.useCommonRange && canUseCommonRange);

  const effectiveLifeStartIso = usedCommonRange
    ? prepared.overlapStartIso
    : prepared.dataStartIso;
  const effectiveLifeEndIso = usedCommonRange
    ? prepared.overlapEndIso
    : prepared.dataEndIso;
  const effectiveLifeSpanDays =
    effectiveLifeStartIso && effectiveLifeEndIso
      ? diffDaysIso(effectiveLifeStartIso, effectiveLifeEndIso) + 1
      : 0;

  let safeStart = rangeStartIso || effectiveLifeStartIso;
  let safeEnd = rangeEndIso || effectiveLifeEndIso;
  if (effectiveLifeStartIso && safeStart < effectiveLifeStartIso) safeStart = effectiveLifeStartIso;
  if (effectiveLifeEndIso && safeEnd > effectiveLifeEndIso) safeEnd = effectiveLifeEndIso;
  if (safeEnd < safeStart) safeStart = safeEnd;
  const rangeSpanDays = safeStart && safeEnd ? diffDaysIso(safeStart, safeEnd) + 1 : 0;

  const players: GwLifePlayerAnalysis[] = [];
  const agentSet = new Set<string>();

  let periodDepositTotal = 0;
  let periodWithdrawTotal = 0;
  let lifeDepositTotal = 0;
  let lifeWithdrawTotal = 0;
  let falseLifeWinnerRiskCount = 0;
  let effectiveDepositRows = 0;
  let effectiveWithdrawRows = 0;

  for (const [userKey, rawTxs] of prepared.byUser.entries()) {
    const rawWdBeforeDepStartCount = prepared.depositStartIso
      ? rawTxs.filter((tx) => tx.type === 'Withdraw' && tx.dateIso < prepared.depositStartIso).length
      : 0;

    const txs = usedCommonRange
      ? rawTxs.filter(
          (tx) => tx.dateIso >= effectiveLifeStartIso && tx.dateIso <= effectiveLifeEndIso
        )
      : rawTxs;
    if (txs.length === 0) continue;

    const firstTx = txs[0];
    const lastTx = txs[txs.length - 1];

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

    // Accumulate Life & Period metrics in one pass
    let lifeDeposit = 0;
    let lifeWithdraw = 0;
    let lifeDepositCount = 0;
    let lifeWithdrawCount = 0;
    let lifeMaxSingleDeposit = 0;
    let lifeFirstDep: GwTransaction | null = null;
    let lifeLastDep: GwTransaction | null = null;
    let lifeLastWd: GwTransaction | null = null;
    const lifeDailyMap = new Map<string, GwDailyDeposit>();
    const monthMap = new Map<string, GwMonthlyStat>();
    const hourBuckets = [0, 0, 0, 0]; // 0-6, 6-12, 12-18, 18-24
    const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];

    let periodDeposit = 0;
    let periodWithdraw = 0;
    let periodDepositCount = 0;
    let periodWithdrawCount = 0;
    let periodMaxSingleDeposit = 0;
    let periodLastTx: GwTransaction | null = null;
    let periodLastDep: GwTransaction | null = null;
    const periodDailyMap = new Map<string, GwDailyDeposit>();
    const periodTransactions: GwPeriodTxItem[] = [];
    const afterPeriodWithdraws: GwPeriodTxItem[] = [];
    let withdrewAfterPeriodEnd = false;

    for (const tx of txs) {
      const mKey = tx.dateIso.slice(0, 7);
      let mStat = monthMap.get(mKey);
      if (!mStat) {
        mStat = {
          monthKey: mKey,
          label: monthLabel(mKey),
          deposit: 0,
          withdraw: 0,
          depositCount: 0,
          withdrawCount: 0,
          netLoss: 0,
        };
        monthMap.set(mKey, mStat);
      }

      const inPeriod = tx.dateIso >= safeStart && tx.dateIso <= safeEnd;
      if (tx.type === 'Deposit') {
        lifeDeposit += tx.amount;
        lifeDepositCount++;
        if (tx.amount > lifeMaxSingleDeposit) lifeMaxSingleDeposit = tx.amount;
        if (!lifeFirstDep) lifeFirstDep = tx;
        lifeLastDep = tx;
        mStat.deposit += tx.amount;
        mStat.depositCount++;

        const ld = lifeDailyMap.get(tx.dateIso);
        if (ld) {
          ld.count++;
          ld.total += tx.amount;
        } else {
          lifeDailyMap.set(tx.dateIso, { dateIso: tx.dateIso, count: 1, total: tx.amount });
        }

        const dt = new Date(tx.timestamp);
        const hr = dt.getHours();
        hourBuckets[Math.min(3, Math.floor(hr / 6))]++;
        weekdayCounts[dt.getDay()]++;

        if (inPeriod) {
          periodDeposit += tx.amount;
          periodDepositCount++;
          if (tx.amount > periodMaxSingleDeposit) periodMaxSingleDeposit = tx.amount;
          periodLastTx = tx;
          periodLastDep = tx;
          periodTransactions.push({
            id: tx.id,
            type: 'Deposit',
            amount: tx.amount,
            dateIso: tx.dateIso,
            dateTimeLabel: tx.dateTimeLabel,
          });
          const pd = periodDailyMap.get(tx.dateIso);
          if (pd) {
            pd.count++;
            pd.total += tx.amount;
          } else {
            periodDailyMap.set(tx.dateIso, { dateIso: tx.dateIso, count: 1, total: tx.amount });
          }
        }
      } else {
        lifeWithdraw += tx.amount;
        lifeWithdrawCount++;
        lifeLastWd = tx;
        mStat.withdraw += tx.amount;
        mStat.withdrawCount++;

        if (inPeriod) {
          periodWithdraw += tx.amount;
          periodWithdrawCount++;
          periodLastTx = tx;
          periodTransactions.push({
            id: tx.id,
            type: 'Withdraw',
            amount: tx.amount,
            dateIso: tx.dateIso,
            dateTimeLabel: tx.dateTimeLabel,
          });
        } else if (tx.dateIso > safeEnd) {
          withdrewAfterPeriodEnd = true;
          afterPeriodWithdraws.push({
            id: tx.id,
            type: 'Withdraw',
            amount: tx.amount,
            dateIso: tx.dateIso,
            dateTimeLabel: tx.dateTimeLabel,
          });
        }
      }
    }

    // Reverse so newest selected-period transactions appear first
    periodTransactions.reverse();
    afterPeriodWithdraws.reverse();

    lifeDepositTotal += lifeDeposit;
    lifeWithdrawTotal += lifeWithdraw;
    periodDepositTotal += periodDeposit;
    periodWithdrawTotal += periodWithdraw;
    effectiveDepositRows += lifeDepositCount;
    effectiveWithdrawRows += lifeWithdrawCount;

    const lifeNetLoss = lifeDeposit - lifeWithdraw;
    const lifeWithdrawRatioPct =
      lifeDeposit > 0 ? (lifeWithdraw / lifeDeposit) * 100 : lifeWithdrawCount > 0 ? 100 : 0;
    const lifeAvgDeposit = lifeDepositCount > 0 ? lifeDeposit / lifeDepositCount : 0;
    const lifeDailyArr = Array.from(lifeDailyMap.values()).sort((a, b) =>
      a.dateIso.localeCompare(b.dateIso)
    );
    const lifeActiveDays = lifeDailyArr.length;
    const lifeSerialDays = lifeDailyArr.filter((d) => d.count >= config.serialMinDailyCount).length;
    let lifeMaxDailyDepositSum = 0;
    let lifeMaxDailyDepositCount = 0;
    let lifeMaxDailyDepositDate = '';
    for (const d of lifeDailyArr) {
      if (d.total > lifeMaxDailyDepositSum) {
        lifeMaxDailyDepositSum = d.total;
        lifeMaxDailyDepositDate = d.dateIso;
      }
      if (d.count > lifeMaxDailyDepositCount) lifeMaxDailyDepositCount = d.count;
    }

    let lifeAvgGapDays: number | null = null;
    let lifeLongestGapDays: number | null = null;
    let lifeLongestGapFromIso: string | null = null;
    let lifeLongestGapToIso: string | null = null;
    let longestGapOngoing = false;
    let gap15PlusCount = 0;
    let gap30PlusCount = 0;
    if (lifeDailyArr.length >= 2) {
      let sumGap = 0;
      let maxGap = 0;
      for (let i = 1; i < lifeDailyArr.length; i++) {
        const fromIso = lifeDailyArr[i - 1].dateIso;
        const toIso = lifeDailyArr[i].dateIso;
        const g = diffDaysIso(fromIso, toIso);
        sumGap += g;
        if (g >= 15) gap15PlusCount++;
        if (g >= 30) gap30PlusCount++;
        if (g > maxGap) {
          maxGap = g;
          lifeLongestGapFromIso = fromIso;
          lifeLongestGapToIso = toIso;
        }
      }
      lifeAvgGapDays = sumGap / (lifeDailyArr.length - 1);
      lifeLongestGapDays = maxGap;
    }

    const lifeDaysSinceLastDeposit = lifeLastDep
      ? diffDaysIso(lifeLastDep.dateIso, effectiveLifeEndIso)
      : null;
    const lifeTenureDays = diffDaysIso(firstTx.dateIso, effectiveLifeEndIso) + 1;
    const isShortHistory = lifeTenureDays < 45;

    // Include trailing silence gap (from last deposit to effective dataset end) so single-deposit
    // or inactive players who vanished for months are NEVER falsely reported as "ara yok".
    if (lifeLastDep && lifeDaysSinceLastDeposit !== null && lifeDaysSinceLastDeposit > 0) {
      if (lifeDaysSinceLastDeposit >= 15) gap15PlusCount++;
      if (lifeDaysSinceLastDeposit >= 30) gap30PlusCount++;
      if (lifeLongestGapDays === null || lifeDaysSinceLastDeposit > lifeLongestGapDays) {
        lifeLongestGapDays = lifeDaysSinceLastDeposit;
        lifeLongestGapFromIso = lifeLastDep.dateIso;
        lifeLongestGapToIso = effectiveLifeEndIso;
        longestGapOngoing = true;
      }
    }

    let gapLabel = 'Yatırım yok';
    if (lifeDailyArr.length === 1) {
      if (lifeDaysSinceLastDeposit !== null && lifeDaysSinceLastDeposit >= 30) {
        gapLabel = `Tek yatırım · ${lifeDaysSinceLastDeposit}g pasif`;
      } else if (lifeDaysSinceLastDeposit !== null && lifeDaysSinceLastDeposit >= 15) {
        gapLabel = `Tek yatırım · ${lifeDaysSinceLastDeposit}g ara`;
      } else {
        gapLabel = 'Tek yatırım (yeni)';
      }
    } else if (lifeDailyArr.length >= 2) {
      if (gap30PlusCount >= 2) {
        gapLabel = `Sık uzun ara (${gap30PlusCount}× 30+g)`;
      } else if (gap30PlusCount === 1) {
        gapLabel = longestGapOngoing
          ? `Halen ${lifeLongestGapDays}g pasif`
          : '1 kez 30+ gün ara';
      } else if (gap15PlusCount >= 2) {
        gapLabel = `Ara sıra boşluk (${gap15PlusCount}× 15+g)`;
      } else if (gap15PlusCount === 1) {
        gapLabel = longestGapOngoing
          ? `Halen ${lifeLongestGapDays}g ara`
          : '1 kez 15+ gün ara';
      } else if (isShortHistory) {
        gapLabel = `Son ${lifeTenureDays}g düzenli`;
      } else if (lifeAvgGapDays !== null && lifeAvgGapDays <= 3.5) {
        gapLabel = 'Çok düzenli (15+g ara yok)';
      } else {
        gapLabel = 'Düzenli';
      }
    }

    // Peak hour & weekday
    let peakHrIdx = 0;
    for (let i = 1; i < 4; i++) if (hourBuckets[i] > hourBuckets[peakHrIdx]) peakHrIdx = i;
    let peakDayIdx = 0;
    for (let i = 1; i < 7; i++) if (weekdayCounts[i] > weekdayCounts[peakDayIdx]) peakDayIdx = i;
    const lifePeakHourWindow = lifeDepositCount > 0 ? getHourWindowLabel(peakHrIdx * 6 + 1) : '—';
    const lifePeakWeekday = lifeDepositCount > 0 ? WEEKDAY_TR[peakDayIdx] : '—';

    // Monthly arrays (active-only + full 12-month calendar timeline)
    const monthly = Array.from(monthMap.values())
      .map((m) => ({ ...m, netLoss: m.deposit - m.withdraw }))
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey));
    const monthly12 = build12MonthTimeline(effectiveLifeEndIso || safeEnd, monthMap);
    const lifeActiveMonthsCount = monthly.filter((m) => m.depositCount > 0 || m.withdrawCount > 0).length;
    const lifeMonthlyAvgDeposit =
      lifeActiveMonthsCount > 0 ? lifeDeposit / lifeActiveMonthsCount : 0;

    // Selected Period metrics
    const isActiveInPeriod = periodDepositCount > 0 || periodWithdrawCount > 0;
    const periodNetLoss = periodDeposit - periodWithdraw;
    const periodWithdrawRatioPct =
      periodDeposit > 0
        ? (periodWithdraw / periodDeposit) * 100
        : periodWithdrawCount > 0
          ? 100
          : 0;
    const periodAvgDeposit = periodDepositCount > 0 ? periodDeposit / periodDepositCount : 0;
    const periodDailyDeposits = Array.from(periodDailyMap.values()).sort((a, b) =>
      b.dateIso.localeCompare(a.dateIso)
    );
    const periodActiveDays = periodDailyDeposits.length;
    const periodSerialDays = periodDailyDeposits.filter(
      (d) => d.count >= config.serialMinDailyCount
    ).length;
    const safeMinSerialDays = Math.max(1, config.serialMinDays);
    const lifeIsSerial = lifeSerialDays >= safeMinSerialDays;
    const periodIsSerial = periodSerialDays >= safeMinSerialDays;
    const isSerialPlayer = lifeIsSerial || periodIsSerial;
    let periodMaxDailyDepositSum = 0;
    let periodMaxDailyDepositCount = 0;
    let periodMaxDailyDepositDate = '';
    for (const d of periodDailyDeposits) {
      if (d.total > periodMaxDailyDepositSum) {
        periodMaxDailyDepositSum = d.total;
        periodMaxDailyDepositDate = d.dateIso;
      }
      if (d.count > periodMaxDailyDepositCount) periodMaxDailyDepositCount = d.count;
    }
    const periodDaysSinceLastDeposit = periodLastDep
      ? diffDaysIso(periodLastDep.dateIso, safeEnd)
      : null;

    // Trend analysis (compares recent pace vs older Life pace in plain Turkish)
    let trend: GwLifeTrend = 'steady';
    let trendNote = 'Önceki dönemle benzer hızda.';
    let paceChangePct: number | null = null;
    if (!isActiveInPeriod) {
      trend = 'dormant';
      trendNote =
        lifeDaysSinceLastDeposit !== null
          ? `Seçili tarihlerde yok. En son ${lifeDaysSinceLastDeposit} gün önce yatırmış.`
          : 'Seçili tarihlerde işlem yok.';
    } else if (lifeTenureDays <= Math.max(rangeSpanDays + 7, 35) && monthly.length <= 2) {
      trend = 'new';
      trendNote = 'Yeni oyuncu (geçmişi kısa).';
    } else {
      const gapBeforePeriod =
        lifeFirstDep && periodLastDep
          ? diffDaysIso(lifeFirstDep.dateIso, safeStart)
          : 0;
      const prevTxs = txs.filter((t) => t.type === 'Deposit' && t.dateIso < safeStart);
      const lastBeforePeriod = prevTxs.length > 0 ? prevTxs[prevTxs.length - 1] : null;
      const preGap = lastBeforePeriod ? diffDaysIso(lastBeforePeriod.dateIso, safeStart) : 0;

      const comebackGapThreshold = Math.min(90, Math.max(45, Math.round((lifeAvgGapDays ?? 0) * 1.5)));
      if (lastBeforePeriod && preGap >= comebackGapThreshold && periodDepositCount > 0) {
        trend = 'comeback';
        trendNote = `${preGap} gün ara verdikten sonra geri dönmüş.`;
      } else if (gapBeforePeriod > 0 && prevTxs.length > 0) {
        const prevTotal = prevTxs.reduce((s, t) => s + t.amount, 0);
        const prevDailyPace = prevTotal / Math.max(1, gapBeforePeriod);
        const curDailyPace = periodDeposit / Math.max(1, rangeSpanDays);
        if (prevDailyPace > 0) {
          paceChangePct = Math.round(((curDailyPace - prevDailyPace) / prevDailyPace) * 100);
        }
        if (prevDailyPace > 0 && curDailyPace >= prevDailyPace * 1.35) {
          trend = 'rising';
          trendNote = `Yatırım hızı eskiye göre +%${paceChangePct ?? 0} artmış.`;
        } else if (prevDailyPace > 0 && curDailyPace <= prevDailyPace * 0.6) {
          trend = 'falling';
          trendNote = `Yatırım hızı eskiye göre %${Math.abs(paceChangePct ?? 0)} düşmüş.`;
        } else {
          trend = 'steady';
          trendNote = 'Önceki dönemle benzer hızda devam ediyor.';
        }
      }
    }

    // Before-vs-Now Consistency Check (distinguishes steady-always, regular-now/gapped-before,
    // regular-before/stopped-now, and intermittent players!)
    const olderDaily = lifeDailyArr.filter((d) => d.dateIso < safeStart);
    const periodDailyAsc = [...periodDailyDeposits].sort((a, b) => a.dateIso.localeCompare(b.dateIso));
    const afterStartDaily = lifeDailyArr.filter((d) => d.dateIso >= safeStart);

    let olderAvgGapDays: number | null = null;
    let olderGap15 = 0;
    let olderGap30 = 0;
    let olderLongestGap = 0;
    for (let i = 1; i < olderDaily.length; i++) {
      const g = diffDaysIso(olderDaily[i - 1].dateIso, olderDaily[i].dateIso);
      if (g >= 15) olderGap15++;
      if (g >= 30) olderGap30++;
      if (g > olderLongestGap) olderLongestGap = g;
    }
    if (olderDaily.length >= 2) {
      let s = 0;
      for (let i = 1; i < olderDaily.length; i++) {
        s += diffDaysIso(olderDaily[i - 1].dateIso, olderDaily[i].dateIso);
      }
      olderAvgGapDays = s / (olderDaily.length - 1);
    }
    // Bridge gap from last deposit before safeStart to first deposit >= safeStart
    if (olderDaily.length > 0 && afterStartDaily.length > 0) {
      const bridgeGap = diffDaysIso(
        olderDaily[olderDaily.length - 1].dateIso,
        afterStartDaily[0].dateIso
      );
      if (bridgeGap >= 15) olderGap15++;
      if (bridgeGap >= 30) olderGap30++;
      if (bridgeGap > olderLongestGap) olderLongestGap = bridgeGap;
    }

    let periodAvgGapDays: number | null = null;
    if (periodDailyAsc.length >= 2) {
      let s = 0;
      for (let i = 1; i < periodDailyAsc.length; i++) {
        s += diffDaysIso(periodDailyAsc[i - 1].dateIso, periodDailyAsc[i].dateIso);
      }
      periodAvgGapDays = s / (periodDailyAsc.length - 1);
    }

    const trailingGap = lifeDaysSinceLastDeposit ?? 0;
    const isCurrentlySteady =
      periodActiveDays >= 2 &&
      periodAvgGapDays !== null &&
      periodAvgGapDays <= 7 &&
      trailingGap < 15;
    const wasPreviouslySteady =
      olderDaily.length >= 3 &&
      olderAvgGapDays !== null &&
      olderAvgGapDays <= 7 &&
      olderGap30 === 0;
    const hadPriorLongGap = olderGap30 >= 1 || olderGap15 >= 1;

    let consistencyNote = '';
    if (lifeActiveDays === 0) {
      consistencyNote =
        !usedCommonRange && prepared.depositStartIso && rawWdBeforeDepStartCount > 0
          ? `Bu dosyada yatırım kaydı yok (sadece çekim görünüyor; ${formatIsoToTrDate(prepared.depositStartIso)} öncesi yatırımlar eksik olabilir).`
          : 'Bu dosyada yatırım kaydı yok (sadece çekim görünüyor).';
    } else if (lifeActiveDays === 1) {
      consistencyNote =
        trailingGap >= 15
          ? `Tek gün yatırım yapmış, ${trailingGap} gündür yeni yatırım yok.`
          : 'Tek gün yatırım yapmış (henüz yeni).';
    } else if (gap30PlusCount === 0 && gap15PlusCount === 0 && lifeActiveDays >= 3 && trailingGap < 15) {
      if (isShortHistory) {
        consistencyNote = `Son ${lifeTenureDays} gündür düzenli (${lifeActiveDays} farklı gün yatırım; dosya içi geçmişi kısa${
          prepared.hasDepositCutoff && !usedCommonRange && prepared.depositStartIso
            ? `, ${formatIsoToTrDate(prepared.depositStartIso)} öncesi yatırım dosyasında yok`
            : ''
        }).`;
      } else if (prepared.hasDepositCutoff && !usedCommonRange && prepared.depositStartIso) {
        consistencyNote = `Mevcut dosya aralığında düzenli (${formatIsoToTrDate(prepared.depositStartIso)} sonrası 15+ gün ara yok; öncesi eksik olabilir).`;
      } else if (usedCommonRange && prepared.coverageMismatchDays > 0) {
        consistencyNote = `Ortak aralıkta düzenli (${formatIsoToTrDate(effectiveLifeStartIso)} sonrası 15+ gün ara yok).`;
      } else {
        consistencyNote = 'Baştan beri düzenli (15 gün üzeri ara vermemiş).';
      }
    } else if (isCurrentlySteady && hadPriorLongGap) {
      consistencyNote = `Şimdi düzenli (${periodAvgGapDays!.toFixed(1)} günde bir) ama önceden düzensizdi (önceki en uzun ara: ${olderLongestGap} gün).`;
    } else if (wasPreviouslySteady && (trailingGap >= 15 || trend === 'falling')) {
      consistencyNote =
        trailingGap >= 15
          ? `Eskiden düzenliydi (${olderAvgGapDays!.toFixed(1)} günde bir), sonradan ara verdi (${trailingGap} gündür pasif).`
          : `Eskiden düzenliydi (${olderAvgGapDays!.toFixed(1)} günde bir), son dönemde hızı düştü.`;
    } else if (isCurrentlySteady && lifeActiveDays < 3) {
      consistencyNote = 'Yeni düzenli başlıyor (henüz geçmişi kısa).';
    } else if (gap30PlusCount >= 2 || gap15PlusCount >= 2) {
      consistencyNote = `Kesik kesik oynuyor: farklı dönemlerde ${gap15PlusCount} kez 15+ gün${
        gap30PlusCount > 0 ? `, ${gap30PlusCount} kez 30+ gün` : ''
      } ara vermiş.`;
    } else if (gap30PlusCount === 1) {
      consistencyNote = longestGapOngoing
        ? `Sonradan kopmuş: son yatırımdan beri ${lifeLongestGapDays} gündür işlem yok.`
        : `Önceden ${lifeLongestGapDays} günlük uzun ara vermiş${
            isActiveInPeriod ? ', sonra tekrar yatırmış.' : '.'
          }`;
    } else if (gap15PlusCount === 1) {
      consistencyNote = longestGapOngoing
        ? `Son dönemde ${lifeLongestGapDays} gündür ara vermiş.`
        : `Genelde düzenli ama ${lifeLongestGapDays} günlük 1 ara vermiş.`;
    } else if (trailingGap >= 15) {
      consistencyNote = `Son yatırımdan beri ${trailingGap} gündür ara vermiş.`;
    } else {
      consistencyNote = `Ortalama ${lifeAvgGapDays !== null ? lifeAvgGapDays.toFixed(1) : '—'} günde bir yatırıyor.`;
    }

    // Refine steady trend note so it never hides historical gaps or short visible history
    if (trend === 'steady' && (gap30PlusCount > 0 || gap15PlusCount > 0 || isShortHistory)) {
      trendNote = consistencyNote;
    }

    // Behavior style classification (plain Turkish, strict serial rule: >=4/day on >=2 days)
    // Never blindly label WD-only, short-history, or gapped players as "Düzenli Oyuncu"!
    let behaviorStyle: GwBehaviorStyle = 'regular_steady';
    let behaviorLabel = 'Düzenli Oyuncu';
    if (lifeDepositCount === 0 && lifeWithdrawCount > 0) {
      behaviorStyle = 'rare_visitor';
      behaviorLabel = 'Sadece Çekim';
    } else if (lifeDepositCount === 1 || lifeActiveDays === 1) {
      behaviorStyle = 'one_timer';
      behaviorLabel = 'Tek Seferlik';
    } else if (isSerialPlayer) {
      behaviorStyle = 'serial_heavy';
      behaviorLabel = 'Seri Yatırımcı';
    } else if (lifeAvgDeposit >= 5000 && lifeActiveDays >= 2) {
      behaviorStyle = 'big_ticket';
      behaviorLabel = 'Yüksek Tutarlı';
    } else if (isCurrentlySteady && hadPriorLongGap) {
      behaviorStyle = 'regular_steady';
      behaviorLabel = 'Şimdi Düzenli (Önceden Aralı)';
    } else if (wasPreviouslySteady && (trailingGap >= 15 || trend === 'falling')) {
      behaviorStyle = 'rare_visitor';
      behaviorLabel = 'Eskiden Düzenli · Ara Verdi';
    } else if (gap30PlusCount >= 1 || gap15PlusCount >= 2) {
      behaviorStyle = 'rare_visitor';
      behaviorLabel = 'Aralıklı Oyuncu';
    } else if (gap15PlusCount === 1) {
      behaviorStyle = 'regular_steady';
      behaviorLabel = longestGapOngoing ? 'Ara Verdi (15+g)' : 'Genelde Düzenli (1 Ara)';
    } else if (lifeActiveDays <= 3 && lifeTenureDays >= 30) {
      behaviorStyle = 'rare_visitor';
      behaviorLabel = 'Seyrek Gelen';
    } else if (isShortHistory) {
      behaviorStyle = 'regular_steady';
      behaviorLabel = 'Yeni Düzenli';
    }

    // Segments
    const segments: GwLifeSegment[] = [];
    if (!isActiveInPeriod) {
      if (lifeNetLoss >= config.vipLossThreshold) segments.push('inactive_high_life');
    } else {
      if (periodLastTx?.type === 'Withdraw') segments.push('period_last_wd');
      if (withdrewAfterPeriodEnd) segments.push('after_period_wd');
      if (lifeNetLoss <= 0) segments.push('life_winner');
      if (periodNetLoss <= 0) segments.push('period_winner');
      if (
        periodDeposit > 0 &&
        periodWithdrawRatioPct >= config.maxWithdrawRatioPct &&
        periodNetLoss > 0
      ) {
        segments.push('high_wd_ratio');
      }
      if (periodDepositCount === 1 && periodWithdrawCount >= 1) segments.push('single_dep_wd');
      if (periodDepositCount === 1 && periodWithdrawCount === 0) segments.push('single_dep_no_wd');
      if (isSerialPlayer) segments.push('serial_period');
      if (lifeNetLoss >= config.lifeMidLossThreshold) segments.push('life_vip_loss');
      if (trend === 'falling' && lifeActiveDays >= 5) segments.push('falling_regular');
      if (trend === 'comeback') segments.push('comeback_player');
    }

    // Track active players whose "Life'da Kârda" risk is impacted by missing deposits before depositStartIso
    const hasMissingDepositRisk =
      isActiveInPeriod &&
      periodNetLoss > 0 &&
      lifeNetLoss <= 0 &&
      !usedCommonRange &&
      rawWdBeforeDepStartCount > 0;
    if (hasMissingDepositRisk) {
      falseLifeWinnerRiskCount++;
    }

    // --- Hard Safety Gates (combining Period + Life!) ---
    let blockReason: string | null = null;
    if (!isActiveInPeriod) {
      blockReason = 'Seçili tarih aralığında işlemi yok.';
    } else if (lastTx.type === 'Withdraw') {
      blockReason = withdrewAfterPeriodEnd
        ? 'Seçili dönemden sonra çekim yapmış (son işlemi çekim).'
        : 'Son işlemi çekim olduğu için bonus önerilmez.';
    } else if (periodDepositCount === 0) {
      blockReason = 'Seçili tarihlerde yatırımı yok.';
    } else if (periodNetLoss <= 0) {
      blockReason = 'Seçili dönemde zararda değil (kârda veya başa baş).';
    } else if (config.blockIfLifeProfitable && lifeNetLoss <= 0) {
      blockReason = hasMissingDepositRisk
        ? `Bu dönemde ${formatGwAmount(periodNetLoss)} TL kaybetmiş; mevcut kayıtlarda toplam +${formatGwAmount(Math.abs(lifeNetLoss))} TL kârda görünüyor (Dikkat: ${formatIsoToTrDate(prepared.depositStartIso)} öncesi ${rawWdBeforeDepStartCount} eski çekim var, o dönemin yatırımları dosyada yok).`
        : `Bu dönemde ${formatGwAmount(periodNetLoss)} TL kaybetmiş ama toplamda (Life) +${formatGwAmount(Math.abs(lifeNetLoss))} TL kârda olduğu için önerilmedi.`;
    } else if (periodDepositCount === 1 && periodWithdrawCount >= 1) {
      blockReason = 'Seçili dönemde tek yatırım yapıp çekim yapmış.';
    } else if (periodWithdrawRatioPct >= config.maxWithdrawRatioPct) {
      blockReason = `Seçili dönemde yatırdığının %${Math.round(periodWithdrawRatioPct)}'ini çekmiş (sınır %${config.maxWithdrawRatioPct}).`;
    } else if (lifeDeposit > 0 && lifeWithdrawRatioPct >= config.maxLifeWithdrawRatioPct) {
      blockReason = `Toplamda (Life) yatırdığının %${Math.round(lifeWithdrawRatioPct)}'ini çekmiş (sınır %${config.maxLifeWithdrawRatioPct}).`;
    } else if (periodNetLoss < config.minLossThreshold) {
      blockReason = `Seçili dönem kaybı düşük (${formatGwAmount(periodNetLoss)} TL, en az ${formatGwAmount(config.minLossThreshold)} TL olmalı).`;
    } else if (periodDepositCount === 1 && periodWithdrawCount === 0 && !config.allowSingleDepNoWd) {
      blockReason = 'Tek yatırımlı oyuncular ayarlardan kapalı.';
    }

    // --- Conservative Life-Aware Calculation ---
    const reasons: string[] = [];
    let recommendedBonus = 0;
    let maxCashout = 0;
    let tier: GwLifePlayerAnalysis['tier'] = 'blocked';
    let priorityScore = 0;

    if (!blockReason) {
      let calc = periodNetLoss * (config.baseLossRatePct / 100);
      reasons.push(
        `Seçili dönem kaybı ${formatGwAmount(periodNetLoss)} TL, %${config.baseLossRatePct}'i = ${formatGwAmount(calc)} TL.`
      );

      // Life value boost (only for genuinely net-losing long-term players!)
      if (lifeNetLoss >= config.lifeHighLossThreshold && config.lifeHighBoostPct > 0) {
        calc *= 1 + config.lifeHighBoostPct / 100;
        reasons.push(
          `Toplamda (Life) ${formatGwAmount(lifeNetLoss)} TL kayıplı olduğu için +%${config.lifeHighBoostPct} eklendi.`
        );
      } else if (lifeNetLoss >= config.lifeMidLossThreshold && config.lifeMidBoostPct > 0) {
        calc *= 1 + config.lifeMidBoostPct / 100;
        reasons.push(
          `Toplamda (Life) ${formatGwAmount(lifeNetLoss)} TL kayıplı olduğu için +%${config.lifeMidBoostPct} eklendi.`
        );
      } else if (lifeNetLoss > 0) {
        reasons.push(`Toplam (Life) kaybı: ${formatGwAmount(lifeNetLoss)} TL.`);
      }

      const serialQualifiesForBoost = periodIsSerial || (lifeIsSerial && periodSerialDays >= 1);
      if (serialQualifiesForBoost && config.serialBoostPct > 0) {
        calc *= 1 + config.serialBoostPct / 100;
        reasons.push(
          `Seri yatırımcı olduğu için +%${config.serialBoostPct} eklendi (Life: ${lifeSerialDays} gün, dönem: ${periodSerialDays} gün günde ${config.serialMinDailyCount}+ yatırım).`
        );
      }

      const isDormantPeriod =
        periodDaysSinceLastDeposit !== null &&
        periodDaysSinceLastDeposit >= config.dormantDaysThreshold;
      if (isDormantPeriod && config.dormantBoostPct > 0 && periodDaysSinceLastDeposit !== null) {
        calc *= 1 + config.dormantBoostPct / 100;
        reasons.push(
          `Dönem sonuna göre ${periodDaysSinceLastDeposit} gündür yatırmıyor, geri döndürmek için +%${config.dormantBoostPct} eklendi.`
        );
      }

      // Session capacity cap (serial daily vs single deposit)
      let cap = periodMaxSingleDeposit * (config.singleDepositCapPct / 100);
      if (periodIsSerial) {
        cap = periodMaxDailyDepositSum * (config.serialDailyCapPct / 100);
        if (calc > cap) {
          calc = cap;
          reasons.push(
            `Aynı gün en çok ${formatGwAmount(periodMaxDailyDepositSum)} TL yatırmış; en fazla %${config.serialDailyCapPct}'i (${formatGwAmount(cap)} TL) verildi.`
          );
        }
      } else if (periodDepositCount === 1 && periodWithdrawCount === 0) {
        cap = periodMaxSingleDeposit * (config.singleDepNoWdCapPct / 100);
        if (calc > cap) {
          calc = cap;
          reasons.push(
            `Tek seferde ${formatGwAmount(periodMaxSingleDeposit)} TL yatırmış; en fazla %${config.singleDepNoWdCapPct}'i (${formatGwAmount(cap)} TL) verildi.`
          );
        }
      } else if (calc > cap) {
        calc = cap;
        reasons.push(
          `En yüksek tek yatırımı ${formatGwAmount(periodMaxSingleDeposit)} TL; en fazla %${config.singleDepositCapPct}'i (${formatGwAmount(cap)} TL) verildi.`
        );
      }

      if (calc > config.maxBonus) {
        calc = config.maxBonus;
        reasons.push(`En yüksek bonus sınırı ${formatGwAmount(config.maxBonus)} TL olduğu için bu tutarda bırakıldı.`);
      }

      const rounded = roundDownToStep(calc, config.roundStep);
      if (rounded < config.minBonus) {
        blockReason = `Çıkan tutar çok düşük (${formatGwAmount(rounded)} TL, en az ${formatGwAmount(config.minBonus)} TL olmalı).`;
        tier = 'review';
        reasons.push(blockReason);
      } else {
        recommendedBonus = rounded;
        maxCashout = recommendedBonus * config.cashoutMultiplier;
        reasons.push(
          `${formatGwAmount(recommendedBonus)} TL verilirse en fazla ${formatGwAmount(maxCashout)} TL çekebilir (${config.cashoutMultiplier} kat kuralı).`
        );

        // Priority Score (0-100): combines Period Loss + Life Loss + Habits + Urgency
        const periodLossPts = clamp((Math.log10(Math.max(100, periodNetLoss)) - 2) / 3.5, 0, 1) * 30;
        const lifeLossPts =
          lifeNetLoss > 0
            ? clamp((Math.log10(Math.max(100, lifeNetLoss)) - 2.5) / 3.5, 0, 1) * 25
            : 0;
        const habitPts = Math.min(20, (isSerialPlayer ? 10 : 0) + Math.min(10, Math.round(lifeActiveDays / 3)));
        const urgencyPts =
          trend === 'falling'
            ? 15
            : trend === 'comeback'
              ? 13
              : isDormantPeriod
                ? 12
                : 6;
        const severityPts = clamp(1 - lifeWithdrawRatioPct / 100, 0, 1) * 10;
        priorityScore = Math.round(
          clamp(periodLossPts + lifeLossPts + habitPts + urgencyPts + severityPts, 1, 100)
        );

        if (
          priorityScore >= 68 ||
          lifeNetLoss >= config.lifeMidLossThreshold ||
          trend === 'falling'
        ) {
          tier = 'high';
        } else if (priorityScore >= 42 || isSerialPlayer) {
          tier = 'recommended';
        } else {
          tier = 'review';
        }
      }
    } else {
      reasons.push(blockReason);
    }

    // Build strictly factual plain-Turkish summary & data notes (balanced YT/WD/Net, no marketing fluff)
    let quickSummary = '';
    if (!isActiveInPeriod) {
      quickSummary = `Seçili dönemde işlem yok · Life: ${formatGwAmount(lifeDeposit)} TL YT / ${formatGwAmount(lifeWithdraw)} TL WD / ${
        lifeNetLoss >= 0
          ? `${formatGwAmount(lifeNetLoss)} TL net kayıp`
          : `+${formatGwAmount(Math.abs(lifeNetLoss))} TL net kâr`
      } · ${lifeActiveMonthsCount} ay aktif.`;
    } else if (recommendedBonus > 0) {
      quickSummary = `${behaviorLabel} · ${gapLabel} · Dönem: ${formatGwAmount(periodDeposit)} TL YT / ${formatGwAmount(periodWithdraw)} TL WD · Life: ${formatGwAmount(lifeDeposit)} TL YT / ${formatGwAmount(lifeWithdraw)} TL WD.`;
    } else {
      quickSummary = blockReason || 'Bu dönem GW önerilmiyor.';
    }

    const factualNotes: string[] = [];
    if (consistencyNote) {
      factualNotes.push(consistencyNote);
    }
    if (!usedCommonRange && prepared.depositStartIso && rawWdBeforeDepStartCount > 0) {
      factualNotes.push(
        `Dikkat: Yatırım dosyası ${formatIsoToTrDate(prepared.depositStartIso)} tarihinde başlıyor. Bu oyuncunun o tarihten önce ${rawWdBeforeDepStartCount} çekimi görünüyor; önceki yatırımlar dosyada eksik olabilir.`
      );
    }
    if (isSerialPlayer) {
      factualNotes.push(
        `Seri yatırımcı: Life'da ${lifeSerialDays} gün (seçili dönemde ${periodSerialDays} gün) günde ${config.serialMinDailyCount}+ yatırım yapmış. En yoğun gün: ${lifeMaxDailyDepositDate ? formatIsoToTrDate(lifeMaxDailyDepositDate) : '—'} (${lifeMaxDailyDepositCount} kez / ${formatGwAmount(lifeMaxDailyDepositSum)} TL).`
      );
    } else if (lifeDepositCount >= 2) {
      factualNotes.push(
        `Seri yatırımcı değil (günlük maks ${lifeMaxDailyDepositCount} yatırım; eşik: ${config.serialMinDailyCount}+ yatırım × ${config.serialMinDays}+ gün).`
      );
    }
    if (lifeLongestGapDays !== null && lifeLongestGapFromIso && lifeLongestGapToIso) {
      factualNotes.push(
        longestGapOngoing && lifeLongestGapDays >= 15
          ? `Son yatırımdan beri ${lifeLongestGapDays} gün yatırım yapmamış (${formatIsoToTrDate(lifeLongestGapFromIso)} – ${formatIsoToTrDate(lifeLongestGapToIso)}, devam ediyor).`
          : `En uzun yatırım boşluğu: ${lifeLongestGapDays} gün (${formatIsoToTrDate(lifeLongestGapFromIso)} – ${formatIsoToTrDate(lifeLongestGapToIso)}).`
      );
    }
    if (gap30PlusCount > 0 || gap15PlusCount > 0) {
      factualNotes.push(
        `Boşluk sayıları: 15+ gün ara ${gap15PlusCount} kez · 30+ gün ara ${gap30PlusCount} kez${
          longestGapOngoing && lifeDaysSinceLastDeposit !== null && lifeDaysSinceLastDeposit >= 15
            ? ' (son boşluk devam ediyor)'
            : ''
        }.`
      );
    } else if (lifeDailyArr.length >= 2 && (lifeDaysSinceLastDeposit ?? 0) < 15) {
      factualNotes.push(
        isShortHistory || (prepared.hasDepositCutoff && !usedCommonRange)
          ? 'Mevcut dosya aralığında 15 gün veya üzerinde yatırım boşluğu görünmüyor.'
          : '15 gün veya üzerinde yatırım boşluğu vermemiş.'
      );
    }
    if (trend !== 'steady' && trend !== 'dormant') {
      factualNotes.push(trendNote);
    }
    if (withdrewAfterPeriodEnd && afterPeriodWithdraws.length > 0) {
      const afterSum = afterPeriodWithdraws.reduce((s, w) => s + w.amount, 0);
      factualNotes.push(
        `Dönem sonrası çekim: ${afterPeriodWithdraws.length} işlem / toplam ${formatGwAmount(afterSum)} TL.`
      );
    }

    players.push({
      userKey,
      loginName,
      email,
      primaryAgent,
      lifeDeposit,
      lifeWithdraw,
      lifeNetLoss,
      lifeWithdrawRatioPct,
      lifeDepositCount,
      lifeWithdrawCount,
      lifeActiveDays,
      lifeActiveMonthsCount,
      lifeMonthlyAvgDeposit,
      lifeSerialDays,
      lifeAvgDeposit,
      lifeMaxSingleDeposit,
      lifeMaxDailyDepositSum,
      lifeMaxDailyDepositCount,
      lifeMaxDailyDepositDate,
      lifeFirstDepositDate: lifeFirstDep?.dateTimeLabel ?? null,
      lifeFirstDepositIso: lifeFirstDep?.dateIso ?? null,
      lifeLastDepositDate: lifeLastDep?.dateTimeLabel ?? null,
      lifeLastDepositIso: lifeLastDep?.dateIso ?? null,
      lifeLastWithdrawDate: lifeLastWd?.dateTimeLabel ?? null,
      lifeLastWithdrawAmount: lifeLastWd?.amount ?? 0,
      lifeLastTxType: lastTx.type,
      lifeLastTxDate: lastTx.dateTimeLabel,
      lifeLastTxIso: lastTx.dateIso,
      lifeDaysSinceLastDeposit,
      lifeAvgGapDays,
      lifeLongestGapDays,
      lifeLongestGapFromIso,
      lifeLongestGapToIso,
      longestGapOngoing,
      gap15PlusCount,
      gap30PlusCount,
      gapLabel,
      lifePeakHourWindow,
      lifePeakWeekday,
      lifeTenureDays,
      monthly,
      monthly12,
      lifeIsSerial,
      isSerialPlayer,
      isActiveInPeriod,
      periodDeposit,
      periodWithdraw,
      periodNetLoss,
      periodWithdrawRatioPct,
      periodDepositCount,
      periodWithdrawCount,
      periodActiveDays,
      periodSerialDays,
      periodIsSerial,
      periodAvgDeposit,
      periodMaxSingleDeposit,
      periodMaxDailyDepositSum,
      periodMaxDailyDepositCount,
      periodMaxDailyDepositDate,
      periodLastTxType: periodLastTx?.type ?? null,
      periodLastTxDate: periodLastTx?.dateTimeLabel ?? null,
      periodDaysSinceLastDeposit,
      periodDailyDeposits,
      periodTransactions,
      afterPeriodWithdraws,
      withdrewAfterPeriodEnd,
      trend,
      trendNote,
      consistencyNote,
      paceChangePct,
      behaviorStyle,
      behaviorLabel,
      quickSummary,
      factualNotes,
      segments,
      tier,
      blockReason,
      recommendedBonus,
      maxCashout,
      priorityScore,
      reasons,
    });
  }

  players.sort((a, b) => {
    if (a.isActiveInPeriod !== b.isActiveInPeriod) return a.isActiveInPeriod ? -1 : 1;
    if (a.priorityScore !== b.priorityScore) return b.priorityScore - a.priorityScore;
    return b.lifeNetLoss - a.lifeNetLoss;
  });

  const activePlayers = players.filter((p) => p.isActiveInPeriod);
  const inactivePlayers = players.filter((p) => !p.isActiveInPeriod);
  const eligible = activePlayers.filter((p) => p.recommendedBonus > 0);
  const wdOnlyPlayersCount = players.filter(
    (p) => p.lifeDepositCount === 0 && p.lifeWithdrawCount > 0
  ).length;

  return {
    summary: {
      dataStartIso: effectiveLifeStartIso,
      dataEndIso: effectiveLifeEndIso,
      dataStartLabel: effectiveLifeStartIso ? formatIsoToTrDate(effectiveLifeStartIso) : '-',
      dataEndLabel: effectiveLifeEndIso ? formatIsoToTrDate(effectiveLifeEndIso) : '-',
      dataSpanDays: effectiveLifeSpanDays,
      rawStartIso: prepared.dataStartIso,
      rawEndIso: prepared.dataEndIso,
      depositStartIso: prepared.depositStartIso,
      depositEndIso: prepared.depositEndIso,
      depositStartLabel: prepared.depositStartIso ? formatIsoToTrDate(prepared.depositStartIso) : '-',
      depositEndLabel: prepared.depositEndIso ? formatIsoToTrDate(prepared.depositEndIso) : '-',
      withdrawStartIso: prepared.withdrawStartIso,
      withdrawEndIso: prepared.withdrawEndIso,
      withdrawStartLabel: prepared.withdrawStartIso ? formatIsoToTrDate(prepared.withdrawStartIso) : '-',
      withdrawEndLabel: prepared.withdrawEndIso ? formatIsoToTrDate(prepared.withdrawEndIso) : '-',
      overlapStartIso: prepared.overlapStartIso,
      overlapEndIso: prepared.overlapEndIso,
      overlapStartLabel: prepared.overlapStartIso ? formatIsoToTrDate(prepared.overlapStartIso) : '-',
      overlapEndLabel: prepared.overlapEndIso ? formatIsoToTrDate(prepared.overlapEndIso) : '-',
      coverageMismatchDays: prepared.coverageMismatchDays,
      hasDepositCutoff: prepared.hasDepositCutoff,
      hasWithdrawCutoff: prepared.hasWithdrawCutoff,
      cutoffFileNames: prepared.cutoffFileNames,
      wdBeforeDepositStartCount: prepared.wdBeforeDepositStartCount,
      depBeforeWithdrawStartCount: prepared.depBeforeWithdrawStartCount,
      usedCommonRange,
      falseLifeWinnerRiskCount,
      wdOnlyPlayersCount,
      rangeStartIso: safeStart,
      rangeEndIso: safeEnd,
      rangeStartLabel: safeStart ? formatIsoToTrDate(safeStart) : '-',
      rangeEndLabel: safeEnd ? formatIsoToTrDate(safeEnd) : '-',
      rangeSpanDays,
      totalRows: effectiveDepositRows + effectiveWithdrawRows,
      totalDepositRows: effectiveDepositRows,
      totalWithdrawRows: effectiveWithdrawRows,
      fixedHour24Count: prepared.fixedHour24Count,
      duplicateRowsRemoved: prepared.duplicateRowsRemoved,
      uniqueUsersTotal: players.length,
      activeInPeriodCount: activePlayers.length,
      inactiveInPeriodCount: inactivePlayers.length,
      eligibleCount: eligible.length,
      highPriorityCount: eligible.filter((p) => p.tier === 'high').length,
      blockedPeriodLastWdCount: activePlayers.filter((p) => p.lifeLastTxType === 'Withdraw').length,
      blockedLifeWinnerCount: activePlayers.filter((p) => p.periodNetLoss > 0 && p.lifeNetLoss <= 0).length,
      fallingRegularCount: activePlayers.filter((p) => p.trend === 'falling' && p.lifeActiveDays >= 5).length,
      comebackCount: activePlayers.filter((p) => p.trend === 'comeback').length,
      inactiveHighLifeCount: inactivePlayers.filter((p) => p.lifeNetLoss >= config.vipLossThreshold).length,
      periodDepositTotal,
      periodWithdrawTotal,
      periodNetLossTotal: periodDepositTotal - periodWithdrawTotal,
      lifeDepositTotal,
      lifeWithdrawTotal,
      lifeNetLossTotal: lifeDepositTotal - lifeWithdrawTotal,
      totalRecommendedBonus: eligible.reduce((s, p) => s + p.recommendedBonus, 0),
      totalMaxCashoutExposure: eligible.reduce((s, p) => s + p.maxCashout, 0),
      agents: Array.from(agentSet).sort((a, b) => {
        if (a === 'Atanmamış') return 1;
        if (b === 'Atanmamış') return -1;
        return a.localeCompare(b, 'tr-TR');
      }),
    },
    players,
  };
}

export const LIFE_SEGMENT_LABELS: Record<GwLifeSegment, string> = {
  period_last_wd: 'Son İşlem Çekim',
  after_period_wd: 'Dönem Sonrası Çekti',
  life_winner: "Life'da Kârda",
  period_winner: 'Dönemde Kârda',
  high_wd_ratio: 'Çoğunu Çekmiş',
  single_dep_wd: 'Tek Yat. · Çekti',
  single_dep_no_wd: 'Tek Yat. · Çekmedi',
  serial_period: 'Seri Yatırımcı',
  life_vip_loss: 'Life Yüksek Kayıp',
  falling_regular: 'Yatırımı Düşüyor',
  comeback_player: 'Geri Döndü',
  inactive_high_life: 'Dönem Dışı · Yüksek Life',
};

export const TREND_LABELS: Record<GwLifeTrend, string> = {
  new: 'Yeni Oyuncu',
  rising: 'Yükseliyor',
  steady: 'Sabit',
  falling: 'Düşüyor',
  comeback: 'Geri Döndü',
  dormant: 'Dönem Dışı',
};

function formatAtHandle(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  return clean.startsWith('@') ? clean : `@${clean}`;
}

/**
 * 3-column .xlsx export: oyuncu (NO @) | GW Miktarı | @temsilci
 */
export function downloadGwLifeRecommendedXlsx(
  players: GwLifePlayerAnalysis[],
  filename: string
): void {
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
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 28 }, { wch: 14 }, { wch: 24 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'GW Önerilenler');
  XLSX.writeFile(wb, filename);
}

function escapeCsvCell(value: string | number): string {
  const s = String(value);
  if (s.includes(';') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildGwLifeCsv(players: GwLifePlayerAnalysis[]): string {
  const headers = [
    'Oyuncu',
    'E-posta',
    'Temsilci',
    'Önerilen GW (TL)',
    'Maks Çekim (3x TL)',
    'Öncelik Skoru',
    'Dönem Aktif mi',
    'Dönem Yatırım (TL)',
    'Dönem YT Adet',
    'Dönem Çekim (TL)',
    'Dönem WD Adet',
    'Dönem Net Kayıp (TL)',
    'Life Yatırım (TL)',
    'Life YT Adet',
    'Life Çekim (TL)',
    'Life WD Adet',
    'Life Net Kayıp (TL)',
    'Life Çekim Oranı (%)',
    'Yatırım Alışkanlığı',
    'Durum / Trend',
    'En Çok Yatırdığı Saat',
    'En Çok Yatırdığı Gün',
    'Aktif Ay (12 Ay)',
    'Ort. Yatırım Aralığı (Gün)',
    'En Uzun Ara (Gün)',
    '15+ Gün Ara Sayısı',
    '30+ Gün Ara Sayısı',
    'Son İşlem Tipi',
    'Son İşlem Tarihi',
    'Not / Neden',
  ];
  const lines = [headers.map(escapeCsvCell).join(';')];
  for (const p of players) {
    lines.push(
      [
        p.loginName,
        p.email,
        p.primaryAgent,
        p.recommendedBonus,
        p.maxCashout,
        p.priorityScore,
        p.isActiveInPeriod ? 'Evet' : 'Hayır',
        Math.round(p.periodDeposit),
        p.periodDepositCount,
        Math.round(p.periodWithdraw),
        p.periodWithdrawCount,
        Math.round(p.periodNetLoss),
        Math.round(p.lifeDeposit),
        p.lifeDepositCount,
        Math.round(p.lifeWithdraw),
        p.lifeWithdrawCount,
        Math.round(p.lifeNetLoss),
        Math.round(p.lifeWithdrawRatioPct),
        p.behaviorLabel,
        TREND_LABELS[p.trend],
        p.lifePeakHourWindow,
        p.lifePeakWeekday,
        p.lifeActiveMonthsCount,
        p.lifeAvgGapDays !== null ? p.lifeAvgGapDays.toFixed(1) : '',
        p.lifeLongestGapDays ?? '',
        p.gap15PlusCount,
        p.gap30PlusCount,
        p.lifeLastTxType === 'Withdraw' ? 'Çekim' : 'Yatırım',
        p.lifeLastTxDate,
        p.reasons.join(' | '),
      ]
        .map(escapeCsvCell)
        .join(';')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

export function buildGwLifeSlackReport(
  players: GwLifePlayerAnalysis[],
  summary: GwLifeSummary,
  cashoutMultiplier: number
): string {
  const eligible = players.filter((p) => p.recommendedBonus > 0);
  const totalBonus = eligible.reduce((s, p) => s + p.recommendedBonus, 0);
  const totalMax = eligible.reduce((s, p) => s + p.maxCashout, 0);

  const lines: string[] = [
    `🎁 *ŞANS BONUSU (GW) — LIFE ANALİZ LİSTESİ*`,
    `📅 Seçili Dönem: *${summary.rangeStartLabel} – ${summary.rangeEndLabel}* (Life: ${summary.dataStartLabel} – ${summary.dataEndLabel})`,
    `👥 Uygun Oyuncu: *${eligible.length}*  |  💰 Toplam GW: *${formatGwAmount(totalBonus)} TL*  |  🎯 ${cashoutMultiplier}x Maks: *${formatGwAmount(totalMax)} TL*`,
    '',
  ];
  if (eligible.length === 0) {
    lines.push('Seçili filtrede GW önerilen oyuncu yok.');
    return lines.join('\n');
  }

  const byRep = new Map<string, GwLifePlayerAnalysis[]>();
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
    lines.push('━━━━━━━━━━━━━━━━━━━━');
    lines.push(
      `👤 *${rep === 'Atanmamış' ? 'Temsilcisi Olmayanlar' : '@' + rep}* (${list.length} kişi · ${formatGwAmount(repSum)} TL)`
    );
    for (const p of list) {
      lines.push(
        `• *${p.loginName}* — GW: *${formatGwAmount(p.recommendedBonus)} TL* (${cashoutMultiplier}x: ${formatGwAmount(p.maxCashout)} TL) · Dönem: ${formatGwAmount(p.periodNetLoss)} TL · Life: ${formatGwAmount(p.lifeNetLoss)} TL`
      );
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}
