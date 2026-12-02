// One-time script: stores the Pro/Max ready-made sets in Firestore (collection premiumSets).
// Only Pro and Max accounts can read this collection (see firestore.rules).
// Run from the kumpas folder:  node scripts/seed-premium.js path/to/service-account.json
// The service account key is secret. Do not commit it or paste it anywhere.
const path = require('path');
const {initializeApp, cert} = require('firebase-admin/app');
const {getFirestore, FieldValue} = require('firebase-admin/firestore');
const sets = require('./premium-sets.json');

const keyPath = process.argv[2];
if (!keyPath) {
  console.error('Give the path to your service account JSON file.');
  process.exit(1);
}

initializeApp({credential: cert(require(path.resolve(keyPath)))});
const db = getFirestore();

(async () => {
  const batch = db.batch();
  for (const s of sets) {
    batch.set(db.collection('premiumSets').doc(s.id), {
      title: s.title,
      subject: s.subject,
      levels: s.levels,
      prompt: s.prompt || '',
      items: s.items.map((it) => ({q: it.q, c: it.c, a: 0})),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  await batch.commit();
  console.log('Stored ' + sets.length + ' Pro/Max sets.');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
