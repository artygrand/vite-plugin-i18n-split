import { table } from '../../shared/table';
import { Row } from './components/row';

declare const t: (key: string) => string;

export default function Users() {
    return (
        <section>
            <h1>{t('users_title')}</h1>
            {table()}
            <Row />
        </section>
    );
}
