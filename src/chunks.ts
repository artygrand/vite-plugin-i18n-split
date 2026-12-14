import type { Rolldown } from 'vite';
import { STRINGS_MODULE_ID } from './modules.js';

// the last node_modules in the path, as pnpm nests packages in node_modules/.pnpm/<name>@<version>/node_modules
const packageName = (id: string) =>
    /.*[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(id)?.[1].replace(/[\\/]/, '-') ?? null;

/**
 * Chunk groups for Vite 8 that keep browsers' caches across deploys. The entry names every page's and strings'
 * chunk, so each edit gets it a new name, and with it every chunk importing it: these move what the entry loads at
 * start into chunks of their own, which pages import instead. Packages go to `vendor`, which changes only with an
 * update; the app's code goes to `startup`, split by the pages that use it. What imports the strings module stays
 * in the entry, as it changes with the strings, and so do the entries' own modules. A package module that an
 * `import()` loads and the app imports too gets a chunk of its own, so that `vendor` never loads app code.
 */
export function startupChunks(): Rolldown.CodeSplittingGroup[] {
    let stringsImporters: Set<string> | undefined;

    return [
        {
            // A package module that an import() loads and the app also imports, as axios/index.js that Inertia loads
            // with import('axios'). With "sideEffects": false Rolldown doesn't tag it $initial
            // (https://github.com/rolldown/rolldown/issues/12299), so vendor skips it and startup takes it in as a
            // dependency: vendor's import() would then name a startup chunk, and change with every edit of the app.
            name: (id, chunking) => {
                const info = chunking.getModuleInfo(id);

                return info?.dynamicImporters.length && info.importers.length ? packageName(id) : null;
            },
            test: /[\\/]node_modules[\\/]/,
            priority: 3,
            // its own code only: the package's other modules stay in vendor
            includeDependenciesRecursively: false,
        },
        { name: 'vendor', test: /[\\/]node_modules[\\/]/, tags: ['$initial'], priority: 2 },
        {
            name: (id, chunking) => {
                const info = (module: string) => chunking.getModuleInfo(module);

                if (!stringsImporters) {
                    // without it the strings' importers would join the group, and the group would import the entry
                    if (!info(STRINGS_MODULE_ID)) {
                        throw new Error('[i18n-split] startupChunks() needs the strings module in the build');
                    }

                    stringsImporters = new Set([STRINGS_MODULE_ID]);

                    for (const module of stringsImporters) {
                        info(module)?.importers.forEach((importer) => stringsImporters?.add(importer));
                    }
                }

                // an entry's own module would turn the group into that entry's chunk
                return stringsImporters.has(id) || info(id)?.isEntry ? null : 'startup';
            },
            test: (id) => !/[\\/]node_modules[\\/]/.test(id),
            tags: ['$initial'],
            priority: 1,
            // split by the pages using it, so an edit renames only what imports that part
            entriesAware: true,
            // no entriesAwareMergeThreshold: Rolldown can merge two parts with a third one between them on the import
            // path, and the two chunks then import each other and may read a binding before it is set
            // (https://github.com/rolldown/rolldown/issues/12302)
        },
    ];
}
