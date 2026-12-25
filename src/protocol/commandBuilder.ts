import type { InlineButton } from '../transport/BotTransport';

export const BOT_COMMAND_BALANCE = '/balance';
export const BOT_COMMAND_CANCEL_FLOW = '/cancel_flow';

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
