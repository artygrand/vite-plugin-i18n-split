# vite-plugin-i18n-split

An app with a few thousand interface strings usually ships every one of them to every browser, in one file per language. This Vite plugin reads your code instead: it follows the imports of the shell (what every page is drawn inside) and of each page, collects the dictionary keys their code writes out, and serves one bundle per page and locale. A signed-in user downloads the shell's strings once and then only the strings of the pages they open, in their own language.

- Works with any key format your dictionaries have (`save`, `orders.title`, `auth:signIn`, `saveButton`), flat or nested JSON.
- Follows your Vite aliases and resolver (tsconfig paths included), relative imports and index files; skips `node_modules`.
- Serves the bundles as virtual modules: nothing is written into your source tree, and each bundle is a chunk of its own in a build.
- Plurals come in every form the locale has (`orders_one`, `orders_few`, `orders_many`, `orders_other` in Russian; only `orders_other` in Japanese).
- Not tied to a framework: small helpers for i18next and React are optional subpath exports.

## Install

```sh
npm install -D vite-plugin-i18n-split
```

Tested with Vite 7 and 8.

## Configure

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { i18nSplit } from 'vite-plugin-i18n-split';

export default defineConfig({
    plugins: [
        i18nSplit({
            dictionaries: 'src/locales', // en.json, ru.json, … (or a glob)
            shell: 'src/main.tsx', // its imports are followed: layouts, menus, common components
            pages: ['src/pages/**/*.tsx', '!**/components/**', '!**/*.test.tsx'],
        }),
    ],
});
```

Add the virtual module's types, in `tsconfig.json` (`"types": ["vite-plugin-i18n-split/client"]`) or a `.d.ts` file:

```ts
/// <reference types="vite-plugin-i18n-split/client" />
```

| Option           | Default             | What it does                                                                                                  |
| ---------------- | ------------------- | ------------------------------------------------------------------------------------------------------------- |
| `dictionaries`   |                     | A directory of `{locale}.json` files, or a glob of them.                                                      |
| `sourceLocale`   | `'en'`              | The locale whose keys are the known keys.                                                                     |
| `shell`          |                     | The entry file (or files) of what every page is drawn inside.                                                 |
| `pages`          |                     | Globs of the page files, one bundle each; `!` leaves files out.                                               |
| `pageName`       | path without ext    | A page's bundle name from its file; by default the path below the glob's static start (`users/index`).        |
| `shellExtras`    |                     | Other text files whose literals belong to the shell (a server-side menu in PHP, a config). Imports not read.  |
| `exclude`        |                     | Globs of files never read, even when imported (generated code).                                               |
| `separator`      | `'.'`               | Joins a nested dictionary's keys.                                                                             |
| `pluralSuffixes` | i18next's           | `_zero`, `_one`, `_two`, `_few`, `_many`, `_other` and their `_ordinal_` forms.                               |
| `untraceable`    | `'error'`           | What a `t()` template with nothing fixed before its first `${}` does: `'error'` fails the build, or `'warn'`, `'ignore'`. A dev server only logs it. |
| `strategy`       | `'shared'`          | How pages' keys are split; see below.                                                                         |
| `minSharedBytes` | `2048`              | The smallest group of shared keys, in bytes of the source locale, that gets a chunk of its own.               |

### What counts as a key

- A string literal (`'…'`, `"…"`, or a template without `${}`) that equals a key of the source dictionary, or a plural key's base, anywhere in a reached file: `t('save')`, `{ label: 'save' }`, `type Action = 'save' | 'cancel'`.
- A template given to `t()`, by its fixed start: `` t(`status_${status}`) `` brings every key starting with `status_`.
- A template built elsewhere, by a fixed start that ends in a separator (`_`, `.`, `:`, `-`, `/`): `` const key = `role_${role}` ``.

## Load the strings

`virtual:i18n-split` exports `load(locale, name)`: it fetches the bundle's chunks in parallel, merges them and caches the result. `name` is `SHELL` or a page's name; `undefined` comes back for a name or locale there is no bundle of. Each locale's list of bundles is a chunk of its own too, so a browser never fetches another language's.

```ts
import { load, SHELL } from 'virtual:i18n-split';

const [shell, page] = await Promise.all([load('ru', SHELL), load('ru', 'users/index')]);
```

### With i18next

```ts
import i18next from 'i18next';
import { addBundles, missingKeyLogger } from 'vite-plugin-i18n-split/i18next';

await i18next.init({
    lng: locale,
    resources: { [locale]: { translation: {} } },
    // in dev, a key no loaded bundle has is reported: write it out in the page's code
    saveMissing: import.meta.env.DEV,
    missingKeyHandler: missingKeyLogger(),
});

addBundles(i18next, [shell, page]); // each bundle is added once; cheap to call on every render
```

`addBundles(instance, bundles, overlay?)` adds to the instance's language and default namespace, and lays `overlay` (wording of your own, say a tenant's terms) over the new bundles again.

### Inertia

Load the strings beside the page's chunk, so both arrive before it renders, on the server too:

```ts
import { createInertiaApp } from '@inertiajs/react';
import { load, SHELL } from 'virtual:i18n-split';
import { addBundles } from 'vite-plugin-i18n-split/i18next';

const pages = import.meta.glob('./pages/**/*.tsx');

createInertiaApp({
    resolve: async (name, page) => {
        const locale = page?.props.locale ?? document.documentElement.lang;
        const [module, ...bundles] = await Promise.all([
            pages[`./pages/${name}.tsx`](),
            load(locale, SHELL),
            load(locale, name),
        ]);

        addBundles(i18n, bundles);

        return module.default;
    },
    // …
});
```

With server rendering and one i18next instance per request, call `addBundles` while rendering instead, with the bundles `useBundles` (below) reads.

### React Router

```ts
import { createBrowserRouter } from 'react-router';
import { load, SHELL } from 'virtual:i18n-split';
import { addBundles } from 'vite-plugin-i18n-split/i18next';

const page = (path: string, name: string, module: () => Promise<{ default: React.ComponentType }>) => ({
    path,
    lazy: async () => {
        const [{ default: Component }, strings] = await Promise.all([module(), load(i18n.language, name)]);

        addBundles(i18n, [strings]);

        return { Component };
    },
});

addBundles(i18n, [await load(i18n.language, SHELL)]);

const router = createBrowserRouter([
    page('/', 'home', () => import('./pages/home')),
    page('/users', 'users/index', () => import('./pages/users/index')),
]);
```

### React hook

For a bundle that may arrive after a render asked for it (a dialog opened by name, a language switched while it is open):

```tsx
import * as strings from 'virtual:i18n-split';
import { createUseBundles } from 'vite-plugin-i18n-split/react';

export const useBundles = createUseBundles(strings);

function Dialog({ name }: { name: string }) {
    const { i18n, t } = useTranslation();
    const { bundles, late } = useBundles(i18n.language, [strings.SHELL, name]);

    addBundles(i18n, bundles);

    // `late` changes when a bundle arrives after this render, so the text is drawn again
    return <DialogBody key={late} title={t('dialog_title')} />;
}
```

Bundles that `load()` already brought are there on the first render, on the server too.

## The shared strategy

With `strategy: 'isolated'`, each page's bundle holds every key it uses, the shell's included: one request per page, but a key used by many pages is downloaded again with each.

With `strategy: 'shared'` (the default), the shell's keys are never repeated in a page, and keys are grouped by the set of pages that use them. A group used by two or more pages and at least `minSharedBytes` big becomes a chunk of its own, fetched once and reused by each of those pages; a smaller group is folded into each page's own bundle. `load()` fetches a page's own chunk and its shared chunks in parallel and returns one object, so the calling code is the same with either strategy.

A low threshold gives fewer repeated bytes over a long session but more, smaller requests per page; groups of a few hundred bytes cost more in requests and compression overhead than they save.

## Keep the cache across deploys

A chunk's hashed name changes with its own code and with the names of the chunks it imports. The strings module names every locale's chunks, so a changed string gives a new name to its chunk, to its locale's index, and to the chunk holding the strings module: in most apps that is the entry, which also names every page through `import.meta.glob`. Vite puts the code the entry loads at start into the entry itself, so most pages import from it, and every one of them gets a new name too: after one changed string or one edited page, browsers download about half the app again. In an app of 1,300 chunks, a changed string renamed 622 files.

With Vite 8, `startupChunks()` moves what the entry loads at start into chunks of its own: packages into `vendor`, which changes only with an update, and the app's code into `startup`, split by the pages that use it. What imports the strings module stays in the entry. Then nothing imports the entry, and a changed string renames three files: its chunk, its locale's index and the entry. An edited page renames two.

```ts
import { defineConfig } from 'vite';
import { i18nSplit } from 'vite-plugin-i18n-split';
import { startupChunks } from 'vite-plugin-i18n-split/chunks';

export default defineConfig({
    plugins: [i18nSplit(/* … */)],
    build: {
        rolldownOptions: {
            output: {
                codeSplitting: { groups: startupChunks() }, // or [...startupChunks(), ...yourGroups]
            },
        },
    },
});
```

A package module that another package loads with `import()` and the app also imports gets a chunk of its own, named after its package: Inertia loads axios with `import('axios')`, and `axios/index.js` is such a module. Rolldown doesn't give it the `$initial` tag when its package declares `"sideEffects": false` ([rolldown#12299](https://github.com/rolldown/rolldown/issues/12299)), so `vendor` would skip it and `startup` would take it in. `vendor`'s `import()` would then name a startup chunk, and `vendor` with every chunk importing it would be renamed after any edit of the app's startup code: in one app an edited header renamed 368 files instead of 148.

`startup` doesn't merge its small parts (`entriesAwareMergeThreshold`). Rolldown can merge two parts that have a third one between them on the import path ([rolldown#12302](https://github.com/rolldown/rolldown/issues/12302)): the two chunks then import each other, and a module that reads the other chunk's binding while loading fails. Without merging, the app above has 23 startup chunks instead of 14.

The same app's start then loaded 24 files instead of 103, and 816 kB gzipped instead of 845. A module that nearly every page imports (a button) still renames nearly every page when it changes; that comes from how chunks are named, not from the strings. The strings' importers are worked out once per build, so `vite build --watch` does not see an import added after the first build. `STRINGS_MODULE_ID`, the strings module's id in the module graph, is exported for groups of your own.

## Limits

- A key built from nothing fixed (`` t(`${section}_title`) ``) can't be traced to its page, and fails the build. Write such keys out whole (a table of literals, a union type), or give the template a fixed start.
- A key the server picks (a status label, a menu item) appears in no page's code. Send its text from the server, or name the server's file in `shellExtras` so its keys go to the shell.
- Tracing reads the source text, not the syntax tree: a literal equal to a key counts wherever it appears, comments included, so a bundle may hold a few keys more than needed, but never misses one the files it reaches write out.
- An import is followed when it is a static `import`/`export … from`, a side-effect `import '…'`, or an `import('…')` with a literal path. `import.meta.glob` and `require` are not followed: list such files as pages or shell entries.

## Testing

`traceKeys` traces as the plugin does, without Vite, so your tests can check what each page gets. Pass the same options, plus your aliases:

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { SHELL } from 'vite-plugin-i18n-split';
import { traceKeys } from 'vite-plugin-i18n-split/testing';
import { i18nOptions } from './i18n-split.config';

it('gives each page, in every language, every key its file writes out', async () => {
    const traced = await traceKeys({ ...i18nOptions, alias: { '@': resolve('src') } });

    expect(traced.untraceable).toEqual([]);

    for (const locale of traced.locales) {
        const shell = traced.bundle(locale, SHELL)!;

        for (const [page, file] of Object.entries(traced.pageFiles)) {
            const bundle = { ...shell, ...traced.bundle(locale, page) };
            const missing = [...readFileSync(file, 'utf8').matchAll(/\bt\('([^']+)'/g)]
                .map(([, key]) => key)
                .filter((key) => !(key in bundle) && !(`${key}_other` in bundle));

            expect(missing, `${locale} ${page}`).toEqual([]);
        }
    }
});
```

It returns `shell`, `pages` (keys by page), `untraceable`, `plan` (the chunks and which bundle loads which), `locales`, `pageFiles` and `bundle(locale, name)`, which is what `load()` returns.

## License

MIT
