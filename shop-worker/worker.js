// Flower Grid shop — Cloudflare Worker
//
// Customer flow:
//   flower-grid.html  --POST /checkout-->  Stripe Checkout (customer pays you)
//   Stripe  --POST /stripe-webhook-->  this worker  --> Slant 3D: draft order, then process it
//
// Slant charges YOUR Slant account when an order is processed, so an order is only
// sent to Slant after Stripe confirms the customer has paid.
//
// Secrets (Cloudflare dashboard > Worker > Settings > Variables and Secrets):
//   STRIPE_SECRET_KEY      sk_test_... / sk_live_...
//   STRIPE_WEBHOOK_SECRET  whsec_...   (from the Stripe webhook endpoint you create)
//   SLANT_API_KEY          sl-...
// Plain variables:
//   SLANT_PLATFORM_ID      uuid of your Slant platform
//   SLANT_FILE_ID          publicFileServiceId of the Flower Grid STL on Slant
//   SLANT_FILAMENT_ID      publicId of the filament (white PLA); blank = Slant default
//   PRICE_CENTS            e.g. 3600 for $36.00
//   SHIPPING_CENTS         flat shipping charged to the customer; 0 = free shipping
//   SITE_ORIGIN            https://noahtaylor.co
//   ORDERS_OPEN            "true" to accept orders
//   SLANT_DRAFT_ONLY       "true" = create Slant drafts but never process (charge) them.
//                          Slant has no test mode, so keep this on while using Stripe test keys.
//
// Etsy orders (optional; all of it is off until ETSY_API_KEY/SHOP_ID/LISTING_ID and STATE are set):
//   Hourly: paid, unshipped receipts  -->  this worker  --> Slant: draft order, then process it
//   Hourly: when Slant has tracking, it is posted back to the Etsy receipt (Etsy emails the buyer).
//   Polling is the main intake path, because Etsy's ORDER_PAID webhook may need a commercial app
//   while polling needs only a personal one. /etsy-webhook still works if you do get webhooks:
//   set ETSY_WEBHOOK_SECRET to enable it, and ETSY_POLL="false" to stop polling as well.
//   ETSY_API_KEY           secret, the app's "keystring" (also the OAuth client_id)
//   ETSY_WEBHOOK_SECRET    secret, whsec_... from Etsy's webhook portal. Optional; without it the
//                          /etsy-webhook endpoint stays off and orders arrive by the hourly poll.
//   ETSY_POLL              "false" to turn the hourly order poll off. Anything else = on.
//   ETSY_REFRESH_TOKEN     secret, seeds the OAuth login (scopes transactions_r transactions_w). After the
//                          first refresh the newest token is kept in KV, so this is only the starting point.
//   ETSY_SHOP_ID           numeric shop id
//   ETSY_LISTING_ID        numeric id of the Flower Grid listing (other listings are ignored)
//   Endpoints and fields below were checked against Etsy's OpenAPI spec on 2026-12-07:
//   GET /v3/application/shops/{shop_id}/receipts (scope transactions_r, limit max 100,
//   min_created in epoch seconds, was_paid/was_shipped/was_canceled booleans).
//   STATE                  KV namespace binding: remembers which receipts are ordered/tracked + OAuth tokens
//
// Order-status emails (hourly Cron Trigger -> scheduled()):
//   RESEND_API_KEY         secret, re_...  (resend.com, domain noahtaylor.co verified)
//   EMAIL_FROM             e.g. Noah Taylor <orders@noahtaylor.co>
//   EMAIL_REPLY_TO         where customer replies go
//   TRACKING_EMAILS        "true" to send; anything else = dry run (logs only)

const STRIPE_API = 'https://api.stripe.com/v1';
const STRIPE_VERSION = '2024-06-20'; // pinned so session.shipping_details has a known shape
const SLANT_API = 'https://slant3dapi.com/v2/api';
const MAX_QTY = 10;
const PRODUCT = {
  name: 'Flower Grid',
  description: 'Lattice vase by Noah Taylor. 3D printed to order.',
  image: 'https://noahtaylor.co/thumb-flower-grid.jpg',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    try {
      if (request.method === 'GET' && url.pathname === '/config') {
        return json(publicConfig(env), 200, cors);
      }
      if (request.method === 'POST' && url.pathname === '/checkout') {
        return await createCheckout(request, env, cors);
      }
      if (request.method === 'POST' && url.pathname === '/stripe-webhook') {
        return await stripeWebhook(request, env);
      }
      if (request.method === 'POST' && url.pathname === '/etsy-webhook') {
        return await etsyWebhook(request, env);
      }
      return json({ error: 'Not found' }, 404, cors);
    } catch (err) {
      console.error(err && err.stack || err);
      return json({ error: 'Something went wrong. Please try again.' }, 500, cors);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(trackOrders(env).catch(err => console.error('trackOrders', err && err.stack || err)));
    if (etsyConfigured(env)) {
      // Intake first, so an order placed in the last hour can also get its tracking posted below.
      // Tracking runs even if the poll failed: the two don't depend on each other.
      ctx.waitUntil((async () => {
        try { await pollEtsy(env); } catch (err) { console.error('pollEtsy', err && err.stack || err); }
        try { await trackEtsy(env); } catch (err) { console.error('trackEtsy', err && err.stack || err); }
      })());
    }
  },
};

/* ── Storefront ─────────────────────────────────────────────────────────── */

export function publicConfig(env) {
  const price = int(env.PRICE_CENTS);
  return {
    open: env.ORDERS_OPEN === 'true' && price > 0,
    priceCents: price,
    shippingCents: int(env.SHIPPING_CENTS),
    maxQuantity: MAX_QTY,
    currency: 'usd',
  };
}

async function createCheckout(request, env, cors) {
  const cfg = publicConfig(env);
  if (!cfg.open) return json({ error: 'Orders are closed right now.' }, 403, cors);

  let body = {};
  try { body = await request.json(); } catch (_) { /* empty body = qty 1 */ }
  const quantity = int(body.quantity ?? 1);
  if (quantity < 1 || quantity > MAX_QTY) {
    return json({ error: `Quantity must be between 1 and ${MAX_QTY}.` }, 400, cors);
  }

  const site = env.SITE_ORIGIN.replace(/\/$/, '');
  const params = {
    mode: 'payment',
    'line_items[0][quantity]': quantity,
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': cfg.priceCents,
    'line_items[0][price_data][product_data][name]': PRODUCT.name,
    'line_items[0][price_data][product_data][description]': PRODUCT.description,
    'line_items[0][price_data][product_data][images][0]': PRODUCT.image,
    'shipping_address_collection[allowed_countries][0]': 'US',
    'shipping_options[0][shipping_rate_data][type]': 'fixed_amount',
    'shipping_options[0][shipping_rate_data][display_name]': cfg.shippingCents ? 'Standard shipping' : 'Free shipping',
    'shipping_options[0][shipping_rate_data][fixed_amount][amount]': cfg.shippingCents,
    'shipping_options[0][shipping_rate_data][fixed_amount][currency]': 'usd',
    'metadata[product]': 'flower-grid',
    'metadata[quantity]': quantity,
    'payment_intent_data[metadata][product]': 'flower-grid',
    success_url: `${site}/flower-grid.html?order=success`,
    cancel_url: `${site}/flower-grid.html?order=cancelled#order`,
  };

  const session = await stripe(env, 'POST', '/checkout/sessions', params);
  return json({ url: session.url }, 200, cors);
}

/* ── Fulfilment ─────────────────────────────────────────────────────────── */

async function stripeWebhook(request, env) {
  const raw = await request.text();
  const ok = await verifyStripeSignature(raw, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET);
  if (!ok) return new Response('Bad signature', { status: 400 });

  const event = JSON.parse(raw);
  if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') {
    return new Response('Ignored', { status: 200 });
  }

  // Re-read the session from Stripe rather than trusting the payload's shape.
  const session = await stripe(env, 'GET', `/checkout/sessions/${encodeURIComponent(event.data.object.id)}`);
  if (session.metadata?.product !== 'flower-grid') return new Response('Not ours', { status: 200 });
  if (session.payment_status !== 'paid') return new Response('Awaiting payment', { status: 200 });

  // A non-2xx response makes Stripe retry for up to 3 days, which is what we want if Slant is down.
  const order = await fulfil(session, env);
  console.log(`Stripe ${session.id} -> Slant ${order.publicId} (${order.status})`);
  return new Response('OK', { status: 200 });
}

export async function fulfil(session, env) {
  // Idempotent: the Slant order id is recorded on the Stripe PaymentIntent, so a retried
  // webhook reuses that order instead of creating (and paying for) a second one.
  // (Slant's ownerId can't do this: the API accepts it but never stores or filters by it.)
  const piPath = `/payment_intents/${encodeURIComponent(session.payment_intent)}`;
  const pi = await stripe(env, 'GET', piPath);
  let order;
  if (pi.metadata?.slant_order) {
    const found = await slant(env, 'GET', `/orders/${encodeURIComponent(pi.metadata.slant_order)}`);
    order = found.data.order || found.data;
  } else {
    const draft = await slant(env, 'POST', '/orders', slantOrderBody(session, env));
    order = draft.data.order;
    await stripe(env, 'POST', piPath, { 'metadata[slant_order]': order.publicId });
  }
  if (env.SLANT_DRAFT_ONLY === 'true') {
    console.log(`Draft-only mode: left ${order.publicId} unprocessed (print $${order.printingCost}, shipping $${order.deliveryCost})`);
    return order;
  }
  if (order.status === 'DRAFT' || order.status === 'PAYMENT_ERROR') {
    const processed = await slant(env, 'POST', `/orders/${encodeURIComponent(order.publicId)}`);
    // Slant returns the processed order directly under data (not data.order as the spec says)
    order = processed.data?.order || processed.data || order;
  }
  // Slant couldn't charge your card: fail so Stripe keeps retrying and flags the webhook.
  if (order.status === 'PAYMENT_ERROR') {
    throw new Error(`Slant could not charge your account for ${order.publicId} — check the card on your Slant account`);
  }
  return order;
}

export function slantOrderBody(session, env) {
  const ship = session.shipping_details || session.collected_information?.shipping_details;
  if (!ship?.address) throw new Error(`Session ${session.id} has no shipping address`);
  const a = ship.address;
  const item = {
    type: 'PRINT',
    quantity: int(session.metadata.quantity) || 1,
    publicFileServiceId: env.SLANT_FILE_ID,
  };
  if (env.SLANT_FILAMENT_ID) item.filamentId = env.SLANT_FILAMENT_ID;

  const address = {
    name: ship.name,
    line1: a.line1,
    city: a.city,
    state: a.state,
    zip: a.postal_code,
    country: a.country || 'US',
  };
  if (a.line2) address.line2 = a.line2;

  return {
    platformId: env.SLANT_PLATFORM_ID,
    customer: { details: { email: session.customer_details?.email, address } },
    items: [item],
  };
}

/* ── Stripe signature (https://docs.stripe.com/webhooks#verify-manually) ── */

export async function verifyStripeSignature(payload, header, secret, toleranceSec = 300, now = Date.now()) {
  if (!header || !secret) return false;
  const parts = header.split(',').map(p => p.split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !sigs.length) return false;
  if (Math.abs(now / 1000 - Number(t)) > toleranceSec) return false;

  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`));
  const expected = [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, '0')).join('');
  return sigs.some(s => timingSafeEqual(s, expected));
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ── Order-status emails ─────────────────────────────────────────────────
   Every hour: look at recent paid Flower Grid payments in Stripe, read each one's
   Slant order, and email the customer when it reaches a new stage. Stages already
   emailed are recorded on the PaymentIntent (metadata.notified), so nothing is sent twice. */

export const STAGES = ['production', 'shipped', 'delivered'];
const PRODUCTION = ['PRINTING', 'ITEMS_ON_SHELF', 'POST_PROCESSING', 'COMPLETED', 'AWAITING_SHIPMENT', 'SHIPPED', 'DELIVERED'];
const MAX_AGE_DAYS = 60;

export function orderStage(order) {
  const f = order.fulfillment || {};
  const tracking = trackingOf(order);
  const fs = String(f.status || '').toUpperCase();
  const ps = String(f.providerStatus || '').toUpperCase();
  if (order.status === 'DELIVERED' || fs === 'DELIVERED' || ps === 'DELIVERED') return 'delivered';
  if (tracking && (order.status === 'SHIPPED' || fs === 'SHIPPED' || order.status === 'AWAITING_SHIPMENT')) return 'shipped';
  if (PRODUCTION.includes(order.status)) return 'production';
  return null;
}

export function trackingOf(order) {
  const f = order.fulfillment || {};
  return (f.trackingNumbers && f.trackingNumbers[0]) || f.trackingNumber || '';
}

export function trackingUrl(n) {
  if (/^9\d{19,25}$/.test(n)) return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`;
  if (/^1Z[0-9A-Z]{16}$/i.test(n)) return `https://www.ups.com/track?tracknum=${n}`;
  if (/^\d{12}$|^\d{15}$/.test(n)) return `https://www.fedex.com/fedextrack/?trknbr=${n}`;
  return `https://www.google.com/search?q=${encodeURIComponent('track package ' + n)}`;
}

export async function trackOrders(env) {
  const since = Math.floor(Date.now() / 1000) - MAX_AGE_DAYS * 86400;
  const list = await stripe(env, 'GET', `/payment_intents?limit=100&created[gte]=${since}`);
  const pending = (list.data || []).filter(pi =>
    pi.status === 'succeeded' && pi.metadata?.product === 'flower-grid' && pi.metadata?.slant_order &&
    !(pi.metadata.notified || '').split(',').includes('delivered'));

  const results = [];
  for (const pi of pending) {
    try {
      results.push(await trackOne(pi, env));
    } catch (err) {
      console.error(`tracking ${pi.id}`, err && err.stack || err);   // one bad order never blocks the rest
    }
  }
  return results;
}

async function trackOne(pi, env) {
  const got = await slant(env, 'GET', `/orders/${encodeURIComponent(pi.metadata.slant_order)}`);
  const order = got.data?.order || got.data;
  const stage = orderStage(order);
  const done = (pi.metadata.notified || '').split(',').filter(Boolean);
  if (!stage || done.includes(stage)) return { pi: pi.id, stage, sent: null };

  const live = env.TRACKING_EMAILS === 'true';
  const msg = emailFor(stage, order, env);
  if (!live) {
    console.log(`DRY RUN, would email ${msg.to} "${msg.subject}" (${order.publicId} ${order.status})`);
    return { pi: pi.id, stage, sent: null };
  }

  // Never email twice: record the stage on the payment BEFORE sending. If recording fails,
  // nothing is sent this hour. If sending fails, the record is rolled back so it retries.
  // Worst case is one missed email, never a repeated one.
  const upTo = STAGES.slice(0, STAGES.indexOf(stage) + 1);   // no "in production" email once it has shipped
  const notified = [...new Set([...done, ...upTo])].join(',');
  const piPath = `/payment_intents/${encodeURIComponent(pi.id)}`;
  await stripe(env, 'POST', piPath, { 'metadata[notified]': notified });
  try {
    await sendEmail(env, msg, `${pi.id}-${stage}`);
  } catch (err) {
    await stripe(env, 'POST', piPath, { 'metadata[notified]': done.join(',') }).catch(() => {});
    throw err;
  }
  console.log(`Emailed ${msg.to} "${msg.subject}" (${order.publicId} ${order.status})`);
  return { pi: pi.id, stage, sent: msg.to };
}

export function emailFor(stage, order, env) {
  const d = order.customer?.details || {};
  const first = String(d.address?.name || '').trim().split(/\s+/)[0] || 'there';
  const tracking = trackingOf(order);
  const contact = env.EMAIL_REPLY_TO || 'noahjtaylor42@gmail.com';
  const copy = {
    production: {
      subject: 'Your Flower Grid is being made',
      lines: ['Your Flower Grid is now in production. It’s 3D printed to order, so it’s being made just for you.',
              'I’ll email you again with tracking as soon as it ships.'],
    },
    shipped: {
      subject: 'Your Flower Grid has shipped',
      lines: ['Good news: your Flower Grid is on its way.',
              tracking ? `Tracking number: ${tracking}` : 'Tracking details will follow shortly.'],
      button: tracking ? { label: 'Track your package', href: trackingUrl(tracking) } : null,
    },
    delivered: {
      subject: 'Your Flower Grid has arrived',
      lines: ['Your Flower Grid has been delivered. I hope you enjoy filling it.',
              `If anything arrived damaged or misprinted, reply to this email with a photo within 30 days and I’ll make it right.`],
    },
  }[stage];

  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const btn = copy.button
    ? `<p style="margin:28px 0"><a href="${esc(copy.button.href)}" style="background:#111;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:14px;display:inline-block">${esc(copy.button.label)}</a></p>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;background:#f5f5f7;font-family:Helvetica,Arial,sans-serif;color:#1d1d1f">
<div style="max-width:520px;margin:0 auto;padding:32px 20px">
<div style="background:#fff;border-radius:14px;padding:32px 28px">
<img src="https://noahtaylor.co/thumb-flower-grid.jpg" alt="Flower Grid" width="464" style="width:100%;height:auto;border-radius:10px;display:block;margin-bottom:24px">
<p style="font-size:16px;margin:0 0 14px">Hi ${esc(first)},</p>
${copy.lines.map(l => `<p style="font-size:15px;line-height:1.6;margin:0 0 12px">${esc(l)}</p>`).join('')}
${btn}
<p style="font-size:15px;line-height:1.6;margin:20px 0 0">Noah</p>
</div>
<p style="font-size:12px;color:#86868b;text-align:center;margin:18px 0 0">Questions? Just reply, or email ${esc(contact)}.<br>
<a href="https://noahtaylor.co/shop-policies.html" style="color:#86868b">Shipping &amp; returns</a></p>
</div></body></html>`;
  const text = [`Hi ${first},`, '', ...copy.lines, ...(copy.button ? ['', `${copy.button.label}: ${copy.button.href}`] : []),
                '', 'Noah', '', `Questions? Reply or email ${contact}.`].join('\n');
  return { to: d.email, subject: copy.subject, html, text };
}

async function sendEmail(env, msg, idempotencyKey) {
  if (!msg.to) throw new Error('order has no customer email');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,          // Resend refuses a second send with the same key
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM, to: [msg.to], reply_to: env.EMAIL_REPLY_TO || undefined,
      subject: msg.subject, html: msg.html, text: msg.text,
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

/* ── Etsy orders ─────────────────────────────────────────────────────────
   Etsy sends a signed ORDER_PAID webhook; we fetch the receipt from Etsy (never trusting the
   payload for addresses), send it to Slant, and remember the receipt in KV so a retried webhook
   never orders twice. Only the Flower Grid listing is fulfilled. Etsy emails the buyer itself
   when we post tracking, so there is no Resend email on this path. */

const ETSY_API = 'https://api.etsy.com/v3/application';
const ETSY_TOKEN_URL = 'https://api.etsy.com/v3/public/oauth/token';
const ETSY_MAX_AGE_DAYS = 60;
const ETSY_POLL_DAYS = 30;      // how far back the order poll looks; bounds the work after an outage
const ETSY_POLL_LIMIT = 100;    // Etsy's maximum page size for getShopReceipts
const ETSY_POLL_MAX_PAGES = 5;  // a stop, so a surprise never turns into an endless loop

// Etsy signs like Standard Webhooks: HMAC-SHA256 over `${webhook-id}.${webhook-timestamp}.${raw body}`,
// key = base64-decoded part of the secret after "whsec_", signature header = "v1,<base64>" (possibly several, space separated).
export async function verifyEtsySignature(raw, headers, secret, toleranceSec = 300, now = Date.now()) {
  const id = headers.get('webhook-id'), ts = headers.get('webhook-timestamp'), sig = headers.get('webhook-signature');
  if (!id || !ts || !sig || !secret) return false;
  if (!Number.isFinite(Number(ts)) || Math.abs(now / 1000 - Number(ts)) > toleranceSec) return false;
  let keyBytes;
  try { keyBytes = Uint8Array.from(atob(secret.replace(/^whsec_/, '')), c => c.charCodeAt(0)); } catch (_) { return false; }
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${raw}`));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return sig.split(' ').some(part => timingSafeEqual(part.replace(/^v1,/, ''), expected));
}

async function etsyWebhook(request, env) {
  if (!env.ETSY_WEBHOOK_SECRET) return new Response('Etsy not configured', { status: 404 });
  const raw = await request.text();
  if (!(await verifyEtsySignature(raw, request.headers, env.ETSY_WEBHOOK_SECRET))) {
    return new Response('Bad signature', { status: 400 });
  }
  const event = JSON.parse(raw);
  // Etsy's docs show "order.paid" but real deliveries send "ORDER_PAID". Accept either spelling.
  if (String(event.event_type || '').toLowerCase().replace(/_/g, '.') !== 'order.paid') {
    return new Response('Ignored', { status: 200 });
  }

  // The URL comes from a signed payload, but build our own from the ids anyway.
  const m = String(event.resource_url || '').match(/\/shops\/(\d+)\/receipts\/(\d+)\/?$/);
  if (!m || m[1] !== String(env.ETSY_SHOP_ID)) return new Response('Not our shop', { status: 200 });

  const result = await etsyFulfil(m[2], env);
  console.log(`Etsy receipt ${m[2]} -> ${result.note}`);
  return new Response('OK', { status: 200 });
}

export async function etsyFulfil(receiptId, env) {
  if (!env.STATE) throw new Error('KV binding STATE is missing; needed so Etsy retries cannot order twice');
  const key = `etsy:receipt:${receiptId}`;
  const prior = JSON.parse((await env.STATE.get(key)) || 'null');
  if (prior?.slant) {
    // Already drafted. Only act if an earlier attempt stopped before Slant was paid (a draft left behind).
    if (env.SLANT_DRAFT_ONLY === 'true') return { note: 'already ordered' };
    const found = await slant(env, 'GET', `/orders/${encodeURIComponent(prior.slant)}`);
    let order = found.data?.order || found.data;
    if (order.status !== 'DRAFT' && order.status !== 'PAYMENT_ERROR') return { note: 'already ordered' };
    const processed = await slant(env, 'POST', `/orders/${encodeURIComponent(order.publicId)}`);
    order = processed.data?.order || processed.data || order;
    if (order.status === 'PAYMENT_ERROR') throw new Error(`Slant could not charge your account for ${order.publicId} — check the card on your Slant account`);
    return { note: `Slant ${order.publicId} (${order.status})` };
  }
  // A fresh claim means another delivery of this webhook is mid-flight; an old one means it died.
  if (prior?.claimed && Date.now() - prior.claimed < 5 * 60000) throw new Error(`Etsy receipt ${receiptId} is being ordered by another delivery; Etsy will retry`);

  const receipt = await etsy(env, 'GET', `/shops/${encodeURIComponent(env.ETSY_SHOP_ID)}/receipts/${encodeURIComponent(receiptId)}`);
  if (!receipt.is_paid) return { note: 'not paid yet' };
  // A receipt can be paid and still cancelled or refunded. Printing one of those costs real money.
  const status = String(receipt.status || '').toLowerCase();
  if (status === 'canceled' || status.includes('refunded')) {
    console.error(`Etsy receipt ${receiptId} is "${receipt.status}"; not printing it.`);
    return { note: `${receipt.status}, not ordered` };
  }
  const lines = (receipt.transactions || []).filter(t => String(t.listing_id) === String(env.ETSY_LISTING_ID));
  if (!lines.length) return { note: 'no Flower Grid in this order' };
  if (lines.length !== (receipt.transactions || []).length) {
    // A mixed basket: we would only ship our part and Etsy would show the whole receipt as shipped.
    console.error(`Etsy receipt ${receiptId} mixes other listings; fulfilling Flower Grid lines only`);
  }
  const quantity = lines.reduce((n, t) => n + (int(t.quantity) || 1), 0);
  if (quantity > MAX_QTY) throw new Error(`Etsy receipt ${receiptId} wants ${quantity}; the limit is ${MAX_QTY}`);
  if (String(receipt.country_iso || 'US').toUpperCase() !== 'US') {
    // Non-retryable: retrying cannot fix it. Log loudly instead of failing forever.
    console.error(`Etsy receipt ${receiptId} ships to ${receipt.country_iso}; Slant is US-only here. Handle by hand.`);
    return { note: 'non-US address, left for manual handling' };
  }

  // Claim before ordering so a concurrent retry sees it; release on failure so Etsy's retry can try again.
  await env.STATE.put(key, JSON.stringify({ claimed: Date.now() }));
  try {
    const draft = await slant(env, 'POST', '/orders', slantOrderBodyEtsy(receipt, quantity, env));
    let order = draft.data.order;
    await env.STATE.put(key, JSON.stringify({ slant: order.publicId, created: Date.now(), tracked: false }));
    if (env.SLANT_DRAFT_ONLY === 'true') return { note: `draft-only: left ${order.publicId} unprocessed` };
    if (order.status === 'DRAFT' || order.status === 'PAYMENT_ERROR') {
      const processed = await slant(env, 'POST', `/orders/${encodeURIComponent(order.publicId)}`);
      order = processed.data?.order || processed.data || order;
    }
    if (order.status === 'PAYMENT_ERROR') {
      throw new Error(`Slant could not charge your account for ${order.publicId} — check the card on your Slant account`);
    }
    return { note: `Slant ${order.publicId} (${order.status})` };
  } catch (err) {
    const saved = JSON.parse((await env.STATE.get(key)) || '{}');
    // If the draft exists we keep the record so a retry processes it instead of drafting a second one.
    if (!saved.slant) await env.STATE.delete(key);
    throw err;
  }
}

export function slantOrderBodyEtsy(receipt, quantity, env) {
  if (!receipt.first_line || !receipt.city || !receipt.zip) throw new Error(`Etsy receipt ${receipt.receipt_id} has no shipping address`);
  const address = {
    name: receipt.name,
    line1: receipt.first_line,
    city: receipt.city,
    state: receipt.state,
    zip: receipt.zip,
    country: String(receipt.country_iso || 'US').toUpperCase(),
  };
  if (receipt.second_line) address.line2 = receipt.second_line;
  const item = { type: 'PRINT', quantity, publicFileServiceId: env.SLANT_FILE_ID };
  if (env.SLANT_FILAMENT_ID) item.filamentId = env.SLANT_FILAMENT_ID;
  return {
    platformId: env.SLANT_PLATFORM_ID,
    customer: { details: { email: receipt.buyer_email || undefined, address } },
    items: [item],
  };
}

export function carrierOf(n) {
  if (/^1Z[0-9A-Z]{16}$/i.test(n)) return 'ups';
  if (/^\d{12}$|^\d{15}$/.test(n)) return 'fedex';
  return 'usps';
}

export function etsyConfigured(env) {
  return !!(env.ETSY_API_KEY && env.ETSY_SHOP_ID && env.ETSY_LISTING_ID && env.STATE);
}

// Hourly: find paid, unshipped Etsy receipts and fulfil them. This is the main order intake.
// etsyFulfil() is idempotent through KV, so re-seeing a receipt every hour costs one KV read and
// cannot order twice. A receipt stays unshipped until trackEtsy() posts tracking, so an order that
// is still printing keeps coming back here — which is also how a half-finished order gets retried.
export async function pollEtsy(env) {
  if (!etsyConfigured(env) || env.ETSY_POLL === 'false') return [];
  const minCreated = Math.floor((Date.now() - ETSY_POLL_DAYS * 86400000) / 1000);
  const results = [];
  for (let page = 0; page < ETSY_POLL_MAX_PAGES; page++) {
    const query = new URLSearchParams({
      was_paid: 'true', was_shipped: 'false', was_canceled: 'false', min_created: String(minCreated),
      limit: String(ETSY_POLL_LIMIT), offset: String(page * ETSY_POLL_LIMIT),
    });
    const res = await etsy(env, 'GET', `/shops/${encodeURIComponent(env.ETSY_SHOP_ID)}/receipts?${query}`);
    const receipts = res.results || [];
    for (const receipt of receipts) {
      const receiptId = receipt.receipt_id;
      if (receiptId == null) continue;
      try {
        const result = await etsyFulfil(String(receiptId), env);
        // 'already ordered' is the normal state of a printing order; don't log it every hour.
        if (result.note !== 'already ordered') {
          console.log(`Etsy receipt ${receiptId} -> ${result.note}`);
          results.push({ receiptId: String(receiptId), note: result.note });
        }
      } catch (err) {
        // One unfulfillable order must not stop the others; the next run tries it again.
        console.error(`etsy poll receipt ${receiptId}`, err && err.message || err);
      }
    }
    if (receipts.length < ETSY_POLL_LIMIT) break;
  }
  return results;
}

// Hourly: post Slant tracking to the Etsy receipt (Etsy then marks it shipped and emails the buyer).
export async function trackEtsy(env) {
  if (!env.STATE) return [];
  const list = await env.STATE.list({ prefix: 'etsy:receipt:' });
  const cutoff = Date.now() - ETSY_MAX_AGE_DAYS * 86400000;
  const results = [];
  for (const { name } of list.keys) {
    try {
      const rec = JSON.parse((await env.STATE.get(name)) || '{}');
      if (!rec.slant || rec.tracked || (rec.created && rec.created < cutoff)) continue;
      const got = await slant(env, 'GET', `/orders/${encodeURIComponent(rec.slant)}`);
      const order = got.data?.order || got.data;
      const tracking = trackingOf(order);
      const stage = orderStage(order);
      if (!tracking || (stage !== 'shipped' && stage !== 'delivered')) continue;
      const receiptId = name.slice('etsy:receipt:'.length);
      if (env.TRACKING_EMAILS !== 'true') {
        console.log(`DRY RUN, would post tracking ${tracking} to Etsy receipt ${receiptId}`);
        continue;
      }
      // Record first: Etsy emails the buyer on every tracking post, so never risk posting twice.
      await env.STATE.put(name, JSON.stringify({ ...rec, tracked: true, tracking }));
      try {
        await etsy(env, 'POST', `/shops/${encodeURIComponent(env.ETSY_SHOP_ID)}/receipts/${encodeURIComponent(receiptId)}/tracking`,
          { tracking_code: tracking, carrier_name: carrierOf(tracking), send_bcc: false });
      } catch (err) {
        await env.STATE.put(name, JSON.stringify({ ...rec, tracked: false }));
        throw err;
      }
      results.push({ receiptId, tracking });
    } catch (err) {
      console.error(`etsy tracking ${name}`, err && err.stack || err);
    }
  }
  return results;
}

// Etsy's access token lasts an hour. The refresh token is replaced on every refresh, so the newest one lives in KV.
async function etsyToken(env) {
  const saved = JSON.parse((await env.STATE.get('etsy:oauth')) || '{}');
  if (saved.access && saved.expires > Date.now() + 60000) return saved.access;
  const res = await fetch(ETSY_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token', client_id: env.ETSY_API_KEY,
      refresh_token: saved.refresh || env.ETSY_REFRESH_TOKEN,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`Etsy token refresh ${res.status}: ${data.error_description || data.error || ''}`);
  await env.STATE.put('etsy:oauth', JSON.stringify({
    access: data.access_token, refresh: data.refresh_token || saved.refresh || env.ETSY_REFRESH_TOKEN,
    expires: Date.now() + (int(data.expires_in) || 3600) * 1000,
  }));
  return data.access_token;
}

async function etsy(env, method, path, body) {
  const res = await fetch(ETSY_API + path, {
    method,
    headers: {
      'x-api-key': env.ETSY_API_KEY,
      Authorization: `Bearer ${await etsyToken(env)}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Etsy ${method} ${path} ${res.status}: ${data.error || JSON.stringify(data)}`);
  return data;
}

/* ── API helpers ────────────────────────────────────────────────────────── */

async function stripe(env, method, path, params) {
  const res = await fetch(STRIPE_API + path, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Stripe-Version': STRIPE_VERSION,
      ...(params ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: params ? new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Stripe ${method} ${path} ${res.status}: ${data.error?.message}`);
  return data;
}

async function slant(env, method, path, body) {
  const res = await fetch(SLANT_API + path, {
    method,
    headers: {
      Authorization: `Bearer ${env.SLANT_API_KEY}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(`Slant ${method} ${path} ${res.status}: ${data.message || JSON.stringify(data)}`);
  }
  return data;
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = [env.SITE_ORIGIN, 'https://www.noahtaylor.co', 'http://localhost:8777'];
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : env.SITE_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function json(data, status, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function int(v) { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; }
