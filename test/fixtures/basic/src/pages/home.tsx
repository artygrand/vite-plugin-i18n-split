import { useState } from 'react';
import { greet } from '@/components/greeting';
import { routes } from '@/generated/routes';

declare const t: (key: string, options?: object) => string;

export default function Home({ status, count }: { status: 'draft' | 'sent'; count: number }) {
    useState(routes);

    return (
        <main title={t('home.subtitle')}>
            <h1>{t('home_title')}</h1>
            <p>Don't miss {t(`status_${status}`)} or {t('saveButton')}</p>
            <p>{t('orders', { count })}</p>
            <a>{t('menu_home')}</a>
            {greet('admin')}
        </main>
    );
}
