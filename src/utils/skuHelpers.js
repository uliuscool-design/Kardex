/**
 * Genera un código de barras interno numérico tipo EAN-13 (13 dígitos)
 * para calzado sin código de barras de fábrica.
 */
export function generateInternalBarcode(seedText = '') {
  let hash = 0;
  for (let i = 0; i < seedText.length; i += 1) {
    hash = (hash * 31 + seedText.charCodeAt(i)) % 1000000;
  }
  const rand = Math.floor(1000 + Math.random() * 9000);
  const body = `20${String(hash).padStart(6, '0')}${String(rand).padStart(4, '0')}`.slice(0, 12);

  // Dígito verificador EAN-13 estándar
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(body[i]) || 0;
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${body}${checkDigit}`;
}

export function buildSkuCode(codigoBase, color, talla) {
  const cleanBase = String(codigoBase || '').trim();
  const cleanColor = String(color || '').trim().replace(/\s+/g, '');
  const cleanTalla = String(talla || '').trim();
  return `${cleanBase}-${cleanColor}-${cleanTalla}`;
}
