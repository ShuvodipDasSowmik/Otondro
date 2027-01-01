// Masks phone numbers before anything is stored (O4). Handles ASCII and Bangla digits.
const D = '[0-9০-৯]';
const BD_MOBILE = `(?:\\+?[8৮]{2}[\\s-]?)?[0০][\\s-]?[1১][\\s-]?[3-9৩-৯](?:[\\s-]?${D}){8}`;
const LONG_NUMBER = `\\+?${D}{10,}`;
const PHONE = new RegExp(`(?<!${D})(?:${BD_MOBILE}|${LONG_NUMBER})(?!${D})`, 'g');
const DIGIT = new RegExp(D, 'g');

export function maskText(text) {
  return text.replace(PHONE, (match) => {
    let left = match.match(DIGIT).length - 2; // keep the last two digits
    return match.replace(DIGIT, (d) => (left-- > 0 ? '*' : d));
  });
}

export function maskPhones(value) {
  if (typeof value === 'string') return maskText(value);
  if (Array.isArray(value)) return value.map(maskPhones);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskPhones(v)]));
  }
  return value;
}
