export type AppRoute =
  | 'dashboard'
  | 'recharge'
  | 'internet_cards'
  | 'history'
  | 'settings';

export interface RouteMeta {
  readonly id: AppRoute;
  readonly labelAr: string;
}

export const APP_ROUTES: readonly RouteMeta[] = [
  { id: 'dashboard', labelAr: 'الرئيسية' },
  { id: 'recharge', labelAr: 'تعبئة الرصيد' },
  { id: 'internet_cards', labelAr: 'البطاقات' },
  { id: 'history', labelAr: 'السجل' },
  { id: 'settings', labelAr: 'الإعدادات' },
];
