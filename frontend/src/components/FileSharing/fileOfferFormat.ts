// Written with Claude Code (AI-assisted); transcript available on request

/** Readable names for the file types the townService accepts, keyed by MIME type */
const fileTypeLabels = new Map<string, string>([
  ['image/png', 'PNG image'],
  ['image/jpeg', 'JPEG image'],
  ['image/gif', 'GIF image'],
  ['application/pdf', 'PDF document'],
  ['text/plain', 'Text file'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Word document'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Excel workbook'],
]);

/**
 * Describes a file's type in words, for showing to players.
 *
 * @param mimeType the file's MIME type, if known
 * @returns a readable name for the type, the MIME type itself if it has no name, or 'Unknown'
 */
export function fileTypeLabel(mimeType?: string): string {
  if (!mimeType) {
    return 'Unknown';
  }
  return fileTypeLabels.get(mimeType) ?? mimeType;
}

/**
 * Formats a file size for showing to players, such as "512 B", "1.4 KB" or "2.3 MB".
 *
 * @param bytes the size in bytes, if known
 * @returns the size in the largest unit that keeps it at least 1, or 'Unknown'
 */
export function formatFileSize(bytes?: number): string {
  if (bytes === undefined) {
    return 'Unknown';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Whether a link is safe to open: only http and https links are allowed, so that a link cannot run
 * script in our page (javascript:) or open local files.
 */
export function isWebLink(link: string): boolean {
  return /^https?:\/\//i.test(link);
}

/**
 * Describes a link for showing to players, such as "HTTPS link · github.com", so they can see where
 * it leads before opening it.
 *
 * @param link the link being offered
 * @returns the link's scheme and host, or 'Link' if it cannot be parsed
 */
export function describeLink(link: string): string {
  try {
    const url = new URL(link);
    return `${url.protocol.replace(':', '').toUpperCase()} link · ${url.host}`;
  } catch {
    return 'Link';
  }
}
