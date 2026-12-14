/**
 * Layer 1 Device Security:
 * Generates a persistent cryptographic UUID and stores it redundantly in BOTH
 * localStorage and IndexedDB, auto-healing whichever store gets cleared.
 */

const LOCAL_STORAGE_DEVICE_KEY = 'manassa_device_token_v1';
const IDB_NAME = 'ManassaSecurityDB';
const IDB_STORE = 'device_tokens';
const IDB_RECORD_KEY = 'primary_device_id';
const ACTIVE_SESSION_STORAGE_PREFIX = 'manassa_active_session_';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDB_TIMEOUT_MS = 2500;

let inFlightDeviceIdPromise: Promise<string> | null = null;

function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  // Cryptographically strong RFC4122 v4 fallback (works on non-HTTPS LAN dev testing too)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
      16,
      20
    )}-${hex.slice(20)}`;
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = (Math.random() * 16) | 0;
    const val = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return val.toString(16);
  });
}

function openSecurityDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }

    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('IndexedDB open timeout'));
      }
    }, IDB_TIMEOUT_MS);

    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    request.onsuccess = () => {
      window.clearTimeout(timer);
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      resolve(request.result);
    };
    request.onerror = () => {
      window.clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(request.error);
      }
    };
    request.onblocked = () => {
      window.clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(new Error('IndexedDB blocked'));
      }
    };
  });
}

async function readDeviceIdFromIndexedDb(): Promise<string | null> {
  try {
    const db = await openSecurityDb();
    return await new Promise<string | null>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            db.close();
          } catch {
            // Ignore
          }
          resolve(null);
        }
      }, IDB_TIMEOUT_MS);

      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_RECORD_KEY);
      req.onsuccess = () => {
        window.clearTimeout(timer);
        if (!settled) {
          settled = true;
          db.close();
          resolve(isValidUuid(req.result) ? req.result.trim() : null);
        }
      };
      req.onerror = () => {
        window.clearTimeout(timer);
        if (!settled) {
          settled = true;
          db.close();
          resolve(null);
        }
      };
    });
  } catch {
    return null;
  }
}

async function writeDeviceIdToIndexedDb(deviceId: string): Promise<void> {
  try {
    const db = await openSecurityDb();
    await new Promise<void>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            db.close();
          } catch {
            // Ignore
          }
          resolve();
        }
      }, IDB_TIMEOUT_MS);

      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(deviceId, IDB_RECORD_KEY);
      tx.oncomplete = () => {
        window.clearTimeout(timer);
        if (!settled) {
          settled = true;
          db.close();
          resolve();
        }
      };
      tx.onerror = () => {
        window.clearTimeout(timer);
        if (!settled) {
          settled = true;
          db.close();
          resolve();
        }
      };
    });
  } catch {
    // Gracefully degrade in private browsing modes that restrict IndexedDB
  }
}

function readDeviceIdFromLocalStorage(): string | null {
  try {
    const value = localStorage.getItem(LOCAL_STORAGE_DEVICE_KEY);
    return isValidUuid(value) ? value.trim() : null;
  } catch {
    return null;
  }
}

function writeDeviceIdToLocalStorage(deviceId: string): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_DEVICE_KEY, deviceId);
  } catch {
    // Ignore storage quota / privacy mode restrictions
  }
}

async function resolveOrHealDeviceId(): Promise<string> {
  const lsToken = readDeviceIdFromLocalStorage();
  const idbToken = await readDeviceIdFromIndexedDb();

  if (lsToken && idbToken) {
    if (lsToken !== idbToken) {
      // Heal localStorage from IndexedDB canonical token
      writeDeviceIdToLocalStorage(idbToken);
      return idbToken;
    }
    return lsToken;
  }

  if (idbToken && !lsToken) {
    // Auto-heal localStorage when wiped
    writeDeviceIdToLocalStorage(idbToken);
    return idbToken;
  }

  if (lsToken && !idbToken) {
    // Auto-heal IndexedDB when wiped
    await writeDeviceIdToIndexedDb(lsToken);
    return lsToken;
  }

  const freshToken = generateUuid();
  writeDeviceIdToLocalStorage(freshToken);
  await writeDeviceIdToIndexedDb(freshToken);
  return freshToken;
}

export async function getOrCreatePersistentDeviceId(): Promise<string> {
  if (!inFlightDeviceIdPromise) {
    inFlightDeviceIdPromise = resolveOrHealDeviceId().finally(() => {
      inFlightDeviceIdPromise = null;
    });
  }
  return inFlightDeviceIdPromise;
}

export function getReadableDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'متصفح ويب';
  const ua = navigator.userAgent;

  let browser = 'Browser';
  if (/SamsungBrowser\//i.test(ua)) browser = 'Samsung Internet';
  else if (/Edg\/|EdgA\/|EdgiOS\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\/|FxiOS\//i.test(ua)) browser = 'Firefox';
  else if (/CriOS\//i.test(ua) || (/Chrome\//i.test(ua) && !/Edg\/|OPR\//i.test(ua))) {
    browser = 'Chrome';
  } else if (/Safari\//i.test(ua) && !/Chrome\/|CriOS\//i.test(ua)) {
    browser = 'Safari';
  }

  let os = 'Device';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} - ${os}`;
}

export function storeLocalActiveSessionId(userId: string, sessionId: string): void {
  try {
    localStorage.setItem(`${ACTIVE_SESSION_STORAGE_PREFIX}${userId}`, sessionId);
  } catch {
    // Ignore storage errors
  }
}

export function getLocalActiveSessionId(userId: string): string | null {
  try {
    const val = localStorage.getItem(`${ACTIVE_SESSION_STORAGE_PREFIX}${userId}`);
    return isValidUuid(val) ? val.trim() : null;
  } catch {
    return null;
  }
}

export function clearLocalActiveSessionId(userId?: string): void {
  try {
    if (userId) {
      localStorage.removeItem(`${ACTIVE_SESSION_STORAGE_PREFIX}${userId}`);
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(ACTIVE_SESSION_STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}
