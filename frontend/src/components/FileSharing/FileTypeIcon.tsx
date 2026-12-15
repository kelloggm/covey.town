// Written with Claude Code (AI-assisted); transcript available on request
import React from 'react';
import { fileSharingColors } from './fileSharingTheme';

type IconStyle = { color: string; label?: string };

const iconStyles = new Map<string, IconStyle>([
  [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    {
      color: fileSharingColors.word,
      label: 'W',
    },
  ],
  [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    {
      color: fileSharingColors.excel,
      label: 'X',
    },
  ],
  ['application/pdf', { color: fileSharingColors.pdf, label: 'PDF' }],
  ['image/png', { color: fileSharingColors.image, label: 'IMG' }],
  ['image/jpeg', { color: fileSharingColors.image, label: 'IMG' }],
  ['image/gif', { color: fileSharingColors.image, label: 'IMG' }],
  ['text/plain', { color: fileSharingColors.text, label: 'TXT' }],
]);

/**
 * A page-shaped icon with a colored badge for a file's type (or an arrow for a link), drawn in SVG
 * so
 * that it stays sharp at any size and needs no image files.
 */
export default function FileTypeIcon({
  mimeType,
  isLink = false,
  size = 40,
}: {
  mimeType?: string;
  isLink?: boolean;
  size?: number;
}): JSX.Element {
  const style: IconStyle = isLink
    ? { color: fileSharingColors.primary }
    : iconStyles.get(mimeType ?? '') ?? { color: fileSharingColors.text, label: 'FILE' };
  const badgeFontSize = (style.label?.length ?? 0) > 1 ? 7 : 11;
  return (
    // The type is always written next to the icon, so screen readers can skip it
    <svg width={size} height={size} viewBox='0 0 40 40' aria-hidden='true'>
      <path d='M12 3h14l8 8v26H12z' fill={fileSharingColors.primarySoft} />
      <path d='M26 3v8h8' fill='none' stroke={style.color} strokeWidth='1.5' />
      <path
        d='M22 18h8M22 23h8M22 28h6'
        stroke={style.color}
        strokeOpacity='0.45'
        strokeWidth='1.5'
      />
      <rect x='4' y='14' width='20' height='18' rx='2.5' fill={style.color} />
      {style.label ? (
        <text
          x='14'
          y='23'
          dominantBaseline='central'
          textAnchor='middle'
          fill='#FFFFFF'
          fontSize={badgeFontSize}
          fontWeight='700'
          fontFamily='Arial, sans-serif'>
          {style.label}
        </text>
      ) : (
        <path
          d='M10 27l8-8M12 19h6v6'
          fill='none'
          stroke='#FFFFFF'
          strokeWidth='2'
          strokeLinecap='round'
          strokeLinejoin='round'
        />
      )}
    </svg>
  );
}
