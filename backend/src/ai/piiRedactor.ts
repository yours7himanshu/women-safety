const PRIVATE_EMAIL = /[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/giu;
const COORDINATE_LABEL = /\b(?:lat(?:itude)?|lon(?:g(?:itude)?)?|lng)\s*[:"'=]?\s*["']?[+\-−]?\d{1,3}(?:\.\d+)?(?:\s*[NSEW]\b)?/gi;
const COORDINATE_PAIR = /(?<![\d.])[+\-−]?\d{1,3}(?:\.\d+)?\s*°?\s*[NS]?\s*[,;|/]\s*[+\-−]?\d{1,3}(?:\.\d+)?\s*°?\s*[EW]?(?![\d.])/gi;
const DECIMAL_PAIR = /(?<![\d.])[+\-−]?\d{1,3}\.\d+\s+[-+−]?\d{1,3}\.\d+(?![\d.])/g;
const PHONE = /(?<!\d)\+?\(?\d(?:[\s().\-–]*\d){9,14}(?!\d)/gu;

export function redactPii(message: string): string {
  return message.normalize('NFKC')
    .replace(PRIVATE_EMAIL, '[EMAIL]')
    .replace(COORDINATE_LABEL, '[COORDINATE]')
    .replace(DECIMAL_PAIR, '[COORDINATES]')
    .replace(COORDINATE_PAIR, '[COORDINATES]')
    .replace(PHONE, '[PHONE]');
}
