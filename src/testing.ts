import type { I18nSplitOptions } from './options.js';
import {
    aliasResolver,
    chunkStrings,
    context,
    merge,
    pageFiles,
    plan,
    trace,
    type Bundle,
    type Plan,
    type Trace,
} from './trace.js';

export type { Bundle, Plan, Trace } from './trace.js';

export interface TraceKeysOptions extends I18nSplitOptions {
    /** The app's root; default the working directory. */
    root?: string;
    /** The app's import aliases in Vite's format (`{ '@': '/abs/src' }`); relative imports need none. */
    alias?: Record<string, string> | { find: string | RegExp; replacement: string }[];
}

export interface TracedKeys extends Trace {
    plan: Plan;
    locales: string[];
    /** Each page's file (absolute) by page name. */
    pageFiles: Record<string, string>;
    /**
     * What `load(locale, name)` returns: the bundle's chunks merged, or `undefined` for a name that is none. It is
     * the same object on every call, so leave it unchanged.
     */
    bundle(locale: string, name: string): Bundle | undefined;
}

/** Traces the keys as the plugin does, without Vite, so an app's tests can check what each page gets. */
export async function traceKeys(options: TraceKeysOptions): Promise<TracedKeys> {
    const root = options.root ?? process.cwd();
    const ctx = context(options, root);
    const traced = await trace(ctx, aliasResolver(root, options.alias));
    const planned = plan(ctx, traced);
    // a test asks for the shell's bundle beside every page: merging its chunks each time was most of its run
    const merged = new Map<string, Bundle>();

    return {
        ...traced,
        plan: planned,
        locales: Object.keys(ctx.locales),
        pageFiles: pageFiles(ctx),
        bundle: (locale, name) => {
            if (!(locale in ctx.locales) || !Object.hasOwn(planned.bundles, name)) {
                return undefined;
            }

            const key = `${locale}\0${name}`;
            let bundle = merged.get(key);

            if (bundle === undefined) {
                bundle = planned.bundles[name].reduce<Bundle>(
                    (all, chunk) => merge(all, chunkStrings(ctx, planned.chunks[chunk], locale)),
                    {},
                );
                merged.set(key, bundle);
            }

            return bundle;
        },
    };
}
