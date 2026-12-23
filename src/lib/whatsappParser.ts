import { ParsedWhatsappItem } from '../types';

/**
 * Fully folds Turkish diacritics and casing so matching is immune to
 * "GECİLDİ" / "GECILDI" / "GEÇİLDİ", "CEKIM" / "ÇEKİM", "CIKILDI" / "ÇIKILDI",
 * "direkt" / "direct", "kripto" / "krıpto", etc.
 */
function foldAsciiTr(text: string): string {
  return text
    .trim()
    .replace(/[İIı]/g, 'i')
    .replace(/[Çç]/g, 'c')
    .replace(/[Şş]/g, 's')
    .replace(/[Ğğ]/g, 'g')
    .replace(/[Üü]/g, 'u')
    .replace(/[Öö]/g, 'o')
    .toLowerCase();
}

interface ProviderAlias {
  pattern: RegExp;
  name: string;
}

const PROVIDER_ALIASES: ProviderAlias[] = [
  // Shorthand "direct wd", "direkt wd", "direkt dep wd", "direct wd-dep", "direct withdraw"
  {
    pattern: /\bdire[ck]t\s*(?:dep\s*wd\b|wd\b|withdraw\w*|cekim\w*)/i,
    name: 'Direct Withdraw',
  },
  {
    pattern: /\bdire[ck]t\s*(?:dep\b|deposit\w*|yatirim\w*)/i,
    name: 'Direct Deposit',
  },
  {
    pattern: /\bmanuel\s*bank\w*(?:\s*transfer\w*)?|\bmbt\b|\bbank\s*turk\w*/i,
    name: 'BankTürk',
  },
  { pattern: /\bsafe\s*pay\w*/i, name: 'Safepay' },
  { pattern: /\bplus\s*pay\w*/i, name: 'Pluspay' },
  { pattern: /\bneo\s*pays?\w*/i, name: 'Neopays' },
  { pattern: /\bm\s*pay\w*/i, name: 'Mpay' },
  { pattern: /\blucky?\s*pay\w*/i, name: 'Luckpay' },
  { pattern: /\bhavale\s*pay\w*/i, name: 'Havalepay' },
];

const IGNORED_CHAT_PATTERNS = [
  /medya dahil edilmedi/i,
  /media omitted/i,
  /bu mesaj silindi/i,
  /this message was deleted/i,
  /uctan uca sifreli/i,
  /end-to-end encrypted/i,
];

function stripWhatsappPrefix(line: string): {
  timestamp?: string;
  sender?: string;
  body: string;
} {
  const bracketMatch = line.match(/^\[([^\]]+)\]\s*([^:]{1,40}):\s*(.+)$/);
  if (bracketMatch) {
    return {
      timestamp: bracketMatch[1].trim(),
      sender: bracketMatch[2].trim(),
      body: bracketMatch[3].trim(),
    };
  }

  const dashMatch = line.match(
    /^(\d{1,2}[./]\d{1,2}[./]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?)\s*-\s*([^:]{1,40}):\s*(.+)$/
  );
  if (dashMatch) {
    return {
      timestamp: dashMatch[1].trim(),
      sender: dashMatch[2].trim(),
      body: dashMatch[3].trim(),
    };
  }

  return { body: line.trim() };
}

/**
 * Merges multi-line WhatsApp messages where a continuation line lacks a "BK" / timestamp
 * prefix and carries extra context (e.g. "PlusPay Bank Transfer TEST yapıldı rapora eklemeyin").
 */
function mergeContinuationLines(rawText: string): string[] {
  const rawLines = rawText.split(/\r?\n/);
  const merged: string[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const startsNewMessage =
      /^(?:bk|betkazan)(?:\s*[/\-–—\t]|\s+)/i.test(trimmed) ||
      /^\[[^\]]+\]\s*[^:]{1,40}:/.test(trimmed) ||
      /^\d{1,2}[./]\d{1,2}[./]\d{2,4},?\s+\d{1,2}:\d{2}/.test(trimmed);

    const hasAmount = extractAmount(trimmed) !== null;
    const isNoise = IGNORED_CHAT_PATTERNS.some((p) =>
      p.test(foldAsciiTr(trimmed))
    );

    if (
      !startsNewMessage &&
      !hasAmount &&
      !isNoise &&
      merged.length > 0
    ) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${trimmed}`;
    } else {
      merged.push(trimmed);
    }
  }

  return merged;
}

/**
 * Extracts a short human-readable reference (username / ticket / email) from BK messages:
 *   "BK - Kaankazak23 - ..."        -> "Kaankazak23"
 *   "BK/Furyy57/Hikmet Ergul/6k..." -> "Furyy57"
 *   "bk//Bozo0867/300tl/..."        -> "Bozo0867"
 *   "BK // sm26-27369 ramosahin..." -> "sm26-27369"
 */
function extractReference(body: string): string | undefined {
  const normalized = body.replace(/\t+/g, ' ').trim();
  const afterBrand = normalized.replace(/^(?:BK|BetKazan)(?:\s*[-–—/]+\s*|\s+)/i, '');
  if (afterBrand === normalized) return undefined;

  const firstToken = afterBrand
    .split(/[\s/]+/)
    .map((t) => t.replace(/^[-–—,:;]+|[-–—,:;]+$/g, ''))
    .find((t) => t.length > 0);

  if (!firstToken) return undefined;
  if (/^\d+(?:[.,]\d+)?(?:tl|try|k|bin|₺)?$/i.test(firstToken)) return undefined;
  return firstToken;
}

/**
 * Safely strips emails, dates, times, ticket IDs (sm26-27369), and alphanumeric usernames
 * (Kaankazak23, Furyy57, Bozo0867, cihan_13, Kilicc0101, Ardahanife1977) while strictly
 * preserving financial amounts like 1500TL, 300tl, 6.275TL, 10.007 TL, 18K, 3K, 25k, 4500.
 */
function sanitizeForAmountExtraction(text: string): string {
  // Replace slash separators with spaces so "BK/Furyy57/6k" tokenizes cleanly
  let s = text.replace(/\//g, ' ');
  // Remove email addresses
  s = s.replace(/\S+@\S+\.\S+/g, ' ');
  // Remove dates and times
  s = s.replace(/\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g, ' ');
  s = s.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ');

  s = s
    .split(/\s+/)
    .map((token) => {
      const stripped = token.replace(/^[-–—,:;()]+|[-–—,:;()]+$/g, '');
      if (!stripped) return ' ';

      // Ticket/username codes with hyphen or underscore containing letters+digits (e.g. sm26-27369, cihan_13)
      if (/^[a-zA-ZğüşıöçĞÜŞİÖÇ]+[0-9_-]+[a-zA-ZğüşıöçĞÜŞİÖÇ0-9_-]*$/.test(stripped)) {
        return ' ';
      }
      // Numbers glued to non-currency letters (not TL/TRY/K/BIN)
      if (
        /^\d+(?:[.,]\d+)?[a-zA-ZğüşıöçĞÜŞİÖÇ]+$/.test(stripped) &&
        !/^\d+(?:[.,]\d+)?(?:tl|try|k|bin)$/i.test(stripped)
      ) {
        return ' ';
      }
      return stripped;
    })
    .join(' ');

  return s;
}

function parseRawNumber(numStr: string): number {
  let raw = numStr.trim();
  if (raw.includes('.') && raw.includes(',')) {
    raw = raw.replace(/\./g, '').replace(',', '.');
  } else if (raw.includes('.')) {
    const parts = raw.split('.');
    if (parts.every((p, idx) => idx === 0 || p.length === 3)) {
      raw = raw.replace(/\./g, '');
    }
  } else if (raw.includes(',')) {
    raw = raw.replace(',', '.');
  }
  const val = Number(raw);
  return Number.isFinite(val) ? val : 0;
}

function extractAmount(text: string): number | null {
  const safe = sanitizeForAmountExtraction(text);
  const folded = foldAsciiTr(safe);

  // Priority 1: Shorthand K / BIN (e.g. 25k, 6k, 20K, 9K, 80K, 15K, 3K, 1,5 bin)
  const kMatch = folded.match(/(?:^|\s)(\d+(?:[.,]\d+)?)\s*(?:k|bin)(?=\s|$)/i);
  if (kMatch) {
    const val = parseRawNumber(kMatch[1]);
    if (val > 0) return val * 1000;
  }

  // Priority 2: Explicit TL / TRY / ₺ (e.g. 1500TL, 300tl, 13.700TL, 6.275TL, 10.007 TL)
  const tlMatch = safe.match(
    /(?:₺\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?))|(?:(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:TL|TRY|₺)\b)/i
  );
  if (tlMatch) {
    const rawNum = tlMatch[1] ?? tlMatch[2];
    const val = parseRawNumber(rawNum);
    if (val > 0) return val;
  }

  // Priority 3: Standalone number remaining after sanitization (e.g. 1050, 3000, 4500)
  const bareMatch = safe.match(
    /(?:^|\s)(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?=\s|$)/
  );
  if (bareMatch) {
    const val = parseRawNumber(bareMatch[1]);
    if (val > 0) return val;
  }

  return null;
}

function findProvidersInOrder(foldedText: string): { name: string; index: number }[] {
  const found: { name: string; index: number; end: number }[] = [];

  for (const alias of PROVIDER_ALIASES) {
    const regex = new RegExp(alias.pattern.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = regex.exec(foldedText)) !== null) {
      const start = m.index;
      const end = m.index + m[0].length;
      const overlaps = found.some((f) => start < f.end && end > f.index);
      if (!overlaps) {
        found.push({ name: alias.name, index: start, end });
      }
    }
  }

  return found
    .sort((a, b) => a.index - b.index)
    .map(({ name, index }) => ({ name, index }));
}

export interface WhatsappParseResult {
  items: ParsedWhatsappItem[];
  skippedCount: number;
}

/**
 * Deterministically parses real Turkish WhatsApp operational logs (including BK slash/dash/tab
 * formats and multi-line test messages) into reviewable draft interventions.
 * NEVER mutates the report without operator confirmation.
 */
export function parseWhatsappLog(
  rawText: string,
  defaultBankName = 'BankTürk',
  defaultDirectWithdrawName = 'BankTürk'
): WhatsappParseResult {
  const logicalLines = mergeContinuationLines(rawText);
  const items: ParsedWhatsappItem[] = [];
  let skippedCount = 0;

  logicalLines.forEach((trimmed, idx) => {
    const foldedFull = foldAsciiTr(trimmed);
    if (IGNORED_CHAT_PATTERNS.some((p) => p.test(foldedFull))) {
      skippedCount += 1;
      return;
    }

    const { timestamp, sender, body } = stripWhatsappPrefix(trimmed);
    const reference = extractReference(body);
    const amount = extractAmount(body);
    if (!amount) {
      skippedCount += 1;
      return;
    }

    // Strip emails and replace slashes with spaces before keyword matching
    const bodyClean = body.replace(/\S+@\S+\.\S+/g, ' ').replace(/\//g, ' ');
    const folded = foldAsciiTr(bodyClean);
    const providers = findProvidersInOrder(folded);

    const isHayali = /\bhayali\b/.test(folded);
    const hasDirectWd = /\bdire[ck]t\s*(?:dep\s*wd\b|wd\b|withdraw\w*|cekim\w*)/.test(folded);
    const isWithdrawMention = /\b(cekim\w*|withdraw\w*|cikis\w*|cikildi\w*|odendi\w*|odeme\w*|\bwd\b)\b/.test(folded);
    const isDepositMention = /\b(yatirim\w*|deposit\w*|giris\w*|gecildi\w*|onaylandi\w*|\bdep\b)\b/.test(folded);
    const isManuel = /\bmanuel\b/.test(folded);
    const hasManuelBank = /\bmanuel\s*bank\w*|\bmbt\b|\bbank\s*turk\w*/.test(folded);
    const isDeductionCue =
      /\b(2\s*kere|iki\s*kere|cift\s*onay\w*|cift\s*gecil\w*|mukerrer|eksilt\w*|eksik\s*(?:hesapla|yaz)\w*|rapora\s*ekleme\w*|hatali\s*gecil\w*|yanlis\s*uye\w*|test\s*(?:amacli|yapildi|islemi?)|(?:dep|wd|deposit|withdraw)\s+etki)\b/.test(
        folded
      );
    const isBothDepAndWd =
      /\bdep\b.*\bve\b.*\bwd\b|\bwd\b.*\bve\b.*\bdep\b|\bdeposit\b.*\bve\b.*\bwithdraw\b/.test(
        folded
      );

    // Specific external (non-direct, non-bank) provider mentioned in text
    const externalProvider = providers.find(
      (p) =>
        p.name !== 'BankTürk' &&
        p.name !== 'Direct Deposit' &&
        p.name !== 'Direct Withdraw'
    );

    const displaySender = sender || reference;

    // CASE 1: HAYALI (two-sided wash, Δ Toplam = 0, Δ Net = 0)
    // Both Direct Deposit and Direct Withdraw live inside BankTürk by default.
    if (isHayali) {
      let depositSource = defaultBankName;
      let withdrawSource = defaultDirectWithdrawName;
      let needsReview = false;
      let reason: string | undefined;

      if (hasDirectWd || hasManuelBank) {
        depositSource = defaultBankName;
        withdrawSource = defaultDirectWithdrawName;
      } else if (externalProvider) {
        withdrawSource = externalProvider.name;
        needsReview = true;
        reason = `Hayali kaynağı "${externalProvider.name}" algılandı; giriş kaynağını (${depositSource}) doğrulayın.`;
      } else {
        needsReview = true;
        reason =
          'Mesajda Hayali kaynağı belirtilmemiş. Onaylamadan önce giriş ve çıkış kaynağını kontrol edin.';
      }

      items.push({
        id: `wa-${idx}-${Date.now()}`,
        selected: !needsReview,
        rawLine: body,
        timestamp,
        sender: displaySender,
        kind: 'hayali',
        amount,
        depositSource,
        withdrawSource,
        direction: 'deposit',
        fromProvider: depositSource,
        toProvider: 'Hayali',
        deductDirection: 'both',
        deductProvider: defaultBankName,
        needsReview,
        reason,
      });
      return;
    }

    // CASE 2: DEDUCTION / EXCLUSION (duplicate approval, wrong member, test transaction)
    if (isDeductionCue) {
      const deductDirection: 'deposit' | 'withdraw' | 'both' = isBothDepAndWd
        ? 'both'
        : isWithdrawMention && !isDepositMention
          ? 'withdraw'
          : 'deposit';

      const deductProvider = externalProvider
        ? externalProvider.name
        : deductDirection === 'withdraw' && hasDirectWd
          ? defaultDirectWithdrawName
          : defaultBankName;

      const isAmbiguousWrongUser = /yanlis\s*uye/.test(folded) && !/eksil|eksik|ekleme/.test(folded);

      items.push({
        id: `wa-${idx}-${Date.now()}`,
        selected: !isAmbiguousWrongUser,
        rawLine: body,
        timestamp,
        sender: displaySender,
        kind: 'deduct',
        amount,
        depositSource: defaultBankName,
        withdrawSource: defaultDirectWithdrawName,
        direction: deductDirection === 'withdraw' ? 'withdraw' : 'deposit',
        fromProvider: deductProvider,
        toProvider: deductProvider,
        deductDirection,
        deductProvider,
        needsReview: isAmbiguousWrongUser,
        reason: isAmbiguousWrongUser
          ? 'Yanlış üyeye geçilmiş işlem: Toplamdan düşülecek mi yoksa başka sağlayıcıya mı aktarılacak kontrol edin.'
          : undefined,
      });
      return;
    }

    // CASE 3: WITHDRAWAL PAID MANUALLY VIA DIRECT WD
    // Since Direct Withdraw is already summed under BankTürk (Çıkış), no extra transfer is needed.
    if (hasDirectWd && (isWithdrawMention || isManuel)) {
      const alreadyInBankTurk = defaultDirectWithdrawName === defaultBankName;
      items.push({
        id: `wa-${idx}-${Date.now()}`,
        selected: !alreadyInBankTurk,
        rawLine: body,
        timestamp,
        sender: displaySender,
        kind: 'transfer',
        amount,
        depositSource: defaultBankName,
        withdrawSource: defaultDirectWithdrawName,
        direction: 'withdraw',
        fromProvider: defaultDirectWithdrawName,
        toProvider: defaultBankName,
        deductDirection: 'withdraw',
        deductProvider: defaultDirectWithdrawName,
        needsReview: alreadyInBankTurk,
        reason: alreadyInBankTurk
          ? `Direct Withdraw zaten ${defaultBankName} (Çıkış) altında toplandı; ek işlem gerekmiyor.`
          : undefined,
      });
      return;
    }

    // CASE 4: "3000 Mpay yatırımı manuel banka olarak geçildi"
    // External provider deposit mistakenly recorded as BankTürk -> transfer BankTürk -> Mpay
    if (
      externalProvider &&
      hasManuelBank &&
      /olarak\s*gecil/.test(folded)
    ) {
      items.push({
        id: `wa-${idx}-${Date.now()}`,
        selected: true,
        rawLine: body,
        timestamp,
        sender: displaySender,
        kind: 'transfer',
        amount,
        depositSource: defaultBankName,
        withdrawSource: defaultDirectWithdrawName,
        direction: 'deposit',
        fromProvider: defaultBankName,
        toProvider: externalProvider.name,
        deductDirection: 'deposit',
        deductProvider: externalProvider.name,
        needsReview: true,
        reason: `"${externalProvider.name}" yatırımı manuel banka olarak geçildi algılandı; aktarım yönünü (${defaultBankName} → ${externalProvider.name}) doğrulayın.`,
      });
      return;
    }

    // CASE 5: Single external provider + manual confirmation
    // Covers:
    //   "bk//Bozo0867/300tl/ Deposit with HavalePay Bank/yansımayan manuel gecıldı"
    //   "bk Bestsoccer - 10.007 TL mpay krıpto manuel gecıldı"
    //   "BK Ardahanife1977 - 3K MPAY MANUEL GECILDI"
    //   "BK -- hayco10 Hayri Yılmaz -- 1500 TL HAVALEPAY MANUEL GECİLDİ"
    if (externalProvider && (isManuel || /\bgecildi\b|\bonaylandi\b|\byansimayan\b/.test(folded))) {
      const direction: 'deposit' | 'withdraw' =
        isWithdrawMention && !isDepositMention ? 'withdraw' : 'deposit';

      items.push({
        id: `wa-${idx}-${Date.now()}`,
        selected: true,
        rawLine: body,
        timestamp,
        sender: displaySender,
        kind: 'transfer',
        amount,
        depositSource: defaultBankName,
        withdrawSource: defaultDirectWithdrawName,
        direction,
        fromProvider: direction === 'withdraw' ? defaultDirectWithdrawName : defaultBankName,
        toProvider: externalProvider.name,
        deductDirection: direction,
        deductProvider: externalProvider.name,
        needsReview: false,
      });
      return;
    }

    // CASE 6: Two explicit providers mentioned (e.g. "1500 banktürkten havalepay")
    if (providers.length >= 2) {
      const fromName =
        providers[0].name === 'Direct Deposit' ? defaultBankName : providers[0].name;
      const toName =
        providers[1].name === 'Direct Deposit' ? defaultBankName : providers[1].name;
      const direction: 'deposit' | 'withdraw' =
        isWithdrawMention && !isDepositMention ? 'withdraw' : 'deposit';

      items.push({
        id: `wa-${idx}-${Date.now()}`,
        selected: fromName !== toName,
        rawLine: body,
        timestamp,
        sender: displaySender,
        kind: 'transfer',
        amount,
        depositSource: defaultBankName,
        withdrawSource: defaultDirectWithdrawName,
        direction,
        fromProvider: fromName,
        toProvider: toName,
        deductDirection: direction,
        deductProvider: fromName,
        needsReview: fromName === toName,
        reason: fromName === toName ? 'Kaynak ve hedef sağlayıcı aynı görünüyor.' : undefined,
      });
      return;
    }

    // CASE 7: Single provider fallback (needs operator review)
    if (providers.length === 1) {
      const target =
        providers[0].name === 'Direct Deposit' ? defaultBankName : providers[0].name;
      const direction: 'deposit' | 'withdraw' =
        isWithdrawMention && !isDepositMention ? 'withdraw' : 'deposit';

      items.push({
        id: `wa-${idx}-${Date.now()}`,
        selected: false,
        rawLine: body,
        timestamp,
        sender: displaySender,
        kind: 'transfer',
        amount,
        depositSource: defaultBankName,
        withdrawSource: defaultDirectWithdrawName,
        direction,
        fromProvider: direction === 'withdraw' ? defaultDirectWithdrawName : defaultBankName,
        toProvider: target,
        deductDirection: direction,
        deductProvider: target,
        needsReview: true,
        reason: `Tek sağlayıcı bulundu (${target}). İşlem türünü ve yönünü kontrol edip onaylayın.`,
      });
      return;
    }

    skippedCount += 1;
  });

  return { items, skippedCount };
}
