import type { BotChatMessage, FinancialOperation } from '../domain/types';

export type ThemePreference = 'light' | 'dark' | 'system';

export interface TelegramAccountProfile {
  readonly id: string;
  readonly label: string;
  readonly storageDbName: string;
  readonly telegramUserId?: number;
  readonly displayName?: string;
  readonly username?: string;
  readonly apiId?: number;
  readonly apiHash?: string;
  readonly botUsername?: string;
  readonly expectedBotId?: number;
  readonly createdAt: number;
  readonly lastUsedAt: number;
}

export interface AppPreferences {
  readonly theme: ThemePreference;
  readonly consentAccepted: boolean;
  readonly trustedBotId?: number;
  readonly accounts?: readonly TelegramAccountProfile[];
  readonly activeAccountId?: string;
  readonly defaultApiId?: number;
  readonly defaultApiHash?: string;
  readonly defaultBotUsername?: string;
  readonly defaultExpectedBotId?: number;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'system',
  consentAccepted: false,
};

export interface OperationStore {
  loadOperations(): Promise<readonly FinancialOperation[]>;
  saveOperation(operation: FinancialOperation): Promise<void>;
  clearOperations(): Promise<void>;
  loadChatMessages?(accountId?: string): Promise<readonly BotChatMessage[]>;
  saveChatMessage?(accountId: string, message: BotChatMessage): Promise<void>;
  clearChatMessages?(accountId?: string): Promise<void>;
  loadPreferences(): Promise<AppPreferences>;
  savePreferences(preferences: AppPreferences): Promise<void>;
  clearAll(): Promise<void>;
}

const DB_NAME = 'minoamin_web_local_state';
const DB_VERSION = 2;
const OPERATIONS_STORE = 'operations';
const PREFERENCES_STORE = 'preferences';
const CHAT_MESSAGES_STORE = 'chat_messages';
const PREFERENCES_KEY = 'user_preferences';

interface StoredChatMessageRecord {
  readonly storageKey: string;
  readonly accountId: string;
  readonly message: BotChatMessage;
}

function makeChatStorageKey(accountId: string, messageKey: string): string {
  return `${accountId}::${messageKey}`;
}

export class InMemoryOperationStore implements OperationStore {
  private readonly operations = new Map<string, FinancialOperation>();
  private readonly chatMessages = new Map<string, StoredChatMessageRecord>();
  private preferences: AppPreferences = DEFAULT_PREFERENCES;

  async loadOperations(): Promise<readonly FinancialOperation[]> {
    return Array.from(this.operations.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  async saveOperation(operation: FinancialOperation): Promise<void> {
    this.operations.set(operation.id, operation);
  }

  async clearOperations(): Promise<void> {
    this.operations.clear();
  }

  async loadChatMessages(accountId = 'default'): Promise<readonly BotChatMessage[]> {
    const items: BotChatMessage[] = [];
    for (const rec of this.chatMessages.values()) {
      if (rec.accountId === accountId) {
        items.push(rec.message);
      }
    }
    return items.sort(compareChatMessages);
  }

  async saveChatMessage(accountId: string, message: BotChatMessage): Promise<void> {
    const storageKey = makeChatStorageKey(accountId, message.key);
    this.chatMessages.set(storageKey, { storageKey, accountId, message });
  }

  async clearChatMessages(accountId?: string): Promise<void> {
    if (!accountId) {
      this.chatMessages.clear();
      return;
    }
    for (const [k, rec] of this.chatMessages.entries()) {
      if (rec.accountId === accountId) {
        this.chatMessages.delete(k);
      }
    }
  }

  async loadPreferences(): Promise<AppPreferences> {
    return this.preferences;
  }

  async savePreferences(preferences: AppPreferences): Promise<void> {
    this.preferences = preferences;
  }

  async clearAll(): Promise<void> {
    this.operations.clear();
    this.chatMessages.clear();
    this.preferences = DEFAULT_PREFERENCES;
  }
}

export function compareChatMessages(a: BotChatMessage, b: BotChatMessage): number {
  if (a.messageId !== undefined && b.messageId !== undefined && a.messageId !== b.messageId) {
    return a.messageId - b.messageId;
  }
  if (a.timestamp !== b.timestamp) {
    return a.timestamp - b.timestamp;
  }
  return a.key.localeCompare(b.key);
}

export class IndexedDbOperationStore implements OperationStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private openDatabase(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }

    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB is unavailable in this environment'));
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(OPERATIONS_STORE)) {
          db.createObjectStore(OPERATIONS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(PREFERENCES_STORE)) {
          db.createObjectStore(PREFERENCES_STORE);
        }
        if (!db.objectStoreNames.contains(CHAT_MESSAGES_STORE)) {
          const chatStore = db.createObjectStore(CHAT_MESSAGES_STORE, { keyPath: 'storageKey' });
          chatStore.createIndex('accountId', 'accountId', { unique: false });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        this.dbPromise = null;
        reject(request.error ?? new Error('Failed to open IndexedDB'));
      };
      request.onblocked = () => {
        this.dbPromise = null;
        reject(new Error('IndexedDB open blocked by another tab'));
      };
    });

    return this.dbPromise;
  }

  async loadOperations(): Promise<readonly FinancialOperation[]> {
    const db = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(OPERATIONS_STORE, 'readonly');
      const store = tx.objectStore(OPERATIONS_STORE);
      const request = store.getAll();
      request.onsuccess = () => {
        const rows = (request.result as FinancialOperation[]) ?? [];
        resolve(rows.sort((a, b) => b.createdAt - a.createdAt));
      };
      request.onerror = () => reject(request.error ?? new Error('Failed to read operations'));
    });
  }

  async saveOperation(operation: FinancialOperation): Promise<void> {
    const db = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(OPERATIONS_STORE, 'readwrite');
      tx.objectStore(OPERATIONS_STORE).put(operation);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save operation'));
    });
  }

  async clearOperations(): Promise<void> {
    const db = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(OPERATIONS_STORE, 'readwrite');
      tx.objectStore(OPERATIONS_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear operations'));
    });
  }

  async loadChatMessages(accountId = 'default'): Promise<readonly BotChatMessage[]> {
    const db = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CHAT_MESSAGES_STORE, 'readonly');
      const store = tx.objectStore(CHAT_MESSAGES_STORE);
      const index = store.index('accountId');
      const request = index.getAll(accountId);
      request.onsuccess = () => {
        const rows = ((request.result as StoredChatMessageRecord[]) ?? []).map((r) => r.message);
        resolve(rows.sort(compareChatMessages));
      };
      request.onerror = () => reject(request.error ?? new Error('Failed to read chat messages'));
    });
  }

  async saveChatMessage(accountId: string, message: BotChatMessage): Promise<void> {
    const db = await this.openDatabase();
    const record: StoredChatMessageRecord = {
      storageKey: makeChatStorageKey(accountId, message.key),
      accountId,
      message,
    };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CHAT_MESSAGES_STORE, 'readwrite');
      tx.objectStore(CHAT_MESSAGES_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save chat message'));
    });
  }

  async clearChatMessages(accountId?: string): Promise<void> {
    const db = await this.openDatabase();
    if (!accountId) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(CHAT_MESSAGES_STORE, 'readwrite');
        tx.objectStore(CHAT_MESSAGES_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to clear chat messages'));
      });
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(CHAT_MESSAGES_STORE, 'readwrite');
      const store = tx.objectStore(CHAT_MESSAGES_STORE);
      const index = store.index('accountId');
      const req = index.getAllKeys(accountId);
      req.onsuccess = () => {
        const keys = (req.result as IDBValidKey[]) ?? [];
        for (const key of keys) {
          store.delete(key);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear account chat messages'));
    });
  }

  async loadPreferences(): Promise<AppPreferences> {
    const db = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PREFERENCES_STORE, 'readonly');
      const request = tx.objectStore(PREFERENCES_STORE).get(PREFERENCES_KEY);
      request.onsuccess = () => {
        resolve((request.result as AppPreferences | undefined) ?? DEFAULT_PREFERENCES);
      };
      request.onerror = () => reject(request.error ?? new Error('Failed to read preferences'));
    });
  }

  async savePreferences(preferences: AppPreferences): Promise<void> {
    const db = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PREFERENCES_STORE, 'readwrite');
      tx.objectStore(PREFERENCES_STORE).put(preferences, PREFERENCES_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save preferences'));
    });
  }

  async clearAll(): Promise<void> {
    await this.clearOperations();
    await this.clearChatMessages();
    await this.savePreferences(DEFAULT_PREFERENCES);
  }
}
