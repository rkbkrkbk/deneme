import { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  HelpCircle,
  History,
  Plus,
  Save,
  Search,
  Trash2,
  Undo2,
  Upload,
  UserCheck,
  UserMinus,
  UserX,
  X,
} from 'lucide-react';
import {
  buildGhostCsv,
  buildRepHtml,
  buildRepText,
  convertHtmlPasteToText,
  formatDayMonthTr,
  formatGhostAmount,
  getDaysAgoIso,
  GhostPlayer,
  parseGhostList,
  safeHttpUrl,
} from '../lib/ghostParser';
import { foldAscii } from '../lib/ghostParser';
import {
  buildCompanySlackReport,
  buildCompanySlackReportHtml,
  GhostAutoMatch,
  GhostAutoStatus,
  matchGhostsWithTransactions,
  sortKeptByWithdrawDateDesc,
} from '../lib/ghostAutoMatcher';
import {
  formatGwAmount,
  GwParsedFile,
  parseTransactionsFile,
} from '../lib/gwAnalyzer';

type FilterKind = 'all' | GhostAutoStatus | 'stale30' | 'overridden';

const SAVED_LIST_STORAGE_KEY = 'ghost_last_saved_list_v1';

interface SavedGhostList {
  savedAtIso: string;
  savedAtLabel: string;
  titleDate: string;
  players: GhostPlayer[];
  rawText: string;
  signature: string;
}

function makeListSignature(players: GhostPlayer[]): string {
  return players
    .map((p) => `${p.key}:${Math.round(p.amount)}:${p.rep}:${p.isNewBatch ? 1 : 0}:${p.batchDate ?? ''}`)
    .sort()
    .join('|');
}

function loadSavedList(): SavedGhostList | null {
  try {
    const raw = localStorage.getItem(SAVED_LIST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedGhostList>;
    if (!parsed || !Array.isArray(parsed.players) || parsed.players.length === 0) return null;
    return {
      savedAtIso: parsed.savedAtIso ?? '',
      savedAtLabel: parsed.savedAtLabel ?? '',
      titleDate: parsed.titleDate ?? '',
      players: parsed.players,
      rawText: parsed.rawText ?? '',
      signature: parsed.signature ?? makeListSignature(parsed.players),
    };
  } catch {
    return null;
  }
}

function formatNowLabelTr(): string {
  return new Date().toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function triggerDownload(content: string, filename: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatTodayTitleTr(): string {
  const d = new Date();
  return d.toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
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

function getStatusBadge(status: GhostAutoStatus, finalRemoved: boolean, isOverridden: boolean) {
  if (isOverridden) {
    return finalRemoved ? (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#11877b]/25 text-[#5ce1da] border border-[#11877b]/35">
        <CheckCircle2 className="w-3 h-3" />
        Elle Kaldırıldı
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#3699ff]/20 text-[#8fc7ff] border border-[#3699ff]/35">
        <Undo2 className="w-3 h-3" />
        Elle Tutuldu
      </span>
    );
  }

  switch (status) {
    case 'returned':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#11877b]/20 text-[#5ce1da] border border-[#11877b]/30">
          <UserCheck className="w-3 h-3" />
          Geri Geldi · Kaldırıldı
        </span>
      );
    case 'still_ghost':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#c43848]/20 text-[#ff8795] border border-[#c43848]/30">
          <UserMinus className="w-3 h-3" />
          Gelmedi · Kalıyor
        </span>
      );
    case 'deposit_only':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#ffa800]/18 text-[#ffc554] border border-[#ffa800]/30">
          <AlertTriangle className="w-3 h-3" />
          Çekim Yok · Kontrol Et
        </span>
      );
    case 'not_found':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#6c7293]/20 text-[#b5b5c3] border border-[#6c7293]/30">
          <HelpCircle className="w-3 h-3" />
          Dosyada Yok
        </span>
      );
  }
}

export function GhostPlayersAuto() {
  const slot1Ref = useRef<HTMLInputElement>(null);
  const slot2Ref = useRef<HTMLInputElement>(null);

  const [existingText, setExistingText] = useState('');
  const [newBatchText, setNewBatchText] = useState('');
  const [newBatchDate, setNewBatchDate] = useState<string>(() => getDaysAgoIso(2));
  const [showNewBatch, setShowNewBatch] = useState(false);

  const [file1, setFile1] = useState<GwParsedFile | null>(null);
  const [file2, setFile2] = useState<GwParsedFile | null>(null);
  const [loadingSlot, setLoadingSlot] = useState<1 | 2 | null>(null);
  const [dragSlot, setDragSlot] = useState<1 | 2 | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  // Manual override map: player.key -> true (remove) | false (keep)
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [filterKind, setFilterKind] = useState<FilterKind>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [outputView, setOutputView] = useState<'by_rep' | 'preview'>('preview');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedUserKey, setCopiedUserKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Saved last list memory & explicit prompts
  const [savedList, setSavedList] = useState<SavedGhostList | null>(loadSavedList);
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);
  const [dismissedSaveSig, setDismissedSaveSig] = useState<string | null>(null);
  const [dismissedStaleKey, setDismissedStaleKey] = useState<string | null>(null);
  const [justSavedToast, setJustSavedToast] = useState<string | null>(null);

  const existingParsed = useMemo(() => {
    if (!existingText.trim()) return null;
    return parseGhostList(existingText);
  }, [existingText]);

  const newBatchParsed = useMemo(() => {
    if (!newBatchText.trim()) return null;
    return parseGhostList(newBatchText);
  }, [newBatchText]);

  const parsedFiles = useMemo(() => {
    const list: GwParsedFile[] = [];
    if (file1) list.push(file1);
    if (file2) list.push(file2);
    return list;
  }, [file1, file2]);

  const comparisonSource: 'pasted' | 'saved' | null = useMemo(() => {
    if (existingParsed && existingParsed.players.length > 0) return 'pasted';
    if (savedList && savedList.players.length > 0) return 'saved';
    return null;
  }, [existingParsed, savedList]);

  const sourcePlayers = useMemo(() => {
    if (comparisonSource === 'pasted' && existingParsed) return existingParsed.players;
    if (comparisonSource === 'saved' && savedList) return savedList.players;
    return [];
  }, [comparisonSource, existingParsed, savedList]);

  const matchResult = useMemo(() => {
    if (sourcePlayers.length === 0 || parsedFiles.length === 0) {
      return null;
    }
    return matchGhostsWithTransactions(sourcePlayers, parsedFiles);
  }, [sourcePlayers, parsedFiles]);

  const isMatchRemoved = useCallback(
    (m: GhostAutoMatch) => {
      if (Object.prototype.hasOwnProperty.call(overrides, m.player.key)) {
        return overrides[m.player.key];
      }
      return m.autoRemove;
    },
    [overrides]
  );

  const staleAllMatches = useMemo(() => {
    if (!matchResult) return [];
    return matchResult.matches
      .filter(
        (m) =>
          m.status === 'still_ghost' &&
          m.daysSinceLastWithdraw !== null &&
          m.daysSinceLastWithdraw >= 30
      )
      .sort((a, b) => (b.daysSinceLastWithdraw ?? 0) - (a.daysSinceLastWithdraw ?? 0));
  }, [matchResult]);

  const stalePendingMatches = useMemo(
    () => staleAllMatches.filter((m) => !isMatchRemoved(m)),
    [staleAllMatches, isMatchRemoved]
  );

  const stalePromptKey = useMemo(() => {
    if (!matchResult || staleAllMatches.length === 0) return '';
    return `${matchResult.summary.dateRangeEndIso}:${staleAllMatches.map((m) => m.player.key).join(',')}`;
  }, [matchResult, staleAllMatches]);

  const handleRemoveAllStale = useCallback(() => {
    setOverrides((prev) => {
      const next = { ...prev };
      for (const m of staleAllMatches) {
        next[m.player.key] = true;
      }
      return next;
    });
  }, [staleAllMatches]);

  const handleRemoveSingleMatch = useCallback((m: GhostAutoMatch) => {
    setOverrides((prev) => ({ ...prev, [m.player.key]: true }));
  }, []);

  const toggleOverride = useCallback((m: GhostAutoMatch) => {
    setOverrides((prev) => {
      const current = Object.prototype.hasOwnProperty.call(prev, m.player.key)
        ? prev[m.player.key]
        : m.autoRemove;
      const next = !current;
      // If toggling back to default, clear override
      if (next === m.autoRemove) {
        const copy = { ...prev };
        delete copy[m.player.key];
        return copy;
      }
      return { ...prev, [m.player.key]: next };
    });
  }, []);

  const handleUpload = useCallback(async (file: File, slot: 1 | 2) => {
    setLoadingSlot(slot);
    setFileError(null);
    try {
      const parsed = await parseTransactionsFile(file);
      if (slot === 1) setFile1(parsed);
      else setFile2(parsed);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Dosya okunamadı.');
    } finally {
      setLoadingSlot(null);
    }
  }, []);

  const handlePasteWithLinks = useCallback(
    (
      e: React.ClipboardEvent<HTMLTextAreaElement>,
      setter: React.Dispatch<React.SetStateAction<string>>
    ) => {
      const html = e.clipboardData.getData('text/html');
      if (!html || !/<a\s/i.test(html)) return;
      e.preventDefault();
      const converted = convertHtmlPasteToText(html);
      const target = e.currentTarget;
      const start = target.selectionStart ?? target.value.length;
      const end = target.selectionEnd ?? target.value.length;
      setter((prev) => prev.slice(0, start) + converted + prev.slice(end));
    },
    []
  );

  const handleCopyUsername = useCallback(async (key: string, username: string) => {
    try {
      await navigator.clipboard.writeText(username);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = username;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedUserKey(key);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedUserKey((curr) => (curr === key ? null : curr));
    }, 1500);
  }, []);

  const filteredMatches = useMemo(() => {
    if (!matchResult) return [];
    const q = foldAscii(searchQuery.trim());
    return matchResult.matches.filter((m) => {
      if (q) {
        const hay = foldAscii(`${m.player.username} ${m.player.fullName} ${m.player.rep}`);
        if (!hay.includes(q)) return false;
      }
      if (filterKind === 'overridden') {
        return Object.prototype.hasOwnProperty.call(overrides, m.player.key);
      }
      if (filterKind === 'stale30') {
        return (
          m.status === 'still_ghost' &&
          m.daysSinceLastWithdraw !== null &&
          m.daysSinceLastWithdraw >= 30
        );
      }
      if (filterKind !== 'all') {
        return m.status === filterKind;
      }
      return true;
    });
  }, [matchResult, filterKind, searchQuery, overrides]);

  const keptMatches = useMemo(() => {
    if (!matchResult) return [];
    return matchResult.matches.filter((m) => !isMatchRemoved(m));
  }, [matchResult, isMatchRemoved]);

  const newBatchPlayers: GhostPlayer[] = useMemo(
    () =>
      (newBatchParsed?.players ?? []).map((p) => ({
        ...p,
        isNewBatch: true,
        batchDate: newBatchDate,
        status: 'waiting',
      })),
    [newBatchParsed, newBatchDate]
  );

  // Final list = new batch (top) + kept existing sorted newest -> oldest withdrawal date
  const finalPlayers: GhostPlayer[] = useMemo(
    () => [...newBatchPlayers, ...sortKeptByWithdrawDateDesc(keptMatches)],
    [keptMatches, newBatchPlayers]
  );

  const titleDate = useMemo(() => formatTodayTitleTr(), []);

  const reportText = useMemo(() => {
    if (!matchResult) return '';
    return buildCompanySlackReport(keptMatches, newBatchPlayers, titleDate, newBatchDate);
  }, [matchResult, keptMatches, newBatchPlayers, titleDate, newBatchDate]);

  const reportHtml = useMemo(() => {
    if (!matchResult) return '';
    return buildCompanySlackReportHtml(keptMatches, newBatchPlayers, titleDate, newBatchDate);
  }, [matchResult, keptMatches, newBatchPlayers, titleDate, newBatchDate]);

  const handleCopyRich = useCallback(async (id: string, plainText: string, html?: string) => {
    if (!plainText) return;
    try {
      if (html && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([plainText], { type: 'text/plain' }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(plainText);
      }
    } catch {
      const ta = document.createElement('textarea');
      ta.value = plainText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === id ? null : curr));
    }, 2000);
  }, []);

  const groupedByRep = useMemo(() => {
    const repMap = new Map<string, { display: string; list: GhostPlayer[]; total: number }>();
    const unassigned: GhostPlayer[] = [];
    for (const p of finalPlayers) {
      if (!p.rep.trim()) {
        unassigned.push(p);
        continue;
      }
      const key = foldAscii(p.rep.trim());
      const entry = repMap.get(key);
      if (entry) {
        entry.list.push(p);
        entry.total += p.amount;
      } else {
        repMap.set(key, { display: p.rep.trim(), list: [p], total: p.amount });
      }
    }
    // Preserve newest-to-oldest order (finalPlayers is already sorted newest -> oldest)
    const groups = Array.from(repMap.values())
      .map((entry) => ({
        rep: entry.display,
        list: entry.list,
        total: entry.total,
      }))
      .sort((a, b) => a.rep.localeCompare(b.rep, 'tr-TR'));
    if (unassigned.length > 0) {
      groups.push({
        rep: '',
        list: unassigned,
        total: unassigned.reduce((s, p) => s + p.amount, 0),
      });
    }
    return groups;
  }, [finalPlayers]);

  const returnedInfoText = useMemo(() => {
    if (!matchResult) return '';
    const returned = matchResult.matches.filter((m) => m.status === 'returned');
    if (returned.length === 0) return '';
    const lines = [
      `✅ GERİ GELENLER (BİLGİ) — ${titleDate}`,
      `Toplam ${returned.length} oyuncu çekimden sonra tekrar yatırım yaptı:`,
      '',
    ];
    for (const m of returned) {
      const when =
        m.depositsAfterWdCount === 1 && m.firstDepositAfterWd
          ? `${m.firstDepositAfterWd.dateTimeLabel} (${formatGhostAmount(m.firstDepositAfterWd.amount)})`
          : m.firstDepositAfterWd && m.latestDepositAfterWd
            ? `${m.firstDepositAfterWd.dateTimeLabel} – ${m.latestDepositAfterWd.dateTimeLabel} (${m.depositsAfterWdCount} kez · ${formatGhostAmount(m.depositsAfterWdTotal)})`
            : '';
      const repTag = m.player.rep ? ` @${m.player.rep}` : '';
      lines.push(`• ${m.player.username}${m.player.fullName ? ` — ${m.player.fullName}` : ''} | Yatırım: ${when}${repTag}`);
    }
    return lines.join('\n');
  }, [matchResult, titleDate]);

  const handleDownloadCsv = useCallback(() => {
    if (finalPlayers.length === 0) return;
    const csv = buildGhostCsv(finalPlayers);
    triggerDownload(csv, `cekip-gelmeyenler-guncel-${getDaysAgoIso(0)}.csv`);
  }, [finalPlayers]);

  const currentFinalSig = useMemo(() => {
    if (finalPlayers.length === 0) return '';
    return makeListSignature(finalPlayers);
  }, [finalPlayers]);

  const shouldAskSave = useMemo(() => {
    if (!matchResult || finalPlayers.length === 0 || !currentFinalSig) return false;
    if (savedList?.signature === currentFinalSig) return false;
    if (dismissedSaveSig === currentFinalSig) return false;
    return true;
  }, [matchResult, finalPlayers.length, currentFinalSig, savedList, dismissedSaveSig]);

  const persistGhostList = useCallback((playersToSave: GhostPlayer[], rawTextToSave: string) => {
    if (playersToSave.length === 0) return;
    const payload: SavedGhostList = {
      savedAtIso: getDaysAgoIso(0),
      savedAtLabel: formatNowLabelTr(),
      titleDate: formatTodayTitleTr(),
      players: playersToSave,
      rawText: rawTextToSave,
      signature: makeListSignature(playersToSave),
    };
    try {
      localStorage.setItem(SAVED_LIST_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
    setSavedList(payload);
    setDismissedSaveSig(payload.signature);
    setJustSavedToast(`${playersToSave.length} oyunculu liste kaydedildi.`);
    window.setTimeout(() => setJustSavedToast(null), 2500);
  }, []);

  const handleSaveCurrentFinalList = useCallback(() => {
    persistGhostList(finalPlayers, reportText);
  }, [persistGhostList, finalPlayers, reportText]);

  const handleSavePastedBaseline = useCallback(() => {
    if (!existingParsed || existingParsed.players.length === 0) return;
    persistGhostList(existingParsed.players, existingText);
  }, [persistGhostList, existingParsed, existingText]);

  const handleLoadSavedToInput = useCallback(() => {
    if (!savedList) return;
    const text =
      savedList.rawText.trim() ||
      savedList.players
        .map((p) => {
          const rep = p.rep ? ` @${p.rep}` : '';
          return `${p.username}${p.fullName ? ` - ${p.fullName}` : ''} - ${formatGhostAmount(p.amount)}${rep}`;
        })
        .join('\n');
    setExistingText(text);
    setOverrides({});
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [savedList]);

  const handleDeleteSavedList = useCallback(() => {
    try {
      localStorage.removeItem(SAVED_LIST_STORAGE_KEY);
    } catch {
      // ignore
    }
    setSavedList(null);
    setShowSavedDrawer(false);
    setDismissedSaveSig(null);
  }, []);

  const handleResetAll = useCallback(() => {
    setExistingText('');
    setNewBatchText('');
    setFile1(null);
    setFile2(null);
    setOverrides({});
    setSearchQuery('');
    setFilterKind('all');
    setFileError(null);
    setDismissedSaveSig(null);
    setDismissedStaleKey(null);
  }, []);

  const overriddenCount = Object.keys(overrides).length;

  const finalRemovedCount = useMemo(() => {
    if (!matchResult) return 0;
    return matchResult.matches.filter((m) => isMatchRemoved(m)).length;
  }, [matchResult, isMatchRemoved]);

  const finalKeptCount = useMemo(() => {
    if (!matchResult) return 0;
    return matchResult.matches.length - finalRemovedCount;
  }, [matchResult, finalRemovedCount]);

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
        <span className="block text-xs font-semibold text-[#b5b5c3] mb-1.5">{label}</span>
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
            className={`min-h-[62px] px-3.5 py-2.5 rounded-xl border border-dashed flex items-center gap-3 cursor-pointer transition-colors ${
              isDragging
                ? 'border-[#3699ff] bg-[#3699ff]/12 text-[#8fc7ff]'
                : 'border-[#3a3a54] bg-[#151521] text-[#9899ac] hover:border-[#3699ff] hover:bg-[#1a1f32]'
            }`}
          >
            <div className="w-8 h-8 rounded-lg bg-[#3699ff]/15 text-[#3699ff] flex items-center justify-center shrink-0">
              <Upload className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-medium text-white truncate">
                {isLoading ? 'Okunuyor...' : 'Dosya seç veya sürükle'}
              </div>
              <div className="text-[10.5px] text-[#6c7293] truncate">{hint}</div>
            </div>
          </div>
        ) : (
          <div className="min-h-[62px] px-3.5 py-2.5 rounded-xl border border-[#3699ff]/35 bg-[#3699ff]/8 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileSpreadsheet className="w-4 h-4 text-[#3699ff] shrink-0" />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[12.5px] font-semibold text-white truncate max-w-[180px]">
                    {parsed.meta.fileName}
                  </span>
                  {getKindBadge(parsed.meta.detectedKind)}
                </div>
                <div className="text-[10.5px] text-[#9899ac] tabular-nums">
                  {formatGwAmount(parsed.meta.rowCount)} satır
                  {parsed.meta.fixedHour24Count > 0 && (
                    <span className="text-[#ffc554]"> · {parsed.meta.fixedHour24Count} saat düzeltildi</span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => (slot === 1 ? setFile1(null) : setFile2(null))}
              title="Kaldır"
              className="p-1.5 rounded-md text-[#9899ac] hover:text-[#ff8795] hover:bg-[#e03e52]/15 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Note */}
      <section className="rounded-xl bg-[#1e1e2d] border border-[#2b2b40] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="text-[12.5px] text-[#9899ac]">
          Mevcut listeyi yapıştırıp güncel yatırım ve çekim dosyalarını yükleyin; son çekiminden sonra yatırım yapanlar otomatik olarak listeden kaldırılır.
        </div>
        {(existingText || parsedFiles.length > 0) && (
          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#151521] border border-[#323248] text-[#ff8795] hover:bg-[#e03e52]/15 transition-colors shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Sıfırla
          </button>
        )}
      </section>

      {/* Step 1 & Step 2 Side-by-Side */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Step 1: Existing List Paste */}
        <section className="xl:col-span-6 bg-[#1e1e2d] rounded-xl border border-[#2b2b40] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[14px] font-semibold text-white">
                1. Mevcut Çekip Gelmeyenler Listesi
              </h2>
              <p className="text-[11.5px] text-[#6c7293] mt-0.5">
                Slack&apos;ten veya panelden linkli olarak yapıştırabilirsiniz.
              </p>
            </div>
            {existingParsed && existingParsed.players.length > 0 && (
              <span className="px-2.5 py-1 rounded-md bg-[#3699ff]/15 text-[#8fc7ff] text-[11px] font-semibold tabular-nums shrink-0">
                {existingParsed.players.length} oyuncu
              </span>
            )}
          </div>

          <textarea
            value={existingText}
            onChange={(e) => {
              setExistingText(e.target.value);
              setOverrides({});
            }}
            onPaste={(e) => handlePasteWithLinks(e, setExistingText)}
            rows={7}
            placeholder="Mevcut çekip gelmeyenler listesini buraya yapıştırın..."
            className="w-full rounded-xl bg-[#151521] border border-[#323248] p-3.5 text-[12.5px] text-white placeholder-[#6c7293] focus:outline-none focus:border-[#3699ff] resize-y"
          />

          {existingParsed && existingParsed.players.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9899ac] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  Toplam tutar:{' '}
                  <strong className="text-white">
                    {formatGhostAmount(
                      existingParsed.players.reduce((s, p) => s + p.amount, 0)
                    )}
                  </strong>
                </span>
                {existingParsed.skippedLines > 0 && (
                  <span className="text-[#ffc554]">
                    {existingParsed.skippedLines} satır atlandı
                  </span>
                )}
              </div>
              {!matchResult && (
                <button
                  type="button"
                  onClick={handleSavePastedBaseline}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#3699ff]/15 text-[#8fc7ff] hover:bg-[#3699ff]/25 font-medium transition-colors"
                >
                  <Save className="w-3 h-3" />
                  Hafızaya Kaydet
                </button>
              )}
            </div>
          )}
          {!existingText.trim() && savedList && (
            <div className="rounded-lg bg-[#3699ff]/10 border border-[#3699ff]/25 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#b9dcff]">
              <span>
                Kayıtlı son liste hazır (<strong>{savedList.players.length} oyuncu</strong> ·{' '}
                {savedList.savedAtLabel}). Sadece Excel yükleyerek otomatik karşılaştırabilirsiniz.
              </span>
              <button
                type="button"
                onClick={handleLoadSavedToInput}
                className="text-[#8fc7ff] hover:text-white font-semibold underline-offset-2 hover:underline shrink-0"
              >
                Buraya Yapıştır
              </button>
            </div>
          )}
        </section>

        {/* Step 2: Upload Deposit & Withdraw Excel/CSV */}
        <section className="xl:col-span-6 bg-[#1e1e2d] rounded-xl border border-[#2b2b40] p-5 space-y-4">
          <div>
            <h2 className="text-[14px] font-semibold text-white">
              2. Güncel Yatırım & Çekim Dosyaları
            </h2>
            <p className="text-[11.5px] text-[#6c7293] mt-0.5">
              Son 2 ayın yatırım (Deposit) ve çekim (Withdraw) Excel/CSV dosyalarını yükleyin.
            </p>
          </div>

          <div className="space-y-3">
            {renderUploadSlot(
              1,
              file1,
              'Yatırımlar Dosyası',
              '.csv, .xlsx, .xls — Deposit kayıtları',
              slot1Ref
            )}
            {renderUploadSlot(
              2,
              file2,
              'Çekimler Dosyası',
              '.csv, .xlsx, .xls — Withdraw kayıtları',
              slot2Ref
            )}
          </div>

          {fileError && (
            <div className="rounded-lg border border-[#e03e52]/40 bg-[#e03e52]/12 px-3.5 py-2.5 text-[12px] text-[#ff9ea9] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{fileError}</span>
            </div>
          )}

          {matchResult && (
            <div className="rounded-xl bg-[#151521] border border-[#2b2b40] px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Calendar className="w-3.5 h-3.5 text-[#3699ff]" />
                {matchResult.summary.dateRangeStartLabel} – {matchResult.summary.dateRangeEndLabel}
                <span className="text-[#6c7293] font-normal">
                  ({matchResult.summary.spanDays} gün)
                </span>
              </span>
              <span className="text-[#9899ac] tabular-nums">
                {formatGwAmount(matchResult.summary.totalDepositRows)} YT ·{' '}
                {formatGwAmount(matchResult.summary.totalWithdrawRows)} WD
              </span>
            </div>
          )}
        </section>
      </div>

      {/* Results Section */}
      {matchResult && (
        <>
          {/* Auto-Comparison Banner when comparing against saved list */}
          {comparisonSource === 'saved' && savedList && (
            <div className="rounded-xl bg-[#3699ff]/12 border border-[#3699ff]/35 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#cde5ff]">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#8fc7ff] shrink-0" />
                <span>
                  Yeni Excel otomatik olarak kayıtlı son listenizle (
                  <strong>{savedList.savedAtLabel}</strong> ·{' '}
                  <strong>{savedList.players.length} oyuncu</strong>) karşılaştırıldı.
                </span>
              </div>
              <button
                type="button"
                onClick={handleLoadSavedToInput}
                className="px-2.5 py-1 rounded-md bg-[#151521] border border-[#3699ff]/40 text-[#8fc7ff] hover:text-white font-medium whitespace-nowrap shrink-0"
              >
                Listeyi 1. Kutuya Al
              </button>
            </div>
          )}

          {/* KPI Tiles */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="relative overflow-hidden rounded-xl bg-[#11877b] text-white p-5">
              <UserCheck className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative text-2xl font-bold tabular-nums">
                {matchResult.summary.returnedCount} kişi
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                Geri Geldi · Otomatik Kaldırıldı
              </div>
              <div className="relative text-[11px] text-white/75 mt-1 tabular-nums">
                {formatGhostAmount(matchResult.summary.returnedAmount)}
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl bg-[#c43848] text-white p-5">
              <UserMinus className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative text-2xl font-bold tabular-nums">
                {matchResult.summary.stillGhostCount} kişi
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                Hâlâ Gelmedi · Listede Kalıyor
              </div>
              <div className="relative text-[11px] text-white/75 mt-1 tabular-nums">
                {formatGhostAmount(matchResult.summary.stillGhostAmount)}
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl bg-[#c97600] text-white p-5">
              <AlertTriangle className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative text-2xl font-bold tabular-nums">
                {matchResult.summary.depositOnlyCount} kişi
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                Çekim Yok · Yatırım Var (Kontrol Et)
              </div>
              <div className="relative text-[11px] text-white/75 mt-1">
                Çekimi daha eski olabilir
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl bg-[#2574d1] text-white p-5">
              <UserX className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none" />
              <div className="relative text-2xl font-bold tabular-nums">
                {matchResult.summary.notFoundCount} kişi
              </div>
              <div className="relative text-xs font-medium text-white/90 mt-1">
                Dosyada Bulunamadı
              </div>
              <div className="relative text-[11px] text-white/75 mt-1 tabular-nums">
                Son liste: {finalKeptCount} kaldı / {finalRemovedCount} silindi
              </div>
            </div>
          </section>

          {/* 1+ Month Stale Ghost Prompt */}
          {stalePendingMatches.length > 0 && dismissedStaleKey !== stalePromptKey && (
            <section className="rounded-xl border border-[#ffa800]/45 bg-[#ffa800]/10 p-4 sm:p-5 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Clock className="w-5 h-5 text-[#ffc554] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-[14px] font-semibold text-white">
                      1 aydan uzun süredir gelmeyen {stalePendingMatches.length} oyuncu var
                    </h3>
                    <p className="text-[12px] text-[#f7e2b2] mt-0.5">
                      Bu oyuncular son çekiminden beri 30+ gündür geri gelmedi. Listeden kaldırmak
                      ister misiniz?
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleRemoveAllStale}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold bg-[#c97600] hover:bg-[#b36900] text-white transition-colors whitespace-nowrap"
                  >
                    <UserX className="w-3.5 h-3.5" />
                    Tümünü Kaldır ({stalePendingMatches.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedStaleKey(stalePromptKey)}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium bg-[#151521] border border-[#323248] text-[#d1d3e0] hover:text-white transition-colors whitespace-nowrap"
                  >
                    Listede Kalsın
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                {stalePendingMatches.map((m) => (
                  <div
                    key={m.player.key}
                    className="rounded-lg bg-[#151521]/85 border border-[#ffa800]/25 px-3 py-2 flex items-center justify-between gap-2 text-xs tabular-nums"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">{m.player.username}</div>
                      <div className="text-[10.5px] text-[#f5d58e]">
                        <strong>{m.daysSinceLastWithdraw} gündür</strong> gelmiyor ·{' '}
                        {formatGhostAmount(m.player.amount)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveSingleMatch(m)}
                      className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#ffa800]/18 text-[#ffc554] hover:bg-[#ffa800]/30 transition-colors shrink-0"
                    >
                      Kaldır
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Match Table */}
          <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#2b2b40] space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'Tümü', matchResult.matches.length],
                    ['returned', 'Geri Geldi (Kaldırılan)', matchResult.summary.returnedCount],
                    ['still_ghost', 'Hâlâ Gelmedi', matchResult.summary.stillGhostCount],
                    ...(staleAllMatches.length > 0
                      ? ([['stale30', '1+ Aydır Gelmeyen', staleAllMatches.length]] as [
                          FilterKind,
                          string,
                          number,
                        ][])
                      : []),
                    ['deposit_only', 'Çekim Yok · Yatırım Var', matchResult.summary.depositOnlyCount],
                    ['not_found', 'Dosyada Yok', matchResult.summary.notFoundCount],
                    ...(overriddenCount > 0
                      ? ([['overridden', 'Elle Değiştirilen', overriddenCount]] as [FilterKind, string, number][])
                      : []),
                  ] as [FilterKind, string, number][]
                ).map(([key, label, count]) => {
                  const active = filterKind === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilterKind(key)}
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

              <div className="relative max-w-sm">
                <Search className="w-4 h-4 text-[#6c7293] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Oyuncu veya temsilci ara..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#151521] border border-[#323248] text-[13px] text-white placeholder-[#6c7293] focus:outline-none focus:border-[#3699ff]"
                />
              </div>
            </div>

            <div className="divide-y divide-[#2b2b40]">
              {filteredMatches.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#6c7293]">
                  Bu filtreye uyan oyuncu yok.
                </div>
              ) : (
                filteredMatches.map((m) => {
                  const removed = isMatchRemoved(m);
                  const isOverridden = Object.prototype.hasOwnProperty.call(
                    overrides,
                    m.player.key
                  );
                  const link = safeHttpUrl(m.player.profileUrl);

                  return (
                    <div
                      key={m.player.key}
                      className={`px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition-colors ${
                        removed ? 'bg-[#11877b]/6' : 'hover:bg-[#232336]/50'
                      }`}
                    >
                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {link ? (
                            <a
                              href={link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`text-[13px] font-semibold hover:underline ${
                                removed ? 'line-through text-[#8ca3a0]' : 'text-[#8fc7ff]'
                              }`}
                            >
                              {m.player.username}
                            </a>
                          ) : (
                            <span
                              className={`text-[13px] font-semibold ${
                                removed ? 'line-through text-[#8ca3a0]' : 'text-white'
                              }`}
                            >
                              {m.player.username}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleCopyUsername(m.player.key, m.player.username)}
                            title={copiedUserKey === m.player.key ? 'Kopyalandı' : 'Kullanıcı adını kopyala'}
                            className={`inline-flex items-center justify-center w-6 h-6 rounded-md transition-colors ${
                              copiedUserKey === m.player.key
                                ? 'bg-[#11877b]/25 text-[#5ce1da]'
                                : 'text-[#6c7293] hover:text-white hover:bg-[#3699ff]/20'
                            }`}
                          >
                            {copiedUserKey === m.player.key ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {m.player.fullName && (
                            <span className="text-[12px] text-[#9899ac]">{m.player.fullName}</span>
                          )}
                          <span className="text-[12px] font-semibold text-white tabular-nums">
                            {formatGhostAmount(m.player.amount)}
                          </span>
                          <span className="text-[11px] text-[#6c7293]">
                            {m.player.rep ? `@${m.player.rep}` : 'Temsilcisiz'}
                          </span>
                          {m.matchedBy === 'email' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#2b2b40] text-[#9899ac]">
                              E-posta ile eşleşti
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11.5px] text-[#9899ac] leading-snug">
                            {m.explanation}
                          </span>
                          {m.status === 'returned' && m.firstDepositAfterWd && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#11877b]/18 text-[#5ce1da] text-[10.5px] font-medium tabular-nums">
                              <Calendar className="w-3 h-3" />
                              {m.depositsAfterWdCount === 1
                                ? `Yatırım: ${m.firstDepositAfterWd.dateTimeLabel}`
                                : `İlk: ${m.firstDepositAfterWd.dateTimeLabel} · Son: ${m.latestDepositAfterWd?.dateTimeLabel}`}
                            </span>
                          )}
                          {m.status === 'deposit_only' && m.latestDeposit && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#ffa800]/15 text-[#ffd073] text-[10.5px] font-medium tabular-nums">
                              <Calendar className="w-3 h-3" />
                              Son yatırım: {m.latestDeposit.dateTimeLabel}
                            </span>
                          )}
                          {m.status === 'still_ghost' &&
                            m.daysSinceLastWithdraw !== null &&
                            m.daysSinceLastWithdraw >= 30 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#ffa800]/18 text-[#ffc554] text-[10.5px] font-semibold tabular-nums">
                                <Clock className="w-3 h-3" />
                                {m.daysSinceLastWithdraw} gündür gelmiyor
                              </span>
                            )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {getStatusBadge(m.status, removed, isOverridden)}
                        <button
                          type="button"
                          onClick={() => toggleOverride(m)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                            removed
                              ? 'bg-[#151521] border-[#323248] text-[#8fc7ff] hover:border-[#3699ff]'
                              : 'bg-[#151521] border-[#323248] text-[#5ce1da] hover:border-[#11877b]'
                          }`}
                        >
                          {removed ? 'Listede Tut' : 'Listeden Kaldır'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Optional Step 3: Add New Batch */}
          <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowNewBatch((v) => !v)}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[#232336]/50 transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Plus className="w-4 h-4 text-[#3699ff]" />
                <div>
                  <div className="text-[14px] font-semibold text-white">
                    3. Yeni Çekip Gelmeyenleri Ekle (İsteğe Bağlı)
                  </div>
                  <div className="text-[11.5px] text-[#6c7293]">
                    {formatDayMonthTr(newBatchDate)} tarihli yeni çekip gelmeyenleri buraya yapıştırıp tek listede birleştirebilirsiniz.
                  </div>
                </div>
              </div>
              {newBatchParsed && newBatchParsed.players.length > 0 && (
                <span className="px-2.5 py-1 rounded-md bg-[#c97600]/20 text-[#ffd073] text-[11px] font-semibold tabular-nums shrink-0">
                  +{newBatchParsed.players.length} yeni
                  {newBatchParsed.players.filter((p) => safeHttpUrl(p.profileUrl)).length > 0 && (
                    <span className="text-[#5ce1da]">
                      {' '}
                      · {newBatchParsed.players.filter((p) => safeHttpUrl(p.profileUrl)).length} linkli
                    </span>
                  )}
                </span>
              )}
            </button>

            {showNewBatch && (
              <div className="px-5 pb-5 pt-2 border-t border-[#2b2b40] space-y-3">
                <div className="flex items-center gap-3">
                  <label className="text-xs font-medium text-[#b5b5c3]">Yeni Liste Tarihi:</label>
                  <input
                    type="date"
                    value={newBatchDate}
                    onChange={(e) => setNewBatchDate(e.target.value)}
                    className="h-9 px-3 rounded-lg bg-[#151521] border border-[#323248] text-xs text-white focus:outline-none focus:border-[#3699ff]"
                  />
                </div>
                <textarea
                  value={newBatchText}
                  onChange={(e) => setNewBatchText(e.target.value)}
                  onPaste={(e) => handlePasteWithLinks(e, setNewBatchText)}
                  rows={5}
                  placeholder="Yeni çekip gelmeyenleri buraya yapıştırın..."
                  className="w-full rounded-xl bg-[#151521] border border-[#323248] p-3.5 text-[12.5px] text-white placeholder-[#6c7293] focus:outline-none focus:border-[#3699ff] resize-y"
                />
              </div>
            )}
          </section>

          {/* Step 4: Final Slack Report (same polished style as Çekip Gelmeyenler tab) */}
          <section className="space-y-4">
            {/* Explicit Save Confirmation Prompt */}
            {shouldAskSave && (
              <div className="rounded-xl border border-[#11877b]/45 bg-[#11877b]/12 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-[#d6f5f2]">
                  <Save className="w-4 h-4 text-[#5ce1da] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-white text-[13px]">
                      Yeni liste hazır — hafızaya kaydedilsin mi?
                    </div>
                    <div className="text-[11.5px] text-[#b4e7e2] mt-0.5">
                      Kaydederseniz bir sonraki Excel yüklemenizde otomatik olarak bu{' '}
                      <strong>{finalPlayers.length} oyunculu</strong> liste ile karşılaştırılır.
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleSaveCurrentFinalList}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-semibold bg-[#159a8c] hover:bg-[#118075] text-white transition-colors whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Evet, Kaydet
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedSaveSig(currentFinalSig)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium bg-[#151521] border border-[#323248] text-[#b5b5c3] hover:text-white transition-colors whitespace-nowrap"
                  >
                    Şimdi Değil
                  </button>
                </div>
              </div>
            )}

            {justSavedToast && (
              <div className="rounded-lg bg-[#11877b]/18 border border-[#11877b]/40 px-3.5 py-2 text-xs font-medium text-[#5ce1da] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{justSavedToast}</span>
              </div>
            )}

            <div className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-white">
                  4. Güncel Slack Listesi
                </h2>
                <p className="text-xs text-[#6c7293] mt-0.5 tabular-nums">
                  {finalPlayers.length} oyuncu ({finalKeptCount} kalan
                  {newBatchParsed && newBatchParsed.players.length > 0
                    ? ` + ${newBatchParsed.players.length} yeni`
                    : ''}
                  ) · {finalRemovedCount} kişi kaldırıldı.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg bg-[#151521] border border-[#2b2b40] p-0.5">
                  <button
                    type="button"
                    onClick={() => setOutputView('preview')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      outputView === 'preview'
                        ? 'bg-[#3699ff] text-white'
                        : 'text-[#9899ac] hover:text-white'
                    }`}
                  >
                    Tam Liste (Tarih + Temsilci)
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutputView('by_rep')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      outputView === 'by_rep'
                        ? 'bg-[#3699ff] text-white'
                        : 'text-[#9899ac] hover:text-white'
                    }`}
                  >
                    Temsilci Kartları
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyRich('full-report', reportText, reportHtml)}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold bg-[#159a8c] hover:bg-[#118075] text-white transition-colors whitespace-nowrap"
                >
                  {copiedId === 'full-report' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Kopyalandı
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="w-3.5 h-3.5" />
                      Slack Listesini Kopyala
                    </>
                  )}
                </button>

                {returnedInfoText && (
                  <button
                    type="button"
                    onClick={() => void handleCopyRich('returned-info', returnedInfoText)}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-semibold bg-[#2b2b40] hover:bg-[#35354f] text-[#5ce1da] transition-colors whitespace-nowrap"
                  >
                    {copiedId === 'returned-info' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Kopyalandı
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Geri Gelenler (Bilgi)
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleSaveCurrentFinalList}
                  disabled={finalPlayers.length === 0 || savedList?.signature === currentFinalSig}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold bg-[#3699ff]/15 hover:bg-[#3699ff]/25 text-[#8fc7ff] border border-[#3699ff]/30 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savedList?.signature === currentFinalSig ? 'Kaydedildi' : 'Listeyi Kaydet'}
                </button>

                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  disabled={finalPlayers.length === 0}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold bg-[#2b2b40] hover:bg-[#35354f] text-white disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Excel (CSV)
                </button>
              </div>
            </div>

            {outputView === 'by_rep' ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                {groupedByRep.map((group) => {
                  const copyKey = `rep-${group.rep || 'none'}`;
                  const isUnassigned = !group.rep;
                  return (
                    <section
                      key={copyKey}
                      className={`bg-[#1e1e2d] border rounded-xl overflow-hidden ${
                        isUnassigned ? 'border-[#c43848]/45' : 'border-[#2b2b40]'
                      }`}
                    >
                      <div className="px-4 py-3 bg-[#151521]/70 border-b border-[#2b2b40] flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <h3
                            className={`text-sm font-bold truncate ${
                              isUnassigned ? 'text-[#ff96a3]' : 'text-white'
                            }`}
                          >
                            {isUnassigned
                              ? '⚠️ TEMSİLCİSİ OLMAYANLAR'
                              : `👤 @${group.rep}`}
                          </h3>
                          <p className="text-[11px] text-[#8e90a6] tabular-nums">
                            {group.list.length} oyuncu ·{' '}
                            <span className="text-[#e8eaf0] font-semibold">
                              {formatGhostAmount(group.total)}
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyRich(
                              copyKey,
                              buildRepText(group.rep, group.list),
                              buildRepHtml(group.rep, group.list)
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#2b2b40] hover:bg-[#3699ff] text-white transition-colors shrink-0"
                        >
                          {copiedId === copyKey ? (
                            <>
                              <Check className="w-3 h-3" />
                              Kopyalandı
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Kopyala
                            </>
                          )}
                        </button>
                      </div>
                      <ul className="divide-y divide-[#2b2b40]/60 px-4 py-1.5">
                        {group.list.map((p) => {
                          const pLink = safeHttpUrl(p.profileUrl);
                          return (
                            <li
                              key={p.key}
                              className="py-2 flex items-center justify-between gap-2 text-[12px]"
                            >
                              <div className="min-w-0 truncate">
                                {p.isNewBatch && (
                                  <span className="mr-1.5 text-[10px] font-bold text-[#ffd073]">
                                    YENİ
                                  </span>
                                )}
                                {pLink ? (
                                  <a
                                    href={pLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-semibold text-[#8fc7ff] hover:underline"
                                  >
                                    {p.username}
                                  </a>
                                ) : (
                                  <span className="font-semibold text-white">{p.username}</span>
                                )}
                                {p.fullName && (
                                  <span className="text-[#9899ac]"> — {p.fullName}</span>
                                )}
                              </div>
                              <span className="text-[#e8eaf0] font-semibold tabular-nums shrink-0">
                                {formatGhostAmount(p.amount)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })}
              </div>
            ) : (
              <div className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] p-4">
                <pre className="rounded-xl bg-[#151521] border border-[#2b2b40] p-4 text-[12px] leading-relaxed text-[#d1d3e0] whitespace-pre-wrap max-h-[480px] overflow-y-auto font-sans">
                  {reportText}
                </pre>
              </div>
            )}
          </section>
        </>
      )}

      {/* Collapsible Bottom Memory Panel: Last Saved Çekip Gelmeyenler List */}
      <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSavedDrawer((v) => !v)}
          className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[#232336]/55 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <History className="w-4 h-4 text-[#8fc7ff] shrink-0" />
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-white">
                Son Kaydedilen Liste (Hafıza)
              </div>
              <div className="text-[11.5px] text-[#6c7293] truncate">
                {savedList
                  ? `${savedList.savedAtLabel} tarihinde kaydedildi · ${savedList.players.length} oyuncu · ${formatGhostAmount(savedList.players.reduce((s, p) => s + p.amount, 0))}`
                  : 'Henüz kayıtlı liste yok. Liste oluşturunca kaydedip sonraki Excel yüklemesinde otomatik karşılaştırabilirsiniz.'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {savedList && (
              <span className="hidden sm:inline-flex px-2.5 py-1 rounded-md bg-[#3699ff]/15 text-[#8fc7ff] text-[11px] font-semibold tabular-nums">
                {savedList.players.length} oyuncu
              </span>
            )}
            {showSavedDrawer ? (
              <ChevronUp className="w-4 h-4 text-[#9899ac]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#9899ac]" />
            )}
          </div>
        </button>

        {showSavedDrawer && (
          <div className="px-5 pb-5 pt-3 border-t border-[#2b2b40] space-y-3">
            {!savedList ? (
              <div className="text-[12.5px] text-[#6c7293] py-2">
                Şu an hafızada kayıtlı bir çekip gelmeyenler listesi bulunmuyor.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[12px] text-[#9899ac] tabular-nums">
                    Son kayıt: <strong className="text-white">{savedList.savedAtLabel}</strong> ·
                    Toplam:{' '}
                    <strong className="text-white">
                      {formatGhostAmount(savedList.players.reduce((s, p) => s + p.amount, 0))}
                    </strong>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleLoadSavedToInput}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-[#3699ff]/15 text-[#8fc7ff] border border-[#3699ff]/30 hover:bg-[#3699ff]/25 transition-colors"
                    >
                      1. Kutuya Yükle
                    </button>
                    {savedList.rawText && (
                      <button
                        type="button"
                        onClick={() => void handleCopyRich('saved-raw', savedList.rawText)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-[#2b2b40] text-white hover:bg-[#35354f] transition-colors"
                      >
                        {copiedId === 'saved-raw' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#5ce1da]" />
                            Kopyalandı
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Metni Kopyala
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleDeleteSavedList}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium bg-[#151521] border border-[#323248] text-[#ff8795] hover:bg-[#e03e52]/15 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Kaydı Sil
                    </button>
                  </div>
                </div>

                <div className="max-h-[300px] overflow-y-auto rounded-xl bg-[#151521] border border-[#2b2b40] divide-y divide-[#2b2b40]">
                  {savedList.players.map((p) => {
                    const pLink = safeHttpUrl(p.profileUrl);
                    return (
                      <div
                        key={p.key}
                        className="px-3.5 py-2 flex items-center justify-between gap-3 text-[12px]"
                      >
                        <div className="min-w-0 truncate">
                          {pLink ? (
                            <a
                              href={pLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-[#8fc7ff] hover:underline"
                            >
                              {p.username}
                            </a>
                          ) : (
                            <span className="font-semibold text-white">{p.username}</span>
                          )}
                          {p.fullName && (
                            <span className="text-[#9899ac]"> — {p.fullName}</span>
                          )}
                          <span className="ml-2 text-[11px] text-[#6c7293]">
                            {p.rep ? `@${p.rep}` : 'Temsilcisiz'}
                          </span>
                        </div>
                        <span className="font-semibold text-[#e8eaf0] tabular-nums shrink-0">
                          {formatGhostAmount(p.amount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
