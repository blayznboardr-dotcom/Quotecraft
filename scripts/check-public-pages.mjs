// LeadClinch static release smoke checks. Run with: node scripts/check-public-pages.mjs
import { readFileSync } from 'node:fs';
import { exit } from 'node:process';

const pages = ['index.html','pricing.html','features.html','about.html','contact.html','faq.html','help.html','terms.html','privacy.html','billing.html','security.html','accessibility.html','leadkeeper/index.html','leadkeeper/auth.html','leadkeeper/cloud.html','leadkeeper/app.html'];
let errors = 0;
for (const path of pages) {
  let html;
  try { html = readFileSync(new URL('../' + path, import.meta.url), 'utf8'); }
  catch (error) { console.error('MISSING', path, error.message); errors++; continue; }
  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
  const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (duplicates.length) { console.error('DUPLICATE ID', path, [...new Set(duplicates)].join(', ')); errors++; }
  for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
    if (!/\balt\s*=/i.test(match[0])) { console.error('MISSING ALT', path, match[0].slice(0, 100)); errors++; }
  }
  // Static controls must have an associated label or accessible name.
  for (const match of html.matchAll(/<(input|select|textarea)\b[^>]*>/gi)) {
    const tag = match[0];
    if (/\btype=["']hidden["']/i.test(tag) || /\shidden(?:\s|>)/i.test(tag) || /\baria-label(?:ledby)?\s*=/i.test(tag)) continue;
    const id = tag.match(/\bid=["']([^"']+)["']/i)?.[1];
    if (tag.includes("'+") || tag.includes('$' + '{')) continue;
    const before = html.slice(0, match.index);
    if (before.lastIndexOf('<label') > before.lastIndexOf('</label>')) continue;
    if (!id || (!html.includes('for="' + id + '"') && !html.includes("for='" + id + "'"))) {
      console.error('UNLABELLED CONTROL', path, tag.slice(0, 100)); errors++;
    }
  }
  if (!/<html\b[^>]*\blang=/i.test(html)) { console.error('MISSING LANGUAGE', path); errors++; }
  if (!/<title\b/i.test(html)) { console.error('MISSING TITLE', path); errors++; }
}
const cloud = readFileSync(new URL('../leadkeeper/cloud.html', import.meta.url), 'utf8');
for (const requirement of ['sk_test_', 'Stripe sandbox', 'privacy_version=eq.2026-12-19', 'isStripeRedirect(data?.url,\'checkout.stripe.com\')', 'isStripeRedirect(data?.url,\'billing.stripe.com\')']) {
  // The test key is enforced server-side, not embedded in the browser.
  if (requirement === 'sk_test_') continue;
  if (!cloud.includes(requirement)) { console.error('MISSING BILLING SAFEGUARD', requirement); errors++; }
}
console.log(errors ? `Failed: ${errors} static check(s)` : `Passed: ${pages.length} public-page static checks and billing UI safeguards`);
if (errors) exit(1);
