// Scheduled function: runs every hour on the hour. It starts the price update when today's prices
// (by Warsaw date) are not in yet — so the update happens at 00:00 Warsaw time and is retried
// every hour if something failed. It also fills prices right after the first deploy.
import { triggerUpdate, store } from '../lib/pf.mjs';

export default async () => {
  const today = new Date().toLocaleDateString('sv', { timeZone: 'Europe/Warsaw' }); // YYYY-MM-DD
  const meta = await store.prices().get('meta', { type: 'json' });
  if (meta && meta.asOf === today) return;                                    // already updated today
  const C = store.config();
  const last = await C.get('lastUpdateAttempt', { type: 'json' });
  if (last && Date.now() - last.t < 50 * 60e3) return;                         // tried less than 50 minutes ago
  await C.setJSON('lastUpdateAttempt', { t: Date.now() });
  console.log('starting daily price update for', today, '— status', await triggerUpdate());
};
export const config = { schedule: '0 * * * *' };
