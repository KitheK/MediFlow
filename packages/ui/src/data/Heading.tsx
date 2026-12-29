import type { ReactNode } from 'react';
import { colors, fontSizes } from 'tokens';

const sizes = { 1: fontSizes.display, 2: fontSizes.heading, 3: fontSizes.large, 4: fontSizes.body } as const;

type HeadingProps = { level: 1 | 2 | 3 | 4; children: ReactNode; id?: string };

export function Heading({ level, children, id }: HeadingProps) {
  const Tag = `h${level}` as const;
  return (
    <Tag id={id} style={{ fontSize: sizes[level], color: colors.ink900, margin: 0, fontWeight: 700 }}>
      {children}
    </Tag>
  );
}
