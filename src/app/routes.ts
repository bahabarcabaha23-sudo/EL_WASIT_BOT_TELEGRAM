export type AppRoute = 'dashboard' | 'bot_selection' | 'bot_mirror' | 'settings';

export interface RouteMeta {
  readonly id: AppRoute;
  readonly labelAr: string;
  readonly mobileLabelAr?: string;
}

export const APP_ROUTES: readonly RouteMeta[] = [
  { id: 'dashboard', labelAr: 'الرئيسية' },
  { id: 'bot_selection', labelAr: 'اختيار البوت', mobileLabelAr: 'البوتات' },
  { id: 'bot_mirror', labelAr: 'محادثة البوت', mobileLabelAr: 'المحادثة' },
  { id: 'settings', labelAr: 'الإعدادات' },
];
