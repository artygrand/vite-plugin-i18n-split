import { locales } from 'virtual:i18n-split';

const t = (key: string) => key;

export const menu = (text: string) => `${t('menu')} ${text} ${locales.length}`;
