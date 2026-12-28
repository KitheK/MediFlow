import type { ReactNode } from 'react';
import { colors, fontSizes } from 'tokens';
import { Icon, type IconName } from '../icons';
import { Heading } from './Heading';

type EmptyStateProps = { icon: IconName; title: string; children?: ReactNode; action?: ReactNode; level?: 2 | 3 | 4 };

export function EmptyState({ icon, title, children, action, level = 3 }: EmptyStateProps) {
  return (
    <section style={{ textAlign: 'center', padding: 32, color: colors.ink600, fontSize: fontSizes.body }}>
      <Icon name={icon} size={32} />
      <Heading level={level}>{title}</Heading>
      {children ? <p>{children}</p> : null}
      {action}
    </section>
  );
}
