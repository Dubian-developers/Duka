require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const E = process.env;
const BASE = E.MPESA_ENV === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
const DB = path.join(__dirname, 'sales.json');

const load = () => { try { return JSON.parse(fs.readFileSync(DB, 'utf8')); } catch { return []; } };
const save = (rows) => fs.writeFileSync(DB, JSON.stringify(rows, null, 2));

// 0712345678 / +254712345678 / 254712345678 / 0112345678 -> 2547XXXXXXXX
function normalizePhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  if (/^0[17]\d{8}$/.test(d)) return '254' + d.slice(1);
  if (/^254[17]\d{8}$/.test(d)) return d;
  if (/^[17]\d{8}$/.test(d)) return '254' + d;
  return null;
}

async function getToken() {
  const auth = Buffer.from(`${E.MPESA_CONSUMER_KEY}:${E.MPESA_CONSUMER_SECRET}`).toString('base64');
  const r = await fetch(`${BASE}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: `Basic ${auth}` } });
  if (!r.ok) throw new Error('Could not get M-Pesa token. Check your consumer key and secret.');
  return (await r.json()).access_token;
}

async function stkPush(sale) {
  const token = await getToken();
  const ts = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const password = Buffer.from(E.MPESA_SHORTCODE + E.MPESA_PASSKEY + ts).toString('base64');
  const body = {
    BusinessShortCode: E.MPESA_SHORTCODE,
    Password: password,
    Timestamp: ts,
    TransactionType: E.MPESA_TXN_TYPE || 'CustomerPayBillOnline',
    Amount: Math.ceil(sale.amount),
    PartyA: sale.phone,
    PartyB: E.MPESA_SHORTCODE,
    PhoneNumber: sale.phone,
    CallBackURL: `${E.PUBLIC_URL}/api/mpesa/callback`,
    AccountReference: `Sale${sale.id}`.slice(0, 12),
    TransactionDesc: (sale.item || 'Shop sale').slice(0, 13)
  };
  const r = await fetch(`${BASE}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await r.json();
  if (data.ResponseCode !== '0') throw new Error(data.errorMessage || data.ResponseDescription || 'STK push was rejected.');
  return data.CheckoutRequestID;
}

async function requestPayment(rows, sale) {
  try {
    sale.checkoutId = await stkPush(sale);
    sale.status = 'pending';
    sale.note = 'Prompt sent. Waiting for the customer to enter their PIN.';
  } catch (e) {
    sale.status = 'failed';
    sale.note = e.message;
  }
  save(rows);
}

app.get('/api/sales', (req, res) => res.json(load()));

app.post('/api/sales', async (req, res) => {
  const { customer = '', phone = '', item, amount, method } = req.body;
  const amt = Number(amount);
  if (!item || !(amt > 0)) return res.status(400).json({ error: 'Enter an item and an amount above 0.' });
  const rows = load();
  const sale = {
    id: Date.now(), createdAt: new Date().toISOString(),
    customer: customer.trim(), item: item.trim(), amount: amt, method,
    phone: normalizePhone(phone), status: 'paid', note: ''
  };
  if (method === 'mpesa') {
    if (!sale.phone) return res.status(400).json({ error: 'Enter a valid Safaricom number, e.g. 0712 345 678.' });
    sale.status = 'pending';
    rows.unshift(sale);
    await requestPayment(rows, sale);
  } else {
    rows.unshift(sale);
    save(rows);
  }
  res.json(sale);
});

app.post('/api/sales/:id/resend', async (req, res) => {
  const rows = load();
  const sale = rows.find(s => String(s.id) === req.params.id);
  if (!sale || sale.method !== 'mpesa' || sale.status === 'paid') return res.status(400).json({ error: 'This sale cannot be resent.' });
  await requestPayment(rows, sale);
  res.json(sale);
});

app.post('/api/sales/:id/cancel', (req, res) => {
  const rows = load();
  const sale = rows.find(s => String(s.id) === req.params.id);
  if (!sale || sale.status === 'paid') return res.status(400).json({ error: 'Only unpaid sales can be cancelled.' });
  sale.status = 'cancelled';
  save(rows);
  res.json(sale);
});

// Safaricom calls this after the customer accepts or rejects the prompt
app.post('/api/mpesa/callback', (req, res) => {
  const cb = req.body?.Body?.stkCallback;
  if (cb) {
    const rows = load();
    const sale = rows.find(s => s.checkoutId === cb.CheckoutRequestID);
    if (sale) {
      if (cb.ResultCode === 0) {
        const get = n => cb.CallbackMetadata?.Item?.find(i => i.Name === n)?.Value;
        sale.status = 'paid';
        sale.receipt = get('MpesaReceiptNumber');
        sale.note = '';
      } else {
        sale.status = 'failed';
        sale.note = cb.ResultCode === 1032 ? 'Customer cancelled the prompt.' : cb.ResultDesc;
      }
      save(rows);
    }
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

app.listen(E.PORT || 3000, () => console.log(`Duka running on http://localhost:${E.PORT || 3000}`));
