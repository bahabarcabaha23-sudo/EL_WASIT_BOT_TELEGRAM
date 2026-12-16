import type { BotInteractivePrompt, InternetCardType, OperatorId } from '../domain/types';
import type { InlineButton } from '../transport/BotTransport';

export type BotCommandKind =
  | 'recharge_direct'
  | 'internet_card_menu'
  | 'balance_inquiry'
  | 'cancel_flow';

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

export const FLEXY_QUICK_AMOUNTS = [100, 200, 500, 1000, 2000] as const;

export const INTERNET_CARD_TYPES: readonly InternetCardType[] = ['ADSL', 'Fibre', '4G'] as const;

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
  readonly extractedOfferCode?: string;
  readonly extractedBalance?: number;
  readonly sensitiveCardCode?: string;
  readonly inlinePromptKind?: BotInteractivePrompt['kind'];
  readonly availableButtons?: readonly InlineButton[];
  readonly rawText: string;
}

export interface CommandBuildInput {
  readonly serviceType: 'recharge' | 'internet_card';
  readonly operator: OperatorId;
  readonly phoneNumber?: string;
  readonly amount?: number;
  readonly cardType?: InternetCardType;
  readonly offerId?: string;
}

export interface BotProtocolAdapter {
  buildCommandText(input: CommandBuildInput): string;
  buildBalanceCommand(): string;
  buildCancelFlowCommand(): string;
  parseBotReply(
    rawText: string,
    inlineButtons?: ReadonlyArray<readonly InlineButton[]>,
  ): ParsedBotReply;
}
