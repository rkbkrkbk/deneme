import { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';

const ATTEMPTS_STORAGE_KEY = 'risk_araclari_lock_attempts_v1';
const SESSION_UNLOCK_KEY = 'risk_araclari_unlocked_v1';
const MAX_FREE_ATTEMPTS = 5;

interface StoredLock {
  salt: string;
  hash: string;
  iterations: number;
}

// Yalnızca tuzlanmış PBKDF2-SHA256 özeti saklanır; düz şifre kodda bulunmaz.
const CONFIGURED_LOCK: StoredLock = {
  salt: 'pOAqsL9e1+qsKOO3+0sqQQ==',
  hash: 'Kg8Wc59MU4V6Sc9vwJoskkUESjZp4NMnt9bpAZ50JGM=',
  iterations: 120_000,
};

interface AttemptState {
  count: number;
  lockedUntil: number;
  lockLevel: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function deriveHash(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBuffer = salt.buffer.slice(
    salt.byteOffset,
    salt.byteOffset + salt.byteLength
  ) as ArrayBuffer;
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToBase64(new Uint8Array(bits));
}

async function verifyPassword(password: string): Promise<boolean> {
  const salt = base64ToBytes(CONFIGURED_LOCK.salt);
  const candidate = await deriveHash(
    password,
    salt,
    CONFIGURED_LOCK.iterations
  );
  return constantTimeEqual(candidate, CONFIGURED_LOCK.hash);
}

export function isSessionUnlocked(): boolean {
  try {
    return sessionStorage.getItem(SESSION_UNLOCK_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearSessionUnlock(): void {
  try {
    sessionStorage.removeItem(SESSION_UNLOCK_KEY);
  } catch {
    // Ignore storage errors
  }
}

function loadAttempts(): AttemptState {
  try {
    const raw = localStorage.getItem(ATTEMPTS_STORAGE_KEY);
    if (!raw) return { count: 0, lockedUntil: 0, lockLevel: 0 };
    const parsed = JSON.parse(raw) as Partial<AttemptState>;
    return {
      count: typeof parsed.count === 'number' ? parsed.count : 0,
      lockedUntil:
        typeof parsed.lockedUntil === 'number' ? parsed.lockedUntil : 0,
      lockLevel: typeof parsed.lockLevel === 'number' ? parsed.lockLevel : 0,
    };
  } catch {
    return { count: 0, lockedUntil: 0, lockLevel: 0 };
  }
}

function saveAttempts(state: AttemptState): void {
  try {
    localStorage.setItem(ATTEMPTS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

interface LockScreenProps {
  onUnlock: () => void;
}

export function LockScreen({ onUnlock }: LockScreenProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [attempts, setAttempts] = useState<AttemptState>(() => loadAttempts());
  const [now, setNow] = useState(() => Date.now());

  const remainingLockSeconds = Math.max(
    0,
    Math.ceil((attempts.lockedUntil - now) / 1000)
  );
  const isLockedOut = remainingLockSeconds > 0;

  useEffect(() => {
    if (!isLockedOut) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [isLockedOut]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedOut || !password) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const ok = await verifyPassword(password);
      if (ok) {
        sessionStorage.setItem(SESSION_UNLOCK_KEY, '1');
        const reset: AttemptState = { count: 0, lockedUntil: 0, lockLevel: 0 };
        saveAttempts(reset);
        setAttempts(reset);
        setPassword('');
        onUnlock();
        return;
      }

      const nextCount = attempts.count + 1;
      if (nextCount >= MAX_FREE_ATTEMPTS) {
        const nextLevel = Math.min(4, attempts.lockLevel + 1);
        const penaltySeconds = 30 * Math.pow(2, nextLevel - 1);
        const nextState: AttemptState = {
          count: 0,
          lockedUntil: Date.now() + penaltySeconds * 1000,
          lockLevel: nextLevel,
        };
        saveAttempts(nextState);
        setAttempts(nextState);
        setNow(Date.now());
        setError(`Çok fazla hatalı deneme. ${penaltySeconds} saniye bekle.`);
      } else {
        const nextState: AttemptState = { ...attempts, count: nextCount };
        saveAttempts(nextState);
        setAttempts(nextState);
        setError(
          `Şifre hatalı. Kalan deneme: ${MAX_FREE_ATTEMPTS - nextCount}`
        );
      }
      setPassword('');
    } catch {
      setError('Doğrulama sırasında bir hata oluştu.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#151521] text-[#e8eaf0] flex items-center justify-center p-5">
      <div className="w-full max-w-[400px] bg-[#1e1e2d] border border-[#2b2b40] rounded-2xl p-7 shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 rounded-xl bg-[#3699ff]/15 text-[#3699ff] inline-flex items-center justify-center mb-3">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-semibold text-white tracking-tight">
            Risk Araçları
          </h1>
          <p className="text-xs text-[#8e90a6] mt-1.5 leading-relaxed">
            Devam etmek için ortak giriş şifresini yaz.
          </p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label
              htmlFor="lock-password"
              className="block text-xs font-semibold text-[#b5b5c3] mb-1.5"
            >
              Şifre
            </label>
            <div className="relative">
              <input
                id="lock-password"
                type={showPassword ? 'text' : 'password'}
                autoFocus
                autoComplete="current-password"
                value={password}
                disabled={isLockedOut || isSubmitting}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Giriş şifresini yaz"
                className="w-full h-11 pl-3.5 pr-11 text-sm bg-[#151521] border border-[#2b2b40] rounded-lg text-white placeholder:text-[#565674] focus:border-[#3699ff] focus:outline-none disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md inline-flex items-center justify-center text-[#8e90a6] hover:text-white transition-colors"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="px-3.5 py-2.5 rounded-lg bg-[#e03e52]/12 border border-[#e03e52]/30 text-xs font-medium text-[#ff8795]"
            >
              {error}
            </p>
          )}

          {isLockedOut && !error && (
            <p
              role="alert"
              className="px-3.5 py-2.5 rounded-lg bg-[#c97600]/15 border border-[#c97600]/35 text-xs font-medium text-[#ffc56b] tabular-nums"
            >
              Geçici kilit aktif. {remainingLockSeconds} saniye sonra tekrar dene.
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting || isLockedOut || !password}
            className="w-full h-11 rounded-lg bg-[#3699ff] hover:bg-[#1f85f0] text-white text-sm font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {isSubmitting
              ? 'Kontrol ediliyor...'
              : isLockedOut
                ? `Bekle (${remainingLockSeconds}s)`
                : 'Giriş Yap'}
          </button>
        </form>

        <p className="mt-5 pt-4 border-t border-[#2b2b40] text-[11px] text-[#6c7293] text-center leading-relaxed">
          Şifre kodda düz metin olarak yer almaz; yalnızca tuzlanmış özeti (PBKDF2-SHA256) tutulur. Sekme kapanınca tekrar sorulur.
        </p>
      </div>
    </div>
  );
}
