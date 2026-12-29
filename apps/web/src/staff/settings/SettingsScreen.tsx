import { Heading } from 'ui/data';
import { ChangePassword } from './ChangePassword';

export type Person = { first_name: string; last_name: string; username: string; email: string; role: string };

export function SettingsScreen({ person }: { person: Person }) {
  const name = [person.first_name, person.last_name].filter(Boolean).join(' ');
  const details: [string, string][] = [
    ['Name', name],
    ['Username', person.username],
    ['Email', person.email],
    ['Role', person.role],
  ];

  return (
    <div style={{ display: 'grid', gap: 24, maxWidth: 560 }}>
      <Heading level={1}>Settings</Heading>
      <section aria-labelledby="account-heading" style={{ display: 'grid', gap: 8 }}>
        <Heading level={2} id="account-heading">Your account</Heading>
        <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 16px', margin: 0 }}>
          {details.filter(([, value]) => value).map(([label, value]) => (
            <div key={label} style={{ display: 'contents' }}>
              <dt>{label}</dt>
              <dd style={{ margin: 0 }}>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <ChangePassword />
    </div>
  );
}
