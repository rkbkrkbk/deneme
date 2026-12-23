import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RotateCcw,
} from 'lucide-react';
import { parseNumber } from '../lib/parser';

interface Signal {
  id: string;
  group: 'bonus' | 'money' | 'tech';
  label: string;
  weight: number;
  critical?: boolean;
  todo: string;
  advice: string;
}

const SIGNALS: Signal[] = [
  // Bonus & Oyun
  {
    id: 'used_bonus',
    group: 'bonus',
    label: 'Bonus kullandı',
    weight: 8,
    todo: 'Bonus şartı ve max çekim limitini kontrol et',
    advice: 'Bonuslu çekimlerde limit aşımına dikkat et.',
  },
  {
    id: 'bonus_hunter',
    group: 'bonus',
    label: 'Sürekli bonus alıyor',
    weight: 18,
    todo: 'Son 1 aylık bonus oranına bak',
    advice: 'Ödeme temizse öde, sonraki yatırımlara bonus kısıtla.',
  },
  {
    id: 'low_farm',
    group: 'bonus',
    label: 'Düşükten farmlıyor',
    weight: 18,
    todo: 'Oynadığı slotların çevrime uygunluğunu kontrol et',
    advice: 'Düşük riskli çevrim taktiği var, yüksek bonusu kapat.',
  },
  {
    id: 'feature_stall',
    group: 'bonus',
    label: 'Yarım bonus turu sakladı',
    weight: 35,
    critical: true,
    todo: 'Yarım kalıp sonra açılan turun saatini kontrol et (E0071)',
    advice: 'Bonus taşıma riski yüksek — ödemeyi beklet ve yöneticiye sor.',
  },
  {
    id: 'bonus_buy',
    group: 'bonus',
    label: 'Bonusla pahalı satın alma',
    weight: 30,
    critical: true,
    todo: 'Bonus Buy tutarını max-bet kuralıyla karşılaştır',
    advice: 'Limit aşımı varsa bonus kazancını incelemeden ödeme.',
  },
  {
    id: 'accumulator',
    group: 'bonus',
    label: 'Kumbarayı bonusla doldurdu',
    weight: 30,
    todo: 'Bonus→nakit geçişindeki son turları incele',
    advice: 'Birikmeli oyun taşıma şüphesi — yönetici onayı al.',
  },
  {
    id: 'variance_switch',
    group: 'bonus',
    label: 'Zordan kolay oyuna geçti',
    weight: 22,
    todo: 'Büyük kazançtan sonraki oyun değişimine bak',
    advice: 'Bonus şartına göre değerlendir, temizse ödenebilir.',
  },
  {
    id: 'bot_spin',
    group: 'bonus',
    label: 'Bot gibi hızlı spin',
    weight: 32,
    critical: true,
    todo: 'Spin saniye aralıklarını kontrol et',
    advice: 'Otomasyon şüphesi var — ödemeyi durdurup incele.',
  },

  // Para & Hesap
  {
    id: 'no_1x',
    group: 'money',
    label: '1x çevrim yapmadı',
    weight: 35,
    critical: true,
    todo: 'Çevrim eksikse çekimi reddet (E0085)',
    advice: 'Oyuncuya "çevrim eksik" bilgisi verip geri çevir.',
  },
  {
    id: 'wrong_iban',
    group: 'money',
    label: 'Farklı isim / IBAN',
    weight: 45,
    critical: true,
    todo: 'Kimlik + selfie iste, ortak IBAN var mı bak (E0059 / E0073)',
    advice: 'Hesap sahibi doğrulanmadan kesinlikle ödeme yapma.',
  },
  {
    id: 'multi_acc',
    group: 'money',
    label: 'Çoklu hesap / aynı IP',
    weight: 40,
    critical: true,
    todo: 'Bağlı hesapları ve telefon/kimlik kaydını karşılaştır (E1016 / E1017)',
    advice: 'Tüm bağlı hesapları incelemeden ödeme çıkarma.',
  },
  {
    id: 'vpn',
    group: 'money',
    label: 'VPN / Proxy var',
    weight: 20,
    todo: 'Giriş yapılan ülke/IP geçmişine bak',
    advice: 'Tek başına red sebebi değil; çoklu hesapla birleşirse beklet.',
  },
  {
    id: 'e0087_profit',
    group: 'money',
    label: 'Toplamda kârda (bonus dahil)',
    weight: 16,
    todo: 'Tüm zamanlar çekim ≥ yatırım + bonus doğrula (E0087)',
    advice: 'Ekstra yatırım şartı (E0090) dolmadan yeni bonus verme.',
  },
  {
    id: 'loss_bonus_rule',
    group: 'money',
    label: 'Kayıp bonusu kural ihlali',
    weight: 26,
    todo: 'Açık bahis (E0083) ve 5 TL üstü bakiye (E0069) kontrol et',
    advice: 'Hatalı kayıp bonusu varsa kazancı yöneticiye sor.',
  },

  // Teknik & Büyük Kazanç
  {
    id: 'rgs_mismatch',
    group: 'tech',
    label: 'Kayıt / bakiye tutmuyor',
    weight: 50,
    critical: true,
    todo: 'Sağlayıcıdan gerçek tur kaydını doğrula, çift ödeme var mı bak',
    advice: 'Teknik fark çözülmeden kesinlikle ödeme çıkarma.',
  },
  {
    id: 'huge_win',
    group: 'tech',
    label: '1000x+ dev kazanç',
    weight: 22,
    todo: 'Kazanç turunu sağlayıcıdan teyit et ve çekim limitine bak',
    advice: 'Sağlayıcı teyidi gelince limite göre parça parça öde.',
  },
  {
    id: 'game_bug',
    group: 'tech',
    label: 'Oyunda anormal ödeme',
    weight: 45,
    critical: true,
    todo: 'Son 1–2 saatte aynı oyundaki diğer kazançları kontrol et',
    advice: 'Oyun arızası olabilir — oyunu kapatmayı öner, ödemeyi beklet.',
  },
];

const GROUP_LABELS: Record<Signal['group'], string> = {
  bonus: 'Bonus & Oyun',
  money: 'Para & Hesap',
  tech: 'Teknik & Büyük Kazanç',
};

const GROUPS: Signal['group'][] = ['bonus', 'money', 'tech'];

const BASE_CHECKS = [
  { id: 'c-owner', text: 'IBAN / isim oyuncuyla aynı mı?' },
  { id: 'c-1x', text: 'En az 1x çevrim tamam mı? (E0085)' },
  { id: 'c-round', text: 'Son kazanç turu normal mi?' },
];

const BETKAZAN_RULES = [
  { code: 'E0085', text: 'Çekim için ilk yatırım kadar (1x) oyun oynanmalı.' },
  { code: 'E0087', text: 'Tüm zamanlar çekim ≥ yatırım + bonus ise oyuncu kârdadır.' },
  { code: 'E0090', text: 'Çekimleri karşılayacak ek yatırım yapmadan yeni bonus yok.' },
  { code: 'E0066', text: 'Aynı gün çekim yapan oyuncu o gün bonus alamaz.' },
  { code: 'E0093', text: 'Aynı bonusun günlük kullanım adedi limiti vardır.' },
  { code: 'E0069', text: 'Kayıp bonusu için bakiye 5 TL altında olmalı.' },
  { code: 'E0083 / E0063', text: 'Açık bahis veya bekleyen kupon varken kayıp bonusu yok.' },
  { code: 'E0071', text: 'Açık (bitmemiş) casino/slot turu varken bonus alınamaz.' },
  { code: 'E0075', text: 'Bonus her oyunda geçerli değildir.' },
  { code: 'E0068', text: 'Yatırım sonrası oyun oynamadan bonus alınamaz.' },
  { code: 'E0059', text: 'Farklı ödeme yöntemiyle yatırım/çekim uyuşmazlığı.' },
  { code: 'E0046 / E0073', text: 'Aynı IBAN başka hesapta kayıtlı olamaz.' },
  { code: 'E0074', text: 'Gerekli durumlarda kimlik doğrulaması istenir.' },
  { code: 'E1015–17', text: 'Engelli IP, ortak telefon veya ortak kimlik kontrolü.' },
];

function formatTry(value: number): string {
  return new Intl.NumberFormat('tr-TR', {
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

export function RiskAnalysis() {
  const [depositStr, setDepositStr] = useState('');
  const [withdrawStr, setWithdrawStr] = useState('');
  const [monthlyDepStr, setMonthlyDepStr] = useState('');
  const [monthlyWdStr, setMonthlyWdStr] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState('');
  const [showRules, setShowRules] = useState(false);
  const [copied, setCopied] = useState(false);

  const deposit = parseNumber(depositStr);
  const withdraw = parseNumber(withdrawStr);
  const monthlyDep = parseNumber(monthlyDepStr);
  const monthlyWd = parseNumber(monthlyWdStr);

  const ratio = deposit > 0 && withdraw > 0 ? withdraw / deposit : null;
  const monthlyNet =
    monthlyDep > 0 || monthlyWd > 0 ? monthlyDep - monthlyWd : null;

  const activeSignals = useMemo(
    () => SIGNALS.filter((s) => selectedIds.includes(s.id)),
    [selectedIds]
  );

  const autoRatioBonus = ratio !== null && ratio >= 10 ? 15 : ratio !== null && ratio >= 5 ? 8 : 0;
  const autoMonthlyBonus = monthlyNet !== null && monthlyNet < 0 ? 10 : 0;

  const score = Math.min(
    100,
    activeSignals.reduce((sum, s) => sum + s.weight, 0) +
      autoRatioBonus +
      autoMonthlyBonus
  );

  const hasCritical = activeSignals.some((s) => s.critical);

  const verdict = useMemo(() => {
    if (score >= 55 || (hasCritical && score >= 40)) {
      return {
        word: 'BEKLET',
        sub: 'Ödeme çıkarma, önce yöneticiye sor.',
        bg: 'bg-[#c43848]',
      };
    }
    if (score >= 22 || hasCritical) {
      return {
        word: 'İNCELE',
        sub: 'İşaretli kontrolleri bitir, temizse öde.',
        bg: 'bg-[#c97600]',
      };
    }
    return {
      word: 'ÖDE',
      sub: 'Risk yok, 3 temel kontrol yeter.',
      bg: 'bg-[#11877b]',
    };
  }, [score, hasCritical]);

  const checklist = useMemo(() => {
    const items = BASE_CHECKS.map((c) => ({ ...c, isFlag: false }));
    for (const s of activeSignals) {
      items.push({ id: `s-${s.id}`, text: s.todo, isFlag: true });
    }
    return items;
  }, [activeSignals]);

  const doneCount = checklist.filter((i) => checkedIds[i.id]).length;

  const adviceLine = useMemo(() => {
    if (activeSignals.length > 0) {
      const top = [...activeSignals].sort((a, b) => b.weight - a.weight)[0];
      return top.advice;
    }
    if (ratio !== null && ratio >= 10) {
      return `Son yatırımın ${ratio.toFixed(1).replace('.', ',')} katı çekim var — büyük kazanç turuna göz at.`;
    }
    if (monthlyNet !== null && monthlyNet < 0) {
      return 'Oyuncu bu ay artıda — bonus veriliyorsa dikkat et.';
    }
    return '3 temel kontrol temizse ödemeyi onaylayabilirsin.';
  }, [activeSignals, ratio, monthlyNet]);

  const toggleSignal = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleReset = () => {
    setDepositStr('');
    setWithdrawStr('');
    setMonthlyDepStr('');
    setMonthlyWdStr('');
    setSelectedIds([]);
    setCheckedIds({});
    setNote('');
  };

  const handleCopy = async () => {
    const lines: string[] = [`Risk Kararı: ${verdict.word} (${score}/100)`];
    if (deposit > 0 || withdraw > 0) {
      const r = ratio !== null ? ` (${ratio.toFixed(1).replace('.', ',')}x)` : '';
      lines.push(`İşlem: ${formatTry(deposit)} → ${formatTry(withdraw)}${r}`);
    }
    if (monthlyNet !== null) {
      lines.push(
        `Aylık Kasa: ${monthlyNet >= 0 ? '+' : ''}${formatTry(monthlyNet)}`
      );
    }
    if (activeSignals.length > 0) {
      lines.push(`Sebep: ${activeSignals.map((s) => s.label).join(', ')}`);
    }
    lines.push(`Öneri: ${adviceLine}`);
    if (note.trim()) {
      lines.push(`Not: ${note.trim()}`);
    }

    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="max-w-[1160px] space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Ultra-Fast Input + Tap-Only Signal Chips */}
        <div className="lg:col-span-7 space-y-4">
          {/* 4-number bar */}
          <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="ra-dep"
                className="block text-[11px] font-semibold text-[#9899ac] mb-1.5"
              >
                Son Yatırım
              </label>
              <input
                id="ra-dep"
                type="text"
                inputMode="decimal"
                value={depositStr}
                onChange={(e) => setDepositStr(e.target.value)}
                placeholder="0"
                className="w-full h-10 px-3 text-sm font-semibold font-mono tabular-nums bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ra-wd"
                className="block text-[11px] font-semibold text-[#9899ac] mb-1.5"
              >
                Çekim Talebi
              </label>
              <input
                id="ra-wd"
                type="text"
                inputMode="decimal"
                value={withdrawStr}
                onChange={(e) => setWithdrawStr(e.target.value)}
                placeholder="0"
                className="w-full h-10 px-3 text-sm font-semibold font-mono tabular-nums bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ra-mdep"
                className="block text-[11px] font-semibold text-[#9899ac] mb-1.5"
              >
                Aylık Yatırım
              </label>
              <input
                id="ra-mdep"
                type="text"
                inputMode="decimal"
                value={monthlyDepStr}
                onChange={(e) => setMonthlyDepStr(e.target.value)}
                placeholder="0"
                className="w-full h-10 px-3 text-sm font-semibold font-mono tabular-nums bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ra-mwd"
                className="block text-[11px] font-semibold text-[#9899ac] mb-1.5"
              >
                Aylık Çekim
              </label>
              <input
                id="ra-mwd"
                type="text"
                inputMode="decimal"
                value={monthlyWdStr}
                onChange={(e) => setMonthlyWdStr(e.target.value)}
                placeholder="0"
                className="w-full h-10 px-3 text-sm font-semibold font-mono tabular-nums bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none"
              />
            </div>
          </section>

          {/* Tap-only Signal Board */}
          <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] p-5 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-white">
                Gördüğün sorunlara tıkla
              </h2>
              {selectedIds.length > 0 && (
                <span className="text-xs font-semibold tabular-nums text-[#ff8795]">
                  {selectedIds.length} seçili
                </span>
              )}
            </div>

            {GROUPS.map((group) => {
              const items = SIGNALS.filter((s) => s.group === group);
              return (
                <div key={group}>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6c7293] mb-2.5">
                    {GROUP_LABELS[group]}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {items.map((s) => {
                      const active = selectedIds.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => toggleSignal(s.id)}
                          className={`px-3.5 py-2 rounded-lg text-[13px] font-medium transition-colors border whitespace-nowrap ${
                            active
                              ? s.critical
                                ? 'bg-[#c43848] border-[#c43848] text-white'
                                : 'bg-[#c97600] border-[#c97600] text-white'
                              : 'bg-[#151521] border-[#2b2b40] text-[#cfd3e0] hover:border-[#3699ff] hover:text-white'
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>

          {/* Collapsible BetKazan Rules Cheat-Sheet */}
          <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowRules((v) => !v)}
              className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#2b2b40]/30 transition-colors"
            >
              <span className="text-[13px] font-semibold text-[#b5b5c3]">
                BetKazan kural kodları (hızlı bakış)
              </span>
              {showRules ? (
                <ChevronUp className="w-4 h-4 text-[#6c7293]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#6c7293]" />
              )}
            </button>

            {showRules && (
              <div className="px-5 pb-4 pt-1 border-t border-[#2b2b40] grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
                {BETKAZAN_RULES.map((r) => (
                  <div key={r.code} className="text-xs leading-snug flex gap-2">
                    <span className="font-mono font-semibold text-[#7dbdff] shrink-0">
                      {r.code}
                    </span>
                    <span className="text-[#b5b5c3]">{r.text}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT: Instant Verdict + Dynamic Short Checklist + Copy */}
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
          {/* Instant 1-Word Decision Card */}
          <section className={`rounded-xl ${verdict.bg} text-white px-6 py-5`}>
            <div className="flex items-baseline justify-between gap-4">
              <div className="text-4xl font-bold tracking-tight leading-none">
                {verdict.word}
              </div>
              <div className="text-2xl font-bold tabular-nums text-white/90">
                {score}
                <span className="text-sm font-medium text-white/70">/100</span>
              </div>
            </div>
            <p className="text-[13px] font-medium text-white/90 mt-2.5">
              {verdict.sub}
            </p>

            {(ratio !== null || monthlyNet !== null) && (
              <div className="mt-3 pt-3 border-t border-white/20 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold tabular-nums text-white/95">
                {ratio !== null && (
                  <span>{ratio.toFixed(1).replace('.', ',')}x çekim</span>
                )}
                {monthlyNet !== null && (
                  <span>
                    Aylık kasa {monthlyNet >= 0 ? '+' : ''}
                    {formatTry(monthlyNet)}
                  </span>
                )}
              </div>
            )}
          </section>

          {/* Single-Line Team Advice */}
          <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] px-5 py-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5eaeff] mb-1.5">
              Öneri
            </div>
            <p className="text-[13.5px] font-medium text-white leading-snug">
              {adviceLine}
            </p>
          </section>

          {/* Minimal Dynamic Checklist */}
          <section className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#2b2b40] flex items-center justify-between gap-2">
              <h3 className="text-[13.5px] font-semibold text-white">
                Şimdi kontrol et
              </h3>
              <span className="text-xs font-semibold tabular-nums text-[#8fc7ff]">
                {doneCount}/{checklist.length}
              </span>
            </div>
            <div className="divide-y divide-[#2b2b40]">
              {checklist.map((item) => {
                const done = Boolean(checkedIds[item.id]);
                return (
                  <label
                    key={item.id}
                    className="px-5 py-3 flex items-start gap-3 cursor-pointer hover:bg-[#2b2b40]/30 transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={done}
                      onChange={() =>
                        setCheckedIds((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id],
                        }))
                      }
                      className="w-4 h-4 mt-0.5 accent-[#159a8c] shrink-0"
                    />
                    <span
                      className={`text-[13px] leading-snug ${
                        done
                          ? 'line-through text-[#6c7293]'
                          : item.isFlag
                            ? 'text-[#ffd089]'
                            : 'text-[#e8eaf0]'
                      }`}
                    >
                      {item.text}
                    </span>
                  </label>
                );
              })}
            </div>
          </section>

          {/* Optional Short Note + Actions */}
          <div className="bg-[#1e1e2d] rounded-xl border border-[#2b2b40] p-4 space-y-3">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Kısa not (opsiyonel)..."
              className="w-full h-10 px-3.5 text-[13px] bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#6c7293] focus:border-[#3699ff] focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReset}
                className="flex-1 h-10 rounded-lg bg-[#2b2b40] hover:bg-[#35354f] text-[#e8eaf0] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                Temizle
              </button>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="flex-1 h-10 rounded-lg bg-[#3699ff] hover:bg-[#1f85f0] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4" />
                    Kopyalandı
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    Özeti Kopyala
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
