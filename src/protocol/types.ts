import type { InternetCardType } from '../domain/types';
import type { InlineButton } from '../transport/BotTransport';

export type ParsedReplyOutcome =
  | 'success'
  | 'failed'
  | 'uncertain_admin_review'
  | 'pending'
  | 'prompt_confirm_order'
  | 'prompt_duplicate_3min'
  | 'prompt_ooredoo_debt'
  | 'prompt_card_type'
  | 'prompt_card_amount'
  | 'unregistered'
  | 'pending_registration'
  | 'balance_info'
  | 'unknown';

export const CARTE_INTERNET_CATALOG: Readonly<Record<InternetCardType, readonly number[]>> = {
  ADSL: [500, 1000, 2000, 3000],
  Fibre: [500, 1000, 2000, 3000],
  '4G': [500, 1000, 1200, 1500, 2500, 3500, 6500],
};

export interface ParsedBotReply {
  readonly outcome: ParsedReplyOutcome;
  readonly summaryAr: string;
  readonly botOrderId?: number;
  readonly extractedPhone?: string;
  readonly extractedAmount?: number;
  readonly extractedCardType?: InternetCardType;
  readonly extractedBalance?: number;
  readonly sensitiveCardCode?: string;
  readonly availableButtons?: readonly InlineButton[];
  readonly rawText: string;
}

export interface BotProtocolAdapter {
  buildBalanceCommand(): string;
  buildCancelFlowCommand(): string;
  parseBotReply(
    rawText: string,
    inlineButtons?: ReadonlyArray<readonly InlineButton[]>,
  ): ParsedBotReply;
}
