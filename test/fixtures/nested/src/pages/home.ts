declare const t: (key: string, options?: object) => string;
declare const action: 'save' | 'cancel';

export const title = [t('home.title'), t('home.items', { count: 2 }), t(`common.${action}`)];
