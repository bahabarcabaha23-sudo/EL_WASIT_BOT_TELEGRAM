import type { FinancialOperation } from '../domain/types';

export type ThemePreference = 'light' | 'dark' | 'system';

export interface AppPreferences {
  readonly theme: ThemePreference;
  readonly consentAccepted: boolean;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'system',
  consentAccepted: false,
};

export interface OperationStore {
  loadOperations(): Promise<readonly FinancialOperation[]>;
  saveOperation(operation: FinancialOperation): Promise<void>;
  clearOperations(): Promise<void>;
  loadPreferences(): Promise<AppPreferences>;
  savePreferences(preferences: AppPreferences): Promise<void>;
  clearAll(): Promise<void>;
}

const DB_NAME = 'minoamin_web_local_state';
const DB_VERSION = 1;
const OPERATIONS_STORE = 'operations';
const PREFERENCES_STORE = 'preferences';
const PREFERENCES_KEY = 'user_preferences';

export class InMemoryOperationStore implements OperationStore {
  private readonly operations = new Map<string, FinancialOperation>();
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

  async loadPreferences(): Promise<AppPreferences> {
    return this.preferences;
  }

  async savePreferences(preferences: AppPreferences): Promise<void> {
    this.preferences = preferences;
  }

  async clearAll(): Promise<void> {
    this.operations.clear();
    this.preferences = DEFAULT_PREFERENCES;
  }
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
    await this.savePreferences(DEFAULT_PREFERENCES);
  }
}
