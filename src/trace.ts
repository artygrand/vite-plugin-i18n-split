import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve as resolvePath } from 'node:path';
import { globSync } from 'tinyglobby';
import { createFilter, normalizePath } from 'vite';
import { defaultPluralSuffixes, SHELL, type I18nSplitOptions } from './options.js';

export type Bundle = Record<string, unknown>;

/** Resolves an import to a file, or null for what isn't the app's own code. */
export type Resolver = (specifier: string, importer: string) => Promise<string | null> | string | null;

export interface Trace {
    /** The keys of the shell (plural keys by their base), sorted. */
    shell: string[];
    /** By page name: every key the page reaches, the shell's included, sorted. */
    pages: Record<string, string[]>;
    /** `file:line` of each `t()` template with nothing fixed before its first `${}`. */
    untraceable: string[];
    /** Every file read, so a dev server knows which changes matter. */
    files: string[];
}

interface Dictionary {
    flat: Record<string, unknown>;
    nested: boolean;
}

export interface Context {
    root: string;
    options: I18nSplitOptions;
    locales: Record<string, Dictionary>;
    sourceLocale: string;
    separator: string;
    suffixes: string[];
}

const magic = /[*?[\]{}()!]/;
const codeFile = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/;
const importPattern =
    /(?:import|export)[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\bimport\(\s*['"`]([^'"`$]+)['"`]\s*\)/g;
// every quoted run on one line, tried from each quote so a stray apostrophe ("don't") can't hide the next literal
const literalPattern = /(?=(['"`])((?:(?!\1)[^\\\n])+)\1)/g;
// a template given to t() counts by any fixed start, one built elsewhere only by a start ending in a separator
const templatePattern = /(\bt\(\s*)?`([^`$]*)\$\{/g;
const extraTemplatePattern = /[`"']([^`"'$\s{]*\w[_.:/-])(?:\$\{|\{\$|\$\w)/g;
const separatorEnd = /^[\w.:/-]*\w[_.:/-]$/;

export const list = (value: string | string[] | undefined): string[] =>
    value === undefined ? [] : Array.isArray(value) ? value : [value];

const absolute = (root: string, file: string) => normalizePath(resolvePath(root, file));

/** The static start of a glob: `src/pages` for `src/pages/**\/*.tsx`. */
export function globBase(pattern: string): string {
    const segments = pattern.split('/');
    const index = segments.findIndex((segment) => magic.test(segment));

    return (index === -1 ? segments.slice(0, -1) : segments.slice(0, index)).join('/');
}

/** The dictionary files' glob: the option itself, or `*.json` inside it when it names a directory. */
export function dictionaryGlob(dictionaries: string): string {
    return magic.test(dictionaries) || dictionaries.endsWith('.json')
        ? dictionaries
        : `${dictionaries.replace(/\/$/, '')}/*.json`;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);

function flatten(value: Record<string, unknown>, separator: string, prefix = '', into: Bundle = {}): Bundle {
    for (const [key, child] of Object.entries(value)) {
        if (isObject(child)) {
            flatten(child, separator, `${prefix}${key}${separator}`, into);
        } else {
            into[prefix + key] = child;
        }
    }

    return into;
}

function unflatten(flat: Bundle, separator: string): Bundle {
    const tree: Bundle = {};

    for (const [key, value] of Object.entries(flat)) {
        const path = key.split(separator);
        let node = tree;

        for (const part of path.slice(0, -1)) {
            node = (node[part] ??= {}) as Bundle;
        }

        node[path.at(-1)!] = value;
    }

    return tree;
}

/** Reads the options against a root and the dictionaries they name. */
export function context(options: I18nSplitOptions, root: string): Context {
    const separator = options.separator ?? '.';
    const files = globSync(dictionaryGlob(options.dictionaries), { cwd: root, absolute: true });
    const locales = Object.fromEntries(
        files.sort().map((file) => {
            let json: Record<string, unknown>;

            try {
                json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
            } catch (error) {
                throw new Error(`${relative(root, file)}: ${(error as Error).message}`);
            }

            return [
                basename(file, '.json'),
                {
                    flat: flatten(json, separator),
                    nested: Object.values(json).some(isObject),
                },
            ];
        }),
    );
    const sourceLocale = options.sourceLocale ?? 'en';

    if (!(sourceLocale in locales)) {
        throw new Error(
            `[i18n-split] No ${sourceLocale}.json among the dictionaries (${dictionaryGlob(options.dictionaries)}).`,
        );
    }

    return {
        root: normalizePath(root),
        options,
        locales,
        sourceLocale,
        separator,
        // the longest first, so `_ordinal_one` is stripped before `_one`
        suffixes: [...(options.pluralSuffixes ?? defaultPluralSuffixes)].sort((a, b) => b.length - a.length),
    };
}

/** A key's base: what is left without its plural suffix. */
export function baseKey(key: string, suffixes: string[]): string {
    const suffix = suffixes.find((one) => key.endsWith(one) && key.length > one.length);

    return suffix ? key.slice(0, -suffix.length) : key;
}

/** The page files by bundle name. */
export function pageFiles(ctx: Context): Record<string, string> {
    const patterns = list(ctx.options.pages);
    const ignore = patterns.filter((pattern) => pattern.startsWith('!')).map((pattern) => pattern.slice(1));
    const pages: Record<string, string> = {};

    for (const pattern of patterns.filter((one) => !one.startsWith('!'))) {
        const base = globBase(pattern);

        for (const file of globSync(pattern, { cwd: ctx.root, ignore }).sort()) {
            const name =
                ctx.options.pageName?.(file) ?? relative(base, file).replaceAll('\\', '/').replace(/\.[^./]+$/, '');

            if (name === SHELL) {
                throw new Error(`[i18n-split] A page can't be named ${SHELL} (${file}).`);
            }

            pages[name] ??= absolute(ctx.root, file);
        }
    }

    return pages;
}

/** The shell's extra files, absolute. */
export const extraFiles = (root: string, extras: string | string[] | undefined): string[] =>
    list(extras).flatMap((pattern) =>
        magic.test(pattern)
            ? globSync(pattern, { cwd: root, absolute: true }).map(normalizePath)
            : [absolute(root, pattern)],
    );

const lineOf = (source: string, index: number) => source.slice(0, index).split('\n').length;

/** Resolves relative, absolute and aliased imports with Vite's alias format, trying the usual extensions. */
export function aliasResolver(
    root: string,
    alias: Record<string, string> | { find: string | RegExp; replacement: string }[] = [],
): Resolver {
    const entries = Array.isArray(alias)
        ? alias
        : Object.entries(alias).map(([find, replacement]) => ({ find, replacement }));
    const probe = (base: string): string | null => {
        const withoutJs = base.replace(/\.[cm]?jsx?$/, '');
        const candidates = [
            base,
            ...['.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs', '.vue', '.svelte'].flatMap((ext) => [
                withoutJs + ext,
                join(base, `index${ext}`),
            ]),
        ];

        return candidates.find((file) => existsSync(file) && statSync(file).isFile()) ?? null;
    };

    return (specifier, importer) => {
        for (const { find, replacement } of entries) {
            const matches =
                typeof find === 'string'
                    ? specifier === find || specifier.startsWith(`${find}/`)
                    : find.test(specifier);

            if (matches) {
                const target = specifier.replace(find, replacement);

                return probe(isAbsolute(target) ? target : resolvePath(root, target));
            }
        }

        if (specifier.startsWith('.')) {
            return probe(join(dirname(importer), specifier));
        }

        if (specifier.startsWith('/')) {
            return probe(existsSync(specifier) ? specifier : join(root, specifier));
        }

        return null;
    };
}

interface Parsed {
    specifiers: string[];
    keys: string[];
}

/** Traces the keys of the shell and of each page. Parsed files are kept in `cache` between runs. */
export async function trace(ctx: Context, resolver: Resolver, cache = new Map<string, Parsed>()): Promise<Trace> {
    const { suffixes } = ctx;
    const source = Object.keys(ctx.locales[ctx.sourceLocale].flat);
    const known = [...new Set(source.flatMap((key) => [key, baseKey(key, suffixes)]))].sort();
    const isKnown = new Set(known);
    const starting = (start: string) => known.filter((key) => key.startsWith(start));
    const exclude = list(ctx.options.exclude);
    const excluded = exclude.length > 0 ? createFilter(exclude, null, { resolve: ctx.root }) : () => false;
    const untraceable = new Set<string>();
    const files = new Set<string>();
    const resolved = new Map<string, Promise<string | null>>();

    const parse = (file: string): Parsed => {
        const cached = cache.get(file);

        if (cached) {
            return cached;
        }

        const text = readFileSync(file, 'utf8');
        const keys = new Set<string>();

        for (const [, , literal] of text.matchAll(literalPattern)) {
            if (isKnown.has(literal)) {
                keys.add(literal);
            }
        }

        for (const match of text.matchAll(templatePattern)) {
            const [, translated, start] = match;

            if (translated && start === '') {
                untraceable.add(`${relative(ctx.root, file)}:${lineOf(text, match.index)}`);
            }

            if (translated ? start !== '' : separatorEnd.test(start)) {
                starting(start).forEach((key) => keys.add(key));
            }
        }

        const parsed = {
            specifiers: [...text.matchAll(importPattern)].map(([, from, bare, dynamic]) => from ?? bare ?? dynamic),
            keys: [...keys].map((key) => baseKey(key, suffixes)),
        };

        cache.set(file, parsed);

        return parsed;
    };

    const resolveOne = (specifier: string, importer: string): Promise<string | null> => {
        const key = specifier.startsWith('.') ? `${dirname(importer)}\0${specifier}` : specifier;
        let promise = resolved.get(key);

        if (!promise) {
            promise = Promise.resolve(resolver(specifier, importer)).then((id) => {
                const file = id === null ? null : normalizePath(id.replace(/[?#].*$/, ''));

                return file !== null &&
                    !file.startsWith('\0') &&
                    !file.includes('/node_modules/') &&
                    codeFile.test(file) &&
                    !excluded(file) &&
                    existsSync(file)
                    ? file
                    : null;
            });
            resolved.set(key, promise);
        }

        return promise;
    };

    // what each file imports, resolved once for every entry
    const edges = new Map<string, Promise<string[]>>();
    const importsOf = (file: string): Promise<string[]> => {
        let promise = edges.get(file);

        if (!promise) {
            promise = Promise.all(parse(file).specifiers.map((specifier) => resolveOne(specifier, file))).then(
                (targets) => targets.filter((target) => target !== null),
            );
            edges.set(file, promise);
        }

        return promise;
    };

    const reach = async (entries: string[]): Promise<Set<string>> => {
        const keys = new Set<string>();
        const seen = new Set<string>();
        let frontier = entries.filter((entry) => !excluded(entry));

        while (frontier.length > 0) {
            frontier.forEach((file) => {
                seen.add(file);
                files.add(file);
                parse(file).keys.forEach((key) => keys.add(key));
            });
            const next = (await Promise.all(frontier.map(importsOf))).flat();

            frontier = [...new Set(next)].filter((file) => !seen.has(file));
        }

        return keys;
    };

    const shell = await reach(list(ctx.options.shell).map((entry) => absolute(ctx.root, entry)));

    for (const file of extraFiles(ctx.root, ctx.options.shellExtras)) {
        files.add(file);
        const text = readFileSync(file, 'utf8');

        for (const [, , literal] of text.matchAll(literalPattern)) {
            if (isKnown.has(literal)) {
                shell.add(baseKey(literal, suffixes));
            }
        }

        for (const [, start] of text.matchAll(extraTemplatePattern)) {
            starting(start).forEach((key) => shell.add(baseKey(key, suffixes)));
        }
    }

    const pages: Record<string, string[]> = {};

    for (const [name, file] of Object.entries(pageFiles(ctx))) {
        pages[name] = [...(await reach([file]))].sort();
    }

    return {
        shell: [...shell].sort(),
        pages,
        untraceable: [...untraceable].sort(),
        files: [...files].sort(),
    };
}

export interface Plan {
    /** The keys of each chunk: the shell's, each page's own and the shared ones (`@shared/0`, …). */
    chunks: Record<string, string[]>;
    /** By bundle name (the shell and each page): the chunks `load()` fetches and merges. */
    bundles: Record<string, string[]>;
}

/** The keys of a locale's dictionary that `keys` bring: each key and every plural form of it. */
function entries(keys: string[], dictionary: Bundle, suffixes: string[]): [string, unknown][] {
    return keys.flatMap((key) =>
        ['', ...suffixes]
            .filter((suffix) => key + suffix in dictionary)
            .map((suffix): [string, unknown] => [key + suffix, dictionary[key + suffix]]),
    );
}

/** Splits the traced keys into chunks by the strategy. */
export function plan(ctx: Context, traced: Trace): Plan {
    const strategy = ctx.options.strategy ?? 'shared';
    const chunks: Record<string, string[]> = { [SHELL]: traced.shell };
    const bundles: Record<string, string[]> = { [SHELL]: [SHELL] };

    if (strategy === 'isolated') {
        for (const [page, keys] of Object.entries(traced.pages)) {
            chunks[page] = keys;
            bundles[page] = [page];
        }

        return { chunks, bundles };
    }

    const minBytes = ctx.options.minSharedBytes ?? 2048;
    const source = ctx.locales[ctx.sourceLocale].flat;
    const shell = new Set(traced.shell);
    const users = new Map<string, string[]>();

    for (const [page, keys] of Object.entries(traced.pages)) {
        for (const key of keys) {
            if (!shell.has(key)) {
                users.set(key, [...(users.get(key) ?? []), page]);
            }
        }
    }

    const groups = new Map<string, string[]>();

    for (const [key, pages] of users) {
        const signature = pages.join('\0');

        groups.set(signature, [...(groups.get(signature) ?? []), key]);
    }

    const own: Record<string, string[]> = Object.fromEntries(Object.keys(traced.pages).map((page) => [page, []]));
    const shared: Record<string, string[]> = Object.fromEntries(
        Object.keys(traced.pages).map((page) => [page, []]),
    );
    let index = 0;

    for (const signature of [...groups.keys()].sort()) {
        const keys = groups.get(signature)!.sort();
        const pages = signature.split('\0');
        const bytes = Buffer.byteLength(JSON.stringify(Object.fromEntries(entries(keys, source, ctx.suffixes))));

        if (pages.length > 1 && bytes >= minBytes) {
            const chunk = `@shared/${index++}`;

            chunks[chunk] = keys;
            pages.forEach((page) => shared[page].push(chunk));
        } else {
            pages.forEach((page) => own[page].push(...keys));
        }
    }

    for (const page of Object.keys(traced.pages)) {
        // a page whose every key is the shell's or shared has no chunk of its own
        if (own[page].length > 0) {
            chunks[page] = own[page].sort();
        }

        bundles[page] = [...(own[page].length > 0 ? [page] : []), ...shared[page]];
    }

    return { chunks, bundles };
}

/** A chunk's strings in one locale, in the shape of that locale's dictionary. */
export function chunkStrings(ctx: Context, keys: string[], locale: string): Bundle {
    const { flat, nested } = ctx.locales[locale];
    const strings = Object.fromEntries(entries(keys, flat, ctx.suffixes));

    return nested ? unflatten(strings, ctx.separator) : strings;
}

/** Lays `source` over `target` (a copy where both have an object), as the client's `load()` merges chunks. */
export function merge(target: Bundle, source: Bundle): Bundle {
    for (const [key, value] of Object.entries(source)) {
        const current = target[key];

        target[key] = isObject(value) && isObject(current) ? merge({ ...current }, value) : value;
    }

    return target;
}
