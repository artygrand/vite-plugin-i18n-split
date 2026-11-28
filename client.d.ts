declare module 'virtual:i18n-split' {
    /** A bundle's strings, flat or nested as the dictionary is. */
    export type Bundle = Record<string, unknown>;

    /** The shell's bundle name. */
    export const SHELL: '@shell';

    /** Every locale there is a dictionary of. */
    export const locales: readonly string[];

    /**
     * The strings of the shell or a page in a locale: its chunks fetched in parallel and merged, once. `undefined`
     * for a locale or a name there is no bundle of. A chunk that failed to arrive is fetched again next time.
     */
    export function load(locale: string, name: string): Promise<Bundle | undefined>;

    /** A bundle `load` has already brought, or `undefined`. */
    export function peek(locale: string, name: string): Bundle | undefined;

    /** Calls `listener` whenever a bundle arrives; returns the unsubscribe. */
    export function subscribe(listener: () => void): () => void;

    /** A number that grows with every bundle that arrives (a `useSyncExternalStore` snapshot). */
    export function version(): number;
}
