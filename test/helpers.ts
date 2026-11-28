import { join } from 'node:path';
import type { I18nSplitOptions } from '../src/index.js';

export const basic = join(import.meta.dirname, 'fixtures/basic');
export const nested = join(import.meta.dirname, 'fixtures/nested');

/** Aliases of the basic fixture: `@` and one that isn't `@/`. */
export const basicAlias = (root = basic) => ({ '@': join(root, 'src'), '~ui': join(root, 'src/ui') });

export const basicOptions = (overrides: Partial<I18nSplitOptions> = {}): I18nSplitOptions => ({
    dictionaries: 'locales',
    shell: 'src/main.ts',
    pages: ['src/pages/**/*.tsx', '!**/components/**', '!**/*.test.tsx'],
    shellExtras: 'menu.php',
    exclude: 'src/generated/**',
    ...overrides,
});
