export interface I18nSplitOptions {
    /**
     * The dictionaries: a directory of `{locale}.json` files, or a glob of them. Flat or nested; a nested one is
     * traced by its flattened keys (joined with `separator`) and its bundles keep its shape.
     */
    dictionaries: string;
    /** The locale whose keys are the known keys. Default `'en'`. */
    sourceLocale?: string;
    /** The entry or entries of what every page is drawn inside (the shell): its imports are followed. */
    shell: string | string[];
    /** Globs of the page files; one bundle each. A pattern starting with `!` leaves files out. */
    pages: string | string[];
    /**
     * A page's bundle name from its file (relative to the root, with `/`). Default: the path relative to the
     * static start of the glob that matched it, without the extension (`src/pages/users/index.tsx` with
     * `src/pages/**\/*.tsx` is `users/index`).
     */
    pageName?: (file: string) => string;
    /**
     * Globs of other text files (a PHP menu, a config) whose string literals that are keys belong to the shell.
     * Their imports are not followed.
     */
    shellExtras?: string | string[];
    /** Globs of files never read, even when imported (generated code that holds no interface text). */
    exclude?: string | string[];
    /** Joins the keys of a nested dictionary. Default `'.'`. */
    separator?: string;
    /** The plural suffixes a key may have; a key is used by its base and brings every form. Default i18next's. */
    pluralSuffixes?: string[];
    /** What a `t()` template with nothing fixed before its first `${}` does. Default `'error'` (fails a build). */
    untraceable?: 'error' | 'warn' | 'ignore';
    /**
     * `'isolated'`: each page's bundle holds every key it uses. `'shared'`: keys used by the same pages form a
     * group, and a group of 2+ pages and at least `minSharedBytes` becomes a chunk of its own. Default `'shared'`.
     */
    strategy?: 'isolated' | 'shared';
    /** The smallest shared group, in bytes of the source locale, that gets a chunk of its own. Default 2048. */
    minSharedBytes?: number;
}

const forms = ['zero', 'one', 'two', 'few', 'many', 'other'];

/** i18next's cardinal and ordinal plural suffixes. */
export const defaultPluralSuffixes = [
    ...forms.map((form) => `_ordinal_${form}`),
    ...forms.map((form) => `_${form}`),
];

export const SHELL = '@shell';
