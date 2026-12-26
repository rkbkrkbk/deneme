import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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
  Gift,
  Info,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  analyzeGwTransactions,
  buildGwCsv,
  buildGwSlackReport,
  DEFAULT_GW_CONFIG,
  downloadGwRecommendedXlsx,
  formatGwAmount,
  formatIsoToTrDate,
  GwAlgorithmConfig,
  GwParsedFile,
  GwPlayerAnalysis,
  GwSegmentTag,
  parseTransactionsFile,
  SEGMENT_LABELS,
} from '../lib/gwAnalyzer';
import { foldAscii } from '../lib/ghostParser';

const STORAGE_KEY = 'gw_analyzer_config_v2';

type SegmentFilter =
  | 'all'
  | 'eligible'
  | 'high'
  | 'serial'
  | 'last_withdraw'
  | 'single_no_wd'
  | 'single_wd'
  | 'cooling_regular'
  | 'rare_dormant'
  | 'net_winner';

type SortKey =
  | 'priority'
  | 'bonus'
  | 'net_loss'
  | 'total_deposit'
  | 'deposit_count'
  | 'serial_days'
  | 'days_inactive'
  | 'last_tx';

function loadConfig(): GwAlgorithmConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_GW_CONFIG;
    const parsed = JSON.parse(raw) as Partial<GwAlgorithmConfig>;
    return {
      ...DEFAULT_GW_CONFIG,
      ...parsed,
    };
  } catch {
    return DEFAULT_GW_CONFIG;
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

function getSegmentStyle(tag: GwSegmentTag): string {
  switch (tag) {
    case 'last_withdraw':
      return 'bg-[#e03e52]/18 text-[#ff8795] border border-[#e03e52]/30';
    case 'net_winner':
      return 'bg-[#6c7293]/20 text-[#b5b5c3] border border-[#6c7293]/30';
    case 'high_withdraw_ratio':
      return 'bg-[#ffa800]/15 text-[#ffc554] border border-[#ffa800]/30';
    case 'single_dep_withdrew':
      return 'bg-[#e03e52]/12 text-[#ff9ea9] border border-[#e03e52]/25';
    case 'single_dep_no_wd':
      return 'bg-[#8950fc]/18 text-[#c3a3ff] border border-[#8950fc]/30';
    case 'cooling_regular':
      return 'bg-[#3699ff]/18 text-[#8fc7ff] border border-[#3699ff]/30';
    case 'rare_dormant':
      return 'bg-[#ffa800]/14 text-[#ffd073] border border-[#ffa800]/25';
    case 'serial_depositor':
      return 'bg-[#1bc5bd]/18 text-[#5ce1da] border border-[#1bc5bd]/30';
    case 'vip_loss':
      return 'bg-[#f64e60]/18 text-[#ff9aa4] border border-[#f64e60]/30';
    case 'steady_loser':
      return 'bg-[#2b2b40] text-[#b5b5c3] border border-[#3a3a54]';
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
          className="w-full h-9 px-3 rounded-lg bg-[#151521] border border-[#323248] text-[13px] font-medium text-white tabular-nums focus:outline-none focus:border-[#3699ff] pr-9"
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

export function GwBonusAnalyzer() {
  const slot1Ref = useRef<HTMLInputElement>(null);
  const slot2Ref = useRef<HTMLInputElement>(null);

  const [file1, setFile1] = useState<GwParsedFile | null>(null);
  const [file2, setFile2] = useState<GwParsedFile | null>(null);
  const [loadingSlot, setLoadingSlot] = useState<1 | 2 | null>(null);
  const [dragSlot, setDragSlot] = useState<1 | 2 | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [config, setConfig] = useState<GwAlgorithmConfig>(loadConfig);
  const [showConfig, setShowConfig] = useState(false);

  const [segmentFilter, setSegmentFilter] = useState<SegmentFilter>('eligible');
  const [agentFilter, setAgentFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('priority');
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

  const updateConfig = useCallback(<K extends keyof GwAlgorithmConfig>(
    key: K,
    value: GwAlgorithmConfig[K]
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

  const analysis = useMemo(() => {
    if (parsedFiles.length === 0) return null;
    return analyzeGwTransactions(parsedFiles, config);
  }, [parsedFiles, config]);

  const filterCounts = useMemo(() => {
    if (!analysis) return null;
    const p = analysis.players;
    return {
      all: p.length,
      eligible: analysis.summary.eligibleCount,
      high: analysis.summary.highPriorityCount,
      serial: analysis.summary.serialDepositorCount,
      last_withdraw: analysis.summary.blockedLastWithdrawCount,
      single_no_wd: analysis.summary.singleDepNoWdCount,
      single_wd: analysis.summary.singleDepWithdrewCount,
      cooling_regular: analysis.summary.coolingRegularCount,
      rare_dormant: analysis.summary.rareDormantCount,
      net_winner: p.filter((x) => x.segments.includes('net_winner')).length,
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

      switch (segmentFilter) {
        case 'eligible':
          return p.recommendedBonus > 0;
        case 'high':
          return p.tier === 'high';
        case 'serial':
          return p.isSerialDepositor;
        case 'last_withdraw':
          return p.lastTxType === 'Withdraw';
        case 'single_no_wd':
          return p.segments.includes('single_dep_no_wd');
        case 'single_wd':
          return p.segments.includes('single_dep_withdrew');
        case 'cooling_regular':
          return p.segments.includes('cooling_regular');
        case 'rare_dormant':
          return p.segments.includes('rare_dormant');
        case 'net_winner':
          return p.segments.includes('net_winner');
        default:
          return true;
      }
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortKey) {
        case 'bonus':
          return b.recommendedBonus - a.recommendedBonus || b.netLoss - a.netLoss;
        case 'net_loss':
          return b.netLoss - a.netLoss;
        case 'total_deposit':
          return b.totalDeposit - a.totalDeposit;
        case 'deposit_count':
          return b.depositCount - a.depositCount || b.totalDeposit - a.totalDeposit;
        case 'serial_days':
          return (
            b.serialDays - a.serialDays ||
            b.maxDailyDepositCount - a.maxDailyDepositCount ||
            b.maxDailyDepositSum - a.maxDailyDepositSum
          );
        case 'days_inactive':
          return (b.daysSinceLastDeposit ?? -1) - (a.daysSinceLastDeposit ?? -1) || b.netLoss - a.netLoss;
        case 'last_tx':
          return b.lastTxTimestamp - a.lastTxTimestamp;
        case 'priority':
        default:
          return b.priorityScore - a.priorityScore || b.netLoss - a.netLoss;
      }
    });

    return sorted;
  }, [analysis, agentFilter, searchQuery, segmentFilter, sortKey]);

  const visiblePlayers = useMemo(
    () => filteredPlayers.slice(0, visibleLimit),
    [filteredPlayers, visibleLimit]
  );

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
    const text = buildGwSlackReport(filteredPlayers, analysis.summary, config.cashoutMultiplier);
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

  const handleExportCsv = useCallback(() => {
    if (!analysis || filteredPlayers.length === 0) return;
    const csv = buildGwCsv(filteredPlayers);
    const filename = `gw-analiz-${analysis.summary.dateRangeStartIso || 'rapor'}-${analysis.summary.dateRangeEndIso || ''}.csv`;
    triggerCsvDownload(csv, filename);
  }, [analysis, filteredPlayers]);

  const recommendedForExport = useMemo(() => {
    if (!analysis) return [];
    return analysis.players.filter(
      (p) =>
        p.recommendedBonus > 0 &&
        (agentFilter === 'all' || p.primaryAgent === agentFilter)
    );
  }, [analysis, agentFilter]);

  const handleExportRecommendedXlsx = useCallback(() => {
    if (!analysis || recommendedForExport.length === 0) return;
    const filename = `gw-onerilenler-${analysis.summary.dateRangeStartIso || 'rapor'}-${analysis.summary.dateRangeEndIso || ''}.xlsx`;
    downloadGwRecommendedXlsx(recommendedForExport, filename);
  }, [analysis, recommendedForExport]);

  const handleResetAll = useCallback(() => {
    setFile1(null);
    setFile2(null);
    setError(null);
    setExpandedKey(null);
    setSearchQuery('');
    setAgentFilter('all');
    setSegmentFilter('eligible');
    setVisibleLimit(50);
  }, []);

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

  const renderPlayerRow = (p: GwPlayerAnalysis) => {
    const isExpanded = expandedKey === p.userKey;
    const isBlocked = p.recommendedBonus === 0;
    const isLastWithdraw = p.lastTxType === 'Withdraw';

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
          {/* Player & Agent */}
          <div className="lg:col-span-3 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-7 h-7 rounded-md text-[11px] font-bold tabular-nums inline-flex items-center justify-center shrink-0 ${
                  p.tier === 'high'
                    ? 'bg-[#11877b]/25 text-[#5ce1da]'
                    : p.tier === 'recommended'
                      ? 'bg-[#3699ff]/20 text-[#8fc7ff]'
                      : p.tier === 'review'
                        ? 'bg-[#ffa800]/18 text-[#ffc554]'
                        : 'bg-[#e03e52]/15 text-[#ff8795]'
                }`}
                title="Öncelik Skoru"
              >
                {isBlocked ? '—' : p.priorityScore}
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
                <div className="text-[11px] text-[#6c7293] truncate">
                  {p.primaryAgent === 'Atanmamış' ? 'Temsilci yok' : `@${p.primaryAgent}`}
                  {p.email && p.email !== p.loginName && (
                    <span className="hidden xl:inline"> · {p.email}</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Deposit / Withdraw / Net */}
          <div className="lg:col-span-3 grid grid-cols-3 gap-2 tabular-nums">
            <div>
              <div className="text-[10px] text-[#6c7293] lg:hidden">Yatırım</div>
              <div className="text-[13px] font-semibold text-[#5ce1da]">
                {formatGwAmount(p.totalDeposit)}
              </div>
              <div className="text-[10px] text-[#6c7293]">{p.depositCount} işlem</div>
            </div>
            <div>
              <div className="text-[10px] text-[#6c7293] lg:hidden">Çekim</div>
              <div
                className={`text-[13px] font-semibold ${
                  p.totalWithdraw > 0 ? 'text-[#ff8795]' : 'text-[#6c7293]'
                }`}
              >
                {formatGwAmount(p.totalWithdraw)}
              </div>
              <div className="text-[10px] text-[#6c7293]">{p.withdrawCount} işlem</div>
            </div>
            <div>
              <div className="text-[10px] text-[#6c7293] lg:hidden">Net Kayıp</div>
              <div
                className={`text-[13px] font-bold ${
                  p.netLoss > 0 ? 'text-white' : 'text-[#ffc554]'
                }`}
              >
                {p.netLoss > 0
                  ? `${formatGwAmount(p.netLoss)}`
                  : `+${formatGwAmount(Math.abs(p.netLoss))}`}
              </div>
              <div className="text-[10px] text-[#6c7293]">
                {p.netLoss > 0 ? 'kayıp' : 'kârda'}
              </div>
            </div>
          </div>

          {/* Serial / Frequency */}
          <div className="lg:col-span-2 text-[11px] space-y-0.5 tabular-nums">
            <div className="flex items-center gap-1.5 text-[#d1d3e0]">
              {p.isSerialDepositor ? (
                <span className="inline-flex items-center gap-1 text-[#5ce1da] font-semibold">
                  <Zap className="w-3 h-3" />
                  {p.serialDays} seri gün (maks {p.maxDailyDepositCount}×)
                </span>
              ) : (
                <span className="text-[#9899ac]">{p.activeDepositDays} aktif gün</span>
              )}
            </div>
            <div className="text-[#6c7293]">
              Maks tek: {formatGwAmount(p.maxSingleDeposit)}
              {p.isSerialDepositor && ` · Gün: ${formatGwAmount(p.maxDailyDepositSum)}`}
            </div>
          </div>

          {/* Last tx */}
          <div className="lg:col-span-2 text-[11px] tabular-nums">
            <div
              className={`inline-flex items-center gap-1 font-semibold ${
                isLastWithdraw ? 'text-[#ff8795]' : 'text-[#9899ac]'
              }`}
            >
              {isLastWithdraw ? (
                <>
                  <ArrowUpRight className="w-3 h-3" />
                  Son: Çekim
                </>
              ) : (
                <>
                  <ArrowDownLeft className="w-3 h-3 text-[#4fd1c5]" />
                  Son: Yatırım
                </>
              )}
            </div>
            <div className="text-[#6c7293]">
              {p.lastTxDate}
              {p.daysSinceLastDeposit !== null && (
                <span>
                  {' '}
                  · {p.daysSinceLastDeposit === 0 ? 'son gün' : `${p.daysSinceLastDeposit}g önce`}
                </span>
              )}
            </div>
          </div>

          {/* Recommended Bonus & 3x Max Cashout */}
          <div className="lg:col-span-2 flex items-center justify-between lg:justify-end gap-3 tabular-nums">
            <div className="text-left lg:text-right">
              {isBlocked ? (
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

        {/* Compact segment tags row */}
        {p.segments.length > 0 && (
          <div className="px-4 pb-3 flex flex-wrap gap-1.5 -mt-1.5">
            {p.segments.slice(0, 5).map((tag) => (
              <span
                key={tag}
                className={`px-2 py-0.5 rounded text-[10px] font-medium ${getSegmentStyle(tag)}`}
              >
                {SEGMENT_LABELS[tag]}
              </span>
            ))}
          </div>
        )}

        {/* Expanded detail breakdown */}
        {isExpanded && (
          <div className="px-4 pb-4 pt-3 border-t border-[#2b2b40] bg-[#151521]/70 grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 space-y-2">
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
            </div>

            <div className="lg:col-span-4 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6c7293]">
                Oyuncunun İşlem Özeti
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px] tabular-nums">
                <span className="text-[#6c7293]">Ortalama Yatırım:</span>
                <span className="text-white font-medium">{formatGwAmount(p.avgDeposit)} TL</span>
                <span className="text-[#6c7293]">En Yüksek Tek Yatırım:</span>
                <span className="text-white font-medium">{formatGwAmount(p.maxSingleDeposit)} TL</span>
                <span className="text-[#6c7293]">Aynı Gün En Çok:</span>
                <span className="text-white font-medium">
                  {p.maxDailyDepositDate
                    ? `${formatGwAmount(p.maxDailyDepositSum)} TL (${p.maxDailyDepositCount} kez)`
                    : '—'}
                </span>
                <span className="text-[#6c7293]">Çektiği / Yatırdığı:</span>
                <span className="text-white font-medium">%{Math.round(p.withdrawRatioPct)}</span>
                <span className="text-[#6c7293]">Kaç Günde Bir Yatırıyor:</span>
                <span className="text-white font-medium">
                  {p.avgDaysBetweenDepositDays !== null
                    ? `${p.avgDaysBetweenDepositDays.toFixed(1)} günde bir`
                    : 'Sadece 1 gün'}
                </span>
                <span className="text-[#6c7293]">Toplam YT / WD:</span>
                <span className="text-white font-medium">
                  {p.depositCount} YT / {p.withdrawCount} WD
                </span>
              </div>
            </div>

            <div className="lg:col-span-3 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6c7293]">
                Son Yatırım Günleri
              </div>
              {p.dailyDeposits.length === 0 ? (
                <div className="text-[12px] text-[#6c7293]">Yatırım kaydı yok.</div>
              ) : (
                <div className="flex flex-col gap-1 max-h-[160px] overflow-y-auto pr-1">
                  {p.dailyDeposits.slice(0, 10).map((d) => {
                    const isSer = d.count >= config.serialMinDailyCount;
                    return (
                      <div
                        key={d.dateIso}
                        className={`flex items-center justify-between px-2.5 py-1 rounded text-[11px] tabular-nums ${
                          isSer
                            ? 'bg-[#1bc5bd]/15 text-[#5ce1da] border border-[#1bc5bd]/25'
                            : 'bg-[#1e1e2d] text-[#b5b5c3]'
                        }`}
                      >
                        <span>
                          {formatIsoToTrDate(d.dateIso)}
                          {isSer && ' ⚡'}
                        </span>
                        <span className="font-semibold">
                          {d.count}× · {formatGwAmount(d.total)} TL
                        </span>
                      </div>
                    );
                  })}
                  {p.dailyDeposits.length > 10 && (
                    <div className="text-[10px] text-[#6c7293] text-center pt-1">
                      +{p.dailyDeposits.length - 10} gün daha
                    </div>
                  )}
                </div>
              )}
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
            <h2 className="text-[15px] font-semibold text-white">
              Yatırım & Çekim Dosyaları
            </h2>
            <p className="text-xs text-[#6c7293] mt-0.5">
              İki dosyayı ayrı ayrı veya ters sırada yükleyebilirsiniz; işlem tipi (Deposit / Withdraw) otomatik algılanır.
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
            '.csv, .xlsx, .xls — Deposit işlem geçmişi',
            slot1Ref
          )}
          {renderUploadSlot(
            2,
            file2,
            '2. Dosya (Çekimler)',
            '.csv, .xlsx, .xls — Withdraw işlem geçmişi',
            slot2Ref
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-[#e03e52]/40 bg-[#e03e52]/12 px-4 py-3 text-[13px] text-[#ff9ea9] flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Detected Date Range & Data Health Banner */}
        {analysis && (
          <div className="rounded-xl bg-[#151521] border border-[#2b2b40] px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Calendar className="w-3.5 h-3.5 text-[#3699ff]" />
                Tarih Aralığı: {analysis.summary.dateRangeStartLabel} –{' '}
                {analysis.summary.dateRangeEndLabel}
                <span className="text-[#6c7293] font-normal">
                  ({analysis.summary.spanDays} gün)
                </span>
              </span>
              <span className="text-[#9899ac] tabular-nums">
                {formatGwAmount(analysis.summary.totalDepositRows)} yatırım ·{' '}
                {formatGwAmount(analysis.summary.totalWithdrawRows)} çekim ·{' '}
                <span className="text-white font-medium">
                  {formatGwAmount(analysis.summary.uniqueUsers)} tekil oyuncu
                </span>
              </span>
            </div>
            {(analysis.summary.fixedHour24Count > 0 ||
              analysis.summary.duplicateRowsRemoved > 0) && (
              <div className="flex items-center gap-1.5 text-[11px] text-[#ffc554]">
                <Info className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {analysis.summary.fixedHour24Count > 0 &&
                    `${analysis.summary.fixedHour24Count} adet 24:xx gece yarısı kaydı 00:xx olarak düzeltildi`}
                  {analysis.summary.fixedHour24Count > 0 &&
                    analysis.summary.duplicateRowsRemoved > 0 &&
                    ' · '}
                  {analysis.summary.duplicateRowsRemoved > 0 &&
                    `${analysis.summary.duplicateRowsRemoved} mükerrer satır atlandı`}
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Collapsible Algorithm Configuration Panel */}
      {showConfig && (
        <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-[14px] font-semibold text-white">
                Bonus Hesaplama Ayarları
              </h3>
              <p className="text-xs text-[#6c7293] mt-0.5">
                Değişiklikler anında listeye yansır ve tarayıcınızda saklanır.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfig(DEFAULT_GW_CONFIG)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#b5b5c3] bg-[#151521] border border-[#323248] hover:text-white transition-colors shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Varsayılanlara Dön
            </button>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Core User Rules */}
            <div className="space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5ce1da]">
                Temel Kurallar & Bonus Tavanları
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <ConfigNumberField
                  label="Net Kayıp Oranı"
                  value={config.baseLossRatePct}
                  onChange={(v) => updateConfig('baseLossRatePct', v)}
                  min={1}
                  max={50}
                  step={0.5}
                  suffix="%"
                  hint="Taban bonus = Net Kayıp × %"
                />
                <ConfigNumberField
                  label="Maks Çekim Çarpanı"
                  value={config.cashoutMultiplier}
                  onChange={(v) => updateConfig('cashoutMultiplier', v)}
                  min={1}
                  max={10}
                  step={1}
                  suffix="x"
                  hint="Site ana kuralı: 3x"
                />
                <ConfigNumberField
                  label="Seri Gün Eşiği"
                  value={config.serialMinDailyCount}
                  onChange={(v) => updateConfig('serialMinDailyCount', Math.round(v))}
                  min={2}
                  max={20}
                  suffix="×"
                  hint="Aynı gün en az kaç yatırım"
                />
                <ConfigNumberField
                  label="Seri Gün Tavanı"
                  value={config.serialDailyCapPct}
                  onChange={(v) => updateConfig('serialDailyCapPct', v)}
                  min={5}
                  max={100}
                  suffix="%"
                  hint="En yoğun gün toplamı × %"
                />
                <ConfigNumberField
                  label="Tekil İşlem Tavanı"
                  value={config.singleDepositCapPct}
                  onChange={(v) => updateConfig('singleDepositCapPct', v)}
                  min={5}
                  max={100}
                  suffix="%"
                  hint="Seri olmayan: maks tekil × %"
                />
                <ConfigNumberField
                  label="Tek Yat. Koruma"
                  value={config.singleDepNoWdCapPct}
                  onChange={(v) => updateConfig('singleDepNoWdCapPct', v)}
                  min={5}
                  max={100}
                  suffix="%"
                  hint="1 yatırım (çekimsiz) tavanı"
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

            {/* Extra Algorithmic Parameters */}
            <div className="space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8fc7ff]">
                Ek Kurallar ve Sınırlar
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <ConfigNumberField
                  label="Seri Artışı"
                  value={config.serialBoostPct}
                  onChange={(v) => updateConfig('serialBoostPct', v)}
                  min={0}
                  max={100}
                  suffix="%"
                  hint="Seri yatırımcıya ek çarpan"
                />
                <ConfigNumberField
                  label="Geri Kazanım Artışı"
                  value={config.dormantBoostPct}
                  onChange={(v) => updateConfig('dormantBoostPct', v)}
                  min={0}
                  max={100}
                  suffix="%"
                  hint="Pasif kayıplıya ek çarpan"
                />
                <ConfigNumberField
                  label="Pasiflik Süresi"
                  value={config.dormantDaysThreshold}
                  onChange={(v) => updateConfig('dormantDaysThreshold', Math.round(v))}
                  min={1}
                  max={60}
                  suffix="gün"
                  hint="Son yatırımdan geçen gün"
                />
                <ConfigNumberField
                  label="Çekim Oranı Bloku"
                  value={config.maxWithdrawRatioPct}
                  onChange={(v) => updateConfig('maxWithdrawRatioPct', v)}
                  min={10}
                  max={100}
                  suffix="%"
                  hint="Çekim/Yatırım ≥ % ise verme"
                />
                <ConfigNumberField
                  label="Min Net Kayıp"
                  value={config.minLossThreshold}
                  onChange={(v) => updateConfig('minLossThreshold', v)}
                  min={0}
                  step={100}
                  suffix="TL"
                  hint="Altındaki kayıplara 0 TL"
                />
                <ConfigNumberField
                  label="Seyrek Eşiği"
                  value={config.rareMaxDeposits}
                  onChange={(v) => updateConfig('rareMaxDeposits', Math.round(v))}
                  min={1}
                  max={10}
                  suffix="adet"
                  hint="Dönem içi maks yatırım"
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
                  label="Yuvarlama Adımı"
                  value={config.roundStep}
                  onChange={(v) => updateConfig('roundStep', v)}
                  min={1}
                  step={25}
                  suffix="TL"
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Empty State */}
      {!analysis && (
        <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] px-6 py-14 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#3699ff]/15 text-[#3699ff] mx-auto flex items-center justify-center mb-4">
            <Gift className="w-6 h-6" />
          </div>
          <h3 className="text-[16px] font-semibold text-white">
            Analize başlamak için dosyaları yükleyin
          </h3>
          <p className="text-[13px] text-[#9899ac] max-w-xl mx-auto mt-2 leading-relaxed">
            Yukarıdaki alanlara yatırım ve çekim CSV/Excel dosyalarını yüklediğinizde sistem tarih
            aralığını otomatik tespit eder, kullanıcı bazlı toplamları hesaplar, seri yatırımcıları
            ve son işlemi çekim olanları ayırır ve{' '}
            <span className="text-white font-medium">{config.cashoutMultiplier}x maks çekim</span>{' '}
            kuralına göre şans bonusu önerilerini çıkarır.
          </p>
        </section>
      )}

      {/* Results */}
      {analysis && filterCounts && (
        <>
          {/* KPI Tiles */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="relative overflow-hidden rounded-xl bg-[#2574d1] text-white p-5">
              <Users className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                {formatGwAmount(analysis.summary.totalNetLoss)} TL
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                Toplam Net Kayıp
              </div>
              <div className="relative text-[11px] text-white/75 mt-1 tabular-nums">
                Yat: {formatGwAmount(analysis.summary.totalDepositAmount)} · Çek:{' '}
                {formatGwAmount(analysis.summary.totalWithdrawAmount)}
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl bg-[#11877b] text-white p-5">
              <Gift className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                {formatGwAmount(analysis.summary.totalRecommendedBonus)} TL
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                Önerilen Toplam GW
              </div>
              <div className="relative text-[11px] text-white/75 mt-1 tabular-nums">
                {config.cashoutMultiplier}x Maks Çekim:{' '}
                {formatGwAmount(analysis.summary.totalMaxCashoutExposure)} TL
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl bg-[#c97600] text-white p-5">
              <Flame className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                {analysis.summary.eligibleCount} oyuncu
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                GW Önerilen Oyuncular
              </div>
              <div className="relative text-[11px] text-white/75 mt-1 tabular-nums">
                {analysis.summary.highPriorityCount} yüksek öncelik ·{' '}
                {analysis.summary.serialDepositorCount} seri
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl bg-[#c43848] text-white p-5">
              <Ban className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                {analysis.summary.blockedLastWithdrawCount} oyuncu
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                Son İşlemi Çekim (Blok)
              </div>
              <div className="relative text-[11px] text-white/75 mt-1 tabular-nums">
                {analysis.summary.singleDepWithdrewCount} tek yatırım çekti ·{' '}
                {analysis.summary.singleDepNoWdCount} çekmedi
              </div>
            </div>
          </section>

          {/* Filters & Actions Card */}
          <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] overflow-hidden">
            <div className="p-4 sm:p-5 space-y-4 border-b border-[#2b2b40]">
              {/* Segment Tabs */}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['eligible', 'GW Önerilenler', filterCounts.eligible],
                    ['high', 'Yüksek Öncelik', filterCounts.high],
                    ['serial', 'Seri Yatırımcılar', filterCounts.serial],
                    ['last_withdraw', 'Son İşlemi Çekim', filterCounts.last_withdraw],
                    ['single_no_wd', 'Tek Yatırım · Çekmedi', filterCounts.single_no_wd],
                    ['single_wd', 'Tek Yatırım · Çekti', filterCounts.single_wd],
                    ['cooling_regular', 'Eskiden Aktifti · Durdu', filterCounts.cooling_regular],
                    ['rare_dormant', 'Seyrek / Gelmiyor', filterCounts.rare_dormant],
                    ['net_winner', 'Kârda / Başa Baş', filterCounts.net_winner],
                    ['all', 'Tümü', filterCounts.all],
                  ] as [SegmentFilter, string, number][]
                ).map(([key, label, count]) => {
                  const active = segmentFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setSegmentFilter(key);
                        setVisibleLimit(50);
                      }}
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
              </div>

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
                    <option value="all">Tüm Temsilciler ({analysis.summary.agents.length})</option>
                    {analysis.summary.agents.map((ag) => (
                      <option key={ag} value={ag}>
                        {ag === 'Atanmamış' ? 'Temsilcisi Olmayanlar' : `@${ag}`}
                      </option>
                    ))}
                  </select>
                  <select
                    value={sortKey}
                    onChange={(e) => setSortKey(e.target.value as SortKey)}
                    className="h-9 px-3 rounded-lg bg-[#151521] border border-[#323248] text-[13px] text-white focus:outline-none focus:border-[#3699ff]"
                  >
                    <option value="priority">Sırala: Öncelik Skoru</option>
                    <option value="bonus">Sırala: Önerilen GW</option>
                    <option value="net_loss">Sırala: Net Kayıp</option>
                    <option value="total_deposit">Sırala: Toplam Yatırım</option>
                    <option value="deposit_count">Sırala: Yatırım Adedi</option>
                    <option value="serial_days">Sırala: Seri Gün Sayısı</option>
                    <option value="days_inactive">Sırala: Ne Zamandır Gelmiyor</option>
                    <option value="last_tx">Sırala: Son İşlem Tarihi</option>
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
              <div className="col-span-3">Skor · Oyuncu & Temsilci</div>
              <div className="col-span-3 grid grid-cols-3 gap-2">
                <span>Yatırım</span>
                <span>Çekim</span>
                <span>Net Kayıp</span>
              </div>
              <div className="col-span-2">Seri & Sıklık</div>
              <div className="col-span-2">Son İşlem</div>
              <div className="col-span-2 text-right pr-6">Önerilen GW / {config.cashoutMultiplier}x</div>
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
