// Background function (up to 15 minutes): refreshes the shared price documents.
import { updatePrices, secret } from '../lib/pf.mjs';
export default async (req) => {
  if (req.headers.get('x-pf-secret') !== (await secret())) return new Response('forbidden', { status: 403 });
  try { const r = await updatePrices(); console.log('price update ok', JSON.stringify(r)); }
  catch (e) { console.error('price update failed', e.message); }
  return new Response('ok');
};
