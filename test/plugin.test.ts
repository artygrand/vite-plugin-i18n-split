import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, createServer, version, type Rollup, type UserConfig } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { i18nSplit, STRINGS_MODULE_ID, type I18nSplitOptions } from '../src/index.js';
import { startupChunks } from '../src/chunks.js';
import { basic, basicAlias, basicOptions } from './helpers.js';

const bundleOf = async (
    options: I18nSplitOptions,
    resolve: UserConfig['resolve'] = { alias: basicAlias(basic) },
    root = basic,
) =>
    (await build({
        root,
        configFile: false,
        logLevel: 'silent',
        resolve,
        plugins: [i18nSplit(options)],
        build: { write: false, rollupOptions: { input: join(root, 'src/main.ts') } },
    })) as Rollup.RollupOutput;

describe('vite build', () => {
    it('makes one chunk per bundle and locale, and a page’s chunk holds only its own strings', async () => {
        const { output } = await bundleOf(basicOptions({ strategy: 'shared', minSharedBytes: 0 }));
        const chunks = output.filter((item): item is Rollup.OutputChunk => item.type === 'chunk');
        const virtual = (pattern: RegExp) =>
            chunks.filter((chunk) => pattern.test(chunk.facadeModuleId?.replace('\0', '') ?? ''));
        const strings = virtual(/^virtual:i18n-split\/[^/]+\/.+$/);

        // @shell, home, users/create, users/index and @shared/0, in en, ja and ru
        expect(strings).toHaveLength(15);
        expect(virtual(/^virtual:i18n-split\/[^/]+$/)).toHaveLength(3);

        const home = strings.find((chunk) => chunk.facadeModuleId!.endsWith('/en/en~home'))!;

        expect(home.fileName).toMatch(/en~home-.+\.js$/);
        expect(home.code).toContain('Welcome home');
        expect(home.code).not.toContain('People');
        expect(home.code).not.toContain('Nothing here yet');

        const entry = chunks.find((chunk) => chunk.isEntry)!;

        expect(entry.code).not.toContain('Welcome home');
    });

    // resolve.tsconfigPaths came with Vite 8
    it.skipIf(Number(version.split('.')[0]) < 8)('resolves imports as the app configures (tsconfig paths)', async () => {
        const { output } = await bundleOf(basicOptions({ strategy: 'isolated' }), { tsconfigPaths: true });
        const chunk = (suffix: string) =>
            output.find(
                (item): item is Rollup.OutputChunk =>
                    item.type === 'chunk' && Boolean(item.facadeModuleId?.endsWith(suffix)),
            )!;

        expect(chunk('/en/en~@shell').code).toContain('badge_new');
        expect(chunk('/en/en~home').code).toContain('greeting_hello');
    });

    it('names its module in the module graph STRINGS_MODULE_ID', async () => {
        let importers: readonly string[] = [];

        await build({
            root: basic,
            configFile: false,
            logLevel: 'silent',
            resolve: { alias: basicAlias(basic) },
            plugins: [
                i18nSplit(basicOptions()),
                {
                    name: 'importers',
                    generateBundle() {
                        importers = this.getModuleInfo(STRINGS_MODULE_ID)?.importers ?? [];
                    },
                },
            ],
            build: { write: false, rollupOptions: { input: join(basic, 'src/main.ts') } },
        });

        expect(importers).toContain(join(basic, 'src/main.ts'));
    });

    it('fails on a key built from nothing fixed', async () => {
        await expect(bundleOf(basicOptions({ pages: 'src/bad/*.ts' }))).rejects.toThrow(/built from nothing fixed/);
    });
});

// Rolldown's chunk groups came with Vite 8
describe.skipIf(Number(version.split('.')[0]) < 8)('startupChunks()', () => {
    const fixture = join(import.meta.dirname, 'fixtures/chunks');
    const chunksOf = async (
        groups?: ReturnType<typeof startupChunks>,
        root = fixture,
        input: string | Record<string, string> = join(root, 'src/main.ts'),
    ) =>
        (
            (await build({
                root,
                configFile: false,
                logLevel: 'silent',
                plugins: [i18nSplit({ dictionaries: 'locales', shell: 'src/main.ts', pages: 'src/pages/*.ts' })],
                build: {
                    write: false,
                    rolldownOptions: { input, output: { codeSplitting: { groups } } },
                },
            })) as Rollup.RollupOutput
        ).output.filter((item): item is Rollup.OutputChunk => item.type === 'chunk');
    const importersOfEntry = (chunks: Rollup.OutputChunk[]) => {
        const entry = chunks.find((chunk) => chunk.isEntry)!;

        return chunks.filter((chunk) => [...chunk.imports, ...chunk.dynamicImports].includes(entry.fileName));
    };

    it('leaves nothing importing the entry, which keeps what imports the strings module', async () => {
        // without the groups the page imports the shared code from the entry
        expect(importersOfEntry(await chunksOf())).not.toHaveLength(0);

        const chunks = await chunksOf(startupChunks());
        const holding = (file: string) => chunks.find((chunk) => chunk.moduleIds.includes(join(fixture, file)))!;

        expect(importersOfEntry(chunks)).toHaveLength(0);
        expect(holding('src/menu.ts').isEntry).toBe(true);
        expect(holding('src/format.ts').name).toMatch(/^startup/);
    });

    it('keeps vendor from loading app code, when a package loads with import() one the app imports', async () => {
        const chunks = await chunksOf(startupChunks());
        const vendor = chunks.find((chunk) => chunk.name === 'vendor')!;
        const startup = chunks.filter((chunk) => chunk.name.startsWith('startup')).map((chunk) => chunk.fileName);

        expect(vendor.dynamicImports).not.toHaveLength(0);
        expect([...vendor.imports, ...vendor.dynamicImports].filter((file) => startup.includes(file))).toEqual([]);
    });

    it('keeps the startup chunks from importing each other in a cycle', async () => {
        // a → b → c, each loaded by more entries than the one before, and d loaded by the entries of a and c: Rolldown's
        // merge of small parts took d into a, then a into c, with b left between them
        // (https://github.com/rolldown/rolldown/issues/12302)
        const root = mkdtempSync(join(tmpdir(), 'i18n-split-chunks-'));
        const write = (file: string, code: string) => writeFileSync(join(root, 'src', file), code);
        const shared = (name: string, kb: number, imported = '') =>
            write(
                `shared/${name}.ts`,
                (imported && `import { ${imported} } from './${imported}';\n`) +
                    `export const ${name} = () => ${JSON.stringify('x'.repeat(kb * 1024))}${imported && ` + ${imported}()`};\n`,
            );

        try {
            cpSync(fixture, root, { recursive: true });
            mkdirSync(join(root, 'src/shared'));
            shared('a', 2, 'b');
            shared('b', 20, 'c');
            shared('c', 30);
            shared('d', 1);
            write('main.ts', "import { menu } from './menu';\nmenu('');\n");
            write('one.ts', "import { a } from './shared/a';\nimport { d } from './shared/d';\nconsole.log(a() + d());\n");
            write('two.ts', "import { b } from './shared/b';\nconsole.log(b());\n");
            write('three.ts', "import { c } from './shared/c';\nimport { d } from './shared/d';\nconsole.log(c() + d());\n");

            const chunks = await chunksOf(startupChunks(), root, {
                main: join(root, 'src/main.ts'),
                ...Object.fromEntries(['one', 'two', 'three'].map((name) => [name, join(root, `src/${name}.ts`)])),
            });
            const importsOf = new Map(chunks.map((chunk) => [chunk.fileName, chunk.imports]));
            const reaches = (from: string, to: string, seen = new Set<string>()): boolean =>
                (importsOf.get(from) ?? []).some(
                    (file) => file === to || (!seen.has(file) && Boolean(seen.add(file)) && reaches(file, to, seen)),
                );

            expect(chunks.filter((chunk) => chunk.name.startsWith('startup')).length).toBeGreaterThan(1);
            expect(chunks.filter((chunk) => reaches(chunk.fileName, chunk.fileName)).map((chunk) => chunk.name)).toEqual([]);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});

describe('dev server', () => {
    const root = mkdtempSync(join(tmpdir(), 'i18n-split-'));

    afterAll(() => rmSync(root, { recursive: true, force: true }));

    it('serves the bundles and sees a dictionary or code edit', async () => {
        cpSync(basic, root, { recursive: true });
        const server = await createServer({
            root,
            configFile: false,
            logLevel: 'silent',
            resolve: { alias: basicAlias(root) },
            plugins: [i18nSplit(basicOptions({ strategy: 'shared', minSharedBytes: 0 }))],
            server: { middlewareMode: true, ws: false },
            appType: 'custom',
        });

        try {
            const runtime = () => server.ssrLoadModule('virtual:i18n-split');
            const ruString = async (name: string, key: string) =>
                ((await (await runtime()).load('ru', name)) as Record<string, string>)[key];

            expect(await (await runtime()).load('ru', 'users/index')).toEqual({
                row_only: 'Только в строке',
                users_title: 'Люди',
                table_empty: 'Пока пусто',
                table_loading: 'Загружаем строки таблицы',
            });

            // quotes and backslashes survive the module's string
            expect(((await (await runtime()).load('en', 'home')) as Record<string, string>).greeting_hello).toBe(
                'Hello, it\'s "you" \\o/',
            );
            await (await runtime()).load('ru', 'home');
            const graph = server.environments.ssr.moduleGraph;
            const home = graph.getModuleById('\0virtual:i18n-split/ru/ru~home')!.transformResult;
            const file = join(root, 'locales/ru.json');

            writeFileSync(file, readFileSync(file, 'utf8').replace('Пока пусто', 'Ничего нет'));

            await expect.poll(() => ruString('users/index', 'table_empty'), { timeout: 5000 }).toBe('Ничего нет');
            // a bundle that didn't change isn't built again
            expect(graph.getModuleById('\0virtual:i18n-split/ru/ru~home')!.transformResult).toBe(home);

            // a key written into a page's code reaches its bundle
            const page = join(root, 'src/pages/home.tsx');

            writeFileSync(page, `${readFileSync(page, 'utf8')}\nexport const extra = t('never_used');\n`);
            await expect.poll(() => ruString('home', 'never_used'), { timeout: 5000 }).toBe('Никто не пишет');
        } finally {
            await server.close();
        }
    });
});
