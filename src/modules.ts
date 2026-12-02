import { chunkStrings, type Context, type Plan } from './trace.js';
import { SHELL } from './options.js';

export const MAIN = 'virtual:i18n-split';

/** The id `virtual:i18n-split` has in the bundle's module graph, as `getModuleInfo()` and `importers` name it. */
export const STRINGS_MODULE_ID = `\0${MAIN}`;

// the runtime of `virtual:i18n-split`: each locale's map is a chunk of its own, so a browser fetches only its own
const runtime = `
export const SHELL = ${JSON.stringify(SHELL)};
export const locales = Object.keys(maps);
const loading = new Map();
const loaded = new Map();
const listeners = new Set();
let current = 0;
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
function merge(target, source) {
    for (const key in source) {
        const value = source[key];
        target[key] = isObject(value) && isObject(target[key]) ? merge({ ...target[key] }, value) : value;
    }
    return target;
}
export function load(locale, name) {
    const key = locale + "\\u0000" + name;
    let promise = loading.get(key);
    if (!promise) {
        promise = (async () => {
            if (!Object.hasOwn(maps, locale)) return undefined;
            const map = (await maps[locale]()).default;
            if (!Object.hasOwn(map, name)) return undefined;
            const parts = (await Promise.all(map[name].map((part) => part()))).map((module) => module.default);
            const bundle = parts.length === 1 ? parts[0] : parts.reduce(merge, {});
            loaded.set(key, bundle);
            current++;
            listeners.forEach((listener) => listener());
            return bundle;
        })();
        // a chunk that failed to arrive is asked for again next time
        promise.catch(() => loading.delete(key));
        loading.set(key, promise);
    }
    return promise;
}
export const peek = (locale, name) => loaded.get(locale + "\\u0000" + name);
export function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
export const version = () => current;
`;

/** Every virtual module's code by id (without the `\0` prefix). */
export function generate(ctx: Context, planned: Plan): Map<string, string> {
    const modules = new Map<string, string>();
    const locales = Object.keys(ctx.locales);
    const slugs = new Map<string, string>();
    const taken = new Set<string>();

    // a chunk's file is named after the last part of its id, so it reads `ru~users~index-[hash].js`
    for (const chunk of Object.keys(planned.chunks)) {
        const base = chunk.replace(/[^\w@-]/g, '~');
        let slug = base;

        for (let n = 2; taken.has(slug); n++) {
            slug = `${base}~${n}`;
        }

        taken.add(slug);
        slugs.set(chunk, slug);
    }

    modules.set(
        MAIN,
        `const maps = {\n${locales
            .map((locale) => `    ${JSON.stringify(locale)}: () => import(${JSON.stringify(`${MAIN}/${locale}`)}),`)
            .join('\n')}\n};\n${runtime}`,
    );

    for (const locale of locales) {
        const ids = Object.keys(planned.chunks);
        const index = new Map(ids.map((chunk, n) => [chunk, n]));
        const imports = ids
            .map((chunk) => {
                const id = `${MAIN}/${locale}/${locale}~${slugs.get(chunk)}`;

                // JSON.parse of a string parses faster than an object literal; single quotes need fewer escapes
                const json = JSON.stringify(chunkStrings(ctx, planned.chunks[chunk], locale));

                modules.set(id, `export default JSON.parse('${json.replace(/[\\']/g, '\\$&')}');\n`);

                return `    () => import(${JSON.stringify(id)}),`;
            })
            .join('\n');
        const map = Object.entries(planned.bundles)
            .map(
                ([name, chunks]) =>
                    `    ${JSON.stringify(name)}: [${chunks.map((chunk) => `c[${index.get(chunk)}]`).join(', ')}],`,
            )
            .join('\n');

        modules.set(`${MAIN}/${locale}`, `const c = [\n${imports}\n];\nexport default {\n${map}\n};\n`);
    }

    return modules;
}
