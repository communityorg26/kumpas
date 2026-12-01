// One-time script: adds the Kumpas Community sets to Firestore so every teacher can see them.
// Run from the kumpas folder:  node scripts/seed-community.js path/to/service-account.json
// The service account key is secret. Do not commit it or paste it anywhere.
const admin = require('firebase-admin');
const sets = require('./community-sets.js');

const keyPath = process.argv[2];
if (!keyPath) {
  console.error('Give the path to your service account JSON file.');
  process.exit(1);
}

admin.initializeApp({credential: admin.credential.cert(require(require('path').resolve(keyPath)))});
const db = admin.firestore();
const LEVEL_OK = ['elem', 'jhs', 'shs', 'college'];

(async () => {
  let batch = db.batch();
  let n = 0;
  for (let i = 0; i < sets.length; i++) {
    const [title, subject, level, items] = sets[i];
    if (!LEVEL_OK.includes(level)) throw new Error('Bad level for ' + title);
    const id = 'kt-' + String(i + 1).padStart(3, '0');
    batch.set(db.collection('sets').doc(id), {
      ownerId: 'kumpas-team',
      ownerName: 'Kumpas Team',
      title,
      subject,
      prompt: '',
      level,
      game: '',
      items: items.map(([q, correct, ...wrong]) => ({q, c: [correct, ...wrong], a: 0})),
      visibility: 'public',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    n++;
  }
  await batch.commit();
  console.log('Added ' + n + ' Community sets.');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
