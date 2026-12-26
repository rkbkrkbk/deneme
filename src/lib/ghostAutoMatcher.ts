import {
  buildRepHtml,
  buildRepText,
  foldAscii,
  formatDayMonthTr,
  formatGhostAmount,
  getDaysAgoIso,
  GhostPlayer,
  safeHttpUrl,
} from './ghostParser';
import { formatIsoToTrDate, GwParsedFile, GwTransaction } from './gwAnalyzer';

export type GhostAutoStatus = 'returned' | 'still_ghost' | 'deposit_only' | 'not_found';

export interface GhostTxSnapshot {
  amount: number;
  dateTimeLabel: string;
  dateIso: string;
  timestamp: number;
}

export interface GhostAutoMatch {
  player: GhostPlayer;
  status: GhostAutoStatus;
  autoRemove: boolean;
  matchedBy: 'login' | 'email' | null;
  matchedLoginName: string | null;
  withdrawCount: number;
  depositCount: number;
  lastWithdraw: GhostTxSnapshot | null;
  latestDeposit: GhostTxSnapshot | null;
  depositsAfterWdCount: number;
  depositsAfterWdTotal: number;
  firstDepositAfterWd: GhostTxSnapshot | null;
  latestDepositAfterWd: GhostTxSnapshot | null;
  daysSinceLastWithdraw: number | null;
  explanation: string;
}

export interface GhostAutoMatchSummary {
  dateRangeStartLabel: string;
  dateRangeEndLabel: string;
  dateRangeEndIso: string;
  spanDays: number;
  totalDepositRows: number;
  totalWithdrawRows: number;
  fixedHour24Count: number;
  totalChecked: number;
  returnedCount: number;
  returnedAmount: number;
  stillGhostCount: number;
  stillGhostAmount: number;
  staleGhostCount: number;
  depositOnlyCount: number;
  notFoundCount: number;
}

export interface GhostAutoMatchResult {
  summary: GhostAutoMatchSummary;
  matches: GhostAutoMatch[];
}

function normalizeLookup(raw: string): string {
  return foldAscii(raw.trim().replace(/\s+/g, ' '));
}

function toSnapshot(tx: GwTransaction): GhostTxSnapshot {
  return {
    amount: tx.amount,
    dateTimeLabel: tx.dateTimeLabel,
    dateIso: tx.dateIso,
    timestamp: tx.timestamp,
  };
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  return Math.max(
    0,
    Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000)
  );
}

/**
 * Matches an existing Çekip Gelmeyenler list against uploaded Deposit & Withdraw Excel/CSV files.
 * Any player with a Deposit strictly after their latest Withdraw is flagged as returned (auto-removed).
 */
export function matchGhostsWithTransactions(
  existingPlayers: GhostPlayer[],
  parsedFiles: GwParsedFile[]
): GhostAutoMatchResult {
  // Merge and deduplicate transactions by type + ID
  const seen = new Set<string>();
  const allTx: GwTransaction[] = [];
  let fixedHour24Count = 0;
  let totalDepositRows = 0;
  let totalWithdrawRows = 0;

  for (const file of parsedFiles) {
    fixedHour24Count += file.meta.fixedHour24Count;
    for (const tx of file.transactions) {
      const key = `${tx.type}:${tx.id}`;
      if (tx.id && !tx.id.startsWith('row-')) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      allTx.push(tx);
      if (tx.type === 'Deposit') totalDepositRows++;
      else totalWithdrawRows++;
    }
  }

  allTx.sort((a, b) => {
    if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
    const idA = Number(a.id);
    const idB = Number(b.id);
    if (Number.isFinite(idA) && Number.isFinite(idB) && idA !== idB) return idA - idB;
    return a.id.localeCompare(b.id);
  });

  const minIso = allTx.length > 0 ? allTx.reduce((m, t) => (t.dateIso < m ? t.dateIso : m), allTx[0].dateIso) : '';
  const maxIso = allTx.length > 0 ? allTx.reduce((m, t) => (t.dateIso > m ? t.dateIso : m), allTx[0].dateIso) : '';
  const spanDays = minIso && maxIso ? diffDaysIso(minIso, maxIso) + 1 : 0;

  // Build dual lookup indices: normalized loginName & normalized email
  const byLogin = new Map<string, GwTransaction[]>();
  const byEmail = new Map<string, GwTransaction[]>();

  for (const tx of allTx) {
    const loginKey = normalizeLookup(tx.loginName);
    if (loginKey) {
      const arr = byLogin.get(loginKey);
      if (arr) arr.push(tx);
      else byLogin.set(loginKey, [tx]);
    }
    const emailKey = tx.email.trim().toLowerCase();
    if (emailKey) {
      const arr = byEmail.get(emailKey);
      if (arr) arr.push(tx);
      else byEmail.set(emailKey, [tx]);
    }
  }

  const matches: GhostAutoMatch[] = [];
  let returnedCount = 0;
  let returnedAmount = 0;
  let stillGhostCount = 0;
  let stillGhostAmount = 0;
  let staleGhostCount = 0;
  let depositOnlyCount = 0;
  let notFoundCount = 0;

  for (const player of existingPlayers) {
    const loginLookup = normalizeLookup(player.username);
    const emailLookup = player.username.trim().toLowerCase();

    let matchedTx: GwTransaction[] | undefined;
    let matchedBy: 'login' | 'email' | null = null;

    if (loginLookup && byLogin.has(loginLookup)) {
      matchedTx = byLogin.get(loginLookup);
      matchedBy = 'login';
    } else if (emailLookup && byEmail.has(emailLookup)) {
      matchedTx = byEmail.get(emailLookup);
      matchedBy = 'email';
    } else if (loginLookup && byEmail.has(loginLookup)) {
      matchedTx = byEmail.get(loginLookup);
      matchedBy = 'email';
    }

    if (!matchedTx || matchedTx.length === 0) {
      notFoundCount++;
      matches.push({
        player,
        status: 'not_found',
        autoRemove: false,
        matchedBy: null,
        matchedLoginName: null,
        withdrawCount: 0,
        depositCount: 0,
        lastWithdraw: null,
        latestDeposit: null,
        depositsAfterWdCount: 0,
        depositsAfterWdTotal: 0,
        firstDepositAfterWd: null,
        latestDepositAfterWd: null,
        daysSinceLastWithdraw: null,
        explanation: 'Yüklenen dosyalarda bu kullanıcıya ait işlem bulunamadı.',
      });
      continue;
    }

    // Deduplicate matched transactions (in case both login and email pointed to same user)
    const uniqueTx = matchedTx;
    const deposits = uniqueTx.filter((t) => t.type === 'Deposit');
    const withdraws = uniqueTx.filter((t) => t.type === 'Withdraw');
    const lastWithdrawTx = withdraws.length > 0 ? withdraws[withdraws.length - 1] : null;
    const latestDepositTx = deposits.length > 0 ? deposits[deposits.length - 1] : null;
    const matchedLoginName = uniqueTx[uniqueTx.length - 1].loginName;

    if (!lastWithdrawTx) {
      depositOnlyCount++;
      matches.push({
        player,
        status: 'deposit_only',
        autoRemove: false,
        matchedBy,
        matchedLoginName,
        withdrawCount: 0,
        depositCount: deposits.length,
        lastWithdraw: null,
        latestDeposit: latestDepositTx ? toSnapshot(latestDepositTx) : null,
        depositsAfterWdCount: 0,
        depositsAfterWdTotal: 0,
        firstDepositAfterWd: null,
        latestDepositAfterWd: null,
        daysSinceLastWithdraw: null,
        explanation: latestDepositTx
          ? `Dosyada çekimi yok ama ${latestDepositTx.dateTimeLabel} tarihinde ${formatGhostAmount(latestDepositTx.amount)} yatırım yapmış. Çekimi eski tarihli olabilir, kontrol edin.`
          : 'Dosyada çekim kaydı bulunamadı.',
      });
      continue;
    }

    // Find all deposits strictly after the latest withdrawal
    const afterWd = deposits.filter((d) => d.timestamp > lastWithdrawTx.timestamp);

    if (afterWd.length > 0) {
      const totalAfter = afterWd.reduce((sum, d) => sum + d.amount, 0);
      const firstAfter = afterWd[0];
      const latestAfter = afterWd[afterWd.length - 1];
      returnedCount++;
      returnedAmount += player.amount;

      const mismatchNote =
        player.amount > 0 && Math.abs(lastWithdrawTx.amount - player.amount) / Math.max(player.amount, 1) > 0.1
          ? ` (Listede ${formatGhostAmount(player.amount)}, son çekim ${formatGhostAmount(lastWithdrawTx.amount)})`
          : '';

      const dateInfo =
        afterWd.length === 1
          ? `Yatırım tarihi: ${firstAfter.dateTimeLabel} (${formatGhostAmount(firstAfter.amount)}).`
          : `İlk yatırım: ${firstAfter.dateTimeLabel} · Son yatırım: ${latestAfter.dateTimeLabel} (${afterWd.length} kez, toplam ${formatGhostAmount(totalAfter)}).`;

      matches.push({
        player,
        status: 'returned',
        autoRemove: true,
        matchedBy,
        matchedLoginName,
        withdrawCount: withdraws.length,
        depositCount: deposits.length,
        lastWithdraw: toSnapshot(lastWithdrawTx),
        latestDeposit: latestDepositTx ? toSnapshot(latestDepositTx) : null,
        depositsAfterWdCount: afterWd.length,
        depositsAfterWdTotal: totalAfter,
        firstDepositAfterWd: toSnapshot(firstAfter),
        latestDepositAfterWd: toSnapshot(latestAfter),
        daysSinceLastWithdraw: maxIso ? diffDaysIso(lastWithdrawTx.dateIso, maxIso) : null,
        explanation: `${dateInfo} Son çekim: ${lastWithdrawTx.dateTimeLabel}. Listeden kaldırıldı.${mismatchNote}`,
      });
    } else {
      stillGhostCount++;
      stillGhostAmount += player.amount;
      const daysSince = maxIso ? diffDaysIso(lastWithdrawTx.dateIso, maxIso) : 0;
      if (daysSince >= 30) staleGhostCount++;
      const mismatchNote =
        player.amount > 0 && Math.abs(lastWithdrawTx.amount - player.amount) / Math.max(player.amount, 1) > 0.1
          ? ` (Listede ${formatGhostAmount(player.amount)}, son çekim ${formatGhostAmount(lastWithdrawTx.amount)})`
          : '';

      matches.push({
        player,
        status: 'still_ghost',
        autoRemove: false,
        matchedBy,
        matchedLoginName,
        withdrawCount: withdraws.length,
        depositCount: deposits.length,
        lastWithdraw: toSnapshot(lastWithdrawTx),
        latestDeposit: latestDepositTx ? toSnapshot(latestDepositTx) : null,
        depositsAfterWdCount: 0,
        depositsAfterWdTotal: 0,
        firstDepositAfterWd: null,
        latestDepositAfterWd: null,
        daysSinceLastWithdraw: daysSince,
        explanation: `Son çekimi ${lastWithdrawTx.dateTimeLabel} (${formatGhostAmount(lastWithdrawTx.amount)}), sonrasında yatırım yok (${daysSince === 0 ? 'son gün' : `${daysSince} gündür`}). Listede kalıyor.${mismatchNote}`,
      });
    }
  }

  return {
    summary: {
      dateRangeStartLabel: minIso ? formatIsoToTrDate(minIso) : '-',
      dateRangeEndLabel: maxIso ? formatIsoToTrDate(maxIso) : '-',
      dateRangeEndIso: maxIso,
      spanDays,
      totalDepositRows,
      totalWithdrawRows,
      fixedHour24Count,
      totalChecked: existingPlayers.length,
      returnedCount,
      returnedAmount,
      stillGhostCount,
      stillGhostAmount,
      staleGhostCount,
      depositOnlyCount,
      notFoundCount,
    },
    matches,
  };
}

const SECTION_DIVIDER = '━━━━━━━━━━━━━━━━━━━━';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatFirmPlayerText(p: GhostPlayer): string {
  const link = safeHttpUrl(p.profileUrl);
  const userPart = link ? `${p.username} (${link})` : p.username;
  const namePart = p.fullName ? ` - ${p.fullName}` : '';
  const payLabel = p.payStatus === 'paying' ? 'ödeniyor' : 'ödendi';
  const repPart = p.rep ? ` @${p.rep}` : '';
  const extraPart = p.extraTag ? ` — ${p.extraTag}` : '';
  return `${userPart}${namePart} - ${formatGhostAmount(p.amount)} ${payLabel}${repPart}${extraPart}`;
}

function formatFirmPlayerHtml(p: GhostPlayer): string {
  const link = safeHttpUrl(p.profileUrl);
  const userHtml = link
    ? `<a href="${escapeHtml(link)}">${escapeHtml(p.username)}</a>`
    : escapeHtml(p.username);
  const nameHtml = p.fullName ? ` - ${escapeHtml(p.fullName)}` : '';
  const payLabel = p.payStatus === 'paying' ? 'ödeniyor' : 'ödendi';
  const repHtml = p.rep ? ` @${escapeHtml(p.rep)}` : '';
  const extraHtml = p.extraTag ? ` — ${escapeHtml(p.extraTag)}` : '';
  return `${userHtml}${nameHtml} - ${escapeHtml(formatGhostAmount(p.amount))} ${payLabel}${repHtml}${extraHtml}`;
}

/**
 * Sorts kept existing players by latest withdrawal date DESC (newest at top, oldest at bottom).
 * Players without a withdrawal timestamp in the uploaded files stay at the bottom in their original list order.
 */
export function sortKeptByWithdrawDateDesc(keptMatches: GhostAutoMatch[]): GhostPlayer[] {
  return keptMatches
    .map((m, idx) => ({
      player: { ...m.player, status: 'waiting' as const, isNewBatch: false },
      ts: m.lastWithdraw?.timestamp ?? null,
      idx,
    }))
    .sort((a, b) => {
      if (a.ts !== null && b.ts !== null && a.ts !== b.ts) {
        return b.ts - a.ts; // newest first
      }
      if (a.ts !== null && b.ts === null) return -1;
      if (a.ts === null && b.ts !== null) return 1;
      return a.idx - b.idx; // keep original relative order
    })
    .map((item) => item.player);
}

function groupByRepForReport(players: GhostPlayer[]) {
  const repMap = new Map<string, { display: string; list: GhostPlayer[] }>();
  const unassigned: GhostPlayer[] = [];

  for (const p of players) {
    const cleanRep = p.rep.trim();
    if (!cleanRep) {
      unassigned.push(p);
      continue;
    }
    const key = foldAscii(cleanRep);
    const entry = repMap.get(key);
    if (entry) {
      entry.list.push(p);
    } else {
      repMap.set(key, { display: cleanRep, list: [p] });
    }
  }

  // Keep chronological order (newest -> oldest) inside every representative group
  const sortedReps = Array.from(repMap.values())
    .map((entry): [string, GhostPlayer[]] => [entry.display, entry.list])
    .sort((a, b) => a[0].localeCompare(b[0], 'tr-TR'));

  return { sortedReps, sortedUnassigned: unassigned };
}

/**
 * Builds the full firm-style Slack plain text report:
 * 1) Optional new batch (top) + alert line
 * 2) All existing kept players sorted by withdrawal date (newest top -> oldest bottom) + alert line
 * 3) Alphabetically grouped representative list
 */
export function buildCompanySlackReport(
  keptMatches: GhostAutoMatch[],
  newBatchPlayers: GhostPlayer[],
  titleDate: string,
  newBatchIsoDate?: string
): string {
  const sortedExisting = sortKeptByWithdrawDateDesc(keptMatches);
  const allActive = [...newBatchPlayers, ...sortedExisting];
  const totalAmount = allActive.reduce((s, p) => s + p.amount, 0);
  const batchLabel = formatDayMonthTr(newBatchIsoDate || getDaysAgoIso(2)).toLocaleUpperCase('tr-TR');

  const lines: string[] = [
    `📊 ÇEKİP GELMEYENLER — ${titleDate}`,
    `👥 Toplam: ${allActive.length} oyuncu · 💰 ${formatGhostAmount(totalAmount)}`,
    '',
  ];

  if (newBatchPlayers.length > 0) {
    for (const p of newBatchPlayers) {
      lines.push(formatFirmPlayerText(p));
    }
    lines.push('');
    lines.push(
      `🚨 ${batchLabel} ÇEKİPTE GELMEYENLER YUKARIDA BELİRTİLMİŞTİR. İLETİŞİME GEÇEREK YATIRIM ALMAYA ÇALIŞALIM. 🚨`
    );
    lines.push('');
  }

  for (const p of sortedExisting) {
    lines.push(formatFirmPlayerText(p));
  }
  lines.push('');
  lines.push('🚨 HALİ HAZIRDA ÇEKİP GELMEYENLER YUKARIDA BELİRTİLMİŞTİR. 🚨');

  const { sortedReps, sortedUnassigned } = groupByRepForReport(allActive);
  lines.push('');
  lines.push('');
  lines.push('');
  lines.push(SECTION_DIVIDER);
  lines.push('📋 TEMSİLCİYE GÖRE SIRALI LİSTE');

  for (const [rep, list] of sortedReps) {
    lines.push('');
    lines.push(SECTION_DIVIDER);
    lines.push(buildRepText(rep, list));
  }

  if (sortedUnassigned.length > 0) {
    lines.push('');
    lines.push('');
    lines.push(SECTION_DIVIDER);
    lines.push(buildRepText('', sortedUnassigned));
  }

  return lines.join('\n');
}

/**
 * Rich HTML version of buildCompanySlackReport preserving clickable links when pasted into Slack.
 */
export function buildCompanySlackReportHtml(
  keptMatches: GhostAutoMatch[],
  newBatchPlayers: GhostPlayer[],
  titleDate: string,
  newBatchIsoDate?: string
): string {
  const sortedExisting = sortKeptByWithdrawDateDesc(keptMatches);
  const allActive = [...newBatchPlayers, ...sortedExisting];
  const totalAmount = allActive.reduce((s, p) => s + p.amount, 0);
  const batchLabel = formatDayMonthTr(newBatchIsoDate || getDaysAgoIso(2)).toLocaleUpperCase('tr-TR');

  const parts: string[] = [
    `<p><strong>📊 ÇEKİP GELMEYENLER — ${escapeHtml(titleDate)}</strong><br>👥 Toplam: ${allActive.length} oyuncu · 💰 ${escapeHtml(formatGhostAmount(totalAmount))}</p>`,
    '<p>&nbsp;</p>',
  ];

  if (newBatchPlayers.length > 0) {
    parts.push(`<p>${newBatchPlayers.map(formatFirmPlayerHtml).join('<br>')}</p>`);
    parts.push(
      `<p>&nbsp;</p><p><strong>🚨 ${escapeHtml(batchLabel)} ÇEKİPTE GELMEYENLER YUKARIDA BELİRTİLMİŞTİR. İLETİŞİME GEÇEREK YATIRIM ALMAYA ÇALIŞALIM. 🚨</strong></p><p>&nbsp;</p>`
    );
  }

  if (sortedExisting.length > 0) {
    parts.push(`<p>${sortedExisting.map(formatFirmPlayerHtml).join('<br>')}</p>`);
  }
  parts.push(
    '<p>&nbsp;</p><p><strong>🚨 HALİ HAZIRDA ÇEKİP GELMEYENLER YUKARIDA BELİRTİLMİŞTİR. 🚨</strong></p>'
  );

  const { sortedReps, sortedUnassigned } = groupByRepForReport(allActive);
  parts.push('<p>&nbsp;</p><p>&nbsp;</p>');
  parts.push(`<p>${SECTION_DIVIDER}</p>`);
  parts.push('<p><strong>📋 TEMSİLCİYE GÖRE SIRALI LİSTE</strong></p>');

  for (const [rep, list] of sortedReps) {
    parts.push('<p>&nbsp;</p>');
    parts.push(`<p>${SECTION_DIVIDER}</p>`);
    parts.push(buildRepHtml(rep, list));
  }

  if (sortedUnassigned.length > 0) {
    parts.push('<p>&nbsp;</p>');
    parts.push(`<p>${SECTION_DIVIDER}</p>`);
    parts.push(buildRepHtml('', sortedUnassigned));
  }

  return parts.join('');
}
