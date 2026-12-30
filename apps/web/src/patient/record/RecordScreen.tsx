import type { createApiClient } from 'api-client';
import { Link } from 'react-router-dom';
import { HistoryList } from './HistoryList';
import './record.css';

export function RecordScreen({ client }: { client: ReturnType<typeof createApiClient> }) {
  return (
    <div className="mf-record">
      <h1>My record</h1>
      <p>This is every time your record was looked at or changed, newest first. It shows what was touched, never what it held.</p>
      <p>
        To change your phone, email or address, open <Link to="/patient/details">My details</Link>.
      </p>
      <HistoryList client={client} heading="History" />
    </div>
  );
}
