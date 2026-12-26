export type GhostStatus = 'waiting' | 'called' | 'unreachable' | 'returned';

export interface GhostPlayer {
  id: string;
  key: string;
  username: string;
  fullName: string;
  profileUrl?: string;
  amount: number;
  payStatus: 'paid' | 'paying';
  rep: string; // empty string = Temsilcisi Olmayanlar
  extraTag?: string; // e.g. "Sanstan"
  status: GhostStatus;
  reviewed?: boolean;
  isNewBatch?: boolean;
  batchDate?: string; // ISO YYYY-MM-DD for the 2-days-ago batch
  note: string;
  rawLine: string;
}

export function safeHttpUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely converts pasted clipboard HTML (from admin panels / Slack) into plain lines
 * while preserving clickable <a href="..."> labels as markdown links [label](url).
 */
export function convertHtmlPasteToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const BLOCK_TAGS = new Set(['DIV', 'P', 'LI', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION']);

  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent ?? '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return '';
    }
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    if (tag === 'BR') return '\n';
    if (tag === 'STYLE' || tag === 'SCRIPT') return '';

    if (tag === 'A') {
      const rawHref =
        el.getAttribute('href') ?? el.getAttribute('data-stringify-link') ?? undefined;
      const href = safeHttpUrl(rawHref);
      const label = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (href && label && !/^@/.test(label)) {
        return `[${label}](${href})`;
      }
      return label;
    }

    const inner = Array.from(el.childNodes).map(walk).join('');
    if (tag === 'TD' || tag === 'TH') {
      return `${inner} `;
    }
    if (BLOCK_TAGS.has(tag)) {
      return `\n${inner}\n`;
    }
    return inner;
  };

  return walk(doc.body)
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

export interface GhostParseResult {
  players: GhostPlayer[];
  duplicatesRemoved: number;
  skippedLines: number;
}

export function foldAscii(text: string): string {
  return text
    .trim()
    .replace(/[İIı]/g, 'i')
    .replace(/[Çç]/g, 'c')
    .replace(/[Şş]/g, 's')
    .replace(/[Ğğ]/g, 'g')
    .replace(/[Üü]/g, 'u')
    .replace(/[Öö]/g, 'o')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function makeKey(username: string, fullName: string): string {
  const u = foldAscii(username);
  if (u) return u;
  return foldAscii(fullName);
}

function normalizeRepName(raw: string): string {
  return raw
    .replace(/^@+/, '')
    .replace(/[\s,.;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAmountValue(rawNum: string, hasK: boolean): number {
  let clean = rawNum
    .trim()
    .replace(/[\u00A0\s]+/g, '')
    .replace(/[₺]/g, '');

  // Handle decimal/thousands separators carefully
  if (clean.includes('.') && clean.includes(',')) {
    if (clean.lastIndexOf(',') > clean.lastIndexOf('.')) {
      clean = clean.replace(/\./g, '').replace(',', '.');
    } else {
      clean = clean.replace(/,/g, '');
    }
  } else if (clean.includes(',')) {
    const parts = clean.split(',');
    // "3,724" -> 3724 (thousands comma), "1,5" -> 1.5 (decimal)
    if (parts.length === 2 && parts[1].length === 3 && !hasK) {
      clean = clean.replace(/,/g, '');
    } else {
      clean = clean.replace(',', '.');
    }
  } else if (clean.includes('.')) {
    const parts = clean.split('.');
    // "72.000", "19.981", "4.070" -> thousands dots
    if (parts.every((p, idx) => idx === 0 || p.length === 3) && !hasK) {
      clean = clean.replace(/\./g, '');
    }
  }

  const num = Number(clean);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return hasK ? num * 1000 : num;
}

const SKIP_LINE_PATTERNS = [
  /^:alert:/i,
  /^[\u2500-\u257F─━=\-*_·•\s]{3,}$/,
  /cekip.*gelmeyenler/i,
  /hali hazirda/i,
  /temsilciye gore/i,
  /temsilcisi olmayanlar/i,
  /iletisime gecerek/i,
  /^(?:[^\p{L}\p{N}]+\s*)*toplam\s*:/iu,
  /^(?:[^\p{L}\p{N}]+\s*)*yeni\s*[—–-]/iu,
  /^\(\s*\d+\s*ki[şs]i[^)]*\)\s*$/i,
  /^\[\d{1,2}:\d{2}/,
];

const EXPORT_COUNT_SUFFIX_RE = /\(\s*\d+\s*ki[şs]i[^)]*\)/gi;
const EDITED_SUFFIX_RE = /\(\s*edited\s*\)/gi;
const TRAILING_TAG_WORDS_RE = /^(sanstan|sans|şans|bonus|odendi|ödendi|odeniyor|ödeniyor|edited)$/i;
const LEADING_ICON_PREFIX_RE = /^(?:[•*\-–—\u{1F100}-\u{1FAFF}\u2300-\u23FF\u2600-\u27BF\uFE0F\u200D]+\s*)+/u;

function parseRepHeaderLine(line: string): string | null {
  const trimmed = line.replace(/^(?:[\u{1F100}-\u{1FAFF}\u2300-\u23FF\u2600-\u27BF\uFE0F\u200D]+\s*)+/u, '').trim();
  if (!trimmed.startsWith('@')) return null;
  // Ignore lines with multiple @mentions (e.g. footer "@User1 @User2")
  if (trimmed.split('@').length !== 2) return null;

  // Remove only export count suffixes "(4 kişi · 12.000 TL)" and "(edited)", KEEP "(Bayraktar)" etc.
  const withoutMeta = trimmed
    .replace(EXPORT_COUNT_SUFFIX_RE, '')
    .replace(EDITED_SUFFIX_RE, '')
    .trim();

  // If the line still looks like a player payment line (contains TL/ödendi/ödeniyor outside parens), skip as header
  const withoutParens = withoutMeta.replace(/\([^)]*\)/g, '');
  if (/\b(?:tl|try)\b|\d+\s*k\b|[öo]dendi|[öo]deniyor|₺/i.test(withoutParens)) {
    return null;
  }

  const name = normalizeRepName(withoutMeta.slice(1));
  return name.length > 0 && name.length <= 60 ? name : null;
}

function extractInlineRepAndTag(afterAmount: string): {
  rep: string;
  extraTag?: string;
} {
  let rest = afterAmount.replace(/\u00A0/g, ' ').trim();
  if (!rest) return { rep: '' };

  // Strip leading payout word / punctuation and Slack "(edited)" marker
  rest = rest
    .replace(EDITED_SUFFIX_RE, '')
    .replace(/^(?:[öo]deniyor|[öo]dendi|[öo]dend|[öo]deme)(?=$|[\s.,;:—–\-\/·•])/i, '')
    .replace(/^[\s.,;:—–\-\/·•]+/, '')
    .trim();

  // Match @Rep with ANY number of words, initials/titles (e.g. "Dr."), and parenthetical labels like "(Bayraktar)",
  // stopping only before separators: "—", "–", "/", ",", ";", "·", "•", " - " or end of line.
  const repMatch = rest.match(
    /(?:^|[\s—–\-\/·•])@([^@,;\n—–\/·•]+?)(?=\s*(?:[—–\/,;·•]|(?:\s+-)|$))/
  );

  let rep = '';
  let remainder = rest;

  if (repMatch) {
    let rawRep = normalizeRepName(repMatch[1])
      .replace(EXPORT_COUNT_SUFFIX_RE, '')
      .replace(EDITED_SUFFIX_RE, '')
      .trim();

    // Peel off a trailing standalone tag word (e.g. "@Tuna Oncel sanstan") without touching "(Bayraktar)"
    const detachedTags: string[] = [];
    const words = rawRep.split(/\s+/);
    while (
      words.length >= 2 &&
      TRAILING_TAG_WORDS_RE.test(foldAscii(words[words.length - 1]))
    ) {
      detachedTags.unshift(words.pop()!);
    }
    rep = normalizeRepName(words.join(' '));

    const idx = repMatch.index ?? 0;
    const before = rest.slice(0, idx);
    const after = rest.slice(idx + repMatch[0].length);
    remainder = `${before} ${detachedTags.join(' ')} ${after}`.trim();
  }

  // Clean trailing extra tag (e.g. "— Sanstan") and ignore decorative status/alert emojis
  const cleanedTag = remainder
    .replace(EDITED_SUFFIX_RE, '')
    .replace(/[\u{1F100}-\u{1FAFF}\u2300-\u23FF\u2600-\u27BF\uFE0F\u200D]/gu, '')
    .replace(/\[(?:yen[iıİ]|arand[iıİ]|ula[şs][iıİ]lamad[iıİ]|d[öo]nd[üu])\]/giu, '')
    .replace(/^[\s.,;:—–\-\/·•]+|[\s.,;:—–\-\/·•]+$/g, '')
    .replace(/^(?:—|–|-|·|•)+\s*/g, '')
    .trim();

  const extraTag =
    cleanedTag &&
    cleanedTag.length <= 32 &&
    !/^(edited|tl|try|yeni|temsilcisiz)$/i.test(foldAscii(cleanedTag))
      ? cleanedTag
      : undefined;

  return { rep, extraTag };
}

function splitIdentity(beforeAmount: string): {
  username: string;
  fullName: string;
} {
  const cleaned = beforeAmount
    .replace(/\u00A0/g, ' ')
    .replace(/^[\s—–\-\/,.;:•*]+|[\s—–\-\/,.;:•*]+$/g, '')
    .trim();

  if (!cleaned) return { username: '', fullName: '' };

  // Prefer explicit separator if present (//, —, –, --, or " - " / email-)
  const sepParts = cleaned
    .split(/\s*(?:\/\/|—|–|--|(?<=\S)\s+-\s+|(?<=@[^\s-]+)-)\s*/)
    .map((p) => p.replace(/^[\s\-—–/]+|[\s\-—–/]+$/g, '').trim())
    .filter(Boolean);

  if (sepParts.length >= 2) {
    return {
      username: sepParts[0],
      fullName: sepParts.slice(1).join(' ').replace(/\s+/g, ' ').trim(),
    };
  }

  // Fallback: first whitespace token is username/email, remaining tokens are full name
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 1) {
    return { username: tokens[0], fullName: '' };
  }
  return {
    username: tokens[0],
    fullName: tokens.slice(1).join(' '),
  };
}

/**
 * Parses messy Slack/WhatsApp "çekip gelmeyenler" lists into clean,
 * deduplicated, amount-sorted player records.
 */
export function parseGhostList(rawText: string): GhostParseResult {
  const lines = rawText.split(/\r?\n/);
  const byKey = new Map<string, GhostPlayer>();
  let duplicatesRemoved = 0;
  let skippedLines = 0;
  let currentSectionRep = '';

  lines.forEach((rawLine, idx) => {
    const line = rawLine.replace(/\u00A0/g, ' ').trim();
    if (!line) return;

    const folded = foldAscii(line);

    // Handle "[4:23 AM]TEMSİLCİYE GÖRE SIRALI LİSTE"
    const strippedTime = line.replace(/^\[\d{1,2}:\d{2}(?:\s*[AP]M)?\]\s*/i, '').trim();
    const foldedNoTime = foldAscii(strippedTime);

    // Always reset section rep on dividers, unassigned heading, or major section headers
    if (
      /temsilcisi olmayanlar/i.test(folded) ||
      /temsilcisi olmayanlar/i.test(foldedNoTime) ||
      /^[\u2500-\u257F─━=\-*_·•\s]{3,}$/.test(line) ||
      /temsilciye gore/i.test(folded) ||
      /temsilciye gore/i.test(foldedNoTime) ||
      /cekip.*gelmeyenler/i.test(folded) ||
      /^(?:[^\p{L}\p{N}]+\s*)*yeni\s*[—–-]/iu.test(folded) ||
      /^(?:[^\p{L}\p{N}]+\s*)*toplam\s*:/iu.test(folded) ||
      /^:alert:/i.test(folded)
    ) {
      currentSectionRep = '';
      return;
    }

    if (SKIP_LINE_PATTERNS.some((p) => p.test(folded) || p.test(foldedNoTime))) {
      return;
    }

    // Multi-mention footer lines (e.g. "@Ozgur aydin @Kuzey Toker") -> reset and skip
    if (line.startsWith('@') && line.split('@').length > 2) {
      currentSectionRep = '';
      return;
    }

    // Pure @Rep header line (supports multi-word names, leading emoji & tags like "👤 @KRC Recep Adali (Bayraktar)")
    const repHeader = parseRepHeaderLine(line);
    if (repHeader) {
      currentSectionRep = repHeader;
      return;
    }

    // Strip leading bullets/emojis & trailing exported tags like (Temsilcisiz) / [YENİ] / [Arandı]
    let cleanPlayerLine = line
      .replace(LEADING_ICON_PREFIX_RE, '')
      .replace(/\s*(?:⚠️\s*)?\(temsilcisiz\)\s*/gi, ' ')
      .replace(/\s*(?:[\u{1F100}-\u{1FAFF}\u2300-\u23FF\u2600-\u27BF\uFE0F\u200D]+\s*)?\[(?:yen[iıİ]|arand[iıİ]|ula[şs][iıİ]lamad[iıİ]|d[öo]nd[üu])\]\s*/giu, ' ')
      .replace(/\s*[\u{1F100}-\u{1FAFF}\u2300-\u23FF\u2600-\u27BF\uFE0F\u200D]+\s*(?=(?:[öo]deniyor|[öo]dendi|@))/giu, ' ')
      .trim();

    // Extract inline markdown [label](url), Slack <url|label>, plain export (url), or bare https:// url
    let foundUrl: string | undefined;
    let workingLine = cleanPlayerLine.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      (_, label: string, url: string) => {
        const cleanUrl = safeHttpUrl(url);
        if (cleanUrl && !foundUrl && !label.trim().startsWith('@')) {
          foundUrl = cleanUrl;
        }
        return label;
      }
    );
    workingLine = workingLine.replace(
      /<(https?:\/\/[^|>\s]+)\|([^>]+)>/g,
      (_, url: string, label: string) => {
        const cleanUrl = safeHttpUrl(url);
        if (cleanUrl && !foundUrl && !label.trim().startsWith('@')) {
          foundUrl = cleanUrl;
        }
        return label;
      }
    );
    workingLine = workingLine.replace(
      /<(https?:\/\/[^>\s]+)>/g,
      (_, url: string) => {
        const cleanUrl = safeHttpUrl(url);
        if (cleanUrl && !foundUrl) {
          foundUrl = cleanUrl;
        }
        return '';
      }
    );
    workingLine = workingLine.replace(
      /\s*\((https?:\/\/[^\s)]+)\)/g,
      (_, url: string) => {
        const cleanUrl = safeHttpUrl(url);
        if (cleanUrl && !foundUrl) {
          foundUrl = cleanUrl;
        }
        return '';
      }
    );
    workingLine = workingLine.replace(
      /\s*(https?:\/\/[^\s]+)/g,
      (_, url: string) => {
        const cleanUrl = safeHttpUrl(url.replace(/[.,;]+$/, ''));
        if (cleanUrl && !foundUrl) {
          foundUrl = cleanUrl;
        }
        return '';
      }
    );

    // Protect emails while locating the amount token
    const emails: string[] = [];
    const maskedLine = workingLine.replace(/\S+@\S+\.\S+/g, (email) => {
      const placeholder = `__EMAIL_${emails.length}__`;
      emails.push(email);
      return placeholder;
    });

    // Find payout status keyword if present (ödendi / ödeniyor / ödend)
    const payMatch = maskedLine.match(
      /(?:^|[\s.,;:—–\-\/])([öo]deniyor|[öo]dendi|[öo]dend)(?=$|[\s.,;:—–\-\/])/i
    );
    const payStatus: 'paid' | 'paying' =
      payMatch && /[öo]deniyor/i.test(payMatch[1]) ? 'paying' : 'paid';

    const payMatchStart =
      payMatch && payMatch.index != null
        ? payMatch.index + payMatch[0].indexOf(payMatch[1])
        : -1;
    const searchArea =
      payMatchStart >= 0 ? maskedLine.slice(0, payMatchStart) : maskedLine;

    // Match the LAST amount before "ödendi/ödeniyor" (supports 14K, 2 K, 18 000 TL, 72. 000 TL, 3,724 TL, 19.981TL, 9033)
    const amountRegex =
      /(\d{1,3}(?:[.\s,]\s*\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(k|tl|try|₺)?\s*[—–\-\/\s.]*$/i;

    const amtMatch = searchArea.match(amountRegex);
    if (!amtMatch) {
      skippedLines += 1;
      return;
    }

    const suffix = (amtMatch[2] ?? '').toLowerCase();
    const amount = parseAmountValue(amtMatch[1], suffix === 'k');
    if (amount <= 0) {
      skippedLines += 1;
      return;
    }

    // Restore masked emails inside identity portion
    let beforeAmount = searchArea.slice(0, amtMatch.index ?? 0);
    beforeAmount = beforeAmount.replace(/__EMAIL_(\d+)__/g, (_, i) => emails[Number(i)] ?? '');

    let afterAmount =
      payMatch && payMatchStart >= 0
        ? maskedLine.slice(payMatchStart + payMatch[1].length)
        : maskedLine.slice(searchArea.length);
    afterAmount = afterAmount.replace(/__EMAIL_(\d+)__/g, (_, i) => emails[Number(i)] ?? '');

    const { username, fullName } = splitIdentity(beforeAmount);
    if (!username && !fullName) {
      skippedLines += 1;
      return;
    }

    const { rep: inlineRep, extraTag } = extractInlineRepAndTag(afterAmount);
    const finalRep = inlineRep || currentSectionRep;
    const key = makeKey(username, fullName);

    const existing = byKey.get(key);
    if (existing) {
      duplicatesRemoved += 1;
      // Merge richer information if found on duplicate line
      if (!existing.rep && finalRep) existing.rep = finalRep;
      if (!existing.fullName && fullName) existing.fullName = fullName;
      if (!existing.profileUrl && foundUrl) existing.profileUrl = foundUrl;
      if (!existing.extraTag && extraTag) existing.extraTag = extraTag;
      if (payStatus === 'paying') existing.payStatus = 'paying';
      if (amount > existing.amount) existing.amount = amount;
      return;
    }

    byKey.set(key, {
      id: `gp-${idx}-${key.slice(0, 10)}`,
      key,
      username,
      fullName,
      profileUrl: foundUrl,
      amount,
      payStatus,
      rep: finalRep,
      extraTag,
      status: 'waiting',
      note: '',
      rawLine: line,
    });
  });

  // Canonicalize case-variant rep names (e.g. "@Bahar ÜNAL" and "@Bahar Ünal")
  const repCanonical = new Map<string, string>();
  const players = Array.from(byKey.values())
    .map((p) => {
      if (!p.rep) return p;
      const repKey = foldAscii(p.rep);
      const canonical = repCanonical.get(repKey) ?? p.rep;
      if (!repCanonical.has(repKey)) repCanonical.set(repKey, canonical);
      return canonical === p.rep ? p : { ...p, rep: canonical };
    });

  return { players, duplicatesRemoved, skippedLines };
}

export function formatGhostAmount(amount: number): string {
  return `${new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(amount))} TL`;
}

export function getDaysAgoIso(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDayMonthTr(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const months = [
    'Ocak',
    'Şubat',
    'Mart',
    'Nisan',
    'Mayıs',
    'Haziran',
    'Temmuz',
    'Ağustos',
    'Eylül',
    'Ekim',
    'Kasım',
    'Aralık',
  ];
  const mIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  return `${Number(parts[2])} ${months[mIdx]}`;
}

function statusBadgeText(status: GhostStatus): string {
  if (status === 'called') return ' · 📞 [Arandı]';
  if (status === 'unreachable') return ' · 📵 [Ulaşılamadı]';
  if (status === 'returned') return ' · ✅ [Döndü]';
  return '';
}

export function buildRepText(repName: string, players: GhostPlayer[]): string {
  const ordered = [...players];
  const total = ordered.reduce((s, p) => s + p.amount, 0);
  const heading = repName ? `👤 @${repName}` : '⚠️ TEMSİLCİSİ OLMAYANLAR';
  const lines = [`${heading} (${ordered.length} kişi · ${formatGhostAmount(total)})`];
  for (const p of ordered) {
    const payLabel = p.payStatus === 'paying' ? '⏳ ödeniyor' : 'ödendi';
    const tag = p.extraTag ? ` · ${p.extraTag}` : '';
    const newMark = p.isNewBatch ? ' 🆕 [YENİ]' : '';
    const link = safeHttpUrl(p.profileUrl);
    const displayUser = link ? `${p.username} (${link})` : p.username;
    const identity = p.fullName ? `${displayUser} — ${p.fullName}` : displayUser;
    lines.push(
      `• ${identity} — ${formatGhostAmount(p.amount)} ${payLabel}${tag}${newMark}${statusBadgeText(p.status)}`
    );
  }
  return lines.join('\n');
}

export function buildRepHtml(repName: string, players: GhostPlayer[]): string {
  const ordered = [...players];
  const total = ordered.reduce((s, p) => s + p.amount, 0);
  const heading = repName ? `👤 @${repName}` : '⚠️ TEMSİLCİSİ OLMAYANLAR';
  const lines = [
    `<p><strong>${escapeHtml(heading)}</strong> (${ordered.length} kişi · ${escapeHtml(formatGhostAmount(total))})</p>`,
    '<ul>',
  ];
  for (const p of ordered) {
    const payLabel = p.payStatus === 'paying' ? '⏳ ödeniyor' : 'ödendi';
    const tag = p.extraTag ? ` · ${escapeHtml(p.extraTag)}` : '';
    const newMark = p.isNewBatch ? ' <strong>🆕 [YENİ]</strong>' : '';
    const link = safeHttpUrl(p.profileUrl);
    const userHtml = link
      ? `<a href="${escapeHtml(link)}">${escapeHtml(p.username)}</a>`
      : escapeHtml(p.username);
    const nameHtml = p.fullName ? ` — ${escapeHtml(p.fullName)}` : '';
    const statusHtml = escapeHtml(statusBadgeText(p.status));
    lines.push(
      `<li>${userHtml}${nameHtml} — <strong>${escapeHtml(formatGhostAmount(p.amount))}</strong> ${payLabel}${tag}${newMark}${statusHtml}</li>`
    );
  }
  lines.push('</ul>');
  return lines.join('');
}

const SECTION_DIVIDER = '━━━━━━━━━━━━━━━━━━━━';

function groupPlayersForReport(players: GhostPlayer[]) {
  const active = players.filter((p) => p.status !== 'returned');
  const newBatch = active
    .filter((p) => p.isNewBatch)
    .sort((a, b) => b.amount - a.amount);
  const totalAmount = active.reduce((s, p) => s + p.amount, 0);

  const repMap = new Map<string, { display: string; list: GhostPlayer[] }>();
  const unassigned: GhostPlayer[] = [];

  for (const p of active) {
    if (!p.rep) {
      unassigned.push(p);
    } else {
      const key = foldAscii(p.rep);
      const existing = repMap.get(key);
      if (existing) existing.list.push(p);
      else repMap.set(key, { display: p.rep, list: [p] });
    }
  }

  const sortedReps = Array.from(repMap.values())
    .map((entry): [string, GhostPlayer[]] => [entry.display, entry.list])
    .sort((a, b) => a[0].localeCompare(b[0], 'tr-TR'));

  return { active, newBatch, totalAmount, sortedReps, unassigned };
}

export function buildFullCleanReport(
  players: GhostPlayer[],
  titleDate: string,
  newBatchIsoDate?: string
): string {
  const { active, newBatch, totalAmount, sortedReps, unassigned } =
    groupPlayersForReport(players);

  const sections: string[] = [
    `📊 ÇEKİP GELMEYENLER — ${titleDate}`,
    `👥 Toplam: ${active.length} oyuncu · 💰 ${formatGhostAmount(totalAmount)}`,
  ];

  if (newBatch.length > 0) {
    const batchLabel = formatDayMonthTr(newBatchIsoDate || getDaysAgoIso(2))
      .toLocaleUpperCase('tr-TR');
    const batchTotal = newBatch.reduce((s, p) => s + p.amount, 0);
    sections.push('');
    sections.push('');
    sections.push(SECTION_DIVIDER);
    sections.push(
      `🚨 YENİ — ${batchLabel} ÇEKİP GELMEYENLER 🚨`
    );
    sections.push(`(${newBatch.length} kişi · 💰 ${formatGhostAmount(batchTotal)})`);
    sections.push('');
    for (const p of newBatch) {
      const payLabel = p.payStatus === 'paying' ? '⏳ ödeniyor' : 'ödendi';
      const repTag = p.rep ? ` @${p.rep}` : ' ⚠️ (Temsilcisiz)';
      const extra = p.extraTag ? ` · ${p.extraTag}` : '';
      const link = safeHttpUrl(p.profileUrl);
      const displayUser = link ? `${p.username} (${link})` : p.username;
      const identity = p.fullName ? `${displayUser} — ${p.fullName}` : displayUser;
      sections.push(
        `🆕 ${identity} — ${formatGhostAmount(p.amount)} ${payLabel}${extra}${repTag}`
      );
    }
    sections.push('');
    sections.push('');
    sections.push('');
    sections.push(SECTION_DIVIDER);
    sections.push('📋 TEMSİLCİYE GÖRE SIRALI LİSTE');
  } else {
    sections.push('');
    sections.push('📋 TEMSİLCİYE GÖRE SIRALI LİSTE');
  }

  for (const [rep, list] of sortedReps) {
    sections.push('');
    sections.push(SECTION_DIVIDER);
    sections.push(buildRepText(rep, list));
  }

  if (unassigned.length > 0) {
    sections.push('');
    sections.push('');
    sections.push(SECTION_DIVIDER);
    sections.push(buildRepText('', unassigned));
  }

  return sections.join('\n');
}

export function buildFullCleanReportHtml(
  players: GhostPlayer[],
  titleDate: string,
  newBatchIsoDate?: string
): string {
  const { active, newBatch, totalAmount, sortedReps, unassigned } =
    groupPlayersForReport(players);

  const parts: string[] = [
    `<p><strong>📊 ÇEKİP GELMEYENLER — ${escapeHtml(titleDate)}</strong><br>👥 Toplam: ${active.length} oyuncu · 💰 ${escapeHtml(formatGhostAmount(totalAmount))}</p>`,
  ];

  if (newBatch.length > 0) {
    const batchLabel = formatDayMonthTr(newBatchIsoDate || getDaysAgoIso(2))
      .toLocaleUpperCase('tr-TR');
    const batchTotal = newBatch.reduce((s, p) => s + p.amount, 0);
    parts.push('<p>&nbsp;</p>');
    parts.push(`<p>${SECTION_DIVIDER}</p>`);
    parts.push(
      `<p><strong>🚨 YENİ — ${escapeHtml(batchLabel)} ÇEKİP GELMEYENLER 🚨</strong><br>(${newBatch.length} kişi · 💰 ${escapeHtml(formatGhostAmount(batchTotal))})</p><ul>`
    );
    for (const p of newBatch) {
      const payLabel = p.payStatus === 'paying' ? '⏳ ödeniyor' : 'ödendi';
      const repTag = p.rep ? ` @${escapeHtml(p.rep)}` : ' ⚠️ (Temsilcisiz)';
      const extra = p.extraTag ? ` · ${escapeHtml(p.extraTag)}` : '';
      const link = safeHttpUrl(p.profileUrl);
      const userHtml = link
        ? `<a href="${escapeHtml(link)}">${escapeHtml(p.username)}</a>`
        : escapeHtml(p.username);
      const nameHtml = p.fullName ? ` — ${escapeHtml(p.fullName)}` : '';
      parts.push(
        `<li>🆕 ${userHtml}${nameHtml} — <strong>${escapeHtml(formatGhostAmount(p.amount))}</strong> ${payLabel}${extra}${repTag}</li>`
      );
    }
    parts.push('</ul>');
    parts.push('<p>&nbsp;</p>');
    parts.push('<p>&nbsp;</p>');
    parts.push(`<p>${SECTION_DIVIDER}</p>`);
    parts.push('<p><strong>📋 TEMSİLCİYE GÖRE SIRALI LİSTE</strong></p>');
  } else {
    parts.push('<p>&nbsp;</p>');
    parts.push('<p><strong>📋 TEMSİLCİYE GÖRE SIRALI LİSTE</strong></p>');
  }

  for (const [rep, list] of sortedReps) {
    parts.push('<p>&nbsp;</p>');
    parts.push(`<p>${SECTION_DIVIDER}</p>`);
    parts.push(buildRepHtml(rep, list));
  }

  if (unassigned.length > 0) {
    parts.push('<p>&nbsp;</p>');
    parts.push(`<p>${SECTION_DIVIDER}</p>`);
    parts.push(buildRepHtml('', unassigned));
  }

  return parts.join('');
}

export function buildGhostCsv(players: GhostPlayer[]): string {
  const statusMap: Record<GhostStatus, string> = {
    waiting: 'Bekliyor',
    called: 'Arandı',
    unreachable: 'Ulaşılamadı',
    returned: 'Döndü',
  };
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const header = [
    'Kullanıcı Adı',
    'Ad Soyad',
    'Profil Linki',
    'Tutar (TL)',
    'Ödeme Durumu',
    'Temsilci',
    'Takip Durumu',
    'Ek Etiket',
    'Not',
  ];
  const rows = [...players]
    .sort((a, b) => b.amount - a.amount)
    .map((p) => [
      esc(p.username),
      esc(p.fullName),
      esc(safeHttpUrl(p.profileUrl) || ''),
      String(Math.round(p.amount)),
      esc(p.payStatus === 'paying' ? 'Ödeniyor' : 'Ödendi'),
      esc(p.rep || 'Temsilcisiz'),
      esc(statusMap[p.status]),
      esc(p.extraTag || ''),
      esc(p.note || ''),
    ]);

  // UTF-8 BOM so Turkish characters open properly in Excel
  return '\uFEFF' + [header.map(esc).join(';'), ...rows.map((r) => r.join(';'))].join('\n');
}
