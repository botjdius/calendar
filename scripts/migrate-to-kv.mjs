/**
 * One-shot migration script: reads the latest studio snapshot from legacy Rentry/Extendsclass
 * and uploads it + pushSubscriptions to the Cloudflare Worker KV backend (`PUT /sync`, `POST /subscribe`).
 *
 * Usage:
 *   node scripts/migrate-to-kv.mjs
 */
const RENTRY_ID = process.env.EXPO_PUBLIC_RENTRY_ID || 'jyangjyang-studio';
const RENTRY_CODE = process.env.EXPO_PUBLIC_RENTRY_CODE || 'jyangcloud';
const CLOUD_URL =
  process.env.EXPO_PUBLIC_CLOUD_URL || 'https://extendsclass.com/api/json-storage/bin/ebefede';
const WORKER_URL = (
  process.env.EXPO_PUBLIC_PUSH_URL || 'https://jyang-jyang-push.ludicrous-apatosaurus.workers.dev'
).replace(/\/$/, '');
const GATE = process.env.EXPO_PUBLIC_PUSH_GATE || '8dfd63bc8e02bb6069d9bcd2312fecb4';

async function fetchRentry() {
  const res = await fetch(`https://rentry.co/api/fetch/${RENTRY_ID}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `edit_code=${encodeURIComponent(RENTRY_CODE)}`,
  });
  if (!res.ok) return null;
  const data = await res.json();
  const text = typeof data?.content === 'string' ? data.content : data?.content?.text || '';
  return text ? JSON.parse(text) : null;
}

async function fetchExtendsclass() {
  const res = await fetch(`${CLOUD_URL}?t=${Date.now()}`);
  if (!res.ok) return null;
  return res.json();
}

async function main() {
  const [rentry, ext] = await Promise.all([fetchRentry(), fetchExtendsclass()]);
  const studio = rentry && ext ? ((rentry.version || 0) >= (ext.version || 0) ? rentry : ext) : rentry || ext;
  if (!studio) {
    console.error('No legacy studio data found.');
    process.exit(1);
  }

  const { pushSubscriptions: rentrySubs = [], ...studioOnly } = studio;
  const extSubs = Array.isArray(ext?.pushSubscriptions) ? ext.pushSubscriptions : [];
  const allSubs = [...extSubs, ...rentrySubs];

  console.log(`Migrating studio version=${studioOnly.version}, students=${studioOnly.students?.length || 0} to ${WORKER_URL}/sync...`);
  const syncRes = await fetch(`${WORKER_URL}/sync`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Push-Gate': GATE },
    body: JSON.stringify({ gate: GATE, studio: studioOnly }),
  });
  const syncBody = await syncRes.json().catch(() => ({}));
  if (!syncRes.ok || !syncBody.ok) {
    console.error('PUT /sync failed:', syncRes.status, syncBody);
    process.exit(1);
  }
  console.log('Studio migrated successfully. KV version:', syncBody.version);

  let okSubs = 0;
  for (const sub of allSubs) {
    if (!sub?.uid || !sub?.subscription?.endpoint) continue;
    const res = await fetch(`${WORKER_URL}/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Push-Gate': GATE },
      body: JSON.stringify({ gate: GATE, ...sub }),
    });
    if (res.ok) okSubs += 1;
  }
  console.log(`Migrated ${okSubs}/${allSubs.length} push subscriptions.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
