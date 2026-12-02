import type { Rolldown } from 'vite';
import { STRINGS_MODULE_ID } from './modules.js';

/**
 * Chunk groups for Vite 8 that keep browsers' caches across deploys. The entry names every page's and strings'
 * chunk, so each edit gets it a new name, and with it every chunk importing it: these move what the entry loads at
 * start into chunks of their own, which pages import instead. Packages go to `vendor`, which changes only with an
 * update; the app's code goes to `startup`, split by the pages that use it. What imports the strings module stays
 * in the entry, as it changes with the strings, and so do the entries' own modules.
 */
export function startupChunks(): Rolldown.CodeSplittingGroup[] {
    let stringsImporters: Set<string> | undefined;

    return [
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
            entriesAwareMergeThreshold: 10 * 1024,
        },
    ];
}
