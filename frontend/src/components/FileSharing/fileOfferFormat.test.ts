// Written with Claude Code (AI-assisted); transcript available on request
import { describeLink, fileTypeLabel, formatFileSize, isWebLink } from './fileOfferFormat';

describe('fileTypeLabel', () => {
  it.each([
    ['image/png', 'PNG image'],
    ['image/jpeg', 'JPEG image'],
    ['image/gif', 'GIF image'],
    ['application/pdf', 'PDF document'],
    ['text/plain', 'Text file'],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Word document'],
    ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Excel workbook'],
  ])('Names %s as %s', (mimeType, label) => {
    expect(fileTypeLabel(mimeType)).toEqual(label);
  });
  it('Falls back to the MIME type for types without a name', () => {
    expect(fileTypeLabel('application/zip')).toEqual('application/zip');
  });
  it('Returns Unknown when the type is missing', () => {
    expect(fileTypeLabel(undefined)).toEqual('Unknown');
  });
});

describe('formatFileSize', () => {
  it.each([
    [0, '0 B'],
    [1023, '1023 B'],
    [1024, '1.0 KB'],
    [1434, '1.4 KB'],
    [1024 * 1024, '1.0 MB'],
    [10 * 1024 * 1024, '10.0 MB'],
  ])('Formats %d bytes as %s', (bytes, formatted) => {
    expect(formatFileSize(bytes)).toEqual(formatted);
  });
  it('Returns Unknown when the size is missing', () => {
    expect(formatFileSize(undefined)).toEqual('Unknown');
  });
});

describe('isWebLink', () => {
  it.each(['http://example.com', 'https://example.com/page?x=1', 'HTTPS://EXAMPLE.COM'])(
    'Allows %s',
    link => {
      expect(isWebLink(link)).toBe(true);
    },
  );
  it.each(['javascript:alert(1)', 'file:///etc/passwd', 'example.com', 'ftp://example.com'])(
    'Rejects %s',
    link => {
      expect(isWebLink(link)).toBe(false);
    },
  );
});

describe('describeLink', () => {
  it('Shows the scheme and host', () => {
    expect(describeLink('https://github.com/njit-cs490-au26')).toEqual('HTTPS link · github.com');
    expect(describeLink('http://example.com:8080/a')).toEqual('HTTP link · example.com:8080');
  });
  it('Falls back to Link for links that cannot be parsed', () => {
    expect(describeLink('not a link')).toEqual('Link');
  });
});
