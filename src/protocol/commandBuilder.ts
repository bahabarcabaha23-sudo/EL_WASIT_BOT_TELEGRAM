import type { InlineButton } from '../transport/BotTransport';
import {
  CARTE_INTERNET_CATALOG,
  type CommandBuildInput,
} from './types';

export const BOT_COMMAND_BALANCE = '/balance';
export const BOT_COMMAND_CANCEL_FLOW = '/cancel_flow';
export const BOT_BUTTON_CARTE_INTERNET = '🎟️ Carte Internet';
export const BOT_BUTTON_CONFIRM_ORDER = '✅ تأكيد الطلب';
export const BOT_BUTTON_CANCEL_OPERATION = '❌ إلغاء العملية';

export function buildBotCommandText(input: CommandBuildInput): string {
  if (input.serviceType === 'recharge') {
    const phone = (input.phoneNumber ?? '').trim();
    const amount = input.amount;
    if (!/^0[567]\d{8}$/.test(phone)) {
      throw new Error('Cannot build direct Flexy command: invalid phone number');
    }
    if (amount === undefined || !Number.isInteger(amount) || amount <= 0) {
      throw new Error('Cannot build direct Flexy command: invalid integer amount');
    }
    return `${phone} ${amount}`;
  }

  if (!input.cardType || !(input.cardType in CARTE_INTERNET_CATALOG)) {
    throw new Error('Cannot build Carte Internet command: missing or unsupported cardType');
  }
  const allowedAmounts = CARTE_INTERNET_CATALOG[input.cardType];
  if (input.amount === undefined || !allowedAmounts.includes(input.amount)) {
    throw new Error(
      `Cannot build Carte Internet command: amount ${input.amount} is not in documented catalog for ${input.cardType}`,
    );
  }

  // Carte Internet uses the inline-button menu triggered by '🎟️ Carte Internet'
  return BOT_BUTTON_CARTE_INTERNET;
}

export function flattenInlineButtons(
  rows?: ReadonlyArray<readonly InlineButton[]>,
): readonly InlineButton[] {
  if (!rows || rows.length === 0) return [];
  const flat: InlineButton[] = [];
  for (const row of rows) {
    for (const btn of row) {
      flat.push(btn);
    }
  }
  return flat;
}

export function findMatchingInlineButton(
  buttons: readonly InlineButton[],
  matcher: (text: string) => boolean,
): InlineButton | undefined {
  return buttons.find((btn) => matcher(btn.text.trim()));
}

export function findConfirmOrderButton(
  buttons: readonly InlineButton[],
): InlineButton | undefined {
  return findMatchingInlineButton(
    buttons,
    (text) => text === BOT_BUTTON_CONFIRM_ORDER || text.includes('تأكيد الطلب'),
  );
}

export function findCardTypeButton(
  buttons: readonly InlineButton[],
  cardType: string,
): InlineButton | undefined {
  const normalizedTarget = cardType.trim().toLowerCase();
  return findMatchingInlineButton(buttons, (text) => {
    const normalized = text.toLowerCase();
    return normalized === normalizedTarget || normalized.includes(normalizedTarget);
  });
}

export function findCardAmountButton(
  buttons: readonly InlineButton[],
  amount: number,
): InlineButton | undefined {
  const regex = new RegExp(`(^|\\D)${amount}(\\D|$)`);
  return findMatchingInlineButton(buttons, (text) => regex.test(text));
}
