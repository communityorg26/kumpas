// Kumpas: PayMongo webhook. When a payment is marked paid, this turns on the
// matching plan for the account whose email paid. Runs on Firebase Cloud Functions.
const crypto = require('crypto');
const {onRequest} = require('firebase-functions/v2/https');
const {defineSecret} = require('firebase-functions/params');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();

// Set with: firebase functions:secrets:set PAYMONGO_WEBHOOK_SECRET
const WEBHOOK_SECRET = defineSecret('PAYMONGO_WEBHOOK_SECRET');

// Amounts are in centavos (PayMongo). Pro is about P255 and Max about P510.
// Any payment at or above a threshold counts as that plan. Adjust if your links use other amounts.
const MAX_MIN_CENTAVOS = 50000;
const PRO_MIN_CENTAVOS = 25000;

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const addMonth = (from) => {
  const d = new Date(from);
  d.setMonth(d.getMonth() + 1);
  return d;
};

exports.paymongoWebhook = onRequest({secrets: [WEBHOOK_SECRET], cors: false}, async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();

  // 1. Check that the request really came from PayMongo.
  const header = req.get('paymongo-signature') || '';
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const t = parts.t;
  if (!t || !req.rawBody) return res.status(401).send('missing signature');
  const expected = crypto
      .createHmac('sha256', WEBHOOK_SECRET.value())
      .update(`${t}.${req.rawBody.toString()}`)
      .digest('hex');
  const sigs = [parts.te, parts.li].filter(Boolean);
  if (!sigs.some((s) => safeEqual(s, expected))) return res.status(401).send('bad signature');

  // 2. Only handle paid payments.
  const event = req.body && req.body.data;
  if (!event || event.attributes?.type !== 'payment.paid') return res.status(200).send('ignored');

  const payment = event.attributes.data;
  const pid = payment?.id;
  const pa = payment?.attributes || {};
  const email = String(pa.billing?.email || '').trim().toLowerCase();
  const amount = Number(pa.amount || 0);
  if (!pid || pa.status !== 'paid' || !email) return res.status(200).send('ignored');

  const plan = amount >= MAX_MIN_CENTAVOS ? 'max' : amount >= PRO_MIN_CENTAVOS ? 'pro' : null;
  if (!plan) return res.status(200).send('amount not a plan');

  // 3. Find the account with this email.
  const found = await db.collection('users').where('email', '==', email).limit(1).get();
  if (found.empty) {
    await db.collection('unmatchedPayments').doc(pid).set({
      email, amount, plan, at: admin.firestore.FieldValue.serverTimestamp(),
    });
    return res.status(200).send('no account for this email');
  }
  const userRef = found.docs[0].ref;

  // 4. Record the payment once, then update the plan (safe if PayMongo sends it twice).
  const payRef = db.collection('payments').doc(pid);
  await db.runTransaction(async (tx) => {
    const seen = await tx.get(payRef);
    if (seen.exists) return;
    const userSnap = await tx.get(userRef);
    const cur = userSnap.data() || {};
    const now = new Date();
    const until = cur.planUntil && cur.planUntil.toDate ? cur.planUntil.toDate() : null;
    const base = until && until > now ? until : now;
    tx.set(payRef, {uid: userRef.id, email, plan, amount, at: admin.firestore.FieldValue.serverTimestamp()});
    tx.update(userRef, {plan, planUntil: admin.firestore.Timestamp.fromDate(addMonth(base))});
  });

  return res.status(200).send('ok');
});
