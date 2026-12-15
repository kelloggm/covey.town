export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const FILE_ACCEPT = '.png,.jpg,.jpeg,.gif,.pdf,.txt,.docx,.xlsx';
const allowedExtensions = new Set(FILE_ACCEPT.split(','));

export function fileValidationError(file?: File): string | undefined {
  if (!file) return 'Choose a file.';
  if (file.size === 0) return 'File is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return 'File is larger than 10 MiB.';
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (!allowedExtensions.has(extension)) {
    return 'Choose a PNG, JPEG, GIF, PDF, TXT, DOCX, or XLSX file.';
  }
  return undefined;
}

export function linkValidationError(link: string): string | undefined {
  try {
    const url = new URL(link.trim());
    if (url.protocol === 'http:' || url.protocol === 'https:') return undefined;
  } catch {
    // Display the same actionable error for malformed and unsupported URLs.
  }
  return 'Enter a complete http:// or https:// link.';
}
