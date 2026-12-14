import { loadClient } from 'loader';
import { load, SHELL } from 'virtual:i18n-split';
import { format } from './format';
import { menu } from './menu';

void load('en', SHELL).then(() => menu(format('start')));
void import('./pages/home');
void loadClient();
