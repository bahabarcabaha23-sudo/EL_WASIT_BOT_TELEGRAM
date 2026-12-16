import { isUnresolvedOperationStatus } from './stateMachine';
import type { FinancialOperation, ServiceType } from './types';

export const DUPLICATE_WARNING_WINDOW_MS = 5 * 60 * 1000;
export const FINANCIAL_OPERATION_LOCK_NAME = 'minoamin_financial_operation_lock';

export type LockAcquireResult =
  | {
      readonly acquired: true;
      readonly release: () => Promise<void>;
    }
  | {
      readonly acquired: false;
      readonly reason: 'LOCK_HELD' | 'WEB_LOCKS_UNAVAILABLE';
      readonly messageAr: string;
    };

export interface OperationLockProvider {
  acquire(lockName?: string): Promise<LockAcquireResult>;
}

export class BrowserWebLockProvider implements OperationLockProvider {
  async acquire(lockName = FINANCIAL_OPERATION_LOCK_NAME): Promise<LockAcquireResult> {
    if (
      typeof navigator === 'undefined' ||
      !('locks' in navigator) ||
      typeof navigator.locks?.request !== 'function'
    ) {
      return {
        acquired: false,
        reason: 'WEB_LOCKS_UNAVAILABLE',
        messageAr:
          'ميزة قفل التزامن (Web Locks API) غير متوفرة في هذا المتصفح. تم منع الإرسال لحماية العملية من التكرار بين التبويبات.',
      };
    }

    return new Promise<LockAcquireResult>((resolve) => {
      let releaseFn: (() => void) | null = null;
      const holdPromise = new Promise<void>((holdResolve) => {
        releaseFn = holdResolve;
      });

      void navigator.locks
        .request(lockName, { ifAvailable: true }, async (lock) => {
          if (!lock) {
            resolve({
              acquired: false,
              reason: 'LOCK_HELD',
              messageAr:
                'توجد عملية مالية قيد التنفيذ حالياً في تبويب آخر أو نافذة أخرى. يرجى الانتظار حتى حسمها.',
            });
            return;
          }

          resolve({
            acquired: true,
            release: async () => {
              releaseFn?.();
            },
          });

          await holdPromise;
        })
        .catch(() => {
          resolve({
            acquired: false,
            reason: 'WEB_LOCKS_UNAVAILABLE',
            messageAr: 'تعذر الحصول على قفل التزامن من المتصفح. تم إيقاف الإرسال احتياطياً.',
          });
        });
    });
  }
}

export class InMemoryLockProvider implements OperationLockProvider {
  private readonly heldLocks = new Set<string>();
  private available = true;

  setAvailable(available: boolean): void {
    this.available = available;
  }

  async acquire(lockName = FINANCIAL_OPERATION_LOCK_NAME): Promise<LockAcquireResult> {
    if (!this.available) {
      return {
        acquired: false,
        reason: 'WEB_LOCKS_UNAVAILABLE',
        messageAr:
          'ميزة قفل التزامن غير متوفرة. تم منع الإرسال المالي احتياطياً.',
      };
    }

    if (this.heldLocks.has(lockName)) {
      return {
        acquired: false,
        reason: 'LOCK_HELD',
        messageAr: 'توجد عملية مالية أخرى قيد التنفيذ حالياً.',
      };
    }

    this.heldLocks.add(lockName);
    let released = false;

    return {
      acquired: true,
      release: async () => {
        if (!released) {
          released = true;
          this.heldLocks.delete(lockName);
        }
      },
    };
  }
}

export function findBlockingUnresolvedOperation(
  operations: readonly FinancialOperation[],
): FinancialOperation | null {
  for (const op of operations) {
    if (isUnresolvedOperationStatus(op.status)) {
      return op;
    }
  }
  return null;
}

export interface DuplicateCandidate {
  readonly serviceType: ServiceType;
  readonly phoneNumber?: string;
  readonly amount?: number;
  readonly offerId?: string;
}

export interface DuplicateWarning {
  readonly matchedOperation: FinancialOperation;
  readonly messageAr: string;
}

export function findRecentDuplicateWarning(
  candidate: DuplicateCandidate,
  operations: readonly FinancialOperation[],
  nowMs: number = Date.now(),
  windowMs: number = DUPLICATE_WARNING_WINDOW_MS,
): DuplicateWarning | null {
  for (const op of operations) {
    if (op.status === 'draft' || op.status === 'cancelled_before_send') {
      continue;
    }

    const referenceTime = op.sendAttemptedAt ?? op.createdAt;
    if (nowMs - referenceTime > windowMs || nowMs < referenceTime) {
      continue;
    }

    const sameService = op.serviceType === candidate.serviceType;
    const samePhone = (op.phoneNumber ?? '') === (candidate.phoneNumber ?? '');
    const sameValue =
      candidate.serviceType === 'recharge'
        ? op.amount === candidate.amount
        : op.offerId === candidate.offerId;

    if (sameService && samePhone && sameValue) {
      return {
        matchedOperation: op,
        messageAr:
          'تنبيه: تم تنفيذ أو محاولة تنفيذ عملية مطابقة (نفس الخدمة والرقم والقيمة) خلال آخر 5 دقائق. يرجى التأكد من عدم تكرار العملية.',
      };
    }
  }

  return null;
}
