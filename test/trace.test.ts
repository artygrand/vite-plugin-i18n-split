import { describe, expect, it } from 'vitest';
import { traceKeys } from '../src/testing.js';
import { basic, basicAlias, basicOptions, nested } from './helpers.js';

const traceBasic = (overrides = {}) => traceKeys({ ...basicOptions(overrides), root: basic, alias: basicAlias() });

describe('tracing', () => {
    it('finds the pages by their glob, leaving out what the negated patterns name', async () => {
        const { pages } = await traceBasic();

        expect(Object.keys(pages)).toEqual(['home', 'users/create', 'users/index']);
    });

    it('collects literals and the keys a template starts', async () => {
        const { pages } = await traceBasic({ strategy: 'isolated' });

        expect(pages.home).toEqual(
            expect.arrayContaining(['home_title', 'status_draft', 'status_sent', 'orders', 'greeting_hello']),
        );
        // built outside t(), counted by a start ending in a separator
        expect(pages.home).toEqual(expect.arrayContaining(['role_admin', 'role_user']));
        expect(pages.home).not.toContain('never_used');
    });

    it('counts keys of any format, a literal after an apostrophe too', async () => {
        const { pages } = await traceBasic();

        expect(pages.home).toEqual(expect.arrayContaining(['home.subtitle', 'saveButton']));
        expect(pages['users/create']).toContain('auth:signIn');
    });

    it('follows aliases, relative paths and index files, and skips excluded files', async () => {
        const { shell, pages } = await traceBasic();

        expect(shell).toContain('badge_new'); // ~ui/badge
        expect(pages.home).toContain('greeting_hello'); // @/components/greeting
        expect(pages['users/create']).toEqual(expect.arrayContaining(['table_empty', 'table_loading'])); // @/shared
        expect(pages['users/index']).toEqual(expect.arrayContaining(['table_empty', 'row_only'])); // relative
        expect(pages.home).not.toContain('users_title'); // src/generated is excluded
    });

    it("puts the extra files' keys in the shell", async () => {
        const { shell } = await traceBasic();

        expect(shell).toEqual([
            'app_title',
            'badge_new',
            'menu_home',
            'menu_settings',
            'settings_group_billing',
            'settings_group_general',
        ]);
    });

    it('reports a t() template with nothing fixed before its first variable', async () => {
        const { untraceable } = await traceBasic({ pages: 'src/bad/*.ts' });

        expect(untraceable).toEqual(['src/bad/dynamic.ts:4']);
    });

    it('brings a plural in every form its locale has', async () => {
        const traced = await traceBasic();

        expect(
            Object.keys(traced.bundle('ru', 'home')!)
                .filter((key) => key.startsWith('orders'))
                .sort(),
        ).toEqual(['orders_few', 'orders_many', 'orders_one', 'orders_other']);
        expect(Object.keys(traced.bundle('ja', 'home')!).filter((key) => key.startsWith('orders'))).toEqual([
            'orders_other',
        ]);
        expect(traced.bundle('fr', 'home')).toBeUndefined();
        expect(traced.bundle('en', 'nope')).toBeUndefined();
    });

    it('traces a nested dictionary by its flattened keys and keeps its shape', async () => {
        const traced = await traceKeys({
            root: nested,
            dictionaries: 'locales/*.json',
            shell: 'src/app.ts',
            pages: 'src/pages/*.ts',
        });

        expect(traced.shell).toEqual(['common.save']);
        expect(traced.pages.home).toEqual(['common.cancel', 'common.save', 'home.items', 'home.title']);
        expect(traced.bundle('ru', 'home')).toEqual({
            common: { cancel: 'Отмена' },
            home: {
                title: 'Главная',
                items_one: '{{count}} предмет',
                items_few: '{{count}} предмета',
                items_many: '{{count}} предметов',
                items_other: '{{count}} предмета',
            },
        });
    });
});

describe('strategies', () => {
    it('isolated: each page holds every key it uses, the shell’s too', async () => {
        const { plan } = await traceBasic({ strategy: 'isolated' });

        expect(Object.keys(plan.chunks)).toEqual(['@shell', 'home', 'users/create', 'users/index']);
        expect(plan.chunks.home).toContain('menu_home');
        expect(plan.bundles['users/index']).toEqual(['users/index']);
    });

    it('shared: keys of the same pages form a chunk, and the shell’s are never repeated', async () => {
        const traced = await traceBasic({ strategy: 'shared', minSharedBytes: 0 });
        const { plan } = traced;

        expect(plan.chunks['@shared/0']).toEqual(['table_empty', 'table_loading']);
        expect(plan.chunks['users/index']).toEqual(['row_only', 'users_title']);
        expect(plan.chunks['users/create']).toEqual(['auth:signIn', 'users_create']);
        expect(plan.chunks.home).not.toContain('menu_home');
        expect(plan.bundles['users/index']).toEqual(['users/index', '@shared/0']);
        expect(traced.bundle('en', 'users/index')).toEqual({
            row_only: 'Only in a row',
            users_title: 'People',
            table_empty: 'Nothing here yet',
            table_loading: 'Loading the rows of this table',
        });
    });

    it('shared: a group smaller than the threshold is repeated in each page instead', async () => {
        const { plan } = await traceBasic({ strategy: 'shared', minSharedBytes: 10_000 });

        expect(Object.keys(plan.chunks)).toEqual(['@shell', 'home', 'users/create', 'users/index']);
        expect(plan.chunks['users/create']).toEqual(['auth:signIn', 'table_empty', 'table_loading', 'users_create']);
    });
});
