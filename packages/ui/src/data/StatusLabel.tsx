import { colors, fontSizes } from 'tokens';
import { Icon, type IconName } from '../icons';

export const statuses = {
  done: { icon: 'done', text: 'success700', background: 'success50' },
  waiting: { icon: 'waiting', text: 'ink900', background: 'marigold100' },
  attention: { icon: 'warning', text: 'danger700', background: 'paper' },
  declined: { icon: 'decline', text: 'danger700', background: 'paper' },
} as const satisfies Record<string, { icon: IconName; text: keyof typeof colors; background: keyof typeof colors }>;

export type StatusKind = keyof typeof statuses;

type StatusLabelProps = { kind: StatusKind; children: string };

export function StatusLabel({ kind, children }: StatusLabelProps) {
  const look = statuses[kind];
  return (
    <span
      data-status={kind}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '2px 8px',
        borderRadius: 4,
        border: `1px solid ${colors[look.text]}`,
        fontSize: fontSizes.small,
        color: colors[look.text],
        background: colors[look.background],
      }}
    >
      <Icon name={look.icon} size={16} />
      {children}
    </span>
  );
}
