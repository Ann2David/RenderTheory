// Paystack calls this after a payment. No keys are written here: they are set in Netlify's environment variables.
import crypto from 'node:crypto';

const PRICES = { 'Online Class': 100, 'One-on-One Mentorship': 250000 };

export default async (req) => {
  const { PAYSTACK_SECRET_KEY, BREVO_API_KEY, SENDER_EMAIL } = process.env;
  if (!PAYSTACK_SECRET_KEY || !BREVO_API_KEY || !SENDER_EMAIL) return new Response('Missing settings', { status: 500 });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  // Only accept messages signed by Paystack
  const body = await req.text();
  const expected = crypto.createHmac('sha512', PAYSTACK_SECRET_KEY).update(body).digest('hex');
  if (req.headers.get('x-paystack-signature') !== expected) {
    console.warn('Invalid signature: check PAYSTACK_SECRET_KEY');
    return new Response('Invalid signature', { status: 401 });
  }

  const { event, data } = JSON.parse(body);
  if (event !== 'charge.success') return new Response('Ignored');

  const fields = data.metadata?.custom_fields || [];
  const get = (label) => fields.find((f) => f.display_name === label)?.value || '';
  const plan = get('Plan');
  const paid = (data.requested_amount || data.amount) / 100;

  // Do not confirm a payment that is less than the plan price
  if (!PRICES[plan] || data.currency !== 'NGN' || paid < PRICES[plan]) {
    console.warn('Check this payment by hand:', data.reference, plan, paid);
    return new Response('Amount does not match');
  }

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': BREVO_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({
      sender: { name: 'Render Theory Academy', email: SENDER_EMAIL },
      to: [{ email: data.customer.email }],
      bcc: [{ email: SENDER_EMAIL }],
      subject: 'Payment confirmed: Render Theory Academy',
      textContent: `Hello ${get('Full name')},

We have received your payment of N${paid.toLocaleString('en-NG')} for the ${plan}.
Reference: ${data.reference}

The next class starts on 9th January.

Join the class WhatsApp group now:
https://chat.whatsapp.com/KnFDZaswIWQ3RwJl6p56Tp?s=cl&p=i&iam=2

Questions? Chat with us: https://wa.me/2349024893604

Render Theory Academy`,
    }),
  });
  // A failure status makes Paystack try again later
  if (!res.ok) { console.error('Email failed', res.status, await res.text()); return new Response('Email failed', { status: 500 }); }
  console.log('Email accepted by Brevo', data.reference);
  return new Response('OK');
};
