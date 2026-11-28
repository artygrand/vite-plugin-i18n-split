type Bundle = Record<string, unknown>;

/** The part of an i18next instance `addBundles` uses. */
export interface I18nextLike {
    language: string;
    options: { defaultNS?: string | readonly string[] | false };
    addResourceBundle(
        lng: string,
        ns: string,
        resources: Bundle,
        deep?: boolean,
        overwrite?: boolean,
        options?: { silent?: boolean; skipCopy?: boolean },
    ): unknown;
}

// the bundles each instance has, so a render that brings nothing new changes nothing
const added = new WeakMap<object, WeakSet<object>>();

const nested = (bundle: Bundle) =>
    Object.values(bundle).some((value) => value !== null && typeof value === 'object' && !Array.isArray(value));

/**
 * Adds loaded bundles to an instance's language and default namespace, each once, and lays `overlay` (wording
 * of its own, say a tenant's terms) over them again whenever one is new. Cheap to call on every render.
 */
export function addBundles(instance: I18nextLike, bundles: (Bundle | undefined)[], overlay?: Bundle): void {
    const has = added.get(instance) ?? new WeakSet<object>();
    const fresh = bundles.filter((bundle): bundle is Bundle => bundle !== undefined && !has.has(bundle));

    added.set(instance, has);

    if (fresh.length === 0) {
        return;
    }

    fresh.forEach((bundle) => has.add(bundle));
    const { defaultNS } = instance.options;
    const ns = (Array.isArray(defaultNS) ? defaultNS[0] : defaultNS) || 'translation';

    for (const bundle of overlay ? [...fresh, overlay] : fresh) {
        // bundles are shared by every instance (and every request on a server): i18next may keep a flat one as
        // it is, but would merge into a nested one's objects, so those are copied
        instance.addResourceBundle(instance.language, ns, bundle, true, true, {
            silent: true,
            skipCopy: !nested(bundle),
        });
    }
}

/**
 * An i18next `missingKeyHandler` (with `saveMissing: true`, in dev) that reports a key no loaded bundle has: the
 * page's code doesn't write it out, so the build couldn't trace it. A call with its own default value is no miss.
 */
export function missingKeyLogger(
    log: (message: string) => void = console.error,
): (lngs: readonly string[], ns: string, key: string, fallback: string, update: boolean, options?: object) => void {
    return (_lngs, _ns, key, _fallback, _update, options) => {
        if ((options as { defaultValue?: unknown } | undefined)?.defaultValue === undefined) {
            log(
                `[i18n-split] No string "${key}" on this page: write the key out in the page's code, or send its text from the server.`,
            );
        }
    };
}
