import { load, SHELL } from 'virtual:i18n-split';
import { layout } from './layout';

const t = (key: string) => key;

export const title = t('app_title');

// used, so an app build keeps the bundles' chunks
void load(document.documentElement.lang, SHELL).then(layout);
