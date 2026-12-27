# Flower Grid shop

Customers buy on `flower-grid.html`. Stripe takes the payment, and only then does this
worker place the order with Slant 3D, which prints it and ships it to the customer.

```
Buy button ──POST /checkout──▶ worker ──▶ Stripe Checkout (customer pays you)
Stripe ──POST /stripe-webhook──▶ worker ──▶ Slant: draft order ──▶ process (Slant charges your card)
```

Your secret keys live only in Cloudflare, never in the website code.
`test.html` runs the worker against mocked Stripe and Slant. Open it through a local server
to re-run the 80 checks.

## Setup (about 30 minutes)

### 1. Slant 3D (done 2026-09-29)
- The platform "noahtaylor.co" is created, and the Flower Grid STL is uploaded (71.7 mm cube, about 8 h print).
  The IDs are in the table in step 4.
- Still to do: make sure your Slant account has a payment card, since Slant charges it for each order.
- Create a **new** API key for the worker and delete the one that was pasted into chat.
- `slant_setup.py` re-checks the IDs and cost if you ever change the file or filament.

### 2. Price (set 2026-09-29)
**$36 with free US shipping.** The customer pays `PRICE_CENTS × quantity + SHIPPING_CENTS`.
Your costs for one: Slant print $13.42 (PLA White) + Slant shipping $6.47–7.05 + Stripe ≈ $1.34,
which leaves about $14 per vase. For comparison, similar products sell for: 3D-printed lattice vases
on Etsy $19–40, flower frogs $12–45. Note: Slant draft orders can't be cancelled, so don't create
drafts just to check prices.

### 3. Stripe
1. Create an account at https://stripe.com and stay in **Test mode** for now.
2. Developers → API keys → copy the **Secret key** (`sk_test_…`).
3. Settings → Customer emails → turn on **Successful payments**, so customers get a receipt.

### 4. Cloudflare Worker (free plan)
1. https://dash.cloudflare.com → Workers & Pages → Create → Worker. Name it `flower-grid-shop`.
2. **Edit code**, replace everything with `worker.js`, then click **Deploy**.
3. Settings → Variables and Secrets. Add these:

| Name | Type | Value |
|---|---|---|
| `STRIPE_SECRET_KEY` | Secret | `sk_test_…` |
| `STRIPE_WEBHOOK_SECRET` | Secret | from step 5 |
| `SLANT_API_KEY` | Secret | `sl-…` |
| `SLANT_PLATFORM_ID` | Text | `254332f4-efe7-4e2d-af8e-fa1322f33843` |
| `SLANT_FILE_ID` | Text | `21008c7f-b72a-40c6-bcbd-799d4d656f33` (Flower Grid STL) |
| `SLANT_FILAMENT_ID` | Text | `8f598975-6fdd-45a5-80a7-aafaa9b9015e` (PLA White) |
| `PRICE_CENTS` | Text | `3600` = $36 |
| `SHIPPING_CENTS` | Text | `0` = free shipping |
| `SITE_ORIGIN` | Text | `https://noahtaylor.co` |
| `ORDERS_OPEN` | Text | `true` |
| `SLANT_DRAFT_ONLY` | Text | `true` while testing |

4. Copy the worker URL, e.g. `https://flower-grid-shop.<you>.workers.dev`.

### 5. Stripe webhook
Developers → Webhooks → Add endpoint:
- URL: `<worker URL>/stripe-webhook`
- Events: `checkout.session.completed` and `checkout.session.async_payment_succeeded`

Copy the **Signing secret** (`whsec_…`) into `STRIPE_WEBHOOK_SECRET`.

### 6. Connect the page
In `flower-grid.html`, set `const SHOP_API = '<worker URL>';` (no trailing slash).
Until you do, the button says "Orders open soon".

### 7. Test, then go live
**Slant has no test mode.** With `SLANT_DRAFT_ONLY=true`, a paid order only creates a free
draft in your Slant dashboard. Nothing prints and your card isn't charged. Slant won't let
drafts be cancelled, so each test order leaves a draft behind. Keep test orders to one or two.

1. Buy one on the site with Stripe's test card `4242 4242 4242 4242` (any future date, any CVC).
2. Check the draft in Slant: correct address, file and colour.
3. To go live: switch the Stripe keys and webhook to **Live mode** (new `sk_live_…`
   and a new `whsec_…`), then set `SLANT_DRAFT_ONLY` to `false`.

## When something goes wrong
- **Stripe → Webhooks → your endpoint** lists every delivery. A failed delivery is retried
  for 3 days. Retries are safe: the worker finds the existing Slant order by the Stripe
  session id, so it never orders twice.
- **Cloudflare → Worker → Logs** shows each order: `Stripe cs_… -> Slant SLANT_… (status)`.
- If Slant can't charge your card, the webhook fails with that message until you fix
  the card. The customer has already paid you, so fix it promptly.
- To pause sales, set `ORDERS_OPEN` to `false`.

## Etsy orders (built 2026-10-07, polling added 2026-12-07; NOT deployed or tested against real Etsy)

Orders arrive by **hourly polling**, not webhooks: Etsy's `ORDER_PAID` webhook may require
Commercial Access (a slow manual review), while polling needs only a personal app. An hour's
delay is nothing against a 1–2 week processing time.

```
Hourly cron ──▶ Etsy: paid + unshipped receipts ──▶ Slant draft ──▶ process
Hourly cron ──▶ Slant tracking ──▶ POST .../receipts/{id}/tracking on Etsy (Etsy emails the buyer)
```

The webhook endpoint is still there if you ever get Commercial Access: set `ETSY_WEBHOOK_SECRET`
to switch `/etsy-webhook` on, and `ETSY_POLL=false` to stop polling. Both at once is safe — KV
makes fulfilment idempotent, so a webhook and a poll cannot order the same receipt twice.

Only the Flower Grid listing is fulfilled, US addresses only. A KV namespace remembers which receipts
are ordered, so neither a repeated poll nor a retried webhook can order twice. The code follows Etsy's
published docs (receipts endpoints, OAuth refresh, Standard-Webhooks-style signature) but has only been
tested against mocks.

Checked against Etsy's own OpenAPI spec and docs on 2026-12-07:
- **Receipts endpoint.** `GET /v3/application/shops/{shop_id}/receipts`, scope `transactions_r`,
  `limit` max 100, `min_created` in epoch seconds, `was_paid` / `was_shipped` / `was_canceled` booleans,
  response `{count, results}`. Every receipt field the worker reads (`receipt_id`, `is_paid`, `status`,
  `transactions[].listing_id`, `transactions[].quantity`, `country_iso`, the address fields,
  `buyer_email`) exists in the spec under those exact names.
- Webhooks (launched 2025-12-11, paid orders only):
  - **Event name.** The docs say `order.paid`; real deliveries send `ORDER_PAID`. The worker now accepts
    either, so this no longer depends on which one Etsy actually sends.
  - **Payload.** Only `event_type`, `resource_url`, `shop_id` — no order details, which is why the worker
    fetches the receipt itself.
  - **Signature.** `webhook-id` / `webhook-timestamp` / `webhook-signature` headers, HMAC-SHA256 over
    `id.timestamp.rawbody`, key = the base64 after `whsec_`, signature base64 with a `v1,` prefix.
    Matches what the worker implements.
  - **Retries.** Immediately, then 5 s, 5 min, 30 min, 2 h, 5 h, 10 h, 10 h. The portal can also replay
    failed deliveries.
  - **Eligibility.** The docs say webhooks work for "both commercial and personal applications", but the
    launch announcement and the portal instructions only mention commercial apps. This is why polling is
    the default: nothing in the setup below waits on an Etsy review.

### Done on the Etsy side (2026-12-09, renamed 2026-12-10)
Shop **MalleableObjects** (`etsy.com/shop/MalleableObjects`) already existed as NoahTaylorDesign,
dormant since 2018, and was renamed on 2026-12-10. The old URL redirects to the new one, and the
numeric shop id did not change, so nothing below needed updating. The tagline is **"Malleable Objects"**
— with the space, which the shop name itself can't have: Etsy allows only unaccented roman letters and
numbers there, no spaces. Etsy allows **3 more name changes** before they need support approval;
reverting to a previous name is free and doesn't count. "Malleable" and "GoodObjects" are both taken
by other accounts.

Set up in the shop:

- **Logo:** the single-stroke "m" mark, uploaded 2026-12-10. Master is `../logo-malleable.svg`
  (one continuous tangent path, stroke 124, arch and turn radius both 100, turn flush with the
  baseline); `../logo-malleable.png` is the 2000x2000 render that was uploaded. No rasteriser is
  installed on this Mac, so the PNG is generated by `render.py`-style distance-field code rather
  than by converting the SVG — regenerate at other sizes by asking.

- **Production partner:** Slant 3D, Boise ID, shown to buyers as "A 3D printing factory". Declared as
  designing-it-myself / partner-makes-the-finished-product.
- **Shipping profile:** "Flower Grid - free US shipping" — fixed price, free, **United States only**,
  USPS Ground Advantage, ship-from ZIP `83716`.
- **Return policy:** no returns or exchanges; buyers message about problems. The 30-day
  damaged-or-misprinted promise is in the listing description.
- **Listing:** saved as a **DRAFT**, not published. $36, qty 10, all 5 photos, all 13 tags, category
  Vases, made to order, 1–2 week processing, Slant attached as the partner for the listing.

**The IDs for Cloudflare:**

| Variable | Value |
|---|---|
| `ETSY_SHOP_ID` | `15434590` |
| `ETSY_LISTING_ID` | `4636709880` |

Check before publishing: the ship-from ZIP `83716` came from third-party directory listings of Slant's
Boise site, not from Slant. Any Boise-area ZIP gives near-identical delivery estimates, but confirm it
against your Slant paperwork. The photos are 1276x1600 — above Etsy's 1000px minimum, below the 2000px
they recommend for sharp zoom.

### What you need to do
Only you can do step 1 — it hands you secrets that should go straight into Cloudflare without passing
through here. (Entering API keys and tokens into fields isn't something I can do.)

1. **Etsy app.** https://www.etsy.com/developers/register → create an app → note its **keystring**.
   A personal app is enough; don't request Commercial Access. Do the OAuth consent once for your own
   shop with scopes `transactions_r transactions_w` and keep the **refresh token** — it is single-use,
   so the worker stores the rotated one in KV and this value only seeds the first refresh.
2. **Cloudflare.** Storage → KV → create a namespace, then Worker → Settings → Bindings → add a KV
   binding named `STATE`. Add secrets `ETSY_API_KEY` (the keystring) and `ETSY_REFRESH_TOKEN`, and
   variables `ETSY_SHOP_ID` = `15434590` and `ETSY_LISTING_ID` = `4636709880`. Leave
   `ETSY_WEBHOOK_SECRET` unset.
3. **Cron trigger.** Worker → Settings → Triggers → Cron Triggers → add `0 * * * *` (hourly), if the
   tracking cron isn't already there. This is what fetches orders now, so without it nothing ships.
4. Paste the updated `worker.js` into the Cloudflare editor and deploy.
5. **Publish the listing** once you've reviewed the draft and the worker is live.

Then test with `SLANT_DRAFT_ONLY=true` and one real Etsy order (buy it yourself from a second account,
or wait for the first real one). Within an hour the worker log should show
`Etsy receipt … -> draft-only: left SLANT_… unprocessed`, and a matching draft should appear in your
Slant dashboard with the buyer's address. Check the address, file and colour, then set
`SLANT_DRAFT_ONLY=false` to let it actually print. Tracking posts only while `TRACKING_EMAILS=true`;
otherwise the hourly run just logs a dry run.

Worth knowing about the poll:
- It looks back 30 days and only at receipts Etsy reports as **paid and not yet shipped**, so it never
  walks your whole order history.
- A receipt stays "unshipped" until tracking is posted, so an order that is still printing is re-seen
  every hour. KV makes that a no-op (and a way to recover an order that stalled half-way).
- A receipt that Etsy reports as cancelled, fully refunded or partially refunded is never printed, even
  though it still counts as paid. The poll filters them out and `etsyFulfil` refuses them again.
- Non-US orders are logged and left alone, never ordered — Slant is US-only here. Use the listing's
  US-only shipping profile so they don't arrive in the first place.
- One broken receipt is skipped and retried next hour; it never blocks the others.
