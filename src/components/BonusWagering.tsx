import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Calculator,
  ChevronDown,
  ChevronUp,
  Info,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { parseNumber } from '../lib/parser';

const CUSTOM_STORAGE_KEY = 'risk_araclari_bonus_custom_v1';

type BonusCategory = 'Çifte Şans' | 'Yatırım' | 'Kayıp' | 'Diğer';
type FilterCategory = 'Tümü' | BonusCategory;

interface BonusCard {
  id: string;
  builtIn?: boolean;
  name: string;
  subtitle?: string;
  category: BonusCategory;
  badge?: string;
  minLimit: string;
  wager: string;
  maxWithdraw: string;
  timing: string;
  restrictions: string[];
  notes: string[];
}

const DEFAULT_BONUS_CARDS: BonusCard[] = [
  {
    id: 'bk-cifte-20-20',
    builtIn: true,
    name: '%20 Yatırım + %20 Kayıp',
    subtitle: 'Çifte Şans',
    category: 'Çifte Şans',
    badge: 'Her Gün',
    minLimit: 'Min 3.000 TL',
    wager: 'Anapara + Bonus 1x',
    maxWithdraw: 'Kayıp: Max 15x',
    timing: 'Günlük promosyon',
    restrictions: [
      'Anapara + bonus 1x çevrilmeden FS alımı YASAK',
      'Kayıp bonusu ile FS alımı tamamen YASAK',
    ],
    notes: [],
  },
  {
    id: 'bk-yatirim-100',
    builtIn: true,
    name: '%100 Çevrimsiz Yatırım',
    subtitle: '1.000 – 10.000 TL arası',
    category: 'Yatırım',
    badge: 'Çevrimsiz',
    minLimit: '1.000 – 10.000 TL',
    wager: 'Anapara + Bonus 1x',
    maxWithdraw: 'Min & Max: (A + B) × 5',
    timing: 'Standart kurallar geçerli',
    restrictions: [
      'Anapara + bonus 1x çevrim bitmeden FS satın alımı YASAK',
      'Hem minimum hem maksimum çekim (Anapara + Bonus) × 5',
    ],
    notes: [],
  },
  {
    id: 'bk-cifte-15-10',
    builtIn: true,
    name: '%15 Yatırım + %10 Kayıp',
    subtitle: 'Standart Çifte Şans (Slot)',
    category: 'Çifte Şans',
    badge: '7/24 Slot',
    minLimit: 'Kayıp için min 250 TL',
    wager: 'Yatırım: (A+B) 1x · Kayıp: 1x',
    maxWithdraw: 'Kayıp: Max 30x',
    timing: 'Kayıp: son 24 saat',
    restrictions: [
      '1x çevrim tamamlanmadan FS alımı YASAK (kazanç iptal)',
      'Kayıp bonusu ile anapara birleştirilemez',
    ],
    notes: [
      'Yatırım sonrası canlı destek / temsilciden talep edilir',
      'Geçmişe dönük %10 kayıp eklenmez',
    ],
  },
  {
    id: 'bk-standart-kayip',
    builtIn: true,
    name: 'Standart Site Kayıp Bonusu',
    subtitle: 'Anlık kayıp iadesi',
    category: 'Kayıp',
    badge: 'Anlık',
    minLimit: 'Min 100 TL yatırım',
    wager: '1x',
    maxWithdraw: 'Max 30x (üstü silinir)',
    timing: 'Sadece son yatırım kaybı',
    restrictions: [
      'Yatırım bonusu alındıysa bu bonustan yararlanılamaz',
      'Toplu kayıp iadesi yok — yalnızca son yatırım baz alınır',
    ],
    notes: [],
  },
  {
    id: 'bk-haftalik-kayip',
    builtIn: true,
    name: 'Haftalık Telafi Bonusu (%5)',
    subtitle: 'Haftalık kayıp iadesi',
    category: 'Kayıp',
    badge: 'Pazartesi',
    minLimit: 'Min 50.000 TL / 7 gün',
    wager: '1x (Spor min 1.50 oran)',
    maxWithdraw: 'Max 10x (Max bonus 25K)',
    timing: 'Pazartesi 00:00–23:59',
    restrictions: [
      '7 gün içinde çevrilmezse bonus iptal edilir',
      'Mevcut bakiye ve açık bahisler bonus tutarından düşülür',
    ],
    notes: [
      '7 günlük yatırım − çekim farkının %5’i (max 25.000 TL)',
      'Canlı destek veya temsilci üzerinden eklenir',
    ],
  },
];

const CATEGORY_STYLE: Record<BonusCategory, string> = {
  'Çifte Şans': 'bg-[#8950fc]/20 text-[#ceb5ff]',
  Yatırım: 'bg-[#3699ff]/18 text-[#93c8ff]',
  Kayıp: 'bg-[#c97600]/20 text-[#ffcf7c]',
  Diğer: 'bg-[#2b2b40] text-[#b5b5c3]',
};

const FILTERS: FilterCategory[] = ['Tümü', 'Çifte Şans', 'Yatırım', 'Kayıp', 'Diğer'];

function loadCustomCards(): BonusCard[] {
  try {
    const raw = localStorage.getItem(CUSTOM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BonusCard[]) : [];
  } catch {
    return [];
  }
}

function formatTl(value: number): string {
  return `${new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value)} TL`;
}

export function BonusWagering() {
  const [customCards, setCustomCards] = useState<BonusCard[]>(loadCustomCards);
  const [activeFilter, setActiveFilter] = useState<FilterCategory>('Tümü');
  const [showCalc, setShowCalc] = useState(false);

  // Quick calculator
  const [calcDep, setCalcDep] = useState('');
  const [calcBonus, setCalcBonus] = useState('');
  const [calcMult, setCalcMult] = useState('5');
  const [calcBase, setCalcBase] = useState<'dep_bonus' | 'bonus'>('dep_bonus');

  // Add/Edit custom card modal
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fName, setFName] = useState('');
  const [fCategory, setFCategory] = useState<BonusCategory>('Yatırım');
  const [fBadge, setFBadge] = useState('');
  const [fMin, setFMin] = useState('');
  const [fWager, setFWager] = useState('');
  const [fMax, setFMax] = useState('');
  const [fTiming, setFTiming] = useState('');
  const [fRestrictions, setFRestrictions] = useState('');
  const [fNotes, setFNotes] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(customCards));
    } catch {
      // Ignore quota errors
    }
  }, [customCards]);

  const allCards = useMemo(
    () => [...DEFAULT_BONUS_CARDS, ...customCards],
    [customCards]
  );

  const visibleCards = useMemo(
    () =>
      activeFilter === 'Tümü'
        ? allCards
        : allCards.filter((c) => c.category === activeFilter),
    [allCards, activeFilter]
  );

  const calcTotal = useMemo(() => {
    const d = Math.max(0, parseNumber(calcDep));
    const b = Math.max(0, parseNumber(calcBonus));
    const m = Math.max(0, parseNumber(calcMult));
    const base = calcBase === 'bonus' ? b : d + b;
    return base > 0 && m > 0 ? base * m : null;
  }, [calcDep, calcBonus, calcMult, calcBase]);

  const resetForm = () => {
    setEditingId(null);
    setFName('');
    setFCategory('Yatırım');
    setFBadge('');
    setFMin('');
    setFWager('');
    setFMax('');
    setFTiming('');
    setFRestrictions('');
    setFNotes('');
  };

  const openAdd = () => {
    resetForm();
    setShowModal(true);
  };

  const openEdit = (card: BonusCard) => {
    setEditingId(card.id);
    setFName(card.name);
    setFCategory(card.category);
    setFBadge(card.badge ?? '');
    setFMin(card.minLimit);
    setFWager(card.wager);
    setFMax(card.maxWithdraw);
    setFTiming(card.timing);
    setFRestrictions(card.restrictions.join('\n'));
    setFNotes(card.notes.join('\n'));
    setShowModal(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fName.trim()) return;

    const card: BonusCard = {
      id: editingId ?? `custom-b-${Date.now()}`,
      name: fName.trim(),
      category: fCategory,
      badge: fBadge.trim() || undefined,
      minLimit: fMin.trim() || '-',
      wager: fWager.trim() || '-',
      maxWithdraw: fMax.trim() || '-',
      timing: fTiming.trim() || '-',
      restrictions: fRestrictions
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      notes: fNotes
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    };

    if (editingId) {
      setCustomCards((prev) => prev.map((c) => (c.id === editingId ? card : c)));
    } else {
      setCustomCards((prev) => [...prev, card]);
    }
    resetForm();
    setShowModal(false);
  };

  return (
    <div className="space-y-5">
      {/* Top Filter & Add Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((cat) => {
            const count =
              cat === 'Tümü'
                ? allCards.length
                : allCards.filter((c) => c.category === cat).length;
            if (cat === 'Diğer' && count === 0) return null;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveFilter(cat)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeFilter === cat
                    ? 'bg-[#3699ff] text-white'
                    : 'bg-[#1e1e2d] border border-[#2b2b40] text-[#9899ac] hover:text-white'
                }`}
              >
                {cat}
                <span className="ml-1.5 opacity-75 tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#1e1e2d] border border-[#2b2b40] hover:border-[#3699ff] text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5 text-[#3699ff]" />
          Yeni Kart Ekle
        </button>
      </div>

      {/* Single-Glance Card Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {visibleCards.map((card) => (
          <article
            key={card.id}
            className="bg-[#1e1e2d] border border-[#2b2b40] rounded-xl p-5 flex flex-col gap-4"
          >
            {/* Card Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold ${CATEGORY_STYLE[card.category]}`}
                  >
                    {card.category}
                  </span>
                  {card.badge && (
                    <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#151521] border border-[#2b2b40] text-[#d1d5db]">
                      {card.badge}
                    </span>
                  )}
                </div>
                <h2 className="text-[17px] font-bold text-white tracking-tight">
                  {card.name}
                </h2>
                {card.subtitle && (
                  <p className="text-xs text-[#8e90a6] mt-0.5">{card.subtitle}</p>
                )}
              </div>

              {!card.builtIn && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(card)}
                    aria-label="Düzenle"
                    className="w-8 h-8 rounded-lg bg-[#151521] border border-[#2b2b40] text-[#b5b5c3] hover:text-white inline-flex items-center justify-center"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCustomCards((prev) =>
                        prev.filter((c) => c.id !== card.id)
                      )
                    }
                    aria-label="Sil"
                    className="w-8 h-8 rounded-lg bg-[#151521] border border-[#2b2b40] text-[#9899ac] hover:text-[#ff8795] inline-flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Key Numbers — 2x2 At-a-Glance Grid */}
            <dl className="grid grid-cols-2 gap-2.5">
              <div className="bg-[#151521] border border-[#2b2b40] rounded-lg px-3.5 py-2.5">
                <dt className="text-[11px] font-medium text-[#8e90a6]">
                  Alt / Üst Limit
                </dt>
                <dd className="text-[13px] font-semibold text-white mt-0.5 tabular-nums">
                  {card.minLimit}
                </dd>
              </div>
              <div className="bg-[#151521] border border-[#2b2b40] rounded-lg px-3.5 py-2.5">
                <dt className="text-[11px] font-medium text-[#8e90a6]">
                  Çevrim Şartı
                </dt>
                <dd className="text-[13px] font-semibold text-white mt-0.5">
                  {card.wager}
                </dd>
              </div>
              <div className="bg-[#159a8c]/14 border border-[#159a8c]/35 rounded-lg px-3.5 py-2.5">
                <dt className="text-[11px] font-medium text-[#7fe6db]">
                  Çekim Sınırı
                </dt>
                <dd className="text-[13px] font-bold text-white mt-0.5 tabular-nums">
                  {card.maxWithdraw}
                </dd>
              </div>
              <div className="bg-[#151521] border border-[#2b2b40] rounded-lg px-3.5 py-2.5">
                <dt className="text-[11px] font-medium text-[#8e90a6]">
                  Kapsam / Süre
                </dt>
                <dd className="text-[13px] font-semibold text-[#e8eaf0] mt-0.5">
                  {card.timing}
                </dd>
              </div>
            </dl>

            {/* Red Restrictions Box (Risk Focus) */}
            {card.restrictions.length > 0 && (
              <ul className="bg-[#e03e52]/10 border border-[#e03e52]/30 rounded-lg px-3.5 py-2.5 space-y-1.5">
                {card.restrictions.map((rule) => (
                  <li
                    key={rule}
                    className="flex items-start gap-2 text-xs font-semibold text-[#ff9aa6] leading-snug"
                  >
                    <Ban className="w-3.5 h-3.5 text-[#ff6b7c] shrink-0 mt-0.5" />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            )}

            {/* Extra Short Notes */}
            {card.notes.length > 0 && (
              <ul className="space-y-1 pt-0.5">
                {card.notes.map((note) => (
                  <li
                    key={note}
                    className="flex items-start gap-2 text-xs text-[#9899ac] leading-snug"
                  >
                    <Info className="w-3.5 h-3.5 text-[#6c7293] shrink-0 mt-0.5" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            )}
          </article>
        ))}
      </div>

      {/* Collapsible Quick Multiplier Calculator */}
      <section className="bg-[#1e1e2d] border border-[#2b2b40] rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowCalc((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#2b2b40]/30 transition-colors"
        >
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-white">
            <Calculator className="w-4 h-4 text-[#3699ff]" />
            Hızlı Kat Hesaplayıcı (Çekim Limiti / Çevrim)
          </span>
          {showCalc ? (
            <ChevronUp className="w-4 h-4 text-[#8e90a6]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#8e90a6]" />
          )}
        </button>

        {showCalc && (
          <div className="px-5 pb-5 pt-2 border-t border-[#2b2b40] space-y-3">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setCalcBase('dep_bonus')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                  calcBase === 'dep_bonus'
                    ? 'bg-[#3699ff] text-white'
                    : 'bg-[#151521] border border-[#2b2b40] text-[#9899ac]'
                }`}
              >
                (Anapara + Bonus) × Kat
              </button>
              <button
                type="button"
                onClick={() => setCalcBase('bonus')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                  calcBase === 'bonus'
                    ? 'bg-[#3699ff] text-white'
                    : 'bg-[#151521] border border-[#2b2b40] text-[#9899ac]'
                }`}
              >
                Sadece Bonus × Kat
              </button>
              {[5, 10, 15, 30].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCalcMult(String(m))}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold bg-[#151521] border border-[#2b2b40] text-[#d1d5db] hover:border-[#3699ff]"
                >
                  {m}x
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div>
                <label
                  htmlFor="bw-dep"
                  className="block text-xs font-medium text-[#b5b5c3] mb-1"
                >
                  Anapara / Yatırım (TL)
                </label>
                <input
                  id="bw-dep"
                  type="text"
                  inputMode="decimal"
                  disabled={calcBase === 'bonus'}
                  value={calcDep}
                  onChange={(e) => setCalcDep(e.target.value)}
                  placeholder="3000"
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-[#151521] border border-[#2b2b40] rounded-lg text-white focus:border-[#3699ff] focus:outline-none disabled:opacity-40"
                />
              </div>
              <div>
                <label
                  htmlFor="bw-bon"
                  className="block text-xs font-medium text-[#b5b5c3] mb-1"
                >
                  Bonus (TL)
                </label>
                <input
                  id="bw-bon"
                  type="text"
                  inputMode="decimal"
                  value={calcBonus}
                  onChange={(e) => setCalcBonus(e.target.value)}
                  placeholder="600"
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-[#151521] border border-[#2b2b40] rounded-lg text-white focus:border-[#3699ff] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="bw-mult"
                  className="block text-xs font-medium text-[#b5b5c3] mb-1"
                >
                  Kat (x)
                </label>
                <input
                  id="bw-mult"
                  type="text"
                  inputMode="decimal"
                  value={calcMult}
                  onChange={(e) => setCalcMult(e.target.value)}
                  placeholder="15"
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-[#151521] border border-[#2b2b40] rounded-lg text-white focus:border-[#3699ff] focus:outline-none"
                />
              </div>
              <div className="h-10 px-3.5 rounded-lg bg-[#159a8c]/18 border border-[#159a8c]/40 flex items-center justify-between gap-2">
                <span className="text-xs text-[#8feae0]">Sonuç</span>
                <span className="text-sm font-bold font-mono tabular-nums text-white">
                  {calcTotal ? formatTl(calcTotal) : '—'}
                </span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Add / Edit Custom Card Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowModal(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="bw-custom-title"
            className="w-full max-w-[480px] bg-[#1e1e2d] rounded-xl border border-[#2b2b40] shadow-[0_24px_60px_rgba(0,0,0,0.45)] p-5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3
                id="bw-custom-title"
                className="text-[15px] font-semibold text-white"
              >
                {editingId ? 'Kartı Düzenle' : 'Yeni Bonus Kartı Ekle'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Kapat"
                className="w-8 h-8 rounded-lg bg-[#2b2b40] text-[#e8eaf0] inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3">
              <input
                type="text"
                required
                value={fName}
                onChange={(e) => setFName(e.target.value)}
                placeholder="Bonus adı *"
                className="w-full h-10 px-3 text-sm bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={fCategory}
                  onChange={(e) =>
                    setFCategory(e.target.value as BonusCategory)
                  }
                  className="h-10 px-3 text-sm bg-[#151521] border border-[#2b2b40] rounded-lg text-white focus:border-[#3699ff] focus:outline-none"
                >
                  <option value="Çifte Şans">Çifte Şans</option>
                  <option value="Yatırım">Yatırım</option>
                  <option value="Kayıp">Kayıp</option>
                  <option value="Diğer">Diğer</option>
                </select>
                <input
                  type="text"
                  value={fBadge}
                  onChange={(e) => setFBadge(e.target.value)}
                  placeholder="Etiket (ör: Her Gün)"
                  className="h-10 px-3 text-sm bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={fMin}
                  onChange={(e) => setFMin(e.target.value)}
                  placeholder="Alt / Üst limit"
                  className="h-10 px-3 text-sm bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
                />
                <input
                  type="text"
                  value={fWager}
                  onChange={(e) => setFWager(e.target.value)}
                  placeholder="Çevrim şartı"
                  className="h-10 px-3 text-sm bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={fMax}
                  onChange={(e) => setFMax(e.target.value)}
                  placeholder="Çekim sınırı"
                  className="h-10 px-3 text-sm bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
                />
                <input
                  type="text"
                  value={fTiming}
                  onChange={(e) => setFTiming(e.target.value)}
                  placeholder="Kapsam / Süre"
                  className="h-10 px-3 text-sm bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
                />
              </div>
              <textarea
                rows={2}
                value={fRestrictions}
                onChange={(e) => setFRestrictions(e.target.value)}
                placeholder="Yasaklar / kırmızı uyarılar (her satıra bir madde)"
                className="w-full px-3 py-2 text-sm bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
              />
              <textarea
                rows={2}
                value={fNotes}
                onChange={(e) => setFNotes(e.target.value)}
                placeholder="Ek notlar (her satıra bir madde)"
                className="w-full px-3 py-2 text-sm bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
              />
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-xs font-medium text-[#b5b5c3] bg-[#2b2b40] rounded-lg"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#3699ff] hover:bg-[#1f85f0] rounded-lg"
                >
                  {editingId ? 'Güncelle' : 'Kaydet'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
