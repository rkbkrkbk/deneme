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
  GwLifeSegment,
  GwLifeTrend,
  LIFE_SEGMENT_LABELS,
  prepareGwLifeData,
  TREND_LABELS,
} from '../lib/gwLifeAnalyzer';
import { foldAscii } from '../lib/ghostParser';

const STORAGE_KEY = 'gw_life_config_v1';

type LifeTabFilter =
  | 'eligible'
  | 'high'
  | 'falling'
  | 'comeback'
  | 'serial'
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

function getTrendBadgeStyle(trend: GwLifeTrend): string {
  switch (trend) {
    case 'rising':
      return 'bg-[#11877b]/20 text-[#5ce1da] border border-[#11877b]/35';
    case 'falling':
      return 'bg-[#ffa800]/18 text-[#ffc554] border border-[#ffa800]/35';
    case 'comeback':
      return 'bg-[#8950fc]/20 text-[#c3a3ff] border border-[#8950fc]/35';
    case 'new':
      return 'bg-[#3699ff]/18 text-[#8fc7ff] border border-[#3699ff]/30';
    case 'dormant':
      return 'bg-[#6c7293]/20 text-[#b5b5c3] border border-[#6c7293]/35';
    case 'steady':
    default:
      return 'bg-[#2b2b40] text-[#b5b5c3] border border-[#3a3a54]';
  }
}

function getSegmentStyle(tag: GwLifeSegment): string {
  switch (tag) {
    case 'period_last_wd':
    case 'after_period_wd':
      return 'bg-[#e03e52]/18 text-[#ff8795] border border-[#e03e52]/30';
    case 'life_winner':
    case 'period_winner':
      return 'bg-[#6c7293]/20 text-[#b5b5c3] border border-[#6c7293]/30';
    case 'high_wd_ratio':
      return 'bg-[#ffa800]/15 text-[#ffc554] border border-[#ffa800]/30';
    case 'single_dep_wd':
      return 'bg-[#e03e52]/12 text-[#ff9ea9] border border-[#e03e52]/25';
    case 'single_dep_no_wd':
      return 'bg-[#8950fc]/18 text-[#c3a3ff] border border-[#8950fc]/30';
    case 'serial_period':
      return 'bg-[#1bc5bd]/18 text-[#5ce1da] border border-[#1bc5bd]/30';
    case 'life_vip_loss':
      return 'bg-[#f64e60]/18 text-[#ff9aa4] border border-[#f64e60]/30';
    case 'falling_regular':
      return 'bg-[#ffa800]/16 text-[#ffd073] border border-[#ffa800]/30';
    case 'comeback_player':
      return 'bg-[#8950fc]/20 text-[#d0b8ff] border border-[#8950fc]/35';
    case 'inactive_high_life':
      return 'bg-[#3699ff]/18 text-[#8fc7ff] border border-[#3699ff]/30';
  }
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

export function GwLifeAnalyzer() {
  const slot1Ref = useRef<HTMLInputElement>(null);
  const slot2Ref = useRef<HTMLInputElement>(null);

  const [file1, setFile1] = useState<GwParsedFile | null>(null);
  const [file2, setFile2] = useState<GwParsedFile | null>(null);
  const [loadingSlot, setLoadingSlot] = useState<1 | 2 | null>(null);
  const [dragSlot, setDragSlot] = useState<1 | 2 | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [config, setConfig] = useState<GwLifeConfig>(loadConfig);
  const [showConfig, setShowConfig] = useState(false);

  const [rangeStart, setRangeStart] = useState('');
  const [rangeEnd, setRangeEnd] = useState('');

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

  const handleUpload = useCallback(async (file: File, slot: 1 | 2) => {
    setLoadingSlot(slot);
    setError(null);
    try {
      const parsed = await parseTransactionsFile(file);
      if (slot === 1) setFile1(parsed);
      else setFile2(parsed);
      setVisibleLimit(50);
      setExpandedKey(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dosya okunamadı.');
    } finally {
      setLoadingSlot(null);
    }
  }, []);

  const parsedFiles = useMemo(() => {
    const arr: GwParsedFile[] = [];
    if (file1) arr.push(file1);
    if (file2) arr.push(file2);
    return arr;
  }, [file1, file2]);

  // Step 1: merge & group once per uploaded file set
  const prepared = useMemo(() => {
    if (parsedFiles.length === 0) return null;
    return prepareGwLifeData(parsedFiles);
  }, [parsedFiles]);

  // Initialize or re-clamp Focus Date Range whenever uploaded data span changes
  useEffect(() => {
    if (!prepared || !prepared.dataStartIso || !prepared.dataEndIso) {
      setRangeStart('');
      setRangeEnd('');
      return;
    }
    const minIso = prepared.dataStartIso;
    const maxIso = prepared.dataEndIso;
    setRangeStart((prev) => {
      if (prev && prev >= minIso && prev <= maxIso) return prev;
      const defaultStart = addDaysIso(maxIso, -29);
      return defaultStart > minIso ? defaultStart : minIso;
    });
    setRangeEnd((prev) => {
      if (prev && prev >= minIso && prev <= maxIso) return prev;
      return maxIso;
    });
  }, [prepared]);

  const effectiveStart = useMemo(() => {
    if (!prepared) return '';
    if (!rangeStart) return prepared.dataStartIso;
    return rangeStart < prepared.dataStartIso
      ? prepared.dataStartIso
      : rangeStart > prepared.dataEndIso
        ? prepared.dataEndIso
        : rangeStart;
  }, [prepared, rangeStart]);

  const effectiveEnd = useMemo(() => {
    if (!prepared) return '';
    if (!rangeEnd) return prepared.dataEndIso;
    const clamped =
      rangeEnd > prepared.dataEndIso
        ? prepared.dataEndIso
        : rangeEnd < prepared.dataStartIso
          ? prepared.dataStartIso
          : rangeEnd;
    return clamped < effectiveStart ? effectiveStart : clamped;
  }, [prepared, rangeEnd, effectiveStart]);

  // Step 2: fast O(N) re-computation on Focus Date Range / Config change
  const analysis = useMemo(() => {
    if (!prepared || !effectiveStart || !effectiveEnd) return null;
    return analyzeGwLife(prepared, effectiveStart, effectiveEnd, config);
  }, [prepared, effectiveStart, effectiveEnd, config]);

  const applyPresetDays = useCallback(
    (days: number | 'all') => {
      if (!prepared || !prepared.dataStartIso || !prepared.dataEndIso) return;
      if (days === 'all') {
        setRangeStart(prepared.dataStartIso);
        setRangeEnd(prepared.dataEndIso);
      } else {
        const candidate = addDaysIso(prepared.dataEndIso, -(days - 1));
        setRangeStart(candidate > prepared.dataStartIso ? candidate : prepared.dataStartIso);
        setRangeEnd(prepared.dataEndIso);
      }
      setVisibleLimit(50);
    },
    [prepared]
  );

  const tabCounts = useMemo(() => {
    if (!analysis) return null;
    const active = analysis.players.filter((p) => p.isActiveInPeriod);
    return {
      eligible: analysis.summary.eligibleCount,
      high: analysis.summary.highPriorityCount,
      falling: analysis.summary.fallingRegularCount,
      comeback: analysis.summary.comebackCount,
      serial: active.filter((p) => p.periodIsSerial).length,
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

      if (tabFilter === 'inactive_life') {
        return !p.isActiveInPeriod;
      }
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
          return p.periodIsSerial;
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
    setFile1(null);
    setFile2(null);
    setError(null);
    setRangeStart('');
    setRangeEnd('');
    setExpandedKey(null);
    setSearchQuery('');
    setAgentFilter('all');
    setTabFilter('eligible');
    setSortKey('priority');
    setVisibleLimit(50);
  }, []);

  const handleSelectTab = useCallback((next: LifeTabFilter) => {
    setTabFilter(next);
    setVisibleLimit(50);
    setExpandedKey(null);
    if (next === 'inactive_life') {
      setSortKey('life_loss');
    } else if (tabFilter === 'inactive_life' && sortKey === 'life_loss') {
      setSortKey('priority');
    }
  }, [tabFilter, sortKey]);

  const renderUploadSlot = (
    slot: 1 | 2,
    parsed: GwParsedFile | null,
    label: string,
    hint: string,
    inputRef: React.RefObject<HTMLInputElement | null>
  ) => {
    const isDragging = dragSlot === slot;
    const isLoading = loadingSlot === slot;

    return (
      <div>
        <span className="block text-xs font-semibold text-[#b5b5c3] mb-2">
          {label}
        </span>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx,.xls,.ods,.txt"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              void handleUpload(f, slot);
              e.target.value = '';
            }
          }}
        />
        {!parsed ? (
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
              const f = e.dataTransfer.files?.[0];
              if (f) void handleUpload(f, slot);
            }}
            className={`min-h-[68px] px-4 py-3 rounded-xl border border-dashed flex items-center gap-3 cursor-pointer transition-colors ${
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
                {isLoading ? 'Dosya okunuyor...' : 'Dosya seçin veya sürükleyin'}
              </div>
              <div className="text-[11px] text-[#6c7293] truncate">{hint}</div>
            </div>
          </div>
        ) : (
          <div className="min-h-[68px] px-4 py-3 rounded-xl border border-[#3699ff]/35 bg-[#3699ff]/8 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#3699ff]/15 text-[#3699ff] flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[13px] font-semibold text-white truncate max-w-[240px]">
                    {parsed.meta.fileName}
                  </span>
                  {getKindBadge(parsed.meta.detectedKind)}
                </div>
                <div className="text-[11px] text-[#9899ac] tabular-nums mt-0.5">
                  {formatGwAmount(parsed.meta.rowCount)} satır
                  {parsed.meta.fixedHour24Count > 0 && (
                    <span className="text-[#ffc554]">
                      {' '}
                      · {parsed.meta.fixedHour24Count} saat düzeltildi
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-md text-[11px] font-medium text-[#8fc7ff] hover:bg-[#3699ff]/15 transition-colors"
              >
                Değiştir
              </button>
              <button
                type="button"
                onClick={() => (slot === 1 ? setFile1(null) : setFile2(null))}
                title="Dosyayı kaldır"
                className="p-1.5 rounded-md text-[#9899ac] hover:text-[#ff8795] hover:bg-[#e03e52]/15 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderMonthlyChart = (p: GwLifePlayerAnalysis) => {
    if (p.monthly.length === 0) {
      return <div className="text-[12px] text-[#6c7293]">Aylık veri yok.</div>;
    }
    const maxVal = Math.max(
      1,
      ...p.monthly.map((m) => Math.max(m.deposit, m.withdraw))
    );
    const months = p.monthly.slice(-12);

    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-[10px] text-[#9899ac]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-sm bg-[#1bc5bd]" />
              Yatırım
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-sm bg-[#e03e52]" />
              Çekim
            </span>
          </div>
          <span className="text-[#6c7293] tabular-nums">{months.length} ay</span>
        </div>

        <div className="h-[126px] flex items-end gap-1.5 px-1 pt-2 pb-1 rounded-lg bg-[#1e1e2d] border border-[#2b2b40] overflow-x-auto">
          {months.map((m) => {
            const depPct = m.deposit > 0 ? Math.max(5, Math.round((m.deposit / maxVal) * 100)) : 0;
            const wdPct = m.withdraw > 0 ? Math.max(5, Math.round((m.withdraw / maxVal) * 100)) : 0;
            const tooltip = `${m.label}\nYatırım: ${formatGwAmount(m.deposit)} TL (${m.depositCount} kez)\nÇekim: ${formatGwAmount(m.withdraw)} TL (${m.withdrawCount} kez)\nNet: ${m.netLoss >= 0 ? `-${formatGwAmount(m.netLoss)}` : `+${formatGwAmount(Math.abs(m.netLoss))}`} TL`;
            return (
              <div
                key={m.monthKey}
                title={tooltip}
                className="flex-1 min-w-[26px] h-full flex flex-col justify-end items-center gap-1 group"
              >
                <div className="w-full flex-1 flex items-end justify-center gap-0.5 px-0.5">
                  <div
                    className="w-1/2 max-w-[10px] rounded-t-sm bg-[#1bc5bd] group-hover:bg-[#5ce1da] transition-colors"
                    style={{ height: `${depPct}%` }}
                  />
                  <div
                    className="w-1/2 max-w-[10px] rounded-t-sm bg-[#e03e52] group-hover:bg-[#ff8795] transition-colors"
                    style={{ height: `${wdPct}%` }}
                  />
                </div>
                <span className="text-[9px] text-[#8e90a6] group-hover:text-white whitespace-nowrap leading-none tabular-nums">
                  {m.label}
                </span>
              </div>
            );
          })}
        </div>

        <div className="max-h-[108px] overflow-y-auto pr-1 space-y-1">
          {[...months].reverse().map((m) => (
            <div
              key={m.monthKey}
              className="flex items-center justify-between text-[11px] tabular-nums px-2 py-1 rounded bg-[#1e1e2d]/70"
            >
              <span className="text-[#9899ac] font-medium">{m.label}</span>
              <span className="text-[#d1d3e0]">
                <span className="text-[#5ce1da]">{formatCompactTl(m.deposit)}</span>
                {' / '}
                <span className="text-[#ff8795]">{formatCompactTl(m.withdraw)}</span>
              </span>
              <span
                className={`font-semibold min-w-[68px] text-right ${
                  m.netLoss >= 0 ? 'text-white' : 'text-[#ffc554]'
                }`}
              >
                {m.netLoss >= 0
                  ? `${formatCompactTl(m.netLoss)} kayıp`
                  : `+${formatCompactTl(Math.abs(m.netLoss))} kâr`}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderPlayerRow = (p: GwLifePlayerAnalysis) => {
    const isExpanded = expandedKey === p.userKey;
    const isBlocked = p.recommendedBonus === 0;
    const isLastWithdraw = p.lifeLastTxType === 'Withdraw';

    return (
      <div
        key={p.userKey}
        className={`border-b border-[#2b2b40] last:border-b-0 transition-colors ${
          isExpanded ? 'bg-[#1a1a29]' : 'hover:bg-[#232336]/60'
        }`}
      >
        <button
          type="button"
          onClick={() => setExpandedKey(isExpanded ? null : p.userKey)}
          className="w-full text-left px-4 py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center"
        >
          {/* Player, Agent & Behavior */}
          <div className="lg:col-span-3 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-7 h-7 rounded-md text-[11px] font-bold tabular-nums inline-flex items-center justify-center shrink-0 ${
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
                    className={`inline-flex items-center justify-center w-6 h-6 rounded-md shrink-0 transition-colors cursor-pointer ${
                      copiedUserKey === p.userKey
                        ? 'bg-[#11877b]/25 text-[#5ce1da]'
                        : 'text-[#6c7293] hover:text-white hover:bg-[#3699ff]/20'
                    }`}
                  >
                    {copiedUserKey === p.userKey ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#6c7293] truncate">
                  <span className="truncate">
                    {p.primaryAgent === 'Atanmamış' ? 'Temsilci yok' : `@${p.primaryAgent}`}
                  </span>
                  <span>·</span>
                  <span className="text-[#9899ac] truncate">{p.behaviorLabel}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Selected Period Metrics */}
          <div className="lg:col-span-3 tabular-nums">
            {p.isActiveInPeriod ? (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <div className="text-[10px] text-[#6c7293] lg:hidden">Dönem YT</div>
                  <div className="text-[12px] font-semibold text-[#5ce1da]">
                    {formatGwAmount(p.periodDeposit)}
                  </div>
                  <div className="text-[10px] text-[#6c7293]">{p.periodDepositCount} YT</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#6c7293] lg:hidden">Dönem WD</div>
                  <div
                    className={`text-[12px] font-semibold ${
                      p.periodWithdraw > 0 ? 'text-[#ff8795]' : 'text-[#6c7293]'
                    }`}
                  >
                    {formatGwAmount(p.periodWithdraw)}
                  </div>
                  <div className="text-[10px] text-[#6c7293]">{p.periodWithdrawCount} WD</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#6c7293] lg:hidden">Dönem Net</div>
                  <div
                    className={`text-[12px] font-bold ${
                      p.periodNetLoss > 0 ? 'text-white' : 'text-[#ffc554]'
                    }`}
                  >
                    {p.periodNetLoss > 0
                      ? formatGwAmount(p.periodNetLoss)
                      : `+${formatGwAmount(Math.abs(p.periodNetLoss))}`}
                  </div>
                  <div className="text-[10px] text-[#6c7293]">
                    {p.periodNetLoss > 0 ? 'kayıp' : 'kârda'}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-[#6c7293] italic">
                Seçili tarihlerde işlem yok
                {p.lifeDaysSinceLastDeposit !== null && (
                  <span className="not-italic block text-[10px] text-[#8e90a6]">
                    En son {p.lifeDaysSinceLastDeposit} gün önce yatırmış
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Life (All Time) Metrics */}
          <div className="lg:col-span-3 grid grid-cols-3 gap-2 tabular-nums lg:border-l lg:border-[#2b2b40] lg:pl-3">
            <div>
              <div className="text-[10px] text-[#6c7293] lg:hidden">Life YT</div>
              <div className="text-[12px] font-semibold text-[#8fc7ff]">
                {formatGwAmount(p.lifeDeposit)}
              </div>
              <div className="text-[10px] text-[#6c7293]">{p.lifeDepositCount} YT</div>
            </div>
            <div>
              <div className="text-[10px] text-[#6c7293] lg:hidden">Life WD</div>
              <div
                className={`text-[12px] font-semibold ${
                  p.lifeWithdraw > 0 ? 'text-[#ff9ea9]' : 'text-[#6c7293]'
                }`}
              >
                {formatGwAmount(p.lifeWithdraw)}
              </div>
              <div className="text-[10px] text-[#6c7293]">%{Math.round(p.lifeWithdrawRatioPct)}</div>
            </div>
            <div>
              <div className="text-[10px] text-[#6c7293] lg:hidden">Life Net</div>
              <div
                className={`text-[12px] font-bold ${
                  p.lifeNetLoss > 0 ? 'text-white' : 'text-[#ffc554]'
                }`}
              >
                {p.lifeNetLoss > 0
                  ? formatGwAmount(p.lifeNetLoss)
                  : `+${formatGwAmount(Math.abs(p.lifeNetLoss))}`}
              </div>
              <div className="text-[10px] text-[#6c7293]">
                {p.lifeNetLoss > 0 ? 'kayıp' : 'kârda'}
              </div>
            </div>
          </div>

          {/* Last Transaction */}
          <div className="lg:col-span-1 text-[11px] tabular-nums">
            <div
              className={`inline-flex items-center gap-1 font-semibold ${
                isLastWithdraw ? 'text-[#ff8795]' : 'text-[#4fd1c5]'
              }`}
            >
              {isLastWithdraw ? (
                <>
                  <ArrowUpRight className="w-3 h-3 shrink-0" />
                  WD
                </>
              ) : (
                <>
                  <ArrowDownLeft className="w-3 h-3 shrink-0" />
                  YT
                </>
              )}
            </div>
            <div className="text-[10px] text-[#6c7293] truncate">
              {formatIsoToTrDate(p.lifeLastTxIso)}
            </div>
          </div>

          {/* Recommended Bonus & 3x Max */}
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
                    {config.cashoutMultiplier}x Maks: {formatGwAmount(p.maxCashout)} TL
                  </div>
                </>
              )}
            </div>
            <div className="text-[#6c7293] shrink-0">
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </div>
          </div>
        </button>

        {/* Trend & Segment Pills */}
        <div className="px-4 pb-3 flex flex-wrap gap-1.5 -mt-1.5">
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-medium inline-flex items-center gap-1 ${getTrendBadgeStyle(
              p.trend
            )}`}
          >
            {p.trend === 'rising' && <TrendingUp className="w-3 h-3" />}
            {p.trend === 'falling' && <TrendingDown className="w-3 h-3" />}
            {p.trend === 'comeback' && <Zap className="w-3 h-3" />}
            {TREND_LABELS[p.trend]}
          </span>
          {p.segments.slice(0, 4).map((tag) => (
            <span
              key={tag}
              className={`px-2 py-0.5 rounded text-[10px] font-medium ${getSegmentStyle(tag)}`}
            >
              {LIFE_SEGMENT_LABELS[tag]}
            </span>
          ))}
        </div>

        {/* Expanded Deep-Dive Panel */}
        {isExpanded && (
          <div className="px-4 pb-4 pt-3 border-t border-[#2b2b40] bg-[#151521]/75 grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Column 1: Reasons & Trend Note */}
            <div className="xl:col-span-4 space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6c7293]">
                Neden Bu Tutar?
              </div>
              <ul className="space-y-1.5 text-[12px] text-[#d1d3e0]">
                {p.reasons.map((r, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#3699ff] shrink-0" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
              <div className="rounded-lg bg-[#1e1e2d] border border-[#2b2b40] px-3 py-2 text-[11px] text-[#b5b5c3]">
                <span className="font-semibold text-white">Eskiye Göre Durumu:</span>{' '}
                {p.trendNote}
              </div>
              {p.withdrewAfterPeriodEnd && (
                <div className="rounded-lg bg-[#e03e52]/12 border border-[#e03e52]/30 px-3 py-2 text-[11px] text-[#ff9ea9] flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Dikkat: Bu oyuncu seçtiğiniz tarih aralığı bittikten sonra çekim yapmış.
                  </span>
                </div>
              )}
            </div>

            {/* Column 2: Period + Life Behavioral Summary */}
            <div className="xl:col-span-4 space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6c7293]">
                Dönem & Life Özeti
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px] tabular-nums">
                <span className="text-[#6c7293]">Dönem YT / WD:</span>
                <span className="text-white font-medium">
                  {p.periodDepositCount} YT / {p.periodWithdrawCount} WD
                </span>
                <span className="text-[#6c7293]">Toplam YT / WD (Life):</span>
                <span className="text-white font-medium">
                  {p.lifeDepositCount} YT / {p.lifeWithdrawCount} WD
                </span>
                <span className="text-[#6c7293]">Ortalama Yatırım (Life):</span>
                <span className="text-white font-medium">
                  {formatGwAmount(p.lifeAvgDeposit)} TL
                </span>
                <span className="text-[#6c7293]">En Yüksek Tek Yatırım:</span>
                <span className="text-white font-medium">
                  {formatGwAmount(p.lifeMaxSingleDeposit)} TL
                </span>
                <span className="text-[#6c7293]">Aynı Gün En Çok (Life):</span>
                <span className="text-white font-medium">
                  {formatGwAmount(p.lifeMaxDailyDepositSum)} TL ({p.lifeMaxDailyDepositCount} kez)
                </span>
                <span className="text-[#6c7293]">En Çok Yatırdığı Saat:</span>
                <span className="text-white font-medium">{p.lifePeakHourWindow}</span>
                <span className="text-[#6c7293]">En Çok Yatırdığı Gün:</span>
                <span className="text-white font-medium">{p.lifePeakWeekday}</span>
                <span className="text-[#6c7293]">Kaç Günde Bir Yatırıyor:</span>
                <span className="text-white font-medium">
                  {p.lifeAvgGapDays !== null
                    ? `${p.lifeAvgGapDays.toFixed(1)} günde bir`
                    : 'Sadece 1 gün'}
                </span>
                <span className="text-[#6c7293]">En Uzun Ara:</span>
                <span className="text-white font-medium">
                  {p.lifeLongestGapDays !== null ? `${p.lifeLongestGapDays} gün` : '—'}
                </span>
                <span className="text-[#6c7293]">İlk Yatırım:</span>
                <span className="text-white font-medium">
                  {p.lifeFirstDepositIso ? formatIsoToTrDate(p.lifeFirstDepositIso) : '—'}
                </span>
                <span className="text-[#6c7293]">Son İşlem:</span>
                <span
                  className={`font-medium ${
                    p.lifeLastTxType === 'Withdraw' ? 'text-[#ff8795]' : 'text-[#5ce1da]'
                  }`}
                >
                  {p.lifeLastTxType === 'Withdraw' ? 'Çekim' : 'Yatırım'} · {p.lifeLastTxDate}
                </span>
              </div>
            </div>

            {/* Column 3: Monthly History Bars */}
            <div className="xl:col-span-4 space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6c7293]">
                Aylık Hareket (12 Ay)
              </div>
              {renderMonthlyChart(p)}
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
              Son 12 aylık yatırım ve çekim dosyalarını yükleyin; ardından GW vermek istediğiniz tarih aralığını aşağıdan seçin. Sistem hem seçili döneme hem oyuncunun tüm geçmişine (Life) bakar.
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
            file1,
            '1. Dosya (Yatırımlar)',
            '.csv, .xlsx, .xls — Uzun dönem Deposit geçmişi',
            slot1Ref
          )}
          {renderUploadSlot(
            2,
            file2,
            '2. Dosya (Çekimler)',
            '.csv, .xlsx, .xls — Uzun dönem Withdraw geçmişi',
            slot2Ref
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-[#e03e52]/40 bg-[#e03e52]/12 px-4 py-3 text-[13px] text-[#ff9ea9] flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Detected Full Span + Selectable Focus Date Range Bar */}
        {prepared && analysis && (
          <div className="rounded-xl bg-[#151521] border border-[#2b2b40] p-4 space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <History className="w-3.5 h-3.5 text-[#8fc7ff]" />
                  Tüm Veri (Life): {analysis.summary.dataStartLabel} –{' '}
                  {analysis.summary.dataEndLabel}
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
                    min={prepared.dataStartIso}
                    max={prepared.dataEndIso}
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
                    min={prepared.dataStartIso}
                    max={prepared.dataEndIso}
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
                Değişiklikler anında listeye yansır ve tarayıcınızda saklanır. Varsayılanlar cimri ve güvenli ayarlıdır.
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

            {/* Period Caps & Safety */}
            <div className="space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8fc7ff]">
                Dönem Güvenlik & Seri Kuralları
              </div>
              <div className="grid grid-cols-2 gap-3">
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
                  label="Seri Gün Eşiği"
                  value={config.serialMinDailyCount}
                  onChange={(v) => updateConfig('serialMinDailyCount', Math.round(v))}
                  min={2}
                  max={20}
                  suffix="×"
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
                  label="Tekil İşlem Tavanı"
                  value={config.singleDepositCapPct}
                  onChange={(v) => updateConfig('singleDepositCapPct', v)}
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
            12 aylık (veya daha uzun) yatırım ve çekim dosyalarını yüklediğinizde önce odaklanmak
            istediğiniz tarih aralığını seçeceksiniz. Sistem{' '}
            <span className="text-white font-medium">seçili dönemde aktif oyuncuları</span>{' '}
            tüm geçmişleriyle birlikte inceler; seçili tarihlerde işlem yapmamış eski oyuncuları ise
            ayrı <span className="text-[#8fc7ff] font-medium">Dönem Dışı (Life)</span> sekmesinde
            tutar.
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
              <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                {formatGwAmount(analysis.summary.periodNetLossTotal)} TL
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                Dönem Net Kayıp
              </div>
              <div className="relative text-[11px] text-white/75 mt-1 tabular-nums">
                Life Net: {formatGwAmount(analysis.summary.lifeNetLossTotal)} TL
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
                {analysis.summary.fallingRegularCount} yatırımı düşüyor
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
              {/* Segment Tabs with separated Dönem Dışı tab */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['eligible', 'GW Önerilenler', tabCounts.eligible],
                    ['high', 'Yüksek Öncelik', tabCounts.high],
                    ['falling', 'Yatırımı Düşüyor', tabCounts.falling],
                    ['comeback', 'Geri Döndü', tabCounts.comeback],
                    ['serial', 'Seri Yatırımcılar', tabCounts.serial],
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
                    tarihlerinde işlem yapmamıştır. Toplam (Life) kaybına göre büyükten küçüğe
                    sıralanmıştır; ana GW öneri listesini etkilemezler.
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

            {/* Table Header */}
            <div className="hidden lg:grid grid-cols-12 gap-3 px-4 py-2.5 bg-[#151521]/60 border-b border-[#2b2b40] text-[10px] font-semibold uppercase tracking-wider text-[#6c7293]">
              <div className="col-span-3">Skor · Oyuncu & Alışkanlık</div>
              <div className="col-span-3 grid grid-cols-3 gap-2">
                <span>Dönem YT</span>
                <span>Dönem WD</span>
                <span>Dönem Net</span>
              </div>
              <div className="col-span-3 grid grid-cols-3 gap-2 border-l border-[#2b2b40] pl-3">
                <span>Life YT</span>
                <span>Life WD</span>
                <span>Life Net</span>
              </div>
              <div className="col-span-1">Son İşlem</div>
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
