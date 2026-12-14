// Modern WebViews have native base64 codecs. Keep the fallback for older WebKit.
type NativeBytes = Uint8Array & {toBase64?: () => string};
type ByteConstructor = typeof Uint8Array & {fromBase64?: (text: string) => Uint8Array};

export const toBase64 = (bytes: Uint8Array): string => {
  const encoded = (bytes as NativeBytes).toBase64?.();
  if (encoded !== undefined) return encoded;
  if (Buffer.isBuffer(bytes)) return bytes.toString('base64');
  let binary = '';
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
};

export const fromBase64 = (text: string): Uint8Array => {
  const decoded = (Uint8Array as ByteConstructor).fromBase64?.(text);
  if (decoded) return decoded;
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
};
