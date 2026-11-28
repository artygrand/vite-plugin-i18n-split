import { table } from '@/shared';

declare const t: (key: string) => string;

export default function CreateUser() {
    return (
        <form>
            <h1>{t('users_create')}</h1>
            <button>{t('auth:signIn')}</button>
            {table()}
        </form>
    );
}
