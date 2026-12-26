import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  Flame,
  History,
  Info,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  formatGwAmount,
  formatIsoToTrDate,
  GwParsedFile,
  parseTransactionsFile,
} from '../lib/gwAnalyzer';
import {
  addDaysIso,
  analyzeGwLife,
  buildGwLifeCsv,
  buildGwLifeSlackReport,
  DEFAULT_GW_LIFE_CONFIG,
  downloadGwLifeRecommendedXlsx,
  GwLifeConfig,
  GwLifePlayerAnalysis,
  GwLifeTrend,
  prepareGwLifeData,
  TREND_LABELS,
} from '../lib/gwLifeAnalyzer';
import { foldAscii } from '../lib/ghostParser';

const STORAGE_KEY = 'gw_life_config_v2';

type LifeTabFilter =
  | 'eligible'
  | 'high'
  | 'falling'
  | 'comeback'
  | 'serial'
  | 'gap30'
  | 'last_wd'
  | 'life_winner'
  | 'active_all'
  | 'inactive_life';

type LifeSortKey =
  | 'priority'
  | 'bonus'
  | 'period_loss'
  | 'life_loss'
  | 'life_deposit'
  | 'life_dep_count';

function loadConfig(): GwLifeConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_GW_LIFE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<GwLifeConfig>;
    return {
      ...DEFAULT_GW_LIFE_CONFIG,
      ...parsed,
    };
  } catch {
    return DEFAULT_GW_LIFE_CONFIG;
  }
}

function triggerCsvDownload(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatCompactTl(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}M`;
  }
  if (abs >= 1_000) {
    return `${sign}${Math.round(abs / 1_000).toLocaleString('tr-TR')}B`;
  }
  return `${sign}${Math.round(abs).toLocaleString('tr-TR')}`;
}

function getKindBadge(kind: GwParsedFile['meta']['detectedKind']) {
  if (kind === 'deposit') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-[#11877b]/20 text-[#4fd1c5]">
        <ArrowDownLeft className="w-3 h-3" />
        Yatırım
      </span>
    );
  }
  if (kind === 'withdraw') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-[#c43848]/20 text-[#ff8795]">
        <ArrowUpRight className="w-3 h-3" />
        Çekim
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-[#3699ff]/20 text-[#8fc7ff]">
      Karma
    </span>
  );
}

function getTrendColorClass(trend: GwLifeTrend): string {
  switch (trend) {
    case 'rising':
      return 'text-[#5ce1da]';
    case 'falling':
      return 'text-[#ffc554]';
    case 'comeback':
      return 'text-[#c3a3ff]';
    case 'new':
      return 'text-[#8fc7ff]';
    case 'dormant':
      return 'text-[#8e90a6]';
    case 'steady':
    default:
      return 'text-[#9899ac]';
  }
}

function getWithdrawBarColor(ratioPct: number): string {
  if (ratioPct >= 100) return 'bg-[#e03e52]';
  if (ratioPct >= 70) return 'bg-[#ffa800]';
  return 'bg-[#1bc5bd]';
}

function getFileDateSpanLabel(parsed: GwParsedFile): string {
  if (parsed.transactions.length === 0) return '0 gün';
  let min = parsed.transactions[0].dateIso;
  let max = parsed.transactions[0].dateIso;
  for (const tx of parsed.transactions) {
    if (tx.dateIso < min) min = tx.dateIso;
    if (tx.dateIso > max) max = tx.dateIso;
  }
  return `${formatIsoToTrDate(min)}–${formatIsoToTrDate(max)}`;
}

function isFileLikelyCapped(parsed: GwParsedFile): boolean {
  return parsed.meta.rowCount >= 9995 && parsed.meta.rowCount % 1000 === 0;
}

function makeFileId(parsed: GwParsedFile): string {
  return `${parsed.meta.fileName}::${parsed.meta.fileSize}::${parsed.meta.rowCount}`;
}

interface NumberInputProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  hint?: string;
}

function ConfigNumberField({
  label,
  value,
  onChange,
  min = 0,
  max,
  step = 1,
  suffix,
  hint,
}: NumberInputProps) {
  return (
    <label className="block">
      <span className="block text-[11px] font-medium text-[#b5b5c3] mb-1">
        {label}
      </span>
      <div className="relative flex items-center">
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            const parsed = Number(e.target.value);
            if (!Number.isFinite(parsed)) return;
            const clamped =
              max !== undefined ? Math.min(max, Math.max(min, parsed)) : Math.max(min, parsed);
            onChange(clamped);
          }}
          className="w-full h-9 px-3 rounded-lg bg-[#151521] border border-[#323248] text-[13px] font-medium text-white tabular-nums focus:outline-none focus:border-[#3699ff] pr-10"
        />
        {suffix && (
          <span className="absolute right-2.5 text-[11px] font-semibold text-[#6c7293] pointer-events-none">
            {suffix}
          </span>
        )}
      </div>
      {hint && <span className="block text-[10px] text-[#6c7293] mt-1 leading-tight">{hint}</span>}
    </label>
  );
}

/**
 * Clean 12-month bar chart showing full Turkish month names (Ocak, Şubat, ..., Aralık).
 * Hovering or clicking any month reveals exact deposit/withdraw/net figures cleanly below.
 */
function Monthly12Chart({ p }: { p: GwLifePlayerAnalysis }) {
  const months = p.monthly12;
  const defaultActiveIdx = useMemo(() => {
    for (let i = months.length - 1; i >= 0; i--) {
      if (months[i].deposit > 0 || months[i].withdraw > 0) return i;
    }
    return months.length - 1;
  }, [months]);

  const [focusedIdx, setFocusedIdx] = useState<number>(defaultActiveIdx);

  useEffect(() => {
    setFocusedIdx(defaultActiveIdx);
  }, [p.userKey, defaultActiveIdx]);

  const maxVal = Math.max(1, ...months.map((m) => Math.max(m.deposit, m.withdraw)));
  const activeMonth = months[focusedIdx] ?? months[months.length - 1];
  const activeYear = activeMonth ? activeMonth.monthKey.slice(0, 4) : '';
  const activeCount = months.filter((m) => m.deposit > 0 || m.withdraw > 0).length;

  return (
    <div className="rounded-xl bg-[#1e1e2d] border border-[#2b2b40] p-4 flex flex-col justify-between gap-3 h-full">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[12px] font-semibold text-white">
            Aylık Hareket (Son 12 Ay)
          </div>
          <div className="text-[11px] text-[#6c7293]">
            Son 12 ayın <span className="text-[#d1d3e0] font-medium">{activeCount}</span> ayında işlem yapmış · bir aya tıklayın
          </div>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[#9899ac]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#1bc5bd]" />
            Yatırım
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#e03e52]" />
            Çekim
          </span>
        </div>
      </div>

      {/* 12 Full-Name Month Columns */}
      <div className="overflow-x-auto pb-1">
        <div className="grid grid-cols-12 gap-1.5 min-w-[540px] h-[156px] items-end pt-3 px-1 border-b border-[#2b2b40]">
          {months.map((m, idx) => {
            const hasActivity = m.deposit > 0 || m.withdraw > 0;
            const depPct = m.deposit > 0 ? Math.max(6, Math.round((m.deposit / maxVal) * 100)) : 0;
            const wdPct = m.withdraw > 0 ? Math.max(6, Math.round((m.withdraw / maxVal) * 100)) : 0;
            const isSelected = idx === focusedIdx;
            const topAmt = hasActivity ? formatCompactTl(Math.max(m.deposit, m.withdraw)) : '';

            return (
              <button
                key={m.monthKey}
                type="button"
                onMouseEnter={() => setFocusedIdx(idx)}
                onClick={(e) => {
                  e.stopPropagation();
                  setFocusedIdx(idx);
                }}
                className={`h-full flex flex-col justify-end items-center gap-1 rounded-t-lg px-0.5 pb-1.5 transition-colors ${
                  isSelected ? 'bg-[#3699ff]/12' : 'hover:bg-[#2b2b40]/50'
                }`}
              >
                <span
                  className={`text-[9px] tabular-nums leading-none h-3 ${
                    isSelected ? 'text-white font-semibold' : 'text-[#6c7293]'
                  }`}
                >
                  {topAmt}
                </span>

                <div className="w-full flex-1 flex items-end justify-center gap-0.5 min-h-[70px]">
                  {hasActivity ? (
                    <>
                      <div
                        className={`w-2.5 rounded-t-sm transition-all ${
                          isSelected ? 'bg-[#5ce1da]' : 'bg-[#1bc5bd]/85'
                        }`}
                        style={{ height: `${depPct}%` }}
                      />
                      <div
                        className={`w-2.5 rounded-t-sm transition-all ${
                          isSelected ? 'bg-[#ff8795]' : 'bg-[#e03e52]/85'
                        }`}
                        style={{ height: `${wdPct}%` }}
                      />
                    </>
                  ) : (
                    <span className="w-3 h-[2px] rounded-full bg-[#323248] mb-0.5" />
                  )}
                </div>

                <span
                  className={`text-[10px] leading-tight whitespace-nowrap ${
                    isSelected
                      ? 'text-[#8fc7ff] font-semibold'
                      : hasActivity
                        ? 'text-[#d1d3e0]'
                        : 'text-[#565674]'
                  }`}
                >
                  {m.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Focused Month Detail Strip */}
      {activeMonth && (
        <div className="rounded-lg bg-[#151521] border border-[#2b2b40] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
          <div className="font-semibold text-white">
            {activeMonth.label} {activeYear}
          </div>
          {activeMonth.deposit > 0 || activeMonth.withdraw > 0 ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-[#9899ac]">
                Yatırım:{' '}
                <strong className="text-[#5ce1da]">
                  {formatGwAmount(activeMonth.deposit)} TL
                </strong>{' '}
                <span className="text-[11px] text-[#6c7293]">({activeMonth.depositCount} kez)</span>
              </span>
              <span className="text-[#9899ac]">
                Çekim:{' '}
                <strong className="text-[#ff8795]">
                  {formatGwAmount(activeMonth.withdraw)} TL
                </strong>{' '}
                <span className="text-[11px] text-[#6c7293]">({activeMonth.withdrawCount} kez)</span>
              </span>
              <span
                className={`font-semibold ${
                  activeMonth.netLoss >= 0 ? 'text-white' : 'text-[#ffc554]'
                }`}
              >
                {activeMonth.netLoss >= 0
                  ? `${formatGwAmount(activeMonth.netLoss)} TL kayıp`
                  : `+${formatGwAmount(Math.abs(activeMonth.netLoss))} TL kâr`}
              </span>
            </div>
          ) : (
            <span className="text-[#6c7293]">Bu ayda işlem yapmamış.</span>
          )}
        </div>
      )}
    </div>
  );
}

export function GwLifeAnalyzer() {
  const slot1Ref = useRef<HTMLInputElement>(null);
  const slot2Ref = useRef<HTMLInputElement>(null);

  const [depositFiles, setDepositFiles] = useState<GwParsedFile[]>([]);
  const [withdrawFiles, setWithdrawFiles] = useState<GwParsedFile[]>([]);
  const [loadingSlot, setLoadingSlot] = useState<1 | 2 | null>(null);
  const [dragSlot, setDragSlot] = useState<1 | 2 | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [config, setConfig] = useState<GwLifeConfig>(loadConfig);
  const [showConfig, setShowConfig] = useState(false);

  const [rangeStart, setRangeStart] = useState('');
  const [rangeEnd, setRangeEnd] = useState('');
  const [useCommonRange, setUseCommonRange] = useState(false);
  const lastMismatchSigRef = useRef<string>('');

  const [tabFilter, setTabFilter] = useState<LifeTabFilter>('eligible');
  const [agentFilter, setAgentFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<LifeSortKey>('priority');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(50);
  const [copiedSlack, setCopiedSlack] = useState(false);
  const [copiedUserKey, setCopiedUserKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // ignore storage errors
    }
  }, [config]);

  const updateConfig = useCallback(<K extends keyof GwLifeConfig>(
    key: K,
    value: GwLifeConfig[K]
  ) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleUploadFiles = useCallback(async (fileList: FileList | File[], slot: 1 | 2) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;
    setLoadingSlot(slot);
    setError(null);
    try {
      const parsedBatch: GwParsedFile[] = [];
      for (const f of incoming) {
        const parsed = await parseTransactionsFile(f);
        parsedBatch.push(parsed);
      }

      const mergeUnique = (prev: GwParsedFile[], next: GwParsedFile[]) => {
        const map = new Map<string, GwParsedFile>();
        for (const item of prev) map.set(makeFileId(item), item);
        for (const item of next) map.set(makeFileId(item), item);
        return Array.from(map.values());
      };

      const toDeposit: GwParsedFile[] = [];
      const toWithdraw: GwParsedFile[] = [];
      for (const parsed of parsedBatch) {
        // Route cleanly by detected content type when unambiguous, else obey dropzone slot
        if (parsed.meta.detectedKind === 'deposit') toDeposit.push(parsed);
        else if (parsed.meta.detectedKind === 'withdraw') toWithdraw.push(parsed);
        else if (slot === 1) toDeposit.push(parsed);
        else toWithdraw.push(parsed);
      }

      if (toDeposit.length > 0) setDepositFiles((prev) => mergeUnique(prev, toDeposit));
      if (toWithdraw.length > 0) setWithdrawFiles((prev) => mergeUnique(prev, toWithdraw));

      setVisibleLimit(50);
      setExpandedKey(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dosya okunamadı.');
    } finally {
      setLoadingSlot(null);
    }
  }, []);

  const removeFile = useCallback((slot: 1 | 2, fileId: string) => {
    if (slot === 1) {
      setDepositFiles((prev) => prev.filter((item) => makeFileId(item) !== fileId));
    } else {
      setWithdrawFiles((prev) => prev.filter((item) => makeFileId(item) !== fileId));
    }
    setExpandedKey(null);
  }, []);

  const parsedFiles = useMemo(
    () => [...depositFiles, ...withdrawFiles],
    [depositFiles, withdrawFiles]
  );

  const prepared = useMemo(() => {
    if (parsedFiles.length === 0) return null;
    return prepareGwLifeData(parsedFiles);
  }, [parsedFiles]);

  // Automatically default to common overlapping range when a major coverage gap exists
  // (e.g. 10.000-row capped Deposit file vs full-year Withdraw file) so users never see
  // hundreds of false "Life'da Kârda" blocks by mistake. Users can still toggle it off.
  useEffect(() => {
    if (!prepared || !prepared.overlapStartIso || prepared.coverageMismatchDays < 30) {
      if (!prepared) {
        lastMismatchSigRef.current = '';
        setUseCommonRange(false);
      }
      return;
    }
    const sig = `${prepared.depositStartIso}|${prepared.withdrawStartIso}|${prepared.overlapStartIso}|${prepared.overlapEndIso}`;
    if (lastMismatchSigRef.current !== sig) {
      lastMismatchSigRef.current = sig;
      setUseCommonRange(
        prepared.wdBeforeDepositStartCount > 0 || prepared.depBeforeWithdrawStartCount > 0
      );
    }
  }, [prepared]);

  const boundStartIso = useMemo(() => {
    if (!prepared) return '';
    return useCommonRange && prepared.overlapStartIso
      ? prepared.overlapStartIso
      : prepared.dataStartIso;
  }, [prepared, useCommonRange]);

  const boundEndIso = useMemo(() => {
    if (!prepared) return '';
    return useCommonRange && prepared.overlapEndIso
      ? prepared.overlapEndIso
      : prepared.dataEndIso;
  }, [prepared, useCommonRange]);

  useEffect(() => {
    if (!prepared || !boundStartIso || !boundEndIso) {
      setRangeStart('');
      setRangeEnd('');
      return;
    }
    setRangeStart((prev) => {
      if (prev && prev >= boundStartIso && prev <= boundEndIso) return prev;
      const defaultStart = addDaysIso(boundEndIso, -29);
      return defaultStart > boundStartIso ? defaultStart : boundStartIso;
    });
    setRangeEnd((prev) => {
      if (prev && prev >= boundStartIso && prev <= boundEndIso) return prev;
      return boundEndIso;
    });
  }, [prepared, boundStartIso, boundEndIso]);

  const effectiveStart = useMemo(() => {
    if (!prepared || !boundStartIso || !boundEndIso) return '';
    if (!rangeStart) return boundStartIso;
    return rangeStart < boundStartIso
      ? boundStartIso
      : rangeStart > boundEndIso
        ? boundEndIso
        : rangeStart;
  }, [prepared, boundStartIso, boundEndIso, rangeStart]);

  const effectiveEnd = useMemo(() => {
    if (!prepared || !boundStartIso || !boundEndIso) return '';
    if (!rangeEnd) return boundEndIso;
    const clamped =
      rangeEnd > boundEndIso
        ? boundEndIso
        : rangeEnd < boundStartIso
          ? boundStartIso
          : rangeEnd;
    return clamped < effectiveStart ? effectiveStart : clamped;
  }, [prepared, boundStartIso, boundEndIso, rangeEnd, effectiveStart]);

  const analysis = useMemo(() => {
    if (!prepared || !effectiveStart || !effectiveEnd) return null;
    return analyzeGwLife(prepared, effectiveStart, effectiveEnd, config, {
      useCommonRange,
    });
  }, [prepared, effectiveStart, effectiveEnd, config, useCommonRange]);

  const applyPresetDays = useCallback(
    (days: number | 'all') => {
      if (!prepared || !boundStartIso || !boundEndIso) return;
      if (days === 'all') {
        setRangeStart(boundStartIso);
        setRangeEnd(boundEndIso);
      } else {
        const candidate = addDaysIso(boundEndIso, -(days - 1));
        setRangeStart(candidate > boundStartIso ? candidate : boundStartIso);
        setRangeEnd(boundEndIso);
      }
      setVisibleLimit(50);
    },
    [prepared, boundStartIso, boundEndIso]
  );

  const tabCounts = useMemo(() => {
    if (!analysis) return null;
    const active = analysis.players.filter((p) => p.isActiveInPeriod);
    return {
      eligible: analysis.summary.eligibleCount,
      high: analysis.summary.highPriorityCount,
      falling: analysis.summary.fallingRegularCount,
      comeback: analysis.summary.comebackCount,
      serial: active.filter((p) => p.isSerialPlayer).length,
      gap30: active.filter((p) => p.gap30PlusCount >= 1).length,
      last_wd: analysis.summary.blockedPeriodLastWdCount,
      life_winner: analysis.summary.blockedLifeWinnerCount,
      active_all: analysis.summary.activeInPeriodCount,
      inactive_life: analysis.summary.inactiveInPeriodCount,
    };
  }, [analysis]);

  const filteredPlayers = useMemo(() => {
    if (!analysis) return [];
    const q = foldAscii(searchQuery.trim());

    const list = analysis.players.filter((p) => {
      if (agentFilter !== 'all' && p.primaryAgent !== agentFilter) return false;
      if (q) {
        const hay = foldAscii(`${p.loginName} ${p.email} ${p.primaryAgent}`);
        if (!hay.includes(q)) return false;
      }

      if (tabFilter === 'inactive_life') return !p.isActiveInPeriod;
      if (!p.isActiveInPeriod) return false;

      switch (tabFilter) {
        case 'eligible':
          return p.recommendedBonus > 0;
        case 'high':
          return p.tier === 'high' && p.recommendedBonus > 0;
        case 'falling':
          return p.trend === 'falling' && p.lifeActiveDays >= 5;
        case 'comeback':
          return p.trend === 'comeback';
        case 'serial':
          return p.isSerialPlayer;
        case 'gap30':
          return p.gap30PlusCount >= 1;
        case 'last_wd':
          return p.lifeLastTxType === 'Withdraw';
        case 'life_winner':
          return p.periodNetLoss > 0 && p.lifeNetLoss <= 0;
        case 'active_all':
        default:
          return true;
      }
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortKey) {
        case 'bonus':
          return b.recommendedBonus - a.recommendedBonus || b.lifeNetLoss - a.lifeNetLoss;
        case 'period_loss':
          return b.periodNetLoss - a.periodNetLoss || b.lifeNetLoss - a.lifeNetLoss;
        case 'life_loss':
          return b.lifeNetLoss - a.lifeNetLoss || b.lifeDeposit - a.lifeDeposit;
        case 'life_deposit':
          return b.lifeDeposit - a.lifeDeposit || b.lifeNetLoss - a.lifeNetLoss;
        case 'life_dep_count':
          return b.lifeDepositCount - a.lifeDepositCount || b.lifeDeposit - a.lifeDeposit;
        case 'priority':
        default:
          if (tabFilter === 'inactive_life') {
            return b.lifeNetLoss - a.lifeNetLoss || b.lifeDeposit - a.lifeDeposit;
          }
          return b.priorityScore - a.priorityScore || b.lifeNetLoss - a.lifeNetLoss;
      }
    });
    return sorted;
  }, [analysis, agentFilter, searchQuery, tabFilter, sortKey]);

  const visiblePlayers = useMemo(
    () => filteredPlayers.slice(0, visibleLimit),
    [filteredPlayers, visibleLimit]
  );

  const recommendedForExport = useMemo(() => {
    if (!analysis) return [];
    return analysis.players.filter(
      (p) =>
        p.isActiveInPeriod &&
        p.recommendedBonus > 0 &&
        (agentFilter === 'all' || p.primaryAgent === agentFilter)
    );
  }, [analysis, agentFilter]);

  const handleCopyUsername = useCallback(
    async (e: React.MouseEvent, userKey: string, username: string) => {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(username);
      } catch {
        const textarea = document.createElement('textarea');
        textarea.value = username;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedUserKey(userKey);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedUserKey((curr) => (curr === userKey ? null : curr));
      }, 1500);
    },
    []
  );

  const handleCopySlack = useCallback(async () => {
    if (!analysis) return;
    const text = buildGwLifeSlackReport(filteredPlayers, analysis.summary, config.cashoutMultiplier);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedSlack(true);
    window.setTimeout(() => setCopiedSlack(false), 2000);
  }, [analysis, filteredPlayers, config.cashoutMultiplier]);

  const handleExportRecommendedXlsx = useCallback(() => {
    if (!analysis || recommendedForExport.length === 0) return;
    const filename = `gw-life-onerilenler-${analysis.summary.rangeStartIso}-${analysis.summary.rangeEndIso}.xlsx`;
    downloadGwLifeRecommendedXlsx(recommendedForExport, filename);
  }, [analysis, recommendedForExport]);

  const handleExportCsv = useCallback(() => {
    if (!analysis || filteredPlayers.length === 0) return;
    const csv = buildGwLifeCsv(filteredPlayers);
    const suffix = tabFilter === 'inactive_life' ? 'donem-disi' : 'analiz';
    const filename = `gw-life-${suffix}-${analysis.summary.rangeStartIso}-${analysis.summary.rangeEndIso}.csv`;
    triggerCsvDownload(csv, filename);
  }, [analysis, filteredPlayers, tabFilter]);

  const handleResetAll = useCallback(() => {
    setDepositFiles([]);
    setWithdrawFiles([]);
    setError(null);
    setRangeStart('');
    setRangeEnd('');
    setUseCommonRange(false);
    lastMismatchSigRef.current = '';
    setExpandedKey(null);
    setSearchQuery('');
    setAgentFilter('all');
    setTabFilter('eligible');
    setSortKey('priority');
    setVisibleLimit(50);
  }, []);

  const handleSelectTab = useCallback(
    (next: LifeTabFilter) => {
      setTabFilter(next);
      setVisibleLimit(50);
      setExpandedKey(null);
      if (next === 'inactive_life') {
        setSortKey('life_loss');
      } else if (tabFilter === 'inactive_life' && sortKey === 'life_loss') {
        setSortKey('priority');
      }
    },
    [tabFilter, sortKey]
  );

  const renderUploadSlot = (
    slot: 1 | 2,
    files: GwParsedFile[],
    label: string,
    hint: string,
    inputRef: React.RefObject<HTMLInputElement | null>
  ) => {
    const isDragging = dragSlot === slot;
    const isLoading = loadingSlot === slot;
    const totalRowsInSlot = files.reduce((s, f) => s + f.meta.rowCount, 0);

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="block text-xs font-semibold text-[#b5b5c3]">{label}</span>
          {files.length > 0 && (
            <span className="text-[11px] text-[#9899ac] tabular-nums">
              {files.length} dosya · {formatGwAmount(totalRowsInSlot)} satır
            </span>
          )}
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".csv,.xlsx,.xls,.ods,.txt"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void handleUploadFiles(e.target.files, slot);
              e.target.value = '';
            }
          }}
        />
        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragSlot(slot);
          }}
          onDragLeave={() => setDragSlot(null)}
          onDrop={(e) => {
            e.preventDefault();
            setDragSlot(null);
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              void handleUploadFiles(e.dataTransfer.files, slot);
            }
          }}
          className={`min-h-[64px] px-4 py-2.5 rounded-xl border border-dashed flex items-center gap-3 cursor-pointer transition-colors ${
            isDragging
              ? 'border-[#3699ff] bg-[#3699ff]/12 text-[#8fc7ff]'
              : 'border-[#3a3a54] bg-[#151521] text-[#9899ac] hover:border-[#3699ff] hover:bg-[#1a1f32]'
          }`}
        >
          <div className="w-9 h-9 rounded-lg bg-[#3699ff]/15 text-[#3699ff] flex items-center justify-center shrink-0">
            <Upload className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-white truncate">
              {isLoading
                ? 'Dosyalar okunuyor...'
                : files.length === 0
                  ? 'Dosya seçin veya sürükleyin (çoklu destekli)'
                  : '+ Başka parça dosya ekle'}
            </div>
            <div className="text-[11px] text-[#6c7293] truncate">{hint}</div>
          </div>
        </div>

        {files.length > 0 && (
          <div className="space-y-1.5">
            {files.map((parsed) => {
              const id = makeFileId(parsed);
              const capped = isFileLikelyCapped(parsed);
              return (
                <div
                  key={id}
                  className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                    capped
                      ? 'border-[#ffa800]/45 bg-[#ffa800]/10'
                      : 'border-[#3699ff]/30 bg-[#3699ff]/8'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileSpreadsheet
                      className={`w-4 h-4 shrink-0 ${
                        capped ? 'text-[#ffc554]' : 'text-[#3699ff]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[12px] font-semibold text-white truncate max-w-[200px]">
                          {parsed.meta.fileName}
                        </span>
                        {getKindBadge(parsed.meta.detectedKind)}
                        {capped && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#ffa800]/20 text-[#ffc554] border border-[#ffa800]/40">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            10.000 sınırı!
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] text-[#9899ac] tabular-nums mt-0.5">
                        {formatGwAmount(parsed.meta.rowCount)} satır · {getFileDateSpanLabel(parsed)}
                        {parsed.meta.fixedHour24Count > 0 && (
                          <span className="text-[#ffc554]">
                            {' '}
                            · {parsed.meta.fixedHour24Count} saat düzeltildi
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFile(slot, id)}
                    title="Dosyayı kaldır"
                    className="p-1 rounded-md text-[#9899ac] hover:text-[#ff8795] hover:bg-[#e03e52]/15 transition-colors shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderPlayerRow = (p: GwLifePlayerAnalysis) => {
    const isExpanded = expandedKey === p.userKey;
    const isBlocked = p.recommendedBonus === 0;
    const isLastWithdraw = p.lifeLastTxType === 'Withdraw';
    const clampedRatio = Math.max(0, Math.min(100, Math.round(p.lifeWithdrawRatioPct)));

    return (
      <div
        key={p.userKey}
        className={`border-b border-[#2b2b40] last:border-b-0 transition-colors ${
          isExpanded ? 'bg-[#1a1a29]' : 'hover:bg-[#232336]/60'
        }`}
      >
        {/* Clean, Scannable Summary Row */}
        <button
          type="button"
          onClick={() => setExpandedKey(isExpanded ? null : p.userKey)}
          className="w-full text-left px-4 py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center"
        >
          {/* 1. Player & Agent */}
          <div className="lg:col-span-3 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-8 h-8 rounded-lg text-[11px] font-bold tabular-nums inline-flex items-center justify-center shrink-0 ${
                  !p.isActiveInPeriod
                    ? 'bg-[#6c7293]/20 text-[#9899ac]'
                    : p.tier === 'high'
                      ? 'bg-[#11877b]/25 text-[#5ce1da]'
                      : p.tier === 'recommended'
                        ? 'bg-[#3699ff]/20 text-[#8fc7ff]'
                        : p.tier === 'review'
                          ? 'bg-[#ffa800]/18 text-[#ffc554]'
                          : 'bg-[#e03e52]/15 text-[#ff8795]'
                }`}
                title={p.isActiveInPeriod ? 'Öncelik Skoru' : 'Dönem dışı'}
              >
                {!p.isActiveInPeriod || isBlocked ? '—' : p.priorityScore}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[13px] font-semibold text-white truncate">
                    {p.loginName}
                  </span>
                  <span
                    role="button"
                    tabIndex={0}
                    title={copiedUserKey === p.userKey ? 'Kopyalandı' : 'Kullanıcı adını kopyala'}
                    aria-label={`${p.loginName} kullanıcı adını kopyala`}
                    onClick={(e) => void handleCopyUsername(e, p.userKey, p.loginName)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void handleCopyUsername(
                          e as unknown as React.MouseEvent,
                          p.userKey,
                          p.loginName
                        );
                      }
                    }}
                    className={`inline-flex items-center justify-center w-5 h-5 rounded shrink-0 transition-colors cursor-pointer ${
                      copiedUserKey === p.userKey
                        ? 'bg-[#11877b]/25 text-[#5ce1da]'
                        : 'text-[#6c7293] hover:text-white hover:bg-[#3699ff]/20'
                    }`}
                  >
                    {copiedUserKey === p.userKey ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#6c7293] truncate">
                  <span>{p.primaryAgent === 'Atanmamış' ? 'Temsilci yok' : `@${p.primaryAgent}`}</span>
                  <span>·</span>
                  <span
                    className={`font-medium truncate ${
                      p.behaviorLabel === 'Sadece Çekim'
                        ? 'text-[#ff8795]'
                        : p.behaviorLabel === 'Yeni Düzenli'
                          ? 'text-[#8fc7ff]'
                          : p.isSerialPlayer
                            ? 'text-[#5ce1da]'
                            : p.gap30PlusCount > 0 || p.gap15PlusCount > 0
                              ? 'text-[#ffc554]'
                              : 'text-[#9899ac]'
                    }`}
                  >
                    {p.behaviorLabel}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 2. Selected Period — Balanced YT / WD / Net */}
          <div className="lg:col-span-2 tabular-nums">
            <div className="text-[10px] text-[#6c7293] mb-0.5 lg:hidden">Seçili Dönem</div>
            {p.isActiveInPeriod ? (
              <div className="space-y-0.5 text-[11px] leading-snug max-w-[180px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#6c7293]">YT</span>
                  <span className="font-semibold text-[#5ce1da]">
                    {formatGwAmount(p.periodDeposit)}
                    <span className="text-[10px] font-normal text-[#6c7293] ml-1">({p.periodDepositCount})</span>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#6c7293]">WD</span>
                  <span className={`font-semibold ${p.periodWithdraw > 0 ? 'text-[#ff8795]' : 'text-[#6c7293]'}`}>
                    {formatGwAmount(p.periodWithdraw)}
                    <span className="text-[10px] font-normal text-[#6c7293] ml-1">({p.periodWithdrawCount})</span>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-[#2b2b40] pt-0.5">
                  <span className="text-[#6c7293]">Net</span>
                  <span className={`font-semibold ${p.periodNetLoss >= 0 ? 'text-white' : 'text-[#ffc554]'}`}>
                    {p.periodNetLoss >= 0
                      ? formatGwAmount(p.periodNetLoss)
                      : `+${formatGwAmount(Math.abs(p.periodNetLoss))}`}
                  </span>
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-[#6c7293]">Bu dönemde yok</div>
            )}
          </div>

          {/* 3. Life (All Time) — Balanced YT / WD / Net + ratio bar */}
          <div className="lg:col-span-3 tabular-nums lg:border-l lg:border-[#2b2b40] lg:pl-3">
            <div className="text-[10px] text-[#6c7293] mb-0.5 lg:hidden">Tüm Zamanlar (Life)</div>
            <div className="space-y-0.5 text-[11px] leading-snug max-w-[230px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6c7293]">YT</span>
                <span className="font-semibold text-[#8fc7ff]">
                  {formatGwAmount(p.lifeDeposit)}
                  <span className="text-[10px] font-normal text-[#6c7293] ml-1">({p.lifeDepositCount})</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6c7293]">WD</span>
                <span className={`font-semibold ${p.lifeWithdraw > 0 ? 'text-[#ff9ea9]' : 'text-[#6c7293]'}`}>
                  {formatGwAmount(p.lifeWithdraw)}
                  <span className="text-[10px] font-normal text-[#6c7293] ml-1">({p.lifeWithdrawCount})</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-[#2b2b40] pt-0.5">
                <span className="text-[#6c7293]">Net</span>
                <span className={`font-semibold ${p.lifeNetLoss >= 0 ? 'text-white' : 'text-[#ffc554]'}`}>
                  {p.lifeNetLoss >= 0
                    ? formatGwAmount(p.lifeNetLoss)
                    : `+${formatGwAmount(Math.abs(p.lifeNetLoss))}`}
                  <span className="text-[10px] font-normal text-[#8e90a6] ml-1">
                    · %{Math.round(p.lifeWithdrawRatioPct)}
                  </span>
                </span>
              </div>
              <div className="pt-0.5 h-1.5 w-full rounded-full bg-[#2b2b40] overflow-hidden">
                <div
                  className={`h-full rounded-full ${getWithdrawBarColor(p.lifeWithdrawRatioPct)}`}
                  style={{ width: `${clampedRatio}%` }}
                />
              </div>
            </div>
          </div>

          {/* 4. Serial & Gap Profile */}
          <div className="lg:col-span-2 text-[11px] space-y-0.5 tabular-nums">
            <div className="flex items-center gap-1.5 font-medium truncate">
              {p.isSerialPlayer ? (
                <span className="text-[#5ce1da]">
                  Seri: Evet ({p.lifeSerialDays}g)
                </span>
              ) : (
                <span className="text-[#9899ac]">
                  Seri: Hayır (maks {p.lifeMaxDailyDepositCount}×)
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[10px]">
              <span
                className={
                  p.gap30PlusCount > 0
                    ? 'text-[#ff8795] font-medium'
                    : p.gap15PlusCount > 0
                      ? 'text-[#ffc554] font-medium'
                      : 'text-[#6c7293]'
                }
              >
                {p.lifeLongestGapDays !== null && p.lifeLongestGapDays > 0
                  ? p.longestGapOngoing && p.lifeLongestGapDays >= 15
                    ? `Ara: ${p.lifeLongestGapDays}g (sürüyor)`
                    : `Maks ara: ${p.lifeLongestGapDays}g`
                  : p.lifeDepositCount === 0
                    ? 'Yatırım yok'
                    : 'Ara yok'}
              </span>
              <span className="text-[#3a3a54]">•</span>
              <span className={isLastWithdraw ? 'text-[#ff8795]' : 'text-[#6c7293]'}>
                Son: {isLastWithdraw ? 'WD' : 'YT'} {formatIsoToTrDate(p.lifeLastTxIso)}
              </span>
            </div>
          </div>

          {/* 5. Recommended Bonus */}
          <div className="lg:col-span-2 flex items-center justify-between lg:justify-end gap-2.5 tabular-nums">
            <div className="text-left lg:text-right">
              {!p.isActiveInPeriod ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8e90a6]">
                  <History className="w-3.5 h-3.5" />
                  Dönem Dışı
                </span>
              ) : isBlocked ? (
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#6c7293]">
                  <Ban className="w-3.5 h-3.5 text-[#ff8795]" />
                  Verme
                </span>
              ) : (
                <>
                  <div className="text-[14px] font-bold text-[#5ce1da]">
                    {formatGwAmount(p.recommendedBonus)} TL
                  </div>
                  <div className="text-[10px] text-[#9899ac]">
                    {config.cashoutMultiplier}x maks: {formatGwAmount(p.maxCashout)}
                  </div>
                </>
              )}
            </div>
            <div className="text-[#6c7293] shrink-0">
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </div>
          </div>
        </button>

        {/* Expanded Factual Player Data Card */}
        {isExpanded && (
          <div className="px-4 pb-5 pt-4 border-t border-[#2b2b40] bg-[#151521]/85 space-y-4">
            {/* 1. Crisp Factual Verdict Strip */}
            <div
              className={`rounded-xl px-4 py-3 border-l-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                p.withdrewAfterPeriodEnd
                  ? 'bg-[#e03e52]/10 border-[#e03e52] text-[#ffd0d6]'
                  : p.recommendedBonus > 0
                    ? 'bg-[#11877b]/12 border-[#1bc5bd] text-[#e8eaf0]'
                    : 'bg-[#2b2b40]/55 border-[#6c7293] text-[#d1d3e0]'
              }`}
            >
              <div className="text-[13px] font-semibold text-white">
                {p.quickSummary}
              </div>
              {p.recommendedBonus > 0 && (
                <div className="text-left sm:text-right shrink-0 tabular-nums">
                  <span className="text-[11px] text-[#9899ac] mr-2">Önerilen:</span>
                  <span className="text-[16px] font-bold text-[#5ce1da]">
                    {formatGwAmount(p.recommendedBonus)} TL
                  </span>
                </div>
              )}
            </div>

            {/* 2. Four Factual Player Profile Boxes (Serial, Gaps, Withdraw Status, Activity) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
              <div className="rounded-xl bg-[#1e1e2d] border border-[#2b2b40] px-3.5 py-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6c7293]">
                  Seri Yatırım ({config.serialMinDailyCount}+/gün)
                </div>
                <div
                  className={`text-[14px] font-bold mt-1 ${
                    p.isSerialPlayer ? 'text-[#5ce1da]' : 'text-white'
                  }`}
                >
                  {p.isSerialPlayer ? `Evet (${p.lifeSerialDays} gün)` : 'Hayır'}
                </div>
                <div className="text-[11px] text-[#9899ac] mt-0.5">
                  Günlük maks: {p.lifeMaxDailyDepositCount} kez · Dönem: {p.periodSerialDays} gün
                </div>
              </div>

              <div className="rounded-xl bg-[#1e1e2d] border border-[#2b2b40] px-3.5 py-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6c7293]">
                  Yatırım Boşlukları (Ara)
                </div>
                <div
                  className={`text-[14px] font-bold mt-1 ${
                    p.gap30PlusCount > 0
                      ? 'text-[#ff8795]'
                      : p.gap15PlusCount > 0
                        ? 'text-[#ffc554]'
                        : 'text-white'
                  }`}
                >
                  {p.lifeLongestGapDays !== null && p.lifeLongestGapDays > 0
                    ? `En uzun ${p.lifeLongestGapDays} gün${
                        p.longestGapOngoing && p.lifeLongestGapDays >= 15 ? ' (sürüyor)' : ''
                      }`
                    : p.lifeDepositCount === 0
                      ? 'Yatırım yok'
                      : 'Ara yok'}
                </div>
                <div className="text-[11px] text-[#9899ac] mt-0.5">
                  15+ gün: <strong className="text-white">{p.gap15PlusCount}×</strong> · 30+ gün:{' '}
                  <strong className={p.gap30PlusCount > 0 ? 'text-[#ff8795]' : 'text-white'}>
                    {p.gap30PlusCount}×
                  </strong>
                </div>
              </div>

              <div className="rounded-xl bg-[#1e1e2d] border border-[#2b2b40] px-3.5 py-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6c7293]">
                  Çekim Durumu (Life)
                </div>
                <div
                  className={`text-[14px] font-bold mt-1 ${
                    p.lifeWithdrawRatioPct >= 85
                      ? 'text-[#ff8795]'
                      : p.lifeWithdrawRatioPct >= 60
                        ? 'text-[#ffc554]'
                        : 'text-white'
                  }`}
                >
                  %{Math.round(p.lifeWithdrawRatioPct)} çekmiş
                </div>
                <div className="text-[11px] text-[#9899ac] mt-0.5 truncate">
                  {p.lifeLastWithdrawDate
                    ? `Son WD: ${formatGwAmount(p.lifeLastWithdrawAmount)} TL (${p.lifeLastWithdrawDate.slice(0, 10)})`
                    : 'Hiç çekim yok'}
                </div>
              </div>

              <div className="rounded-xl bg-[#1e1e2d] border border-[#2b2b40] px-3.5 py-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6c7293]">
                  Aktiflik & Tempo
                </div>
                <div className="text-[14px] font-bold text-white mt-1 flex items-center gap-1.5">
                  <span>{p.lifeActiveMonthsCount} ay aktif</span>
                  <span className={`text-[11px] font-semibold inline-flex items-center gap-0.5 ${getTrendColorClass(p.trend)}`}>
                    {p.trend === 'rising' && <TrendingUp className="w-3.5 h-3.5" />}
                    {p.trend === 'falling' && <TrendingDown className="w-3.5 h-3.5" />}
                    {p.trend === 'comeback' && <Zap className="w-3.5 h-3.5" />}
                    {TREND_LABELS[p.trend]}
                  </span>
                </div>
                <div className="text-[11px] text-[#9899ac] mt-0.5">
                  {p.lifeAvgGapDays !== null
                    ? `Ort. ${p.lifeAvgGapDays.toFixed(1)} günde bir`
                    : 'Tek gün'}
                  {p.lifeDaysSinceLastDeposit !== null && ` · son YT ${p.lifeDaysSinceLastDeposit}g önce`}
                </div>
              </div>
            </div>

            {/* 3. Period vs Life Summary Table + 12-Month Chart */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
              <div className="xl:col-span-5 rounded-xl bg-[#1e1e2d] border border-[#2b2b40] p-4 space-y-3.5">
                <div className="grid grid-cols-2 gap-3 tabular-nums">
                  <div className="rounded-lg bg-[#151521] p-3 border border-[#2b2b40] space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#5ce1da]">
                      Seçili Dönem
                    </div>
                    {p.isActiveInPeriod ? (
                      <div className="space-y-1 text-[12px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#8e90a6]">Yatırım</span>
                          <span className="font-semibold text-[#5ce1da]">
                            {formatGwAmount(p.periodDeposit)} TL
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#8e90a6]">Çekim</span>
                          <span className="font-semibold text-[#ff8795]">
                            {formatGwAmount(p.periodWithdraw)} TL
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#2b2b40]">
                          <span className="text-[#8e90a6]">Net</span>
                          <span
                            className={`font-semibold ${
                              p.periodNetLoss >= 0 ? 'text-white' : 'text-[#ffc554]'
                            }`}
                          >
                            {p.periodNetLoss >= 0
                              ? `${formatGwAmount(p.periodNetLoss)} TL`
                              : `+${formatGwAmount(Math.abs(p.periodNetLoss))} TL`}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#6c7293]">
                          <span>Adet / Oran</span>
                          <span>
                            {p.periodDepositCount} YT · {p.periodWithdrawCount} WD · %{Math.round(p.periodWithdrawRatioPct)}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[12px] text-[#6c7293] py-2">İşlem yok</div>
                    )}
                  </div>

                  <div className="rounded-lg bg-[#151521] p-3 border border-[#2b2b40] space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#8fc7ff]">
                      Tüm Zamanlar (Life)
                    </div>
                    <div className="space-y-1 text-[12px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#8e90a6]">Yatırım</span>
                        <span className="font-semibold text-[#8fc7ff]">
                          {formatGwAmount(p.lifeDeposit)} TL
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#8e90a6]">Çekim</span>
                        <span className="font-semibold text-[#ff9ea9]">
                          {formatGwAmount(p.lifeWithdraw)} TL
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#2b2b40]">
                        <span className="text-[#8e90a6]">Net</span>
                        <span
                          className={`font-semibold ${
                            p.lifeNetLoss >= 0 ? 'text-white' : 'text-[#ffc554]'
                          }`}
                        >
                          {p.lifeNetLoss >= 0
                            ? `${formatGwAmount(p.lifeNetLoss)} TL`
                            : `+${formatGwAmount(Math.abs(p.lifeNetLoss))} TL`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#6c7293]">
                        <span>Adet / Oran</span>
                        <span>
                          {p.lifeDepositCount} YT · {p.lifeWithdrawCount} WD · %{Math.round(p.lifeWithdrawRatioPct)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Key Numeric Profile */}
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px] tabular-nums pt-1">
                  <span className="text-[#6c7293]">Ortalama Yatırım (Life):</span>
                  <span className="text-white font-medium text-right">
                    {formatGwAmount(p.lifeAvgDeposit)} TL
                  </span>
                  <span className="text-[#6c7293]">Aylık Ort. Yatırım:</span>
                  <span className="text-white font-medium text-right">
                    {formatGwAmount(p.lifeMonthlyAvgDeposit)} TL
                  </span>
                  <span className="text-[#6c7293]">En Yüksek Tek Yatırım:</span>
                  <span className="text-white font-medium text-right">
                    {formatGwAmount(p.lifeMaxSingleDeposit)} TL
                  </span>
                  <span className="text-[#6c7293]">Aynı Gün En Çok:</span>
                  <span className="text-white font-medium text-right">
                    {formatGwAmount(p.lifeMaxDailyDepositSum)} TL ({p.lifeMaxDailyDepositCount}×)
                  </span>
                  <span className="text-[#6c7293]">İlk Yatırım / Son İşlem:</span>
                  <span className="text-white font-medium text-right">
                    {p.lifeFirstDepositIso ? formatIsoToTrDate(p.lifeFirstDepositIso) : '—'} →{' '}
                    {formatIsoToTrDate(p.lifeLastTxIso)}
                  </span>
                  <span className="text-[#6c7293]">En Yoğun Gün / Saat:</span>
                  <span className="text-white font-medium text-right">
                    {p.lifePeakWeekday} · {p.lifePeakHourWindow.split(' ')[0]}
                  </span>
                </div>
              </div>

              <div className="xl:col-span-7">
                <Monthly12Chart p={p} />
              </div>
            </div>

            {/* 4. Bottom Row: Exact Selected-Period Transactions + Factual Data Notes */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              {/* Period Transactions */}
              <div className="xl:col-span-6 rounded-xl bg-[#1e1e2d] border border-[#2b2b40] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6c7293]">
                    Seçili Dönem İşlemleri ({p.periodTransactions.length})
                  </div>
                  {p.afterPeriodWithdraws.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-[#e03e52]/20 text-[#ff8795] border border-[#e03e52]/35">
                      <AlertTriangle className="w-3 h-3" />
                      Dönem sonrası {p.afterPeriodWithdraws.length} çekim
                    </span>
                  )}
                </div>

                {p.periodTransactions.length === 0 ? (
                  <div className="text-[12px] text-[#6c7293] py-2">
                    Seçili tarih aralığında yatırım veya çekim işlemi yok.
                  </div>
                ) : (
                  <div className="max-h-[168px] overflow-y-auto pr-1 divide-y divide-[#2b2b40]">
                    {p.periodTransactions.slice(0, 40).map((tx) => (
                      <div
                        key={`${tx.type}-${tx.id}-${tx.dateTimeLabel}`}
                        className="flex items-center justify-between py-1.5 text-[12px] tabular-nums"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              tx.type === 'Deposit'
                                ? 'bg-[#11877b]/20 text-[#5ce1da]'
                                : 'bg-[#e03e52]/20 text-[#ff8795]'
                            }`}
                          >
                            {tx.type === 'Deposit' ? 'YT' : 'WD'}
                          </span>
                          <span className="text-[#b5b5c3]">{tx.dateTimeLabel}</span>
                        </div>
                        <span
                          className={`font-semibold ${
                            tx.type === 'Deposit' ? 'text-white' : 'text-[#ff8795]'
                          }`}
                        >
                          {tx.type === 'Deposit' ? '+' : '-'}
                          {formatGwAmount(tx.amount)} TL
                        </span>
                      </div>
                    ))}
                    {p.periodTransactions.length > 40 && (
                      <div className="text-[10px] text-[#6c7293] text-center pt-1.5">
                        +{p.periodTransactions.length - 40} işlem daha (CSV&apos;de tümü mevcut)
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Factual Gap & Bonus Notes */}
              <div className="xl:col-span-6 rounded-xl bg-[#1e1e2d] border border-[#2b2b40] p-4 space-y-3">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6c7293]">
                    Oyuncu Profil Notları
                  </div>
                  <ul className="space-y-1 text-[12px] text-[#d1d3e0]">
                    {p.factualNotes.map((n, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#8fc7ff] shrink-0" />
                        <span>{n}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {p.reasons.length > 0 && (
                  <div className="pt-2.5 border-t border-[#2b2b40] space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6c7293]">
                      GW Hesap Özeti
                    </div>
                    <ul className="space-y-1 text-[11px] text-[#9899ac]">
                      {p.reasons.map((r, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 w-1 h-1 rounded-full bg-[#5ce1da] shrink-0" />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Upload Card */}
      <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[15px] font-semibold text-white">
                Uzun Dönem (Life) Yatırım & Çekim Dosyaları
              </h2>
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-[#8950fc]/20 text-[#c3a3ff] border border-[#8950fc]/35">
                Yeni Test
              </span>
            </div>
            <p className="text-xs text-[#6c7293] mt-0.5">
              Son 12 aylık yatırım ve çekim dosyalarını yükleyin; ardından bakmak istediğiniz tarih aralığını seçin.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowConfig((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                showConfig
                  ? 'bg-[#3699ff]/15 border-[#3699ff]/40 text-[#8fc7ff]'
                  : 'bg-[#151521] border-[#323248] text-[#b5b5c3] hover:text-white hover:border-[#3699ff]/50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Bonus Kuralları
            </button>
            {parsedFiles.length > 0 && (
              <button
                type="button"
                onClick={handleResetAll}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#151521] border border-[#323248] text-[#ff8795] hover:bg-[#e03e52]/12 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Temizle
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {renderUploadSlot(
            1,
            depositFiles,
            '1. Yatırım Dosyaları (Deposit)',
            'Birden fazla parça yükleyebilirsiniz (örn. 3 aylık CSVler)',
            slot1Ref
          )}
          {renderUploadSlot(
            2,
            withdrawFiles,
            '2. Çekim Dosyaları (Withdraw)',
            'Birden fazla parça yükleyebilirsiniz (otomatik birleşir)',
            slot2Ref
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-[#e03e52]/40 bg-[#e03e52]/12 px-4 py-3 text-[13px] text-[#ff9ea9] flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Detected Coverage / 10k Export Cap Warning Banner */}
        {prepared &&
          analysis &&
          (prepared.hasDepositCutoff ||
            prepared.hasWithdrawCutoff ||
            prepared.coverageMismatchDays >= 14) && (
            <div className="rounded-xl border border-[#ffa800]/45 bg-[#ffa800]/10 p-4 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#ffc554] shrink-0 mt-0.5" />
                <div className="space-y-1.5 text-xs text-[#ffe7b3] flex-1">
                  <div className="font-semibold text-white">
                    Dosya tarih aralığı uyarısı — eksik geçmiş tespit edildi
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] tabular-nums text-[#f5d58e]">
                    <span>
                      Yatırım dosyaları:{' '}
                      <strong className="text-white">
                        {analysis.summary.depositStartLabel} – {analysis.summary.depositEndLabel}
                      </strong>
                    </span>
                    <span>
                      Çekim dosyaları:{' '}
                      <strong className="text-white">
                        {analysis.summary.withdrawStartLabel} – {analysis.summary.withdrawEndLabel}
                      </strong>
                    </span>
                    {prepared.coverageMismatchDays > 0 && (
                      <span>
                        Fark:{' '}
                        <strong className="text-[#ffc554]">
                          {prepared.coverageMismatchDays} gün
                        </strong>
                      </span>
                    )}
                  </div>
                  {(prepared.hasDepositCutoff || prepared.hasWithdrawCutoff) && (
                    <p className="text-[11.5px] leading-relaxed text-[#f7e2b2]">
                      <strong>
                        {prepared.cutoffFileNames.join(', ')}
                      </strong>{' '}
                      dosyası tam <strong>10.000 satır</strong> sınırına takılmış. Panel tek
                      seferde en fazla 10.000 satır verdiği için daha eski işlemler bu dosyada
                      yer almıyor. Tam 12 ay görmek için dosyaları 2–3 aylık parçalar halinde
                      indirip yukarıya toplu yükleyebilirsiniz (tekrar eden satırlar otomatik
                      ayıklanır).
                    </p>
                  )}
                  {prepared.wdBeforeDepositStartCount > 0 && (
                    <p className="text-[11.5px] leading-relaxed text-[#f7e2b2]">
                      Yatırım başlangıcından (<strong>{analysis.summary.depositStartLabel}</strong>
                      ) önce{' '}
                      <strong>
                        {formatGwAmount(prepared.wdBeforeDepositStartCount)} çekim
                      </strong>{' '}
                      kaydı var fakat o tarihlerin yatırımları dosyada yok.
                      {!useCommonRange && analysis.summary.falseLifeWinnerRiskCount > 0 && (
                        <>
                          {' '}
                          Bu yüzden{' '}
                          <strong className="text-[#ff9ea9]">
                            {analysis.summary.falseLifeWinnerRiskCount} aktif oyuncu
                          </strong>{' '}
                          gerçekte öyle olmasa bile &quot;Life&apos;da Kârda&quot; görünebilir.
                        </>
                      )}
                    </p>
                  )}
                  {prepared.overlapStartIso && prepared.overlapEndIso && (
                    <div className="pt-1">
                      <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#151521]/80 border border-[#ffa800]/40 text-[12px] font-medium text-white cursor-pointer hover:bg-[#1e1e2d] transition-colors">
                        <input
                          type="checkbox"
                          checked={useCommonRange}
                          onChange={(e) => {
                            setUseCommonRange(e.target.checked);
                            setVisibleLimit(50);
                            setExpandedKey(null);
                          }}
                          className="rounded border-[#ffa800]/60 bg-[#151521] text-[#3699ff] focus:ring-0"
                        />
                        <span>
                          Sadece ortak tarih aralığına göre Life hesapla (
                          {analysis.summary.overlapStartLabel} –{' '}
                          {analysis.summary.overlapEndLabel})
                        </span>
                      </label>
                      {useCommonRange && prepared.wdBeforeDepositStartCount > 0 && (
                        <span className="ml-2 text-[11px] text-[#ffe09e]">
                          {formatGwAmount(prepared.wdBeforeDepositStartCount)} eski çekim dışarıda
                          bırakıldı (ham veriyi görmek için kapatabilirsiniz).
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

        {/* Detected Full Span + Selectable Focus Date Range Bar */}
        {prepared && analysis && (
          <div className="rounded-xl bg-[#151521] border border-[#2b2b40] p-4 space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <History className="w-3.5 h-3.5 text-[#8fc7ff]" />
                  {analysis.summary.usedCommonRange ? 'Ortak Aralık (Life):' : 'Tüm Veri (Life):'}{' '}
                  {analysis.summary.dataStartLabel} – {analysis.summary.dataEndLabel}
                  <span className="text-[#6c7293] font-normal">
                    ({analysis.summary.dataSpanDays} gün)
                  </span>
                </span>
                <span className="text-[#9899ac] tabular-nums">
                  {formatGwAmount(analysis.summary.totalDepositRows)} yatırım ·{' '}
                  {formatGwAmount(analysis.summary.totalWithdrawRows)} çekim ·{' '}
                  <span className="text-white font-medium">
                    {formatGwAmount(analysis.summary.uniqueUsersTotal)} tekil oyuncu
                  </span>
                </span>
              </div>
              {(analysis.summary.fixedHour24Count > 0 ||
                analysis.summary.duplicateRowsRemoved > 0) && (
                <div className="flex items-center gap-1.5 text-[11px] text-[#ffc554]">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {analysis.summary.fixedHour24Count > 0 &&
                      `${analysis.summary.fixedHour24Count} adet 24:xx saati düzeltildi`}
                    {analysis.summary.fixedHour24Count > 0 &&
                      analysis.summary.duplicateRowsRemoved > 0 &&
                      ' · '}
                    {analysis.summary.duplicateRowsRemoved > 0 &&
                      `${analysis.summary.duplicateRowsRemoved} mükerrer satır atlandı`}
                  </span>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-[#2b2b40] flex flex-col xl:flex-row xl:items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <label className="block">
                  <span className="flex items-center gap-1 text-[11px] font-semibold text-[#5ce1da] mb-1">
                    <Calendar className="w-3 h-3" />
                    Başlangıç Tarihi
                  </span>
                  <input
                    type="date"
                    value={effectiveStart}
                    min={boundStartIso}
                    max={boundEndIso}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      setRangeStart(val);
                      if (effectiveEnd && val > effectiveEnd) setRangeEnd(val);
                      setVisibleLimit(50);
                    }}
                    className="h-9 px-3 rounded-lg bg-[#1e1e2d] border border-[#323248] text-[13px] font-medium text-white tabular-nums focus:outline-none focus:border-[#3699ff]"
                  />
                </label>

                <label className="block">
                  <span className="block text-[11px] font-semibold text-[#5ce1da] mb-1">
                    Bitiş Tarihi
                  </span>
                  <input
                    type="date"
                    value={effectiveEnd}
                    min={boundStartIso}
                    max={boundEndIso}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      setRangeEnd(val);
                      if (effectiveStart && val < effectiveStart) setRangeStart(val);
                      setVisibleLimit(50);
                    }}
                    className="h-9 px-3 rounded-lg bg-[#1e1e2d] border border-[#323248] text-[13px] font-medium text-white tabular-nums focus:outline-none focus:border-[#3699ff]"
                  />
                </label>

                <div className="pb-1.5 text-[11px] text-[#9899ac] tabular-nums">
                  Seçili aralık:{' '}
                  <span className="text-white font-semibold">
                    {analysis.summary.rangeSpanDays} gün
                  </span>{' '}
                  ({analysis.summary.activeInPeriodCount} aktif ·{' '}
                  <span className="text-[#8fc7ff]">
                    {analysis.summary.inactiveInPeriodCount} dönem dışı
                  </span>
                  )
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    [7, 'Son 7 Gün'],
                    [14, 'Son 14 Gün'],
                    [30, 'Son 30 Gün'],
                    [60, 'Son 60 Gün'],
                    [90, 'Son 90 Gün'],
                    ['all', 'Tüm Dönem'],
                  ] as [number | 'all', string][]
                ).map(([days, label]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => applyPresetDays(days)}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-[#1e1e2d] border border-[#323248] text-[#b5b5c3] hover:text-white hover:border-[#3699ff]/50 transition-colors"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Collapsible Config Panel */}
      {showConfig && (
        <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-[14px] font-semibold text-white">
                Bonus Kuralları (Life Destekli)
              </h3>
              <p className="text-xs text-[#6c7293] mt-0.5">
                Seri yatırımcı varsayılanı: aynı gün en az <strong>4 yatırım</strong> ve bunu en az <strong>2 farklı gün</strong> yapan oyuncular.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfig(DEFAULT_GW_LIFE_CONFIG)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#b5b5c3] bg-[#151521] border border-[#323248] hover:text-white transition-colors shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Varsayılanlara Dön
            </button>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            {/* Core Rules */}
            <div className="space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5ce1da]">
                Temel Kurallar & Tavanlar
              </div>
              <div className="grid grid-cols-2 gap-3">
                <ConfigNumberField
                  label="Net Kayıp Oranı"
                  value={config.baseLossRatePct}
                  onChange={(v) => updateConfig('baseLossRatePct', v)}
                  min={0.5}
                  max={50}
                  step={0.5}
                  suffix="%"
                  hint="Dönem kaybı × %"
                />
                <ConfigNumberField
                  label="Maks Çekim Çarpanı"
                  value={config.cashoutMultiplier}
                  onChange={(v) => updateConfig('cashoutMultiplier', v)}
                  min={1}
                  max={10}
                  suffix="x"
                  hint="Site kuralı: 3x"
                />
                <ConfigNumberField
                  label="Min GW Tutarı"
                  value={config.minBonus}
                  onChange={(v) => updateConfig('minBonus', v)}
                  min={0}
                  step={50}
                  suffix="TL"
                />
                <ConfigNumberField
                  label="Maks GW Tavanı"
                  value={config.maxBonus}
                  onChange={(v) => updateConfig('maxBonus', v)}
                  min={100}
                  step={250}
                  suffix="TL"
                />
                <ConfigNumberField
                  label="Min Dönem Kaybı"
                  value={config.minLossThreshold}
                  onChange={(v) => updateConfig('minLossThreshold', v)}
                  min={0}
                  step={100}
                  suffix="TL"
                />
                <ConfigNumberField
                  label="Yuvarlama Adımı"
                  value={config.roundStep}
                  onChange={(v) => updateConfig('roundStep', v)}
                  min={1}
                  step={25}
                  suffix="TL"
                />
              </div>
            </div>

            {/* Period Caps & Serial Rules */}
            <div className="space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8fc7ff]">
                Seri Yatırımcı & Güvenlik
              </div>
              <div className="grid grid-cols-2 gap-3">
                <ConfigNumberField
                  label="Günlük Seri Eşiği"
                  value={config.serialMinDailyCount}
                  onChange={(v) => updateConfig('serialMinDailyCount', Math.round(v))}
                  min={2}
                  max={20}
                  suffix="×"
                  hint="3'ten fazla → en az 4"
                />
                <ConfigNumberField
                  label="En Az Seri Gün"
                  value={config.serialMinDays}
                  onChange={(v) => updateConfig('serialMinDays', Math.round(v))}
                  min={1}
                  max={30}
                  suffix="gün"
                  hint="1 günden fazla → en az 2"
                />
                <ConfigNumberField
                  label="Dönem Çekim Bloku"
                  value={config.maxWithdrawRatioPct}
                  onChange={(v) => updateConfig('maxWithdrawRatioPct', v)}
                  min={10}
                  max={100}
                  suffix="%"
                  hint="Dönem WD/YT ≥ % ise verme"
                />
                <ConfigNumberField
                  label="Seri Gün Tavanı"
                  value={config.serialDailyCapPct}
                  onChange={(v) => updateConfig('serialDailyCapPct', v)}
                  min={5}
                  max={100}
                  suffix="%"
                />
                <ConfigNumberField
                  label="Seri Artışı"
                  value={config.serialBoostPct}
                  onChange={(v) => updateConfig('serialBoostPct', v)}
                  min={0}
                  max={100}
                  suffix="%"
                />
                <ConfigNumberField
                  label="Geri Kazanım Artışı"
                  value={config.dormantBoostPct}
                  onChange={(v) => updateConfig('dormantBoostPct', v)}
                  min={0}
                  max={100}
                  suffix="%"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-[#d1d3e0] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={config.allowSingleDepNoWd}
                  onChange={(e) => updateConfig('allowSingleDepNoWd', e.target.checked)}
                  className="rounded border-[#3a3a54] bg-[#151521] text-[#3699ff] focus:ring-0"
                />
                <span>Tek yatırım yapıp çekmemiş oyunculara GW önerilsin</span>
              </label>
            </div>

            {/* Life-Specific Rules */}
            <div className="space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#c3a3ff]">
                Life (Tüm Zamanlar) Kuralları
              </div>
              <div className="grid grid-cols-2 gap-3">
                <ConfigNumberField
                  label="Life Çekim Bloku"
                  value={config.maxLifeWithdrawRatioPct}
                  onChange={(v) => updateConfig('maxLifeWithdrawRatioPct', v)}
                  min={10}
                  max={100}
                  suffix="%"
                  hint="Life WD/YT ≥ % ise verme"
                />
                <ConfigNumberField
                  label="Orta Kayıp Eşiği"
                  value={config.lifeMidLossThreshold}
                  onChange={(v) => updateConfig('lifeMidLossThreshold', v)}
                  min={0}
                  step={5000}
                  suffix="TL"
                />
                <ConfigNumberField
                  label="Orta Kayıp Artışı"
                  value={config.lifeMidBoostPct}
                  onChange={(v) => updateConfig('lifeMidBoostPct', v)}
                  min={0}
                  max={100}
                  suffix="%"
                />
                <ConfigNumberField
                  label="Yüksek Kayıp Eşiği"
                  value={config.lifeHighLossThreshold}
                  onChange={(v) => updateConfig('lifeHighLossThreshold', v)}
                  min={0}
                  step={10000}
                  suffix="TL"
                />
                <ConfigNumberField
                  label="Yüksek Kayıp Artışı"
                  value={config.lifeHighBoostPct}
                  onChange={(v) => updateConfig('lifeHighBoostPct', v)}
                  min={0}
                  max={100}
                  suffix="%"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-[#d1d3e0] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={config.blockIfLifeProfitable}
                  onChange={(e) => updateConfig('blockIfLifeProfitable', e.target.checked)}
                  className="rounded border-[#3a3a54] bg-[#151521] text-[#3699ff] focus:ring-0"
                />
                <span>Toplamda (Life) kârda olanlara GW verme</span>
              </label>
            </div>
          </div>
        </section>
      )}

      {/* Empty State */}
      {!analysis && (
        <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] px-6 py-14 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#8950fc]/15 text-[#c3a3ff] mx-auto flex items-center justify-center mb-4">
            <Activity className="w-6 h-6" />
          </div>
          <h3 className="text-[16px] font-semibold text-white">
            Life destekli GW testi için dosyaları yükleyin
          </h3>
          <p className="text-[13px] text-[#9899ac] max-w-xl mx-auto mt-2 leading-relaxed">
            12 aylık yatırım ve çekim dosyalarını yükleyin, bakmak istediğiniz tarih aralığını seçin.
            Her oyuncuyu tek bakışta (hangi gün, hangi saat yatırıyor, aylık grafik, seri yatırımcı mı)
            inceleyebilir; dönem dışı eski oyuncuları ayrı{' '}
            <span className="text-[#8fc7ff] font-medium">Dönem Dışı (Life)</span> sekmesinde görebilirsiniz.
          </p>
        </section>
      )}

      {/* Results */}
      {analysis && tabCounts && (
        <>
          {/* 4 Vibrant KPI Tiles */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="relative overflow-hidden rounded-xl bg-[#2574d1] text-white p-5">
              <Users className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative space-y-1 tabular-nums text-[12px]">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-white/80 mb-1.5">
                  Dönem Özeti
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/85">Yatırım</span>
                  <span className="text-[14px] font-bold">
                    {formatGwAmount(analysis.summary.periodDepositTotal)} TL
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/85">Çekim</span>
                  <span className="text-[14px] font-bold">
                    {formatGwAmount(analysis.summary.periodWithdrawTotal)} TL
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/20">
                  <span className="text-white/85">Net</span>
                  <span className="text-[14px] font-bold">
                    {formatGwAmount(analysis.summary.periodNetLossTotal)} TL
                  </span>
                </div>
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl bg-[#11877b] text-white p-5">
              <Activity className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                {formatGwAmount(analysis.summary.totalRecommendedBonus)} TL
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                Önerilen Toplam GW
              </div>
              <div className="relative text-[11px] text-white/75 mt-1 tabular-nums">
                {config.cashoutMultiplier}x Maks:{' '}
                {formatGwAmount(analysis.summary.totalMaxCashoutExposure)} TL
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl bg-[#c97600] text-white p-5">
              <Flame className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                {analysis.summary.eligibleCount} oyuncu
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                GW Uygun Oyuncu
              </div>
              <div className="relative text-[11px] text-white/75 mt-1 tabular-nums">
                {analysis.summary.highPriorityCount} yüksek öncelik ·{' '}
                {tabCounts.serial} seri yatırımcı
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl bg-[#c43848] text-white p-5">
              <Ban className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                {analysis.summary.blockedPeriodLastWdCount} blok
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                Son İşlemi Çekim
              </div>
              <div className="relative text-[11px] text-white/75 mt-1 tabular-nums">
                {analysis.summary.blockedLifeWinnerCount} Life&apos;da kârda ·{' '}
                {analysis.summary.inactiveInPeriodCount} dönem dışı
              </div>
            </div>
          </section>

          {/* Main Table Card */}
          <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] overflow-hidden">
            <div className="p-4 sm:p-5 space-y-4 border-b border-[#2b2b40]">
              {/* Segment Tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['eligible', 'GW Önerilenler', tabCounts.eligible],
                    ['high', 'Yüksek Öncelik', tabCounts.high],
                    ['falling', 'Yatırımı Düşüyor', tabCounts.falling],
                    ['comeback', 'Geri Döndü', tabCounts.comeback],
                    ['serial', 'Seri Yatırımcılar', tabCounts.serial],
                    ['gap30', '30+ Gün Ara Verenler', tabCounts.gap30],
                    ['last_wd', 'Son İşlemi Çekim', tabCounts.last_wd],
                    ['life_winner', "Life'da Kârda", tabCounts.life_winner],
                    ['active_all', 'Dönemde Aktif (Tümü)', tabCounts.active_all],
                  ] as [LifeTabFilter, string, number][]
                ).map(([key, label, count]) => {
                  const active = tabFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleSelectTab(key)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#3699ff] text-white'
                          : 'bg-[#151521] text-[#9899ac] hover:text-white border border-[#2b2b40]'
                      }`}
                    >
                      <span>{label}</span>
                      <span
                        className={`text-[10px] tabular-nums px-1.5 py-0.5 rounded ${
                          active ? 'bg-white/20 text-white' : 'bg-[#2b2b40] text-[#b5b5c3]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}

                <span
                  className="hidden sm:inline-block h-6 w-px bg-[#2b2b40] mx-1"
                  aria-hidden="true"
                />

                <button
                  type="button"
                  onClick={() => handleSelectTab('inactive_life')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    tabFilter === 'inactive_life'
                      ? 'bg-[#8950fc] text-white'
                      : 'bg-[#8950fc]/12 text-[#c3a3ff] border border-[#8950fc]/35 hover:bg-[#8950fc]/22'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Dönem Dışı (Life)</span>
                  <span
                    className={`text-[10px] tabular-nums px-1.5 py-0.5 rounded ${
                      tabFilter === 'inactive_life'
                        ? 'bg-white/20 text-white'
                        : 'bg-[#8950fc]/25 text-[#e2d4ff]'
                    }`}
                  >
                    {tabCounts.inactive_life}
                  </span>
                </button>
              </div>

              {tabFilter === 'inactive_life' && (
                <div className="rounded-lg bg-[#8950fc]/10 border border-[#8950fc]/30 px-3.5 py-2.5 text-xs text-[#d7c4ff] flex items-center gap-2">
                  <Info className="w-4 h-4 shrink-0 text-[#c3a3ff]" />
                  <span>
                    Bu sekmedeki oyuncular seçtiğiniz{' '}
                    <strong>
                      {analysis.summary.rangeStartLabel} – {analysis.summary.rangeEndLabel}
                    </strong>{' '}
                    tarihlerinde işlem yapmamıştır. Life kaybına göre sıralanmıştır.
                  </span>
                </div>
              )}

              {/* Search, Agent, Sort & Export Row */}
              <div className="flex flex-col xl:flex-row gap-3 xl:items-center justify-between">
                <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-4 h-4 text-[#6c7293] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Oyuncu, e-posta veya temsilci ara..."
                      className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#151521] border border-[#323248] text-[13px] text-white placeholder-[#6c7293] focus:outline-none focus:border-[#3699ff]"
                    />
                  </div>
                  <select
                    value={agentFilter}
                    onChange={(e) => {
                      setAgentFilter(e.target.value);
                      setVisibleLimit(50);
                    }}
                    className="h-9 px-3 rounded-lg bg-[#151521] border border-[#323248] text-[13px] text-white focus:outline-none focus:border-[#3699ff]"
                  >
                    <option value="all">
                      Tüm Temsilciler ({analysis.summary.agents.length})
                    </option>
                    {analysis.summary.agents.map((ag) => (
                      <option key={ag} value={ag}>
                        {ag === 'Atanmamış' ? 'Temsilcisi Olmayanlar' : `@${ag}`}
                      </option>
                    ))}
                  </select>
                  <select
                    value={sortKey}
                    onChange={(e) => setSortKey(e.target.value as LifeSortKey)}
                    className="h-9 px-3 rounded-lg bg-[#151521] border border-[#323248] text-[13px] text-white focus:outline-none focus:border-[#3699ff]"
                  >
                    <option value="priority">Sırala: Öncelik Skoru</option>
                    <option value="bonus">Sırala: Önerilen GW</option>
                    <option value="period_loss">Sırala: Dönem Net Kayıp</option>
                    <option value="life_loss">Sırala: Life Net Kayıp</option>
                    <option value="life_deposit">Sırala: Life Toplam Yatırım</option>
                    <option value="life_dep_count">Sırala: Life Yatırım Adedi</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopySlack}
                    disabled={filteredPlayers.length === 0}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold bg-[#3699ff]/15 text-[#8fc7ff] border border-[#3699ff]/30 hover:bg-[#3699ff]/25 disabled:opacity-40 transition-colors whitespace-nowrap"
                  >
                    {copiedSlack ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#5ce1da]" />
                        Kopyalandı
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Slack Listesi Kopyala
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportRecommendedXlsx}
                    disabled={recommendedForExport.length === 0}
                    title="oyuncu | GW Miktarı | @temsilci formatında Excel indir"
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold bg-[#11877b] text-white hover:bg-[#0e7469] disabled:opacity-40 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    GW Önerilenler Excel İndir
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={filteredPlayers.length === 0}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold bg-[#2b2b40] text-[#e8eaf0] hover:bg-[#3a3a54] disabled:opacity-40 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Detaylı Excel (CSV)
                  </button>
                </div>
              </div>
            </div>

            {/* Clean Table Header */}
            <div className="hidden lg:grid grid-cols-12 gap-3 px-4 py-2.5 bg-[#151521]/60 border-b border-[#2b2b40] text-[10px] font-semibold uppercase tracking-wider text-[#6c7293]">
              <div className="col-span-3">Oyuncu & Alışkanlık</div>
              <div className="col-span-2">Seçili Dönem</div>
              <div className="col-span-3">Tüm Zamanlar (Life)</div>
              <div className="col-span-2">Seri & Ara Durumu</div>
              <div className="col-span-2 text-right pr-6">
                Önerilen GW / {config.cashoutMultiplier}x
              </div>
            </div>

            {/* Rows */}
            {filteredPlayers.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-[#6c7293]">
                <Clock className="w-6 h-6 mx-auto mb-2 text-[#3a3a54]" />
                Bu filtreye uyan oyuncu bulunamadı.
              </div>
            ) : (
              <div>
                {visiblePlayers.map(renderPlayerRow)}
                {filteredPlayers.length > visibleLimit && (
                  <div className="p-4 border-t border-[#2b2b40] flex items-center justify-center gap-3 bg-[#151521]/40">
                    <span className="text-xs text-[#6c7293] tabular-nums">
                      {visiblePlayers.length} / {filteredPlayers.length} oyuncu gösteriliyor
                    </span>
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((v) => v + 50)}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#2b2b40] text-white hover:bg-[#3699ff] transition-colors"
                    >
                      50 daha göster
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisibleLimit(filteredPlayers.length)}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#151521] border border-[#323248] text-[#b5b5c3] hover:text-white transition-colors"
                    >
                      Tümünü göster
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
