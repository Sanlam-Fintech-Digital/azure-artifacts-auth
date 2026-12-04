/**
 * Replace every occurrence of each secret, and of its base64 encoding, with `***`.
 * Empty secrets are ignored. Uses split/join so secrets are never read as patterns.
 * @param {string} text
 * @param {string[]} secrets
 * @returns {string}
 */
export function redact(text, secrets) {
  let out = text;
  const forms = [];
  for (const secret of secrets) {
    if (typeof secret !== 'string' || secret === '') continue;
    forms.push(secret, Buffer.from(secret, 'utf8').toString('base64'));
  }
  // Longest first, so a form that contains another is replaced whole.
  forms.sort((a, b) => b.length - a.length);
  for (const form of forms) out = out.split(form).join('***');
  return out;
}
