import { ReportSettings } from '../types';

export const DEFAULT_TEMPLATE_ORDER: string[] = [
  'BankTürk',
  'Safepay',
  'Pluspay',
  'Neopays',
  'Mpay',
  'Luckpay',
  'Havalepay',
  'Hayali',
];

export const DEFAULT_SETTINGS: ReportSettings = {
  brandName: 'BetKazan',
  rounding: 'round',
  sortMode: 'amount',
  includeDirect: true,
  mapDirectDepositToBankTurk: true,
  directDepositTarget: 'BankTürk',
  directWithdrawLabel: 'BankTürk',
  hayaliName: 'Hayali',
  hideZeroEntries: true,
  hayaliEntries: [],
  adjustments: [],
  deductions: [],
  templateOrder: DEFAULT_TEMPLATE_ORDER,
  ignoredPatterns: [
    { id: 'ign-deposit-other', keyword: 'Deposit Other', enabled: true },
    { id: 'ign-withdraw-other', keyword: 'Withdraw Other', enabled: true },
  ],
  rules: [
    { id: 'rule-manuel-bank', keyword: 'Manuel Bank Transfer', targetName: 'BankTürk', enabled: true, matchType: 'contains' },
    { id: 'rule-bankturk', keyword: 'Banktürk', targetName: 'BankTürk', enabled: true, matchType: 'contains' },
    { id: 'rule-safepay', keyword: 'Safepay', targetName: 'Safepay', enabled: true, matchType: 'contains' },
    { id: 'rule-pluspay', keyword: 'Pluspay', targetName: 'Pluspay', enabled: true, matchType: 'contains' },
    { id: 'rule-neopays', keyword: 'Neopays', targetName: 'Neopays', enabled: true, matchType: 'contains' },
    { id: 'rule-mpay', keyword: 'Mpay', targetName: 'Mpay', enabled: true, matchType: 'contains' },
    { id: 'rule-luckpay', keyword: 'Luckpay', targetName: 'Luckpay', enabled: true, matchType: 'contains' },
    { id: 'rule-luckypay', keyword: 'Luckypay', targetName: 'Luckpay', enabled: true, matchType: 'contains' },
    { id: 'rule-havalepay', keyword: 'Havalepay', targetName: 'Havalepay', enabled: true, matchType: 'contains' },
  ],
};

export const STORAGE_KEYS = {
  SETTINGS: 'finansrapor_settings_v5',
  HISTORY: 'finansrapor_history_v1',
};

export const SAMPLE_FILES = [
  {
    id: 'finance2',
    label: 'finance2.csv',
    path: './assets/aistudio/finance__2__d677cb08.csv',
  },
  {
    id: 'finance14',
    label: 'finance-14.12.csv',
    path: './assets/aistudio/finance_275d4868.csv',
  },
  {
    id: 'finance1',
    label: 'finance1.csv',
    path: './assets/aistudio/finance__1__3f4bbd52.csv',
  },
] as const;

export const SAMPLE_CSV_PATH = SAMPLE_FILES[0].path;
export const SAMPLE_CSV_NAME = SAMPLE_FILES[0].label;

export const SAMPLE_WHATSAPP_LOG = `BK - Kaankazak23  - kadir kaan kazak 1500TL hayali direct wd
BK - onasasansor@hotmail.com - Adnan Yıldız -  49820  TL hayali direct wd- dep ile yapıldı
BK -- hayco10 Hayri Yılmaz  -- 1500 TL HAVALEPAY MANUEL GECİLDİ`;
