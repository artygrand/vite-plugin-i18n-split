import { createInstance } from 'i18next';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { addBundles, missingKeyLogger } from '../src/i18next.js';
import { createUseBundles, type BundleSource } from '../src/react.js';

const instance = (options = {}) => {
    const i18n = createInstance();

    void i18n.init({ lng: 'en', resources: { en: { translation: {} } }, initAsync: false, ...options });

    return i18n;
};

describe('addBundles', () => {
    it('adds each bundle once and lays the overlay over the new ones', () => {
        const i18n = instance();
        const add = vi.spyOn(i18n, 'addResourceBundle');
        const shell = { save: 'Save' };
        const page = { title: 'Orders' };

        addBundles(i18n, [shell, page, undefined], { title: 'Shipments' });
        addBundles(i18n, [shell, page], { title: 'Shipments' });

        expect(add).toHaveBeenCalledTimes(3);
        expect(i18n.t('save')).toBe('Save');
        expect(i18n.t('title')).toBe('Shipments');
    });

    it('never changes a nested bundle, which other instances share', () => {
        const shared = { common: { save: 'Save' } };

        addBundles(instance(), [shared, { common: { cancel: 'Cancel' } }]);

        expect(shared).toEqual({ common: { save: 'Save' } });
    });
});

describe('missingKeyLogger', () => {
    it('reports a key no bundle has, unless the call gives its own text', () => {
        const log = vi.fn();
        const i18n = instance({ saveMissing: true, missingKeyHandler: missingKeyLogger(log) });

        i18n.t('nope');
        i18n.t('fine', { defaultValue: 'Fine' });

        expect(log).toHaveBeenCalledOnce();
        expect(log.mock.calls[0][0]).toContain('"nope"');
    });
});

describe('useBundles', () => {
    it('renders with the bundles already loaded, on a server too', () => {
        const source: BundleSource = {
            load: vi.fn(async () => undefined),
            peek: (locale, name) => (locale === 'en' && name === 'home' ? { title: 'Home' } : undefined),
            subscribe: () => () => {},
            version: () => 0,
        };
        const useBundles = createUseBundles(source);
        const Page = () => {
            const { bundles, late } = useBundles('en', ['home', 'users', undefined]);

            return createElement('p', null, `${String(bundles[0]?.title)} ${String(bundles[1])} ${late || '-'}`);
        };

        expect(renderToString(createElement(Page))).toBe('<p>Home undefined -</p>');
    });
});
