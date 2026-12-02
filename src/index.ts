import { resolve as resolvePath } from 'node:path';
import { createFilter, normalizePath, type Plugin, type ResolvedConfig, type ViteDevServer } from 'vite';
import { generate, MAIN, STRINGS_MODULE_ID } from './modules.js';
import type { I18nSplitOptions } from './options.js';
import { context, dictionaryGlob, extraFiles, list, plan, trace, type Resolver, type Trace } from './trace.js';

export type { I18nSplitOptions } from './options.js';
export { SHELL, defaultPluralSuffixes } from './options.js';
export { STRINGS_MODULE_ID } from './modules.js';

interface State {
    trace: Trace;
    modules: Map<string, string>;
}

const untraceableMessage = (files: string[]) =>
    `[i18n-split] A t() key built from nothing fixed can't be traced to its page; write it out whole, or give it ` +
    `a fixed start: ${files.join(', ')}`;

/**
 * Traces the keys each page's code uses and serves them as `virtual:i18n-split`, one chunk per bundle and locale.
 */
export function i18nSplit(options: I18nSplitOptions): Plugin {
    let config: ResolvedConfig;
    let state: Promise<State> | undefined;
    const cache = new Map<string, { specifiers: string[]; keys: string[] }>();

    const build = async (resolver: Resolver, report: (message: string) => void): Promise<State> => {
        const ctx = context(options, config.root);
        const traced = await trace(ctx, resolver, cache);

        if (traced.untraceable.length > 0 && (options.untraceable ?? 'error') !== 'ignore') {
            report(untraceableMessage(traced.untraceable));
        }

        return { trace: traced, modules: generate(ctx, plan(ctx, traced)) };
    };

    const viteResolver =
        (resolve: (id: string, importer: string) => Promise<{ id: string; external?: unknown } | null>): Resolver =>
        async (specifier, importer) => {
            const resolved = await resolve(specifier, importer);

            return resolved && !resolved.external ? resolved.id : null;
        };

    return {
        name: 'vite-plugin-i18n-split',
        configResolved(resolved) {
            config = resolved;
        },
        buildStart() {
            if (config.command === 'serve' && state) {
                return;
            }

            state = build(
                viteResolver((id, importer) => this.resolve(id, importer, { skipSelf: true })),
                (message) =>
                    config.command === 'serve'
                        ? config.logger.error(message)
                        : options.untraceable === 'warn'
                          ? this.warn(message)
                          : this.error(message),
            );

            if (config.command === 'serve') {
                // a dev server says so (again on each load of the strings) and stays up
                state.catch((error: Error) => config.logger.error(`[i18n-split] ${error.message}`));

                return;
            }

            return state.then(() => undefined);
        },
        resolveId(id) {
            return id === MAIN || id.startsWith(`${MAIN}/`) ? `\0${id}` : undefined;
        },
        async load(id) {
            if (!id.startsWith(STRINGS_MODULE_ID)) {
                return undefined;
            }

            state ??= build(
                viteResolver((spec, importer) => this.resolve(spec, importer, { skipSelf: true })),
                (message) => config.logger.error(message),
            );

            return (await state).modules.get(id.slice(1)) ?? null;
        },
        configureServer(server) {
            watch(server);
        },
    };

    function watch(server: ViteDevServer): void {
        const root = config.root;
        const container = server.environments.client.pluginContainer;
        const resolver = viteResolver((id, importer) => container.resolveId(id, importer));
        const report = (message: string) => config.logger.error(message, { timestamp: true });
        const isSource = createFilter(
            [
                dictionaryGlob(options.dictionaries),
                ...list(options.pages).filter((pattern) => !pattern.startsWith('!')),
                ...list(options.shellExtras),
            ],
            list(options.pages)
                .filter((pattern) => pattern.startsWith('!'))
                .map((pattern) => pattern.slice(1)),
            { resolve: root },
        );
        const isDictionary = createFilter(dictionaryGlob(options.dictionaries), null, { resolve: root });
        let timer: ReturnType<typeof setTimeout> | undefined;

        // dictionaries and extras may lie outside what Vite watches
        server.watcher.add([
            normalizePath(resolvePath(root, dictionaryGlob(options.dictionaries).replace(/\/[^/]*$/, ''))),
            ...extraFiles(root, options.shellExtras),
        ]);

        server.watcher.on('all', (_event, path) => {
            const file = normalizePath(path);

            // a failed trace (say, a broken dictionary) is retried on the next change
            void Promise.resolve(state)
                .catch(() => undefined)
                .then((current) => {
                    if (!isSource(file) && !current?.trace.files.includes(file)) {
                        return;
                    }

                    // a dictionary changes what a key is, so every file is read again
                    if (isDictionary(file)) {
                        cache.clear();
                    } else {
                        cache.delete(file);
                    }

                    clearTimeout(timer);
                    timer = setTimeout(() => void refresh(current), 100);
                });
        });

        async function refresh(previous: State | undefined): Promise<void> {
            const next = build(resolver, report);

            state = next;

            let fresh: State;

            try {
                fresh = await next;
            } catch (error) {
                report(`[i18n-split] ${(error as Error).message}`);
                state = previous && Promise.resolve(previous);

                return;
            }

            const changed = [...new Set([...fresh.modules.keys(), ...(previous?.modules.keys() ?? [])])].filter(
                (id) => fresh.modules.get(id) !== previous?.modules.get(id),
            );

            if (changed.length === 0) {
                return;
            }

            // the runtime caches what it loaded, so it starts over too
            for (const id of [...changed, MAIN].map((one) => `\0${one}`)) {
                for (const { moduleGraph } of Object.values(server.environments)) {
                    const module = moduleGraph.getModuleById(id);

                    if (module) {
                        moduleGraph.invalidateModule(module);
                    }
                }
            }

            server.ws.send({ type: 'full-reload' });
        }
    }
}

export default i18nSplit;
