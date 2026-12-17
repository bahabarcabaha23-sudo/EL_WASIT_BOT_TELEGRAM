export type AppRoute =
  | 'dashboard'
  | 'recharge'
  | 'internet_cards'
  | 'bot_mirror'
  | 'history'
  | 'settings';

export interface RouteMeta {
  readonly id: AppRoute;
  readonly labelAr: string;
  readonly mobileLabelAr?: string;
}

export const APP_ROUTES: readonly RouteMeta[] = [
  { id: 'dashboard', labelAr: 'الرئيسية' },
  { id: 'recharge', labelAr: 'تعبئة الرصيد', mobileLabelAr: 'التعبئة' },
  { id: 'internet_cards', labelAr: 'البطاقات' },
  { id: 'bot_mirror', labelAr: 'محادثة البوت', mobileLabelAr: 'البوت' },
  { id: 'history', labelAr: 'السجل' },
  { id: 'settings', labelAr: 'الإعدادات' },
];
