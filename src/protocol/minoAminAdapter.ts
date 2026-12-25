import type { InlineButton } from '../transport/BotTransport';
import {
  BOT_COMMAND_BALANCE,
  BOT_COMMAND_CANCEL_FLOW,
} from './commandBuilder';
import { parseMinoAminReply } from './responseParser';
import type { BotProtocolAdapter, ParsedBotReply } from './types';

export class MinoAminProtocolAdapter implements BotProtocolAdapter {
  buildBalanceCommand(): string {
    return BOT_COMMAND_BALANCE;
  }

  buildCancelFlowCommand(): string {
    return BOT_COMMAND_CANCEL_FLOW;
  }

  parseBotReply(
    rawText: string,
    inlineButtons?: ReadonlyArray<readonly InlineButton[]>,
  ): ParsedBotReply {
    return parseMinoAminReply(rawText, inlineButtons);
  }
}
