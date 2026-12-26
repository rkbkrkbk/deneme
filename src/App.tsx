import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  FileSpreadsheet,
  Gift,
  LogOut,
  Percent,
  ShieldAlert,
  ShieldCheck,
  Upload,
  UserMinus,
  Wallet,
  X,
  Layers,
} from 'lucide-react';
import { BonusCalculator } from './components/BonusCalculator';
import { GhostPlayersAuto } from './components/GhostPlayersAuto';
import { GwBonusAnalyzer } from './components/GwBonusAnalyzer';
import { GwLifeAnalyzer } from './components/GwLifeAnalyzer';
import {
  clearSessionUnlock,
  isSessionUnlocked,
  LockScreen,
} from './components/LockScreen';
import { NotesStep } from './components/NotesStep';
import { ReportSheet } from './components/ReportSheet';
import { RiskAnalysis } from './components/RiskAnalysis';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from './lib/defaultRules';
import {
  buildDownloadFilename,
  buildProcessedReport,
  formatAmount,
  generateReportText,
  getTodayIso,
  getYesterdayIso,
  parseUploadedFile,
} from './lib/parser';
import { ParsedFileResult, ReportSettings } from './types';

function loadSettings(): ReportSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ReportSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      sortMode: 'amount',
      hayaliEntries: Array.isArray(parsed.hayaliEntries)
        ? parsed.hayaliEntries
        : [],
      adjustments: Array.isArray(parsed.adjustments) ? parsed.adjustments : [],
      deductions: Array.isArray(parsed.deductions) ? parsed.deductions : [],
      rules: Array.isArray(parsed.rules) ? parsed.rules : DEFAULT_SETTINGS.rules,
      ignoredPatterns: Array.isArray(parsed.ignoredPatterns)
        ? parsed.ignoredPatterns
        : DEFAULT_SETTINGS.ignoredPatterns,
      templateOrder: Array.isArray(parsed.templateOrder)
        ? parsed.templateOrder
        : DEFAULT_SETTINGS.templateOrder,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function triggerDownload(text: string, filename: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatHeaderDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const monthNames = [
    'Oca',
    'Şub',
    'Mar',
    'Nis',
    'May',
    'Haz',
    'Tem',
    'Ağu',
    'Eyl',
    'Eki',
    'Kas',
    'Ara',
  ];
  const monthIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  return `${Number(parts[2])} ${monthNames[monthIdx]} ${parts[0]}`;
}

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(() => isSessionUnlocked());
  const [activeTab, setActiveTab] = useState<
    'report' | 'bonus' | 'risk' | 'ghosts' | 'gw' | 'gw_life'
  >('report');
  const [settings, setSettings] = useState<ReportSettings>(loadSettings);
  const [isoDate, setIsoDate] = useState<string>(getTodayIso);
  const [parsedFile, setParsedFile] = useState<ParsedFileResult | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const todayIso = getTodayIso();
  const yesterdayIso = getYesterdayIso();

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }, [settings]);

  const handleFile = useCallback(async (file: File) => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await parseUploadedFile(file);
      setParsedFile(result);
      setSettings((prev) => ({
        ...prev,
        hayaliEntries: [],
        adjustments: [],
        deductions: [],
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dosya ayrıştırılamadı.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleClearFile = useCallback(() => {
    setParsedFile(null);
    setError(null);
    setSettings((prev) => ({
      ...prev,
      hayaliEntries: [],
      adjustments: [],
      deductions: [],
    }));
  }, []);

  const handleSettingsChange = useCallback((patch: Partial<ReportSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const report = useMemo(() => {
    if (!parsedFile) return null;
    return buildProcessedReport(parsedFile.rows, settings);
  }, [parsedFile, settings]);

  const reportText = useMemo(() => {
    if (!report) return '';
    return generateReportText(report, settings, isoDate);
  }, [report, settings, isoDate]);

  const providers = useMemo(() => {
    if (!report) return [];
    return Array.from(
      new Set([
        ...report.rawDeposits.map((g) => g.name),
        ...report.rawWithdraws.map((g) => g.name),
      ])
    );
  }, [report]);

  const hayaliTotal = useMemo(
    () => settings.hayaliEntries.reduce((sum, item) => sum + item.amount, 0),
    [settings.hayaliEntries]
  );

  const handleDownload = useCallback(() => {
    if (!report) return;
    triggerDownload(reportText, buildDownloadFilename(settings.brandName, isoDate));
  }, [report, reportText, settings.brandName, isoDate]);

  const negativeWarnings =
    report?.warnings.filter((w) => w.level === 'error') ?? [];

  const handleLockApp = useCallback(() => {
    clearSessionUnlock();
    setIsUnlocked(false);
  }, []);

  const dateBadgeLabel =
    isoDate === todayIso ? 'Bugün' : isoDate === yesterdayIso ? 'Dün' : 'Tarih';

  if (!isUnlocked) {
    return <LockScreen onUnlock={() => setIsUnlocked(true)} />;
  }

  return (
    <div className="min-h-screen bg-[#151521] text-[#e8eaf0] flex flex-col lg:flex-row">
      {/* Dark Navy Sidebar */}
      <aside className="bg-[#1e1e2d] border-b lg:border-b-0 lg:border-r border-[#2b2b40] text-[#9899ac] w-full lg:w-[238px] lg:min-h-screen shrink-0 flex flex-col">
        <div className="h-[62px] px-6 flex items-center justify-between border-b border-[#2b2b40]">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-md bg-[#3699ff]/15 text-[#3699ff] inline-flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight text-white">
              Risk Araçları
            </span>
          </div>
        </div>

        <nav className="py-3 lg:py-5 px-3 lg:px-0 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible" aria-label="Ana menü">
          <div className="hidden lg:block px-6 pb-2 text-[10px] font-semibold uppercase tracking-widest text-[#6c7293]">
            İşlemler
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('report')}
            className={`flex items-center gap-3 px-4 lg:px-6 py-2.5 text-[13px] font-medium rounded-lg lg:rounded-none text-left transition-colors whitespace-nowrap ${
              activeTab === 'report'
                ? 'bg-[#2b2b40]/60 text-white'
                : 'text-[#9899ac] hover:bg-[#2b2b40]/35 hover:text-white'
            }`}
          >
            <FileSpreadsheet
              className={`w-4 h-4 shrink-0 ${
                activeTab === 'report' ? 'text-[#3699ff]' : 'text-[#6c7293]'
              }`}
            />
            <span>Günlük Rapor</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('bonus')}
            className={`flex items-center gap-3 px-4 lg:px-6 py-2.5 text-[13px] font-medium rounded-lg lg:rounded-none text-left transition-colors whitespace-nowrap ${
              activeTab === 'bonus'
                ? 'bg-[#2b2b40]/60 text-white'
                : 'text-[#9899ac] hover:bg-[#2b2b40]/35 hover:text-white'
            }`}
          >
            <Percent
              className={`w-4 h-4 shrink-0 ${
                activeTab === 'bonus' ? 'text-[#3699ff]' : 'text-[#6c7293]'
              }`}
            />
            <span>Bonus Hesaplama</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('risk')}
            className={`flex items-center gap-3 px-4 lg:px-6 py-2.5 text-[13px] font-medium rounded-lg lg:rounded-none text-left transition-colors whitespace-nowrap ${
              activeTab === 'risk'
                ? 'bg-[#2b2b40]/60 text-white'
                : 'text-[#9899ac] hover:bg-[#2b2b40]/35 hover:text-white'
            }`}
          >
            <ShieldAlert
              className={`w-4 h-4 shrink-0 ${
                activeTab === 'risk' ? 'text-[#3699ff]' : 'text-[#6c7293]'
              }`}
            />
            <span>Risk Analizi</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ghosts')}
            className={`flex items-center gap-3 px-4 lg:px-6 py-2.5 text-[13px] font-medium rounded-lg lg:rounded-none text-left transition-colors whitespace-nowrap ${
              activeTab === 'ghosts'
                ? 'bg-[#2b2b40]/60 text-white'
                : 'text-[#9899ac] hover:bg-[#2b2b40]/35 hover:text-white'
            }`}
          >
            <UserMinus
              className={`w-4 h-4 shrink-0 ${
                activeTab === 'ghosts' ? 'text-[#3699ff]' : 'text-[#6c7293]'
              }`}
            />
            <span>Çekip Gelmeyenler</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('gw')}
            className={`flex items-center gap-3 px-4 lg:px-6 py-2.5 text-[13px] font-medium rounded-lg lg:rounded-none text-left transition-colors whitespace-nowrap ${
              activeTab === 'gw'
                ? 'bg-[#2b2b40]/60 text-white'
                : 'text-[#9899ac] hover:bg-[#2b2b40]/35 hover:text-white'
            }`}
          >
            <Gift
              className={`w-4 h-4 shrink-0 ${
                activeTab === 'gw' ? 'text-[#3699ff]' : 'text-[#6c7293]'
              }`}
            />
            <span>Şans Bonusu (GW)</span>
          </button>
        </nav>

        <div className="hidden lg:block mt-auto px-4 pb-3">
          <button
            type="button"
            onClick={() => {
              setActiveTab('gw_life');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border border-dashed text-xs font-medium transition-opacity whitespace-nowrap ${
              activeTab === 'gw_life'
                ? 'border-[#8950fc]/55 text-[#c3a3ff] bg-[#8950fc]/10 opacity-90'
                : 'border-[#3a3a54] text-[#8e90a6] hover:text-[#c3a3ff] hover:border-[#8950fc]/45 opacity-45 hover:opacity-90'
            }`}
            title="Geliştirme aşamasındaki test modülü"
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span>GW Life (Test)</span>
          </button>
        </div>

        <div className="hidden lg:block px-4 py-4 border-t border-[#2b2b40]">
          <button
            type="button"
            onClick={handleLockApp}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#ff8795] hover:bg-[#e03e52]/12 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Kilitle</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Dark Header Bar */}
        <header className="h-[62px] bg-[#1e1e2d] border-b border-[#2b2b40] px-5 sm:px-8 flex items-center justify-between gap-4 shrink-0">
          <h1 className="text-[17px] font-semibold text-white truncate">
            {activeTab === 'report'
              ? 'Günlük Rapor'
              : activeTab === 'bonus'
                ? 'Bonus Hesaplama'
                : activeTab === 'ghosts'
                  ? 'Çekip Gelmeyenler'
                  : activeTab === 'gw'
                    ? 'Şans Bonusu (GW)'
                    : activeTab === 'gw_life'
                      ? 'GW Life Analiz (Test)'
                      : 'Risk Analizi'}
          </h1>

          {activeTab === 'report' && (
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md bg-[#3699ff]/15 text-xs font-medium whitespace-nowrap shrink-0">
              <span className="text-[#8fc7ff]">{dateBadgeLabel}</span>
              <span className="text-[#3699ff] font-semibold tabular-nums">
                {formatHeaderDate(isoDate)}
              </span>
            </div>
          )}
        </header>

        {/* Workspace Canvas */}
        <main className="flex-1 px-5 sm:px-8 py-6 max-w-[1440px] w-full mx-auto space-y-6">
          {activeTab === 'bonus' ? (
            <BonusCalculator />
          ) : activeTab === 'ghosts' ? (
            <GhostPlayersAuto />
          ) : activeTab === 'gw' ? (
            <GwBonusAnalyzer />
          ) : activeTab === 'gw_life' ? (
            <GwLifeAnalyzer />
          ) : activeTab === 'risk' ? (
            <RiskAnalysis />
          ) : (
            <>
              {/* Top Control Card: Empty File Upload + Brand + Date */}
              <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] p-5 sm:p-6">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
                  {/* File Drop / Picker Area */}
                  <div className="lg:col-span-6">
                    <span className="block text-xs font-semibold text-[#b5b5c3] mb-2">
                      Excel / CSV Dosyası
                    </span>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,.xlsx,.xls,.ods"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          void handleFile(file);
                          e.target.value = '';
                        }
                      }}
                    />

                    {!parsedFile ? (
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => fileInputRef.current?.click()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            fileInputRef.current?.click();
                          }
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDragging(false);
                          const file = e.dataTransfer.files?.[0];
                          if (file) void handleFile(file);
                        }}
                        className={`h-[42px] px-4 rounded-lg border border-dashed flex items-center gap-2.5 text-[13px] transition-colors ${
                          isDragging
                            ? 'border-[#3699ff] bg-[#3699ff]/12 text-[#8fc7ff]'
                            : 'border-[#3a3a54] bg-[#151521] text-[#9899ac] hover:border-[#3699ff] hover:bg-[#1a1f32]'
                        }`}
                      >
                        <Upload className="w-4 h-4 text-[#3699ff] shrink-0" />
                        <span className="truncate">
                          {isLoading
                            ? 'Dosya okunuyor...'
                            : 'Dosya seçin veya buraya sürükleyin (.csv, .xlsx, .xls)'}
                        </span>
                      </div>
                    ) : (
                      <div className="h-[42px] pl-3.5 pr-2 rounded-lg border border-[#3699ff]/35 bg-[#3699ff]/10 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileSpreadsheet className="w-4 h-4 text-[#3699ff] shrink-0" />
                          <span className="text-[13px] font-medium text-white truncate">
                            {parsedFile.fileName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-2.5 py-1 text-xs font-medium text-[#8fc7ff] hover:bg-[#3699ff]/20 rounded-md transition-colors whitespace-nowrap"
                          >
                            Değiştir
                          </button>
                          <button
                            type="button"
                            onClick={handleClearFile}
                            aria-label="Dosyayı kaldır"
                            className="p-1 text-[#9899ac] hover:text-[#ff6b7c] hover:bg-[#1e1e2d] rounded-md transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Report Brand Title */}
                  <div className="lg:col-span-3">
                    <label
                      htmlFor="panel-brand"
                      className="block text-xs font-semibold text-[#b5b5c3] mb-2"
                    >
                      Rapor Başlığı
                    </label>
                    <input
                      id="panel-brand"
                      type="text"
                      value={settings.brandName}
                      onChange={(e) =>
                        handleSettingsChange({ brandName: e.target.value })
                      }
                      className="w-full h-[42px] px-3.5 text-[13px] bg-[#151521] border border-[#2b2b40] rounded-lg text-white focus:border-[#3699ff] focus:outline-none transition-colors"
                    />
                  </div>

                  {/* Report Date */}
                  <div className="lg:col-span-3">
                    <div className="flex items-center justify-between mb-2">
                      <label
                        htmlFor="panel-date"
                        className="text-xs font-semibold text-[#b5b5c3]"
                      >
                        Rapor Tarihi
                      </label>
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setIsoDate(yesterdayIso)}
                          className={
                            isoDate === yesterdayIso
                              ? 'font-semibold text-[#3699ff]'
                              : 'text-[#8e90a6] hover:text-white'
                          }
                        >
                          Dün
                        </button>
                        <span className="text-[#3a3a54]" aria-hidden="true">
                          /
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsoDate(todayIso)}
                          className={
                            isoDate === todayIso
                              ? 'font-semibold text-[#3699ff]'
                              : 'text-[#8e90a6] hover:text-white'
                          }
                        >
                          Bugün
                        </button>
                      </div>
                    </div>
                    <div className="relative h-[42px] flex">
                      <input
                        id="panel-date"
                        type="date"
                        value={isoDate}
                        onChange={(e) => setIsoDate(e.target.value)}
                        className="panel-date-input w-full h-full pl-3.5 pr-12 text-[13px] tabular-nums bg-[#151521] border border-[#2b2b40] rounded-lg text-white focus:border-[#3699ff] focus:outline-none transition-colors"
                      />
                      <span
                        className="pointer-events-none absolute right-0 top-0 bottom-0 w-[42px] bg-[#3699ff] text-white rounded-r-lg inline-flex items-center justify-center"
                        aria-hidden="true"
                      >
                        <Calendar className="w-4 h-4" />
                      </span>
                    </div>
                  </div>
                </div>

                {error && (
                  <p
                    className="mt-4 px-3.5 py-2.5 rounded-lg bg-[#e03e52]/12 border border-[#e03e52]/30 text-xs font-medium text-[#ff8795]"
                    role="alert"
                  >
                    {error}
                  </p>
                )}

                {negativeWarnings.map((w) => (
                  <p
                    key={w.id}
                    className="mt-3 px-3.5 py-2.5 rounded-lg bg-[#e03e52]/12 border border-[#e03e52]/30 text-xs font-medium text-[#ff8795]"
                    role="alert"
                  >
                    {w.message}
                  </p>
                ))}
              </section>

              {/* Flat Vibrant KPI Summary Tiles */}
              {report && (
                <section
                  className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
                  aria-label="Günlük özet"
                >
                  <div className="relative overflow-hidden rounded-xl bg-[#c97600] text-white px-5 py-5">
                    <ArrowDownLeft
                      className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none"
                      aria-hidden="true"
                    />
                    <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                      {formatAmount(report.totalDeposit, settings.rounding)}
                    </div>
                    <div className="relative text-xs font-medium text-white/90 mt-1">
                      Toplam Giriş
                    </div>
                  </div>

                  <div className="relative overflow-hidden rounded-xl bg-[#c43848] text-white px-5 py-5">
                    <ArrowUpRight
                      className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none"
                      aria-hidden="true"
                    />
                    <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                      {formatAmount(report.totalWithdraw, settings.rounding)}
                    </div>
                    <div className="relative text-xs font-medium text-white/90 mt-1">
                      Toplam Çıkış
                    </div>
                  </div>

                  <div className="relative overflow-hidden rounded-xl bg-[#11877b] text-white px-5 py-5">
                    <Wallet
                      className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none"
                      aria-hidden="true"
                    />
                    <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                      {formatAmount(report.net, settings.rounding)}
                    </div>
                    <div className="relative text-xs font-medium text-white/90 mt-1">
                      Gün Sonu Net
                    </div>
                  </div>

                  <div className="relative overflow-hidden rounded-xl bg-[#2574d1] text-white px-5 py-5">
                    <Layers
                      className="absolute -right-2 -bottom-2 w-20 h-20 text-white/15 pointer-events-none"
                      aria-hidden="true"
                    />
                    <div className="relative text-2xl font-bold tabular-nums tracking-tight">
                      {formatAmount(hayaliTotal, settings.rounding)}
                    </div>
                    <div className="relative text-xs font-medium text-white/90 mt-1">
                      Hayali Toplamı
                    </div>
                  </div>
                </section>
              )}

              {/* Side-by-Side Dark Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                <NotesStep
                  settings={settings}
                  onSettingsChange={handleSettingsChange}
                  providers={providers}
                  disabled={!parsedFile}
                />

                <ReportSheet
                  reportText={reportText}
                  hasData={Boolean(report)}
                  isoDate={isoDate}
                  settings={settings}
                  onSettingsChange={handleSettingsChange}
                  onDownload={handleDownload}
                />
              </div>
            </>
          )}
        </main>

        {/* Minimal Dark Footer Bar */}
        <footer className="bg-[#1e1e2d] border-t border-[#2b2b40] px-5 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6c7293]">
          <span>{new Date().getFullYear()} © Risk Araçları</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveTab('gw_life');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-dashed text-[11px] font-medium transition-opacity whitespace-nowrap ${
                activeTab === 'gw_life'
                  ? 'border-[#8950fc]/55 text-[#c3a3ff] bg-[#8950fc]/10 opacity-90'
                  : 'border-[#3a3a54] text-[#8e90a6] hover:text-[#c3a3ff] hover:border-[#8950fc]/45 opacity-45 hover:opacity-90'
              }`}
              title="Geliştirme aşamasındaki test modülü"
            >
              <Activity className="w-3 h-3 shrink-0" />
              <span>GW Life (Test)</span>
            </button>
            <button
              type="button"
              onClick={handleLockApp}
              className="lg:hidden inline-flex items-center gap-1.5 text-[#ff8795] font-medium whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Kilitle
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
