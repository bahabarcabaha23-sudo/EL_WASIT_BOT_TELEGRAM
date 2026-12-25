import { CARTE_INTERNET_CATALOG } from '../protocol/types';
import { mapTelegramAuthErrorToArabic } from '../utils/authErrors';
import type {
  AuthState,
  BotDialogCandidate,
  BotIdentityConfig,
  BotMessageEvent,
  BotOutgoingMessage,
  BotSearchResult,
  BotSelectionResult,
  BotSelectionTarget,
  BotTransport,
  BotVerificationState,
  ChatHistoryMessage,
  ConnectionStatus,
  InlineButton,
  LogoutResult,
  SendMessageResult,
  TransportHealthInfo,
  UserProfile,
} from './BotTransport';

const SIM_DEFAULT_BOT_ID = 7549376493;

const SIMULATED_PEERS: ReadonlyArray<{
  readonly id: number;
  readonly displayName: string;
  readonly username: string;
  readonly isBot: boolean;
  readonly isTelegramVerified: boolean;
  readonly inDialogs: boolean;
}> = [
  {
    id: 7549376493,
    displayName: 'بوت التعبئة السريع (محاكاة)',
    username: 'MinoAmin_bot',
    isBot: true,
    isTelegramVerified: true,
    inDialogs: true,
  },
  {
    id: 8123456789,
    displayName: 'بوت فليكسي برو (محاكاة)',
    username: 'FlexyPro_bot',
    isBot: true,
    isTelegramVerified: false,
    inDialogs: true,
  },
  {
    id: 9234567890,
    displayName: 'بوت كروت الإنترنت (محاكاة)',
    username: 'NetCardsDZ_bot',
    isBot: true,
    isTelegramVerified: false,
    inDialogs: false,
  },
  {
    id: 555666777,
    displayName: 'أحمد (مستخدم شخصي)',
    username: 'ahmed_user',
    isBot: false,
    isTelegramVerified: false,
    inDialogs: true,
  },
  {
    id: 444555666,
    displayName: 'حساب غير بوت مشابه للاسم',
    username: 'fake_flexy_user',
    isBot: false,
    isTelegramVerified: false,
    inDialogs: false,
  },
];

export type FakeBotScenario =
  | 'success'
  | 'failed'
  | 'admin_review'
  | 'admin_review_success'
  | 'admin_review_refund'
  | 'duplicate_3min'
  | 'ooredoo_debt'
  | 'insufficient_balance'
  | 'operator_min_error'
  | 'unregistered_user'
  | 'unknown_reply'
  | 'delayed_reply'
  | 'disconnect_during_send'
  | 'timeout'
  | 'multi_message'
  | 'edited_message'
  | 'duplicate_update';

export interface FakeTransportOptions {
  readonly expectedBotId?: number | null;
  readonly botUsername?: string | null;
  readonly botDisplayName?: string | null;
  readonly requireBotSelection?: boolean;
  readonly initialUser?: UserProfile | null;
  readonly initialConnectionStatus?: ConnectionStatus;
  readonly defaultScenario?: FakeBotScenario;
  readonly replyDelayMs?: number;
}

interface FakeFlowContext {
  readonly rootOutgoingMessageId: number;
  readonly serviceType: 'recharge' | 'internet_card';
  readonly phone?: string;
  readonly amount?: number;
  readonly operatorLabel?: string;
  selectedCardType?: 'ADSL' | 'Fibre' | '4G';
  selectedCardAmount?: number;
}

export class FakeTransport implements BotTransport {
  readonly isSimulated = true;
  private botIdentity: BotIdentityConfig;
  private botIdentityVerified: boolean;
  private botVerificationState: BotVerificationState;
  private connectionStatus: ConnectionStatus;
  private authState: AuthState;
  private currentUser: UserProfile | null;
  private scenario: FakeBotScenario;
  private replyDelayMs: number;
  private remoteLogoutShouldFail = false;
  private requireFake2FA = false;
  private pendingPhoneNumber = '';
  private qrRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private qrFlowSeq = 0;

  private nextMessageId = 1000;
  private nextUpdateSeq = 1;
  private nextOrderId = 4100;
  private readonly messageHistory: BotMessageEvent[] = [];
  private readonly chatHistory: ChatHistoryMessage[] = [];
  private readonly flowContexts = new Map<number, FakeFlowContext>();
  private readonly pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  private readonly messageListeners = new Set<(event: BotMessageEvent) => void>();
  private readonly outgoingMessageListeners = new Set<(event: ChatHistoryMessage) => void>();
  private readonly connectionListeners = new Set<(status: ConnectionStatus) => void>();
  private readonly healthListeners = new Set<(info: TransportHealthInfo) => void>();
  private readonly authListeners = new Set<(state: AuthState) => void>();

  constructor(options: FakeTransportOptions = {}) {
    const startUnselected = Boolean(options.requireBotSelection && !options.expectedBotId);
    if (startUnselected) {
      this.botIdentity = {
        expectedBotId: null,
        botUsername: null,
        displayName: null,
      };
      this.botIdentityVerified = false;
      this.botVerificationState = 'none';
    } else {
      const id = options.expectedBotId ?? SIM_DEFAULT_BOT_ID;
      const username = options.botUsername
        ? options.botUsername.trim().replace(/^@+/, '') || null
        : 'MinoAmin_bot';
      const displayName =
        options.botDisplayName ??
        SIMULATED_PEERS.find((p) => p.id === id)?.displayName ??
        (username ? `@${username}` : `Bot ${id}`);
      this.botIdentity = {
        expectedBotId: id,
        botUsername: username,
        displayName,
      };
      this.botIdentityVerified = true;
      this.botVerificationState = 'verified';
    }
    this.currentUser =
      options.initialUser === undefined
        ? { id: 100001, displayName: 'مستخدم تجريبي', username: 'demo_user' }
        : options.initialUser;
    this.connectionStatus =
      options.initialConnectionStatus ??
      (this.currentUser && this.botIdentityVerified ? 'connected' : 'disconnected');
    this.authState = this.currentUser
      ? { kind: 'authenticated', user: this.currentUser }
      : { kind: 'awaiting_consent' };
    this.scenario = options.defaultScenario ?? 'success';
    this.replyDelayMs = options.replyDelayMs ?? 15;
  }

  getScenario(): FakeBotScenario {
    return this.scenario;
  }

  setScenario(scenario: FakeBotScenario, replyDelayMs?: number): void {
    this.scenario = scenario;
    if (replyDelayMs !== undefined) {
      this.replyDelayMs = replyDelayMs;
    }
  }

  setRequireFake2FA(required: boolean): void {
    this.requireFake2FA = required;
  }

  getRequireFake2FA(): boolean {
    return this.requireFake2FA;
  }

  setRemoteLogoutFailure(shouldFail: boolean): void {
    this.remoteLogoutShouldFail = shouldFail;
  }

  getRemoteLogoutFailure(): boolean {
    return this.remoteLogoutShouldFail;
  }

  simulateConnectionStatus(status: ConnectionStatus): void {
    this.connectionStatus = status;
    for (const listener of this.connectionListeners) {
      listener(status);
    }
    this.emitHealth();
  }

  simulateAuthState(state: AuthState): void {
    this.authState = state;
    if (state.kind === 'authenticated') {
      this.currentUser = state.user;
    } else if (state.kind === 'unauthenticated' || state.kind === 'awaiting_consent') {
      this.currentUser = null;
    }
    for (const listener of this.authListeners) {
      listener(state);
    }
  }

  simulateAuthError(rawCode: string): void {
    const mapped = mapTelegramAuthErrorToArabic(rawCode);
    this.simulateAuthState({
      kind: 'error',
      code: mapped.code,
      messageAr: mapped.messageAr,
    });
  }

  simulateQrScannedAndComplete(): void {
    this.clearQrTimer();
    this.simulateAuthState({ kind: 'qr_scanned' });
    this.schedule(() => {
      if (this.requireFake2FA) {
        this.simulateAuthState({
          kind: 'awaiting_2fa_password',
          hint: 'كلمة المرور التجريبية: أي نص',
        });
      } else {
        this.completeFakeSignIn('مستخدم محاكاة (QR)', 'qr_demo_user');
      }
    }, 350);
  }

  acceptConsent(): void {
    if (this.authState.kind === 'awaiting_consent') {
      this.simulateAuthState({ kind: 'unauthenticated' });
    }
  }

  async startQrLogin(): Promise<void> {
    this.clearQrTimer();
    const seq = ++this.qrFlowSeq;
    this.simulateAuthState({ kind: 'qr_loading' });
    await new Promise((resolve) => setTimeout(resolve, 120));
    if (seq !== this.qrFlowSeq) {
      return;
    }
    const token = Math.random().toString(36).slice(2, 14);
    const expiresAt = Date.now() + 30_000;
    this.simulateAuthState({
      kind: 'qr_ready',
      qrUrl: `tg://login?token=SIM_${token}`,
      expiresAt,
    });
    this.qrRefreshTimer = setTimeout(() => {
      if (seq === this.qrFlowSeq && this.authState.kind === 'qr_ready') {
        void this.startQrLogin();
      }
    }, 30_000);
  }

  cancelQrLogin(): void {
    this.qrFlowSeq++;
    this.clearQrTimer();
    this.simulateAuthState({ kind: 'unauthenticated' });
  }

  async sendPhoneCode(phoneNumber: string): Promise<void> {
    const clean = phoneNumber.trim();
    if (!/^\+\d{8,15}$/.test(clean)) {
      this.simulateAuthError('PHONE_NUMBER_INVALID');
      return;
    }
    this.pendingPhoneNumber = clean;
    this.simulateAuthState({ kind: 'sending_phone_code', phoneNumber: clean });
    await new Promise((resolve) => setTimeout(resolve, 150));
    this.simulateAuthState({ kind: 'awaiting_phone_code', phoneNumber: clean });
  }

  async submitPhoneCode(code: string): Promise<void> {
    const clean = code.trim();
    this.simulateAuthState({ kind: 'verifying_code' });
    await new Promise((resolve) => setTimeout(resolve, 150));

    if (clean === '00000') {
      this.simulateAuthError('PHONE_CODE_INVALID');
      return;
    }
    if (clean === '99999') {
      this.simulateAuthError('PHONE_CODE_EXPIRED');
      return;
    }
    if (!/^\d{5,6}$/.test(clean)) {
      this.simulateAuthError('PHONE_CODE_INVALID');
      return;
    }

    if (this.requireFake2FA) {
      this.simulateAuthState({
        kind: 'awaiting_2fa_password',
        hint: 'تلميح المحاكاة: أدخل أي كلمة مرور للمتابعة',
      });
      return;
    }

    this.completeFakeSignIn(
      `مستخدم (${this.pendingPhoneNumber || 'هاتف'})`,
      'phone_demo_user',
    );
  }

  async submitTwoFactorPassword(password: string): Promise<void> {
    if (password.trim().length === 0) {
      this.simulateAuthState({
        kind: 'error',
        code: 'UNKNOWN_ERROR',
        messageAr: 'يرجى إدخال كلمة مرور التحقق بخطوتين.',
      });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
    this.completeFakeSignIn('مستخدم محمي بـ 2FA', 'secured_demo_user');
  }

  resetAuthToMethodSelection(): void {
    this.clearQrTimer();
    this.simulateAuthState({ kind: 'unauthenticated' });
  }

  getConnectionStatus(): ConnectionStatus {
    return this.connectionStatus;
  }

  getHealthInfo(): TransportHealthInfo {
    const isConnected = this.connectionStatus === 'connected' && this.botIdentityVerified;
    return {
      connectionStatus: this.connectionStatus,
      updatesReadiness: isConnected ? 'active' : 'idle',
      isUpdatesActive: isConnected,
      isBotVerified: this.botIdentityVerified,
      botVerificationState: this.botVerificationState,
      lastSyncAt: Date.now(),
    };
  }

  async syncUpdates(): Promise<void> {
    this.emitHealth();
  }

  async reconnectAndSync(): Promise<boolean> {
    if (this.currentUser && this.botIdentityVerified) {
      this.simulateConnectionStatus('connected');
      return true;
    }
    return false;
  }

  getAuthState(): AuthState {
    return this.authState;
  }

  getCurrentUser(): UserProfile | null {
    return this.currentUser;
  }

  getBotIdentity(): BotIdentityConfig {
    return this.botIdentity;
  }

  async listDialogBots(): Promise<BotSearchResult> {
    if (!this.currentUser) {
      return {
        ok: false,
        bots: [],
        errorMessageAr: 'يجب تسجيل الدخول أولاً لعرض البوتات.',
      };
    }
    const bots: BotDialogCandidate[] = SIMULATED_PEERS.filter(
      (p) => p.inDialogs && p.isBot,
    ).map((p) => ({
      id: p.id,
      displayName: p.displayName,
      username: p.username,
      isBot: true,
      isTelegramVerified: p.isTelegramVerified,
      source: 'dialog',
    }));
    return { ok: true, bots };
  }

  async searchTelegramBots(query: string): Promise<BotSearchResult> {
    if (!this.currentUser) {
      return {
        ok: false,
        bots: [],
        errorMessageAr: 'يجب تسجيل الدخول أولاً قبل البحث.',
      };
    }
    const q = query.trim().replace(/^@+/, '').toLowerCase();
    if (q.length < 2) {
      return {
        ok: false,
        bots: [],
        errorMessageAr: 'أدخل حرفين على الأقل للبحث عن بوت.',
      };
    }
    const bots: BotDialogCandidate[] = SIMULATED_PEERS.filter(
      (p) =>
        p.isBot &&
        (p.username.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q)),
    ).map((p) => ({
      id: p.id,
      displayName: p.displayName,
      username: p.username,
      isBot: true,
      isTelegramVerified: p.isTelegramVerified,
      source: 'search',
    }));
    return { ok: true, bots };
  }

  async resolveBotByUsername(username: string): Promise<BotSelectionResult> {
    if (!this.currentUser) {
      return {
        ok: false,
        errorCode: 'NOT_AUTHENTICATED',
        errorMessageAr: 'يجب تسجيل الدخول أولاً.',
      };
    }
    const cleaned = username.trim().replace(/^@+/, '');
    if (!/^[a-zA-Z0-9_]{3,64}$/.test(cleaned)) {
      return {
        ok: false,
        errorCode: 'INVALID_USERNAME',
        errorMessageAr: 'اسم المستخدم غير صالح. استخدم حروفاً إنجليزية أو أرقاماً أو (_).',
      };
    }
    const found = SIMULATED_PEERS.find(
      (p) => p.username.toLowerCase() === cleaned.toLowerCase(),
    );
    if (!found) {
      return {
        ok: false,
        errorCode: 'BOT_NOT_FOUND',
        errorMessageAr: `لم يُعثر على البوت @${cleaned} في وضع المحاكاة. جرّب MinoAmin_bot أو FlexyPro_bot أو NetCardsDZ_bot.`,
      };
    }
    if (!found.isBot) {
      return {
        ok: false,
        errorCode: 'NOT_A_BOT',
        errorMessageAr: `الحساب @${found.username} ليس بوت Telegram. لا يُسمح بإرسال الأوامر إلى حساب شخصي.`,
      };
    }
    return {
      ok: true,
      bot: {
        id: found.id,
        displayName: found.displayName,
        username: found.username,
        isTelegramVerified: found.isTelegramVerified,
        source: 'manual',
        verifiedAt: Date.now(),
      },
    };
  }

  async selectBot(target: BotSelectionTarget): Promise<BotSelectionResult> {
    if (!this.currentUser) {
      return {
        ok: false,
        errorCode: 'NOT_AUTHENTICATED',
        errorMessageAr: 'يجب تسجيل الدخول أولاً قبل اختيار البوت.',
      };
    }
    const cleanedUsername = target.username?.trim().replace(/^@+/, '').toLowerCase();
    const found = SIMULATED_PEERS.find((p) => {
      if (target.id !== undefined && p.id === target.id) return true;
      if (cleanedUsername && p.username.toLowerCase() === cleanedUsername) return true;
      return false;
    });
    if (!found) {
      this.botVerificationState = 'error';
      this.emitHealth();
      return {
        ok: false,
        errorCode: 'BOT_NOT_FOUND',
        errorMessageAr: 'لم يُعثر على البوت المطلوب في دليل المحاكاة.',
      };
    }
    if (!found.isBot) {
      this.botVerificationState = 'mismatch';
      this.emitHealth();
      return {
        ok: false,
        errorCode: 'NOT_A_BOT',
        errorMessageAr: `الحساب @${found.username} ليس بوت Telegram.`,
      };
    }
    if (
      target.expectedBotId !== undefined &&
      target.expectedBotId > 0 &&
      found.id !== target.expectedBotId
    ) {
      this.botVerificationState = 'mismatch';
      this.emitHealth();
      return {
        ok: false,
        errorCode: 'BOT_IDENTITY_MISMATCH',
        errorMessageAr: `عدم تطابق المعرف الرقمي للبوت @${found.username}: المتوقع (${target.expectedBotId}) والفعلي (${found.id}).`,
        botMismatch: {
          botUsername: found.username,
          expectedBotId: target.expectedBotId,
          resolvedBotId: found.id,
          peerType: 'user',
          isBot: true,
          resolvedUsername: found.username,
        },
      };
    }

    this.flowContexts.clear();
    this.botIdentity = {
      expectedBotId: found.id,
      botUsername: found.username,
      displayName: found.displayName,
    };
    this.botIdentityVerified = true;
    this.botVerificationState = 'verified';
    this.simulateConnectionStatus('connected');

    return {
      ok: true,
      bot: {
        id: found.id,
        displayName: found.displayName,
        username: found.username,
        isTelegramVerified: found.isTelegramVerified,
        source: target.source ?? 'dialog',
        verifiedAt: Date.now(),
      },
    };
  }

  clearSelectedBot(): void {
    this.flowContexts.clear();
    this.botIdentity = {
      expectedBotId: null,
      botUsername: null,
      displayName: null,
    };
    this.botIdentityVerified = false;
    this.botVerificationState = 'none';
    this.simulateConnectionStatus('disconnected');
  }

  verifyBotIdentity(resolvedBotId: number): boolean {
    if (this.botIdentity.expectedBotId === null) return false;
    return resolvedBotId === this.botIdentity.expectedBotId;
  }

  isTrustedBotMessage(event: BotMessageEvent): boolean {
    if (this.botIdentity.expectedBotId === null || !this.botIdentityVerified) {
      return false;
    }
    return (
      event.isBotVerified &&
      event.chatId === this.botIdentity.expectedBotId &&
      event.senderId === this.botIdentity.expectedBotId
    );
  }

  async sendCommand(message: BotOutgoingMessage): Promise<SendMessageResult> {
    if (!this.botIdentityVerified || this.botIdentity.expectedBotId === null) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'BOT_NOT_SELECTED',
        errorMessageAr: 'يرجى اختيار بوت التعبئة والتحقق من هويته أولاً قبل إرسال أي أمر.',
      };
    }

    if (this.connectionStatus !== 'connected') {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'NOT_CONNECTED',
        errorMessageAr: 'الاتصال غير متاح حالياً. لا يمكن إرسال الأمر.',
      };
    }

    if (this.scenario === 'disconnect_during_send') {
      this.simulateConnectionStatus('disconnected');
      return {
        sent: false,
        uncertain: true,
        errorCode: 'NETWORK_INTERRUPTED_ON_SEND',
        errorMessageAr:
          'انقطع الاتصال أثناء محاولة الإرسال. لا يمكن الجزم بوصول الطلب إلى البوت؛ يرجى التحقق من سجل البوت.',
      };
    }

    const activeBotId = this.botIdentity.expectedBotId;
    const outgoingMessageId = this.nextMessageId++;
    const sentTimestamp = Date.now();
    const outgoingChatMsg: ChatHistoryMessage = {
      updateId: `fake-out-${outgoingMessageId}`,
      messageId: outgoingMessageId,
      chatId: activeBotId,
      senderId: this.currentUser?.id ?? 100001,
      isOutgoing: true,
      isBotVerified: true,
      text: message.text,
      replyToMessageId: message.replyToMessageId,
      timestamp: sentTimestamp,
      isEdited: false,
    };
    this.chatHistory.push(outgoingChatMsg);
    for (const listener of this.outgoingMessageListeners) {
      listener(outgoingChatMsg);
    }
    this.scheduleCommandResponse(outgoingMessageId, message.text.trim(), activeBotId);

    return {
      sent: true,
      messageId: outgoingMessageId,
      timestamp: sentTimestamp,
    };
  }

  async clickInlineButton(messageId: number, button: InlineButton): Promise<SendMessageResult> {
    if (this.connectionStatus !== 'connected') {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'NOT_CONNECTED',
        errorMessageAr: 'الاتصال غير متاح حالياً. لا يمكن تنفيذ زر البوت.',
      };
    }

    const inferredKind =
      button.kind ??
      (button.callbackData !== undefined
        ? 'callback'
        : button.url !== undefined
          ? 'url'
          : button.copyText !== undefined
            ? 'copy'
            : 'callback');

    if (inferredKind === 'reply_text') {
      return this.sendCommand({
        clientRequestId: `fake-reply-${messageId}-${Date.now()}`,
        text: button.text,
        createdAt: Date.now(),
      });
    }

    if (inferredKind === 'url') {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'URL_BUTTON_USE_LINK',
        errorMessageAr: 'هذا زر رابط خارجي؛ يرجى فتحه مباشرة عبر الرابط الآمن.',
      };
    }

    if (inferredKind === 'copy') {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'COPY_BUTTON_USE_CLIPBOARD',
        errorMessageAr: 'هذا زر نسخ نص؛ يرجى استخدام إجراء النسخ المباشر.',
      };
    }

    const flow = this.flowContexts.get(messageId);
    const rootId = flow?.rootOutgoingMessageId ?? messageId;
    const delay = Math.max(5, this.replyDelayMs);
    const btnText = button.text.trim();
    const callbackData = button.callbackData ?? '';

    if (btnText.includes('إلغاء العملية') || callbackData === 'cancel_op') {
      this.schedule(() => {
        this.injectBotMessage({
          text: 'تم إلغاء العملية.',
          replyToMessageId: messageId,
        });
      }, delay);
      return { sent: true, messageId, timestamp: Date.now() };
    }

    if (flow && (btnText === 'ADSL' || btnText === 'Fibre' || btnText === '4G')) {
      flow.selectedCardType = btnText;
      const amounts = CARTE_INTERNET_CATALOG[btnText];
      const rows: InlineButton[][] = [];
      for (let i = 0; i < amounts.length; i += 2) {
        rows.push(
          amounts.slice(i, i + 2).map((amt) => ({
            text: `${amt} دج`,
            callbackData: `card_amt:${btnText}:${amt}`,
          })),
        );
      }
      rows.push([{ text: '❌ إلغاء العملية', callbackData: 'cancel_op' }]);

      this.schedule(() => {
        const promptMsg = this.injectBotMessage({
          text: `اختر فئة بطاقة ${btnText} المطلوبة:`,
          replyToMessageId: messageId,
          inlineButtons: rows,
        });
        this.flowContexts.set(promptMsg.messageId, flow);
      }, delay);
      return { sent: true, messageId, timestamp: Date.now() };
    }

    const amountMatch = /^(\d{3,5})\s*دج$/.exec(btnText);
    if (flow && amountMatch?.[1]) {
      const amt = Number(amountMatch[1]);
      flow.selectedCardAmount = amt;
      this.schedule(() => {
        const confirmMsg = this.injectBotMessage({
          text: `تأكيد شراء بطاقة الإنترنت (${flow.selectedCardType ?? 'ADSL'}) بقيمة ${amt} دج؟`,
          replyToMessageId: messageId,
          inlineButtons: [
            [
              { text: '✅ تأكيد الطلب', callbackData: 'confirm_order' },
              { text: '❌ إلغاء العملية', callbackData: 'cancel_op' },
            ],
          ],
        });
        this.flowContexts.set(confirmMsg.messageId, flow);
      }, delay);
      return { sent: true, messageId, timestamp: Date.now() };
    }

    if (
      btnText.includes('تأكيد الطلب') ||
      btnText.includes('تأكيد التكرار') ||
      btnText.includes('تجاهل الدين') ||
      btnText.includes('تسديد الدين')
    ) {
      this.scheduleExecutionOutcome(rootId, messageId, flow);
      return { sent: true, messageId, timestamp: Date.now() };
    }

    return { sent: true, messageId, timestamp: Date.now() };
  }

  async fetchRecentBotMessages(limit = 20): Promise<readonly BotMessageEvent[]> {
    const trustedOnly = this.messageHistory.filter((event) => this.isTrustedBotMessage(event));
    return trustedOnly.slice(-limit);
  }

  async fetchChatHistory(limit = 50): Promise<readonly ChatHistoryMessage[]> {
    const trusted = this.chatHistory.filter(
      (item) =>
        item.chatId === this.botIdentity.expectedBotId &&
        (item.isOutgoing || this.isTrustedBotMessage(item)),
    );
    return trusted.slice(-limit);
  }

  subscribeMessages(listener: (event: BotMessageEvent) => void): () => void {
    this.messageListeners.add(listener);
    return () => {
      this.messageListeners.delete(listener);
    };
  }

  subscribeOutgoingMessages(listener: (event: ChatHistoryMessage) => void): () => void {
    this.outgoingMessageListeners.add(listener);
    return () => {
      this.outgoingMessageListeners.delete(listener);
    };
  }

  subscribeConnection(listener: (status: ConnectionStatus) => void): () => void {
    this.connectionListeners.add(listener);
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  subscribeHealth(listener: (info: TransportHealthInfo) => void): () => void {
    this.healthListeners.add(listener);
    return () => {
      this.healthListeners.delete(listener);
    };
  }

  subscribeAuthState(listener: (state: AuthState) => void): () => void {
    this.authListeners.add(listener);
    return () => {
      this.authListeners.delete(listener);
    };
  }

  injectBotMessage(
    partial: Omit<
      BotMessageEvent,
      'updateId' | 'messageId' | 'chatId' | 'senderId' | 'isBotVerified' | 'timestamp' | 'isEdited'
    > & {
      updateId?: string;
      messageId?: number;
      chatId?: number;
      senderId?: number;
      isBotVerified?: boolean;
      timestamp?: number;
      isEdited?: boolean;
    },
  ): BotMessageEvent {
    const activeBotId = this.botIdentity.expectedBotId ?? 0;
    const chatId = partial.chatId ?? activeBotId;
    const senderId = partial.senderId ?? activeBotId;
    const event: BotMessageEvent = {
      updateId: partial.updateId ?? `fake-upd-${this.nextUpdateSeq++}`,
      messageId: partial.messageId ?? this.nextMessageId++,
      chatId,
      senderId,
      isBotVerified:
        partial.isBotVerified ??
        (activeBotId > 0 && senderId === activeBotId && chatId === activeBotId),
      text: partial.text,
      replyToMessageId: partial.replyToMessageId,
      inlineButtons: partial.inlineButtons,
      replyKeyboard: partial.replyKeyboard,
      replyKeyboardHide: partial.replyKeyboardHide,
      replyKeyboardOneTime: partial.replyKeyboardOneTime,
      replyKeyboardPlaceholder: partial.replyKeyboardPlaceholder,
      timestamp: partial.timestamp ?? Date.now(),
      isEdited: partial.isEdited ?? false,
    };

    if (this.isTrustedBotMessage(event)) {
      const existingMsgIdx = this.messageHistory.findIndex((m) => m.messageId === event.messageId);
      if (existingMsgIdx >= 0 && event.isEdited) {
        this.messageHistory[existingMsgIdx] = event;
      } else if (existingMsgIdx < 0) {
        this.messageHistory.push(event);
      }

      const chatItem: ChatHistoryMessage = { ...event, isOutgoing: false };
      const existingChatIdx = this.chatHistory.findIndex(
        (m) => m.messageId === event.messageId && !m.isOutgoing,
      );
      if (existingChatIdx >= 0 && event.isEdited) {
        this.chatHistory[existingChatIdx] = chatItem;
      } else if (existingChatIdx < 0) {
        this.chatHistory.push(chatItem);
      }
    }

    for (const listener of this.messageListeners) {
      listener(event);
    }

    return event;
  }

  async logout(): Promise<LogoutResult> {
    this.clearTimers();
    this.clearQrTimer();
    this.flowContexts.clear();
    this.messageHistory.length = 0;
    this.chatHistory.length = 0;
    this.currentUser = null;
    this.clearSelectedBot();
    this.simulateAuthState({ kind: 'unauthenticated' });

    if (this.remoteLogoutShouldFail) {
      return {
        localCleared: true,
        remoteRevoked: false,
        requiresManualRevoke: true,
        messageAr:
          'تمت إزالة الجلسة محلياً فقط بسبب تعذر الاتصال بخوادم Telegram. لا يعني ذلك إلغاء التفويض من خوادم Telegram؛ يرجى إنهاؤها يدوياً من الإعدادات ثم الأجهزة (Active Sessions).',
      };
    }

    return {
      localCleared: true,
      remoteRevoked: true,
      requiresManualRevoke: false,
      messageAr: 'تم إلغاء التفويض من Telegram وحذف الجلسة المحلية بنجاح.',
    };
  }

  dispose(): void {
    this.clearTimers();
    this.clearQrTimer();
    this.flowContexts.clear();
    this.messageListeners.clear();
    this.outgoingMessageListeners.clear();
    this.connectionListeners.clear();
    this.healthListeners.clear();
    this.authListeners.clear();
  }

  private emitHealth(): void {
    const info = this.getHealthInfo();
    for (const listener of this.healthListeners) {
      listener(info);
    }
  }

  private completeFakeSignIn(displayName: string, username: string): void {
    const user: UserProfile = {
      id: 100001,
      displayName,
      username,
    };
    this.currentUser = user;
    this.simulateConnectionStatus(this.botIdentityVerified ? 'connected' : 'disconnected');
    this.simulateAuthState({ kind: 'authenticated', user });
  }

  private clearQrTimer(): void {
    if (this.qrRefreshTimer) {
      clearTimeout(this.qrRefreshTimer);
      this.qrRefreshTimer = null;
    }
  }

  private scheduleCommandResponse(
    outgoingMessageId: number,
    commandText: string,
    targetBotId: number,
  ): void {
    const delay = Math.max(5, this.replyDelayMs);

    if (this.scenario === 'timeout') {
      return;
    }

    if (commandText === '/start') {
      const botLabel = this.botIdentity.botUsername
        ? `@${this.botIdentity.botUsername}`
        : this.botIdentity.displayName ?? `Bot ${targetBotId}`;
      this.schedule(() => {
        this.injectBotMessage({
          chatId: targetBotId,
          senderId: targetBotId,
          text: `مرحباً بك في بوت ${botLabel} (وضع المحاكاة المحلي)! اختر الخدمة من القائمة أو أرسل الرقم والمبلغ مباشرة.`,
          replyToMessageId: outgoingMessageId,
          replyKeyboard: [
            [
              { text: '🎟️ Carte Internet', kind: 'reply_text' },
              { text: '/balance', kind: 'reply_text' },
            ],
          ],
        });
      }, delay);
      return;
    }

    if (commandText === '/balance') {
      this.schedule(() => {
        if (this.scenario === 'unregistered_user') {
          this.injectBotMessage({
            text: 'حسابك غير مسجل بعد في النظام، اختر أحد الخيارات التالية:',
            replyToMessageId: outgoingMessageId,
            inlineButtons: [[{ text: '📝 التسجيل في البرنامج', kind: 'callback', callbackData: 'register' }]],
          });
        } else {
          this.injectBotMessage({
            text: 'رصيدك الحالي: 14500 دج',
            replyToMessageId: outgoingMessageId,
          });
        }
      }, delay);
      return;
    }

    if (commandText === '/cancel_flow' || commandText === '/cancel') {
      this.schedule(() => {
        this.injectBotMessage({
          text: 'تم إلغاء العملية.',
          replyToMessageId: outgoingMessageId,
        });
      }, delay);
      return;
    }

    if (this.scenario === 'unregistered_user') {
      this.schedule(() => {
        this.injectBotMessage({
          text: 'حسابك غير مسجل بعد في النظام، اختر أحد الخيارات التالية:',
          replyToMessageId: outgoingMessageId,
          inlineButtons: [[{ text: '📝 التسجيل في البرنامج', callbackData: 'register' }]],
        });
      }, delay);
      return;
    }

    if (commandText === '🎟️ Carte Internet') {
      const flow: FakeFlowContext = {
        rootOutgoingMessageId: outgoingMessageId,
        serviceType: 'internet_card',
      };
      this.schedule(() => {
        const promptMsg = this.injectBotMessage({
          text: 'اختر نوع بطاقة الإنترنت:',
          replyToMessageId: outgoingMessageId,
          inlineButtons: [
            [
              { text: 'ADSL', callbackData: 'card_type:ADSL' },
              { text: 'Fibre', callbackData: 'card_type:Fibre' },
              { text: '4G', callbackData: 'card_type:4G' },
            ],
            [{ text: '❌ إلغاء العملية', callbackData: 'cancel_op' }],
          ],
        });
        this.flowContexts.set(promptMsg.messageId, flow);
      }, delay);
      return;
    }

    const directMatch = /^(0[567]\d{8})\s+(\d+)$/.exec(commandText);
    const phone = directMatch?.[1];
    const amount = directMatch?.[2] ? Number(directMatch[2]) : undefined;
    const operatorLabel = phone?.startsWith('05')
      ? 'Ooredoo'
      : phone?.startsWith('06')
        ? 'Mobilis'
        : 'Djezzy';

    const flow: FakeFlowContext = {
      rootOutgoingMessageId: outgoingMessageId,
      serviceType: 'recharge',
      phone,
      amount,
      operatorLabel,
    };

    if (this.scenario === 'insufficient_balance') {
      this.schedule(() => {
        this.injectBotMessage({
          text: 'رصيدك غير كافٍ لهذه القيمة',
          replyToMessageId: outgoingMessageId,
        });
      }, delay);
      return;
    }

    if (this.scenario === 'operator_min_error') {
      this.schedule(() => {
        this.injectBotMessage({
          text: `المبلغ المدخل ${amount ?? 50} أصغر من المطلوب لمشغل ${operatorLabel}!`,
          replyToMessageId: outgoingMessageId,
        });
      }, delay);
      return;
    }

    if (this.scenario === 'duplicate_3min') {
      this.schedule(() => {
        const promptMsg = this.injectBotMessage({
          text: `تم شحن هذا الرقم خلال آخر 3 دقائق! هل تريد تأكيد التكرار؟ (${phone ?? ''} - ${amount ?? ''} دج)`,
          replyToMessageId: outgoingMessageId,
          inlineButtons: [
            [
              { text: '✅ تأكيد التكرار', callbackData: 'confirm_duplicate_3min' },
              { text: '❌ إلغاء العملية', callbackData: 'cancel_op' },
            ],
          ],
        });
        this.flowContexts.set(promptMsg.messageId, flow);
      }, delay);
      return;
    }

    if (this.scenario === 'ooredoo_debt') {
      this.schedule(() => {
        const promptMsg = this.injectBotMessage({
          text: `الرقم ${phone ?? '0550123456'} يحتوي على دين Ooredoo. اختر طريقة المتابعة:`,
          replyToMessageId: outgoingMessageId,
          inlineButtons: [
            [
              { text: '1️⃣ تجاهل الدين (Non)', callbackData: 'ooredoo_debt:non' },
              { text: '2️⃣ تسديد الدين (Oui)', callbackData: 'ooredoo_debt:oui' },
            ],
            [{ text: '❌ إلغاء العملية', callbackData: 'cancel_op' }],
          ],
        });
        this.flowContexts.set(promptMsg.messageId, flow);
      }, delay);
      return;
    }

    if (this.scenario === 'unknown_reply') {
      this.schedule(() => {
        this.injectBotMessage({
          text: 'إشعار غير قياسي من البوت بدون حالة واضحة',
          replyToMessageId: outgoingMessageId,
        });
      }, delay);
      return;
    }

    // Standard simulated recharge bot behavior: Reply asking ✅ تأكيد الطلب
    this.schedule(() => {
      const confirmMsg = this.injectBotMessage({
        text: `تأكيد طلب التعبئة للرقم ${phone ?? ''} بمبلغ ${amount ?? ''} دج؟`,
        replyToMessageId: outgoingMessageId,
        inlineButtons: [
          [
            { text: '✅ تأكيد الطلب', callbackData: 'confirm_order' },
            { text: '❌ إلغاء العملية', callbackData: 'cancel_op' },
          ],
        ],
      });
      this.flowContexts.set(confirmMsg.messageId, flow);
    }, delay);
  }

  private scheduleExecutionOutcome(
    rootOutgoingMessageId: number,
    replyTargetMessageId: number,
    flow?: FakeFlowContext,
  ): void {
    const delay = Math.max(5, this.replyDelayMs);
    const orderId = this.nextOrderId++;
    const isCard = flow?.serviceType === 'internet_card';

    const buildSuccessText = (codeSuffix: string) =>
      isCard
        ? `اكتمل الأمر #${orderId} بنجاح — تم إصدار بطاقة الإنترنت (${flow?.selectedCardType ?? 'ADSL'} ${flow?.selectedCardAmount ?? 1000} دج)\nكود التفعيل: ${codeSuffix}`
        : `اكتمل الأمر #${orderId} بنجاح — ${flow?.phone ?? ''} (${flow?.amount ?? ''} دج)`;

    switch (this.scenario) {
      case 'timeout':
        return;

      case 'success':
      case 'duplicate_3min':
      case 'ooredoo_debt':
      case 'multi_message':
        this.schedule(() => {
          const waitMsg = this.injectBotMessage({
            text: `تم استلام الطلب #${orderId} وجارٍ التنفيذ...`,
            replyToMessageId: replyTargetMessageId,
          });
          this.schedule(() => {
            this.injectBotMessage({
              text: buildSuccessText('7492-1048-8821-3390'),
              replyToMessageId: waitMsg.messageId,
            });
          }, Math.max(15, delay));
        }, delay);
        return;

      case 'delayed_reply':
        this.schedule(() => {
          this.injectBotMessage({
            text: `تم استلام الطلب #${orderId} وجارٍ التنفيذ...`,
            replyToMessageId: rootOutgoingMessageId,
          });
        }, delay);
        this.schedule(() => {
          this.injectBotMessage({
            text: buildSuccessText('4410-8832-6509-1124'),
            replyToMessageId: rootOutgoingMessageId,
          });
        }, Math.max(delay * 2, 70));
        return;

      case 'failed':
        this.schedule(() => {
          const waitMsg = this.injectBotMessage({
            text: `تم استلام الطلب #${orderId} وجارٍ التنفيذ...`,
            replyToMessageId: replyTargetMessageId,
          });
          this.schedule(() => {
            this.injectBotMessage({
              text: `فشل الأمر #${orderId}`,
              replyToMessageId: waitMsg.messageId,
            });
          }, delay);
        }, delay);
        return;

      case 'insufficient_balance':
        this.schedule(() => {
          this.injectBotMessage({
            text: 'رصيدك غير كافٍ لهذه القيمة',
            replyToMessageId: replyTargetMessageId,
          });
        }, delay);
        return;

      case 'operator_min_error':
        this.schedule(() => {
          this.injectBotMessage({
            text: `المبلغ المدخل ${flow?.amount ?? 50} أصغر من المطلوب لمشغل ${flow?.operatorLabel ?? 'Mobilis'}!`,
            replyToMessageId: replyTargetMessageId,
          });
        }, delay);
        return;

      case 'admin_review':
        this.schedule(() => {
          this.injectBotMessage({
            text: `الأمر #${orderId} قيد المراجعة الإدارية`,
            replyToMessageId: replyTargetMessageId,
          });
        }, delay);
        return;

      case 'admin_review_success':
        this.schedule(() => {
          const reviewMsg = this.injectBotMessage({
            text: `الأمر #${orderId} قيد المراجعة الإدارية`,
            replyToMessageId: replyTargetMessageId,
          });
          this.schedule(() => {
            this.injectBotMessage({
              text: `تم تأكيد نجاح العملية #${orderId} بعد المراجعة`,
              replyToMessageId: reviewMsg.messageId,
            });
          }, Math.max(30, delay * 2));
        }, delay);
        return;

      case 'admin_review_refund':
        this.schedule(() => {
          const reviewMsg = this.injectBotMessage({
            text: `الأمر #${orderId} قيد المراجعة الإدارية`,
            replyToMessageId: replyTargetMessageId,
          });
          this.schedule(() => {
            this.injectBotMessage({
              text: `تم إرجاع الرصيد للأمر #${orderId} بعد المراجعة`,
              replyToMessageId: reviewMsg.messageId,
            });
          }, Math.max(30, delay * 2));
        }, delay);
        return;

      case 'unknown_reply':
        this.schedule(() => {
          this.injectBotMessage({
            text: 'رسالة غير مصنفة من الخادم أثناء المعالجة',
            replyToMessageId: replyTargetMessageId,
          });
        }, delay);
        return;

      case 'edited_message': {
        const replyMsgId = this.nextMessageId++;
        this.schedule(() => {
          this.injectBotMessage({
            messageId: replyMsgId,
            text: `تم استلام الطلب #${orderId} وجارٍ التنفيذ...`,
            replyToMessageId: replyTargetMessageId,
            isEdited: false,
          });
        }, delay);
        this.schedule(() => {
          this.injectBotMessage({
            messageId: replyMsgId,
            text: buildSuccessText('7712-9034-1288-5502'),
            replyToMessageId: replyTargetMessageId,
            isEdited: true,
          });
        }, delay + 25);
        return;
      }

      case 'duplicate_update': {
        const fixedUpdateId = `dup-upd-${rootOutgoingMessageId}`;
        const replyMsgId = this.nextMessageId++;
        const txt = buildSuccessText('5501-2290-8831-9044');
        this.schedule(() => {
          this.injectBotMessage({
            updateId: fixedUpdateId,
            messageId: replyMsgId,
            text: txt,
            replyToMessageId: replyTargetMessageId,
          });
        }, delay);
        this.schedule(() => {
          this.injectBotMessage({
            updateId: fixedUpdateId,
            messageId: replyMsgId,
            text: txt,
            replyToMessageId: replyTargetMessageId,
          });
        }, delay + 15);
        return;
      }

      case 'unregistered_user':
      case 'disconnect_during_send':
        return;
    }
  }

  private schedule(fn: () => void, ms: number): void {
    const timer = setTimeout(() => {
      this.pendingTimers.delete(timer);
      fn();
    }, ms);
    this.pendingTimers.add(timer);
  }

  private clearTimers(): void {
    for (const timer of this.pendingTimers) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
  }
}
