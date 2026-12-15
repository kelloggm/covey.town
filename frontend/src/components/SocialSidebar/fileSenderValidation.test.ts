import { fileValidationError, linkValidationError, MAX_UPLOAD_BYTES } from './fileSenderValidation';

describe('sender input validation', () => {
  it('rejects missing, empty, oversized, and unsupported files', () => {
    expect(fileValidationError()).toBeDefined();
    expect(fileValidationError(new File([], 'notes.txt'))).toBeDefined();
    expect(fileValidationError(new File(['x'], 'program.exe'))).toBeDefined();
    expect(
      fileValidationError({ name: 'notes.txt', size: MAX_UPLOAD_BYTES + 1 } as File),
    ).toBeDefined();
  });
  it('accepts the size boundary and case insensitive supported extensions', () => {
    expect(
      fileValidationError({ name: 'PHOTO.JPG', size: MAX_UPLOAD_BYTES } as File),
    ).toBeUndefined();
    expect(fileValidationError(new File(['notes'], 'notes.txt'))).toBeUndefined();
  });
  it('accepts HTTP and HTTPS links with surrounding whitespace', () => {
    expect(linkValidationError(' https://example.com/path ')).toBeUndefined();
    expect(linkValidationError('http://example.com')).toBeUndefined();
  });
  it('rejects missing protocols and unsafe schemes', () => {
    ['', 'example.com', 'javascript:alert(1)', 'file:///tmp/test', 'ftp://example.com'].forEach(
      link => {
        expect(linkValidationError(link)).toBeDefined();
      },
    );
  });
});
