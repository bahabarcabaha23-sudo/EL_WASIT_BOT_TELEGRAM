import type { InlineButton } from '../transport/BotTransport';
import {
  BOT_COMMAND_BALANCE,
  BOT_COMMAND_CANCEL_FLOW,
  buildBotCommandText,
} from './commandBuilder';
import { parseMinoAminReply } from './responseParser';
import type { BotProtocolAdapter, CommandBuildInput, ParsedBotReply } from './types';

export class MinoAminProtocolAdapter implements BotProtocolAdapter {
  buildCommandText(input: CommandBuildInput): string {
    return buildBotCommandText(input);
  }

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
