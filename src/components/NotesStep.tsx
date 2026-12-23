import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { formatAmount, parseNumber } from '../lib/parser';
import { parseWhatsappLog } from '../lib/whatsappParser';
import {
  DeductionEntry,
  HayaliEntry,
  ManualAdjustment,
  ParsedWhatsappItem,
  ReportSettings,
} from '../types';

interface NotesStepProps {
  settings: ReportSettings;
  onSettingsChange: (patch: Partial<ReportSettings>) => void;
  providers: string[];
  disabled?: boolean;
}

const ALL_PROVIDERS = [
  'BankTürk',
  'Safepay',
  'Pluspay',
  'Neopays',
  'Mpay',
  'Luckpay',
  'Havalepay',
];

export function NotesStep({
  settings,
  onSettingsChange,
  providers,
  disabled,
}: NotesStepProps) {
  const [waText, setWaText] = useState('');
  const [drafts, setDrafts] = useState<ParsedWhatsappItem[]>([]);
  const [showManual, setShowManual] = useState(false);

  const [mKind, setMKind] = useState<'hayali' | 'transfer' | 'deduct'>('hayali');
  const [mAmount, setMAmount] = useState('');
  const [mFrom, setMFrom] = useState('BankTürk');
  const [mTo, setMTo] = useState('Havalepay');
  const [mDedDir, setMDedDir] = useState<'deposit' | 'withdraw' | 'both'>('deposit');

  const providerList = Array.from(new Set([...ALL_PROVIDERS, ...providers]));

  const applyItems = (items: ParsedWhatsappItem[]) => {
    const chosen = items.filter((i) => i.selected && i.amount > 0);
    if (chosen.length === 0) return;

    const newHayali: HayaliEntry[] = [];
    const newTransfers: ManualAdjustment[] = [];
    const newDeductions: DeductionEntry[] = [];

    chosen.forEach((d, idx) => {
      const note = d.sender || d.rawLine.slice(0, 48);
      if (d.kind === 'hayali') {
        newHayali.push({
          id: `wa-h-${Date.now()}-${idx}`,
          amount: d.amount,
          depositSource: d.depositSource,
          withdrawSource: d.withdrawSource,
          note,
          source: 'whatsapp',
        });
      } else if (d.kind === 'deduct') {
        newDeductions.push({
          id: `wa-d-${Date.now()}-${idx}`,
          direction: d.deductDirection,
          provider: d.deductProvider,
          amount: d.amount,
          note,
          source: 'whatsapp',
        });
      } else if (d.fromProvider !== d.toProvider) {
        newTransfers.push({
          id: `wa-t-${Date.now()}-${idx}`,
          direction: d.direction,
          fromProvider: d.fromProvider,
          toProvider: d.toProvider,
          amount: d.amount,
          note,
          source: 'whatsapp',
        });
      }
    });

    onSettingsChange({
      hayaliEntries: [...settings.hayaliEntries, ...newHayali],
      adjustments: [...settings.adjustments, ...newTransfers],
      deductions: [...settings.deductions, ...newDeductions],
    });
    setDrafts([]);
    setWaText('');
  };

  const handleSolve = () => {
    if (!waText.trim()) return;
    const result = parseWhatsappLog(waText, 'BankTürk', 'BankTürk');
    setDrafts(result.items);
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseNumber(mAmount);
    if (amount <= 0) return;

    if (mKind === 'hayali') {
      onSettingsChange({
        hayaliEntries: [
          ...settings.hayaliEntries,
          {
            id: `m-h-${Date.now()}`,
            amount,
            depositSource: mFrom,
            withdrawSource: mFrom,
            note: 'Elle eklendi',
            source: 'manual',
          },
        ],
      });
    } else if (mKind === 'transfer') {
      if (mFrom === mTo) return;
      onSettingsChange({
        adjustments: [
          ...settings.adjustments,
          {
            id: `m-t-${Date.now()}`,
            direction: 'deposit',
            fromProvider: mFrom,
            toProvider: mTo,
            amount,
            note: 'Elle eklendi',
            source: 'manual',
          },
        ],
      });
    } else {
      onSettingsChange({
        deductions: [
          ...settings.deductions,
          {
            id: `m-d-${Date.now()}`,
            direction: mDedDir,
            provider: mFrom,
            amount,
            note: 'Elle eklendi',
            source: 'manual',
          },
        ],
      });
    }

    setMAmount('');
    setShowManual(false);
  };

  const totalApplied =
    settings.hayaliEntries.length +
    settings.adjustments.length +
    settings.deductions.length;

  const describeDraft = (item: ParsedWhatsappItem) => {
    if (item.kind === 'hayali') {
      return `Hayali · ${item.depositSource}`;
    }
    if (item.kind === 'deduct') {
      const side =
        item.deductDirection === 'both'
          ? 'Giriş & Çıkış'
          : item.deductDirection === 'withdraw'
            ? 'Çıkış'
            : 'Giriş';
      return `Düşüm (${side}) · ${item.deductProvider}`;
    }
    const side = item.direction === 'withdraw' ? 'Çıkış' : 'Giriş';
    return `${side}: ${item.fromProvider} → ${item.toProvider}`;
  };

  const selectedDraftCount = drafts.filter((d) => d.selected).length;

  return (
    <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] flex flex-col">
      <div className="px-6 py-4 border-b border-[#2b2b40] flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-white">
          WhatsApp Notları
        </h2>
        <button
          type="button"
          onClick={() => setShowManual((v) => !v)}
          disabled={disabled}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5eaeff] hover:text-[#8fc7ff] transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Plus className="w-3.5 h-3.5" />
          {showManual ? 'Formu Kapat' : 'Elle Ekle'}
        </button>
      </div>

      <div className="p-6 flex-1 flex flex-col gap-4">
        <textarea
          value={waText}
          onChange={(e) => setWaText(e.target.value)}
          disabled={disabled}
          rows={5}
          placeholder={
            disabled
              ? 'Önce yukarıdan Excel veya CSV dosyası yükleyin.'
              : 'Hayali, manuel geçildi, çift onay veya test mesajlarını alt alta yapıştırın...'
          }
          className="w-full px-3.5 py-3 text-[13px] font-mono leading-relaxed bg-[#151521] border border-[#2b2b40] rounded-lg text-[#e8eaf0] placeholder:text-[#6c7293] focus:border-[#3699ff] focus:outline-none transition-colors resize-y disabled:opacity-60 disabled:cursor-not-allowed"
        />

        <div className="flex items-center justify-end gap-2.5">
          {waText && (
            <button
              type="button"
              onClick={() => {
                setWaText('');
                setDrafts([]);
              }}
              className="px-3.5 py-2 text-[13px] font-medium text-[#b5b5c3] bg-[#2b2b40] hover:bg-[#35354f] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Temizle
            </button>
          )}
          <button
            type="button"
            onClick={handleSolve}
            disabled={disabled || !waText.trim()}
            className="px-4 py-2 text-[13px] font-medium text-white bg-[#3699ff] hover:bg-[#1f85f0] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Notları Çöz
          </button>
        </div>

        {showManual && (
          <form
            onSubmit={handleAddManual}
            className="p-3.5 bg-[#151521] border border-[#2b2b40] rounded-lg flex flex-wrap items-center gap-2"
          >
            <select
              value={mKind}
              onChange={(e) =>
                setMKind(e.target.value as 'hayali' | 'transfer' | 'deduct')
              }
              aria-label="İşlem türü"
              className="px-2.5 py-2 text-[13px] bg-[#1e1e2d] border border-[#2b2b40] rounded-lg text-[#e8eaf0] focus:border-[#3699ff] focus:outline-none"
            >
              <option value="hayali">Hayali</option>
              <option value="transfer">Aktarım (Giriş)</option>
              <option value="deduct">Düşüm / İptal</option>
            </select>

            <input
              type="text"
              inputMode="decimal"
              value={mAmount}
              onChange={(e) => setMAmount(e.target.value)}
              placeholder="Tutar"
              className="w-28 px-2.5 py-2 text-[13px] font-mono tabular-nums bg-[#1e1e2d] border border-[#2b2b40] rounded-lg text-[#e8eaf0] placeholder:text-[#6c7293] focus:border-[#3699ff] focus:outline-none"
            />

            <select
              value={mFrom}
              onChange={(e) => setMFrom(e.target.value)}
              aria-label="Sağlayıcı"
              className="px-2.5 py-2 text-[13px] bg-[#1e1e2d] border border-[#2b2b40] rounded-lg text-[#e8eaf0] focus:border-[#3699ff] focus:outline-none"
            >
              {providerList.map((p) => (
                <option key={`mf-${p}`} value={p}>
                  {p}
                </option>
              ))}
            </select>

            {mKind === 'transfer' && (
              <>
                <span className="text-xs text-[#6c7293]">→</span>
                <select
                  value={mTo}
                  onChange={(e) => setMTo(e.target.value)}
                  aria-label="Hedef sağlayıcı"
                  className="px-2.5 py-2 text-[13px] bg-[#1e1e2d] border border-[#2b2b40] rounded-lg text-[#e8eaf0] focus:border-[#3699ff] focus:outline-none"
                >
                  {providerList.map((p) => (
                    <option key={`mt-${p}`} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </>
            )}

            {mKind === 'deduct' && (
              <select
                value={mDedDir}
                onChange={(e) =>
                  setMDedDir(e.target.value as 'deposit' | 'withdraw' | 'both')
                }
                aria-label="Düşülecek taraf"
                className="px-2.5 py-2 text-[13px] bg-[#1e1e2d] border border-[#2b2b40] rounded-lg text-[#e8eaf0] focus:border-[#3699ff] focus:outline-none"
              >
                <option value="deposit">Girişten düş</option>
                <option value="withdraw">Çıkıştan düş</option>
                <option value="both">İki taraftan (Test)</option>
              </select>
            )}

            <button
              type="submit"
              disabled={parseNumber(mAmount) <= 0}
              className="px-3.5 py-2 text-[13px] font-medium text-white bg-[#159a8c] hover:bg-[#118075] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              Ekle
            </button>
          </form>
        )}

        {drafts.length > 0 && (
          <div className="border border-[#2b2b40] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 bg-[#151521] border-b border-[#2b2b40] flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[#b5b5c3]">
                {drafts.length} kayıt çözüldü
              </span>
              <button
                type="button"
                onClick={() => applyItems(drafts)}
                disabled={selectedDraftCount === 0}
                className="px-3 py-1.5 text-xs font-medium text-white bg-[#159a8c] hover:bg-[#118075] rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
              >
                Uygula ({selectedDraftCount})
              </button>
            </div>
            <div className="divide-y divide-[#2b2b40] max-h-72 overflow-y-auto">
              {drafts.map((item) => (
                <label
                  key={item.id}
                  className="px-4 py-2.5 flex items-start justify-between gap-3 cursor-pointer hover:bg-[#2b2b40]/35 transition-colors"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={item.selected}
                      onChange={(e) =>
                        setDrafts((prev) =>
                          prev.map((d) =>
                            d.id === item.id
                              ? { ...d, selected: e.target.checked }
                              : d
                          )
                        )
                      }
                      className="w-4 h-4 mt-0.5 accent-[#3699ff] shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-white">
                        {describeDraft(item)}
                        {item.sender && (
                          <span className="ml-2 text-xs font-normal text-[#8e90a6]">
                            {item.sender}
                          </span>
                        )}
                      </div>
                      {item.reason && (
                        <p className="text-xs text-[#f0b44c] mt-0.5">
                          {item.reason}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="font-mono text-[13px] font-semibold text-white tabular-nums shrink-0">
                    {formatAmount(item.amount, settings.rounding)}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {totalApplied > 0 && (
          <div className="pt-2 border-t border-[#2b2b40]">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8e90a6]">
                Uygulanan İşlemler ({totalApplied})
              </span>
              <button
                type="button"
                onClick={() =>
                  onSettingsChange({
                    hayaliEntries: [],
                    adjustments: [],
                    deductions: [],
                  })
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#ff6b7c] hover:text-[#ff8f9c] transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Tümünü Sil
              </button>
            </div>

            <div className="divide-y divide-[#2b2b40] border border-[#2b2b40] rounded-lg overflow-hidden">
              {settings.hayaliEntries.map((h) => (
                <div
                  key={h.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-[13px] hover:bg-[#2b2b40]/30"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-medium text-white">Hayali</span>
                    <span className="text-[#8e90a6] ml-2 text-xs">
                      {h.note || h.depositSource}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="px-2 py-0.5 rounded text-xs font-semibold font-mono tabular-nums text-white bg-[#2574d1]">
                      {formatAmount(h.amount, settings.rounding)}
                    </span>
                    <button
                      type="button"
                      aria-label="Sil"
                      onClick={() =>
                        onSettingsChange({
                          hayaliEntries: settings.hayaliEntries.filter(
                            (x) => x.id !== h.id
                          ),
                        })
                      }
                      className="text-[#6c7293] hover:text-[#ff6b7c] transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}

              {settings.adjustments.map((t) => (
                <div
                  key={t.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-[13px] hover:bg-[#2b2b40]/30"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-medium text-white">
                      {t.fromProvider} → {t.toProvider}
                    </span>
                    <span className="text-[#8e90a6] ml-2 text-xs">
                      {t.note || (t.direction === 'withdraw' ? 'Çıkış' : 'Giriş')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="px-2 py-0.5 rounded text-xs font-semibold font-mono tabular-nums text-white bg-[#11877b]">
                      {formatAmount(t.amount, settings.rounding)}
                    </span>
                    <button
                      type="button"
                      aria-label="Sil"
                      onClick={() =>
                        onSettingsChange({
                          adjustments: settings.adjustments.filter(
                            (x) => x.id !== t.id
                          ),
                        })
                      }
                      className="text-[#6c7293] hover:text-[#ff6b7c] transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}

              {settings.deductions.map((d) => (
                <div
                  key={d.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-[13px] hover:bg-[#2b2b40]/30"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-medium text-white">
                      Düşüm · {d.provider}
                    </span>
                    <span className="text-[#8e90a6] ml-2 text-xs">
                      {d.note ||
                        (d.direction === 'both'
                          ? 'Giriş & Çıkış'
                          : d.direction === 'withdraw'
                            ? 'Çıkış'
                            : 'Giriş')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="px-2 py-0.5 rounded text-xs font-semibold font-mono tabular-nums text-white bg-[#c43848]">
                      −{formatAmount(d.amount, settings.rounding)}
                    </span>
                    <button
                      type="button"
                      aria-label="Sil"
                      onClick={() =>
                        onSettingsChange({
                          deductions: settings.deductions.filter(
                            (x) => x.id !== d.id
                          ),
                        })
                      }
                      className="text-[#6c7293] hover:text-[#ff6b7c] transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
