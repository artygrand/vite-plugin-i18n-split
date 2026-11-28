import { useEffect, useState, useSyncExternalStore } from 'react';

type Bundle = Record<string, unknown>;

/** What `virtual:i18n-split` exports, as `import * as bundles from 'virtual:i18n-split'` gives it. */
export interface BundleSource {
    load(locale: string, name: string): Promise<Bundle | undefined>;
    peek(locale: string, name: string): Bundle | undefined;
    subscribe(listener: () => void): () => void;
    version(): number;
}

export interface BundlesState {
    /** The loaded bundles, in the order of the names; `undefined` until one arrives. */
    bundles: (Bundle | undefined)[];
    /** The last bundle (`locale/name`) that arrived after a render asked for it, to draw the text again. */
    late: string;
}

/** Makes `useBundles(locale, names)` over the virtual module. */
export function createUseBundles(source: BundleSource): (locale: string, names: (string | undefined)[]) => BundlesState {
    return function useBundles(locale, names) {
        useSyncExternalStore(source.subscribe, source.version, source.version);
        const [late, setLate] = useState('');
        const bundles = names.map((name) => (name === undefined ? undefined : source.peek(locale, name)));

        useEffect(() => {
            names.forEach((name, index) => {
                if (name !== undefined && !bundles[index]) {
                    void source.load(locale, name).then((bundle) => bundle && setLate(`${locale}/${name}`));
                }
            });
        });

        return { bundles, late };
    };
}
