import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Plus, RotateCcw, X } from 'lucide-react';

const DEFAULT_PERCENTS = [15, 17.5, 20, 22.5, 25, 30, 35];
const STORAGE_KEY = 'bonusCalculatorPercents';

function normalizeAmount(value: string): string {
  const lastComma = value.lastIndexOf(',');
  const lastDot = value.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    const decimalSeparator = lastComma > lastDot ? ',' : '.';
    const thousandSeparator = decimalSeparator === ',' ? '.' : ',';
    return value
      .split(thousandSeparator)
      .join('')
      .replace(decimalSeparator, '.');
  }

  const separator = lastComma !== -1 ? ',' : '.';
  if (!value.includes(separator)) {
    return value;
  }

  const parts = value.split(separator);
  const lastPart = parts[parts.length - 1];
  if (parts.length > 2 || lastPart.length === 3) {
    return value.split(separator).join('');
  }

  const wholePart = parts.slice(0, -1).join('');
  return `${wholePart}.${lastPart}`;
}

function parseBonusNumber(text: string, mode: 'amount' | 'percent'): number {
  const cleaned = text
    .trim()
    .replace(/\s/g, '')
    .replace(/%/g, '')
    .replace(/[^\d.,]/g, '');

  if (cleaned === '') {
    return 0;
  }

  const normalized =
    mode === 'amount' ? normalizeAmount(cleaned) : cleaned.replace(',', '.');
  const value = Number.parseFloat(normalized);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function uniqueSortedPercents(values: number[]): number[] {
  return [...new Set(values.map((value) => Math.round(value * 100) / 100))].sort(
    (a, b) => a - b
  );
}

function loadPercentValues(): number[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (Array.isArray(saved)) {
      const values = saved
        .map(Number)
        .filter((value) => Number.isFinite(value) && value > 0);
      return values.length > 0
        ? uniqueSortedPercents(values)
        : [...DEFAULT_PERCENTS];
    }
  } catch {
    return [...DEFAULT_PERCENTS];
  }
  return [...DEFAULT_PERCENTS];
}

function savePercentValues(values: number[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
  } catch {
    // Ignore storage quota errors
  }
}

function calculatePercent(amount: number, percent: number): number {
  return amount * (percent / 100);
}

function formatIntegerNumber(value: number): string {
  return String(Math.floor(Math.max(value, 0)));
}

function formatPreciseNumber(value: number): string {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return rounded.toFixed(2).replace('.', ',');
}

function formatPreciseLabel(value: number): string {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Number.isInteger(rounded) ? '' : `Küsüratlı: ${formatPreciseNumber(value)}`;
}

function formatPercentLabel(value: number): string {
  return `%${Number.isInteger(value) ? value : String(value)}`;
}

export function BonusCalculator() {
  const quickAmountRef = useRef<HTMLInputElement>(null);
  const newPercentRef = useRef<HTMLInputElement>(null);

  const customUsageRef = useRef<Record<string, number>>({});
  const lastRecordedRef = useRef<string | null>(null);
  const readyToRecordRef = useRef(true);
  const debounceTimerRef = useRef<number | null>(null);
  const suggestionTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [percentValues, setPercentValues] = useState<number[]>(loadPercentValues);
  const [selectedPercent, setSelectedPercent] = useState<number | null>(null);
  const [quickAmount, setQuickAmount] = useState('');

  const [customAmount, setCustomAmount] = useState('');
  const [customPercent, setCustomPercent] = useState('');

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newPercentText, setNewPercentText] = useState('');

  const [suggestionPercent, setSuggestionPercent] = useState<number | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<'quick' | 'custom' | null>(null);

  useEffect(() => {
    quickAmountRef.current?.focus();
    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
      if (suggestionTimerRef.current) window.clearTimeout(suggestionTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isAddModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeAddModal();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isAddModalOpen]);

  const showToast = (message: string, target?: 'quick' | 'custom') => {
    setToastMessage(message);
    if (target) {
      setCopiedTarget(target);
    }
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      setCopiedTarget(null);
    }, 1300);
  };

  const copyValue = async (text: string, target: 'quick' | 'custom') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const tempArea = document.createElement('textarea');
      tempArea.value = text;
      tempArea.style.position = 'fixed';
      tempArea.style.opacity = '0';
      document.body.appendChild(tempArea);
      tempArea.select();
      document.execCommand('copy');
      document.body.removeChild(tempArea);
    }
    showToast('Kopyalandı', target);
  };

  const quickCalc =
    selectedPercent !== null
      ? calculatePercent(parseBonusNumber(quickAmount, 'amount'), selectedPercent)
      : null;
  const quickResultText = quickCalc !== null ? formatIntegerNumber(quickCalc) : '';
  const quickPreciseText = quickCalc !== null ? formatPreciseLabel(quickCalc) : '';

  const customCalc = calculatePercent(
    parseBonusNumber(customAmount, 'amount'),
    parseBonusNumber(customPercent, 'percent')
  );
  const customResultText = formatIntegerNumber(customCalc);
  const customPreciseText = formatPreciseLabel(customCalc);

  const openAddModal = () => {
    setIsAddModalOpen(true);
    window.setTimeout(() => newPercentRef.current?.focus(), 20);
  };

  const closeAddModal = () => {
    setIsAddModalOpen(false);
    setNewPercentText('');
    quickAmountRef.current?.focus();
  };

  const addPercentToList = (percent: number): boolean => {
    if (percent <= 0) return false;
    setPercentValues((prev) => {
      const next = uniqueSortedPercents([...prev, percent]);
      savePercentValues(next);
      return next;
    });
    setSelectedPercent(percent);
    quickAmountRef.current?.focus();
    return true;
  };

  const handleAddPercentSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseBonusNumber(newPercentText, 'percent');
    if (!addPercentToList(parsed)) {
      newPercentRef.current?.focus();
      return;
    }
    closeAddModal();
  };

  const handleResetPercentsToDefault = () => {
    const next = [...DEFAULT_PERCENTS];
    setPercentValues(next);
    setSelectedPercent(null);
    savePercentValues(next);
    closeAddModal();
    showToast('Hazır yüzdeler sıfırlandı');
  };

  const handleResetAll = () => {
    setQuickAmount('');
    setCustomAmount('');
    setCustomPercent('');
    setNewPercentText('');
    setSelectedPercent(null);
    lastRecordedRef.current = null;
    readyToRecordRef.current = true;
    quickAmountRef.current?.focus();
  };

  const showPercentSuggestion = (percent: number) => {
    setSuggestionPercent(percent);
    if (suggestionTimerRef.current) window.clearTimeout(suggestionTimerRef.current);
    suggestionTimerRef.current = window.setTimeout(() => {
      setSuggestionPercent(null);
    }, 12000);
  };

  const hidePercentSuggestion = () => {
    setSuggestionPercent(null);
    if (suggestionTimerRef.current) window.clearTimeout(suggestionTimerRef.current);
  };

  const recordCustomPercentUsage = (rawValue: string) => {
    const percent = parseBonusNumber(rawValue, 'percent');
    if (percent <= 0 || percentValues.some((value) => value === percent)) {
      if (percent <= 0) {
        lastRecordedRef.current = null;
        readyToRecordRef.current = true;
      }
      return;
    }

    const percentKey = String(percent);
    if (!readyToRecordRef.current && lastRecordedRef.current === percentKey) {
      return;
    }

    lastRecordedRef.current = percentKey;
    readyToRecordRef.current = false;
    const nextCount = (customUsageRef.current[percentKey] || 0) + 1;
    customUsageRef.current[percentKey] = nextCount;
    if (nextCount > 2) {
      showPercentSuggestion(percent);
    }
  };

  const handleCustomPercentChange = (value: string) => {
    setCustomPercent(value);
    if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    if (value.trim() === '') {
      lastRecordedRef.current = null;
      readyToRecordRef.current = true;
      return;
    }
    debounceTimerRef.current = window.setTimeout(() => {
      recordCustomPercentUsage(value);
    }, 650);
  };

  return (
    <div className="space-y-6 max-w-[1040px]">
      {/* Quick Bonus Calculator Card */}
      <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#2b2b40] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-white">
              Hızlı Bonus Hesaplama
            </h2>
            <p className="text-xs text-[#8e90a6] mt-0.5">
              Tutar girip yüzde seçin, sonuca tıklayarak tam sayıyı kopyalayın.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetAll}
              title="Temizle"
              aria-label="Temizle"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#2b2b40] hover:bg-[#35354f] text-[#e8eaf0] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Temizle
            </button>
            <button
              type="button"
              onClick={openAddModal}
              title="Hazır yüzde ekle"
              aria-label="Hazır yüzde ekle"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#159a8c] hover:bg-[#118075] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Yüzde Ekle
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <div>
            <label
              htmlFor="bonus-quick-amount"
              className="block text-xs font-semibold text-[#b5b5c3] mb-2"
            >
              Yüzdesi Hesaplanacak Tutar
            </label>
            <input
              ref={quickAmountRef}
              id="bonus-quick-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={quickAmount}
              onChange={(e) => setQuickAmount(e.target.value)}
              placeholder="Tutar yaz"
              className="w-full h-[68px] sm:h-[78px] px-5 text-3xl sm:text-5xl font-bold tabular-nums bg-[#151521] border border-[#2b2b40] rounded-xl text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none transition-colors"
            />
          </div>

          <div
            className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5"
            aria-label="Hazır yüzdeler"
          >
            {percentValues.map((percent) => {
              const isSelected = selectedPercent === percent;
              return (
                <button
                  key={percent}
                  type="button"
                  onClick={() => setSelectedPercent(percent)}
                  className={`h-[54px] sm:h-[60px] rounded-lg text-[15px] sm:text-base font-bold tabular-nums transition-colors ${
                    isSelected
                      ? 'bg-[#3699ff] text-white'
                      : 'bg-[#3699ff]/12 text-[#7dbdff] border border-[#3699ff]/20 hover:bg-[#3699ff]/22'
                  }`}
                >
                  {formatPercentLabel(percent)}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={selectedPercent === null}
            onClick={() => void copyValue(quickResultText, 'quick')}
            className={`w-full min-h-[132px] sm:min-h-[150px] rounded-xl px-6 py-5 flex flex-col items-center justify-center gap-2 transition-colors ${
              selectedPercent === null
                ? 'bg-[#151521] text-[#6c7293] cursor-default border border-dashed border-[#34344d]'
                : 'bg-[#11111b] hover:bg-[#0d0d16] text-white border border-[#2b2b40]'
            }`}
          >
            {selectedPercent === null ? (
              <span className="text-xl sm:text-2xl font-semibold">
                Yüzde seç
              </span>
            ) : (
              <>
                <span className="text-4xl sm:text-6xl font-bold tabular-nums leading-none tracking-tight break-all">
                  {quickResultText}
                </span>
                {quickPreciseText && (
                  <span className="text-sm font-medium text-[#b5b5c3] tabular-nums">
                    {quickPreciseText}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#8e90a6] mt-1">
                  {copiedTarget === 'quick' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#1bc5bd]" />
                      Kopyalandı
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Kopyalamak için tıkla
                    </>
                  )}
                </span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* Custom Percentage Calculator Card */}
      <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#2b2b40] flex items-center gap-2.5">
          <h2 className="text-[15px] font-semibold text-white">
            Basit Yüzde Hesaplama
          </h2>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5">
            <label
              htmlFor="bonus-custom-amount"
              className="block text-xs font-semibold text-[#b5b5c3] mb-2"
            >
              Tutar
            </label>
            <input
              id="bonus-custom-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={customAmount}
              onChange={(e) => setCustomAmount(e.target.value)}
              placeholder="Tutar"
              className="w-full h-[54px] px-4 text-lg font-semibold tabular-nums bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none transition-colors"
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="bonus-custom-percent"
              className="block text-xs font-semibold text-[#b5b5c3] mb-2"
            >
              Yüzde
            </label>
            <input
              id="bonus-custom-percent"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={customPercent}
              onChange={(e) => handleCustomPercentChange(e.target.value)}
              onBlur={(e) => recordCustomPercentUsage(e.target.value)}
              placeholder="%"
              className="w-full h-[54px] px-4 text-lg font-semibold tabular-nums bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none transition-colors"
            />
          </div>

          <div className="md:col-span-4">
            <button
              type="button"
              disabled={customResultText === ''}
              onClick={() => {
                recordCustomPercentUsage(customPercent);
                void copyValue(customResultText, 'custom');
              }}
              className="w-full min-h-[78px] px-4 py-3 rounded-lg bg-[#3699ff]/14 hover:bg-[#3699ff]/22 border border-[#3699ff]/25 text-[#8fc7ff] text-left flex flex-col justify-center gap-0.5 transition-colors disabled:opacity-60 disabled:cursor-default"
            >
              <span className="text-[11px] font-semibold text-[#9899ac] flex items-center justify-between gap-2">
                <span>Sonuç</span>
                {copiedTarget === 'custom' && (
                  <span className="text-[#1bc5bd] inline-flex items-center gap-1">
                    <Check className="w-3 h-3" />
                    Kopyalandı
                  </span>
                )}
              </span>
              <strong className="text-3xl font-bold tabular-nums leading-tight break-all text-white">
                {customResultText}
              </strong>
              {customPreciseText && (
                <small className="text-xs font-medium text-[#b5b5c3] tabular-nums">
                  {customPreciseText}
                </small>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Add Preset Percent Modal */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeAddModal();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-percent-title"
            className="w-full max-w-[440px] bg-[#1e1e2d] rounded-xl border border-[#2b2b40] shadow-[0_24px_60px_rgba(0,0,0,0.45)] p-5"
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3
                id="add-percent-title"
                className="text-[15px] font-semibold text-white"
              >
                Hazır Yüzde Ekle
              </h3>
              <button
                type="button"
                onClick={closeAddModal}
                aria-label="Kapat"
                className="w-8 h-8 rounded-lg bg-[#2b2b40] hover:bg-[#35354f] text-[#e8eaf0] inline-flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleAddPercentSubmit}
              className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end"
            >
              <div className="flex-1">
                <label
                  htmlFor="new-percent-input"
                  className="block text-xs font-semibold text-[#b5b5c3] mb-1.5"
                >
                  Yeni yüzde
                </label>
                <input
                  ref={newPercentRef}
                  id="new-percent-input"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={newPercentText}
                  onChange={(e) => setNewPercentText(e.target.value)}
                  placeholder="Örn: 40 veya 12,5"
                  className="w-full h-[44px] px-3.5 text-sm font-semibold tabular-nums bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#6c7293] focus:border-[#3699ff] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="h-[44px] px-5 rounded-lg bg-[#3699ff] hover:bg-[#1f85f0] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Ekle
              </button>
            </form>

            <div className="mt-4 pt-4 border-t border-[#2b2b40]">
              <button
                type="button"
                onClick={handleResetPercentsToDefault}
                className="w-full h-[42px] rounded-lg bg-[#e03e52]/15 hover:bg-[#e03e52]/25 text-[#ff8795] text-xs font-semibold transition-colors"
              >
                Hazır yüzdeleri sıfırla
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Frequent Custom Percent Suggestion Bar */}
      {suggestionPercent !== null && (
        <div className="fixed left-1/2 bottom-5 -translate-x-1/2 z-40 w-[min(540px,calc(100%-32px))] bg-[#1e1e2d] border border-[#3a3a54] rounded-xl shadow-[0_18px_48px_rgba(0,0,0,0.45)] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <strong className="block text-sm font-semibold text-white">
              {formatPercentLabel(suggestionPercent)} hazır yüzdelere eklensin mi?
            </strong>
            <span className="block text-xs text-[#9899ac] mt-0.5">
              Bu yüzdeyi hazır yüzdelere eklemek ister misiniz?
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                addPercentToList(suggestionPercent);
                hidePercentSuggestion();
              }}
              className="h-9 px-4 rounded-lg bg-[#159a8c] hover:bg-[#118075] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Ekle
            </button>
            <button
              type="button"
              onClick={hidePercentSuggestion}
              className="h-9 px-4 rounded-lg bg-[#2b2b40] hover:bg-[#35354f] text-[#e8eaf0] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Kapat
            </button>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-5 bottom-5 z-50 px-4 py-2.5 rounded-lg bg-[#2b2b40] border border-[#3a3a54] text-white text-xs font-semibold shadow-[0_10px_28px_rgba(0,0,0,0.4)]"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
