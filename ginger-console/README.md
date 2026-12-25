# Ginger console

Send a gcode file to the Ginger over the network, and watch it print. One page,
one address, no slicer in the way.

The Ginger runs Klipper — its gcode is full of `SET_PRESSURE_ADVANCE`,
`SET_VELOCITY_LIMIT` and a named `mixing_stepper`, which only Klipper speaks.
That means it already serves **Moonraker**, the HTTP API the stock app talks to.
This console talks to the same API, so nothing is being worked around or
reverse-engineered: it is the documented front door, with a different door
handle.

Python 3 standard library only. No pip, no node, no build step.

---

## What the operator sees

- **Job** — the file, how far through, elapsed and remaining, current height.
  Remaining is measured from the machine's own pace rather than taken from a
  slicer estimate, so it is honest about a slow first layer.
- **Heat** — every heater and sensor the machine reports, discovered by asking
  it. The Ginger's three barrel zones show up on their own; a machine that
  grows a fourth gets a fourth card with nobody editing anything.
- **Send a file** — drag a `.gcode` in, or tap to pick one. Two buttons:
  *Send to machine* parks it there, *Send and start* begins as soon as it lands.
- **On the machine** — what is already there, newest first, each with a Print
  button. Disabled while something is running.
- **Emergency stop** — always on screen, always behind a confirmation.

Start, cancel and stop each ask first, in the page rather than in a browser
dialog, because a shop tablet should not be one mis-tap from ending a
twenty-hour print.

---

## Getting it running

Best place is the printer's own host, the box already running Klipper and
Moonraker. It is always on, and Moonraker is then a loopback call away.

```bash
scp -r ginger-console pi@ginger.local:~/
ssh pi@ginger.local
cd ~/ginger-console
python3 console.py --probe --moonraker http://127.0.0.1:7125
```

`--probe` asks the machine what it is and prints the answer: Klipper version,
every heater and sensor it found, the current state, and the gcode already on
it. **Run this first.** If it prints a heater list, everything else will work.
If it cannot connect, nothing else is worth trying yet.

Then:

```bash
python3 console.py --moonraker http://127.0.0.1:7125
```

It prints the address to give the operator. To keep it running across reboots,
`ginger-console.service` is a systemd unit — edit the paths, then:

```bash
sudo cp ginger-console.service /etc/systemd/system/ && sudo systemctl enable --now ginger-console
```

Settings can come from the command line, from `ginger.conf` beside the script
(copy `ginger.conf.example`), or from the environment (`GINGER_MOONRAKER`,
`GINGER_PORT`, `GINGER_TOKEN`, `GINGER_API_KEY`, `GINGER_MACHINE`).

If Moonraker refuses the gateway, it is not configured to trust it. Either add
the host to `trusted_clients` in `moonraker.conf`, or give the console an API
key with `--api-key`.

---

## Reaching it from anywhere

On the shop wifi, the printed address is enough. From outside, you need a way in
that does not involve opening a port on the shop router — a forwarded port is a
printer on the public internet, and a printer on the public internet is someone
else's printer.

### Cloudflare Tunnel (what I would use)

`noahtaylor.co` is already on Cloudflare, so this costs nothing extra and opens
nothing. The tunnel dials out from the shop; the router stays shut.

```bash
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64 -o cloudflared && chmod +x cloudflared && sudo mv cloudflared /usr/local/bin/
```

```bash
cloudflared tunnel login && cloudflared tunnel create ginger
```

```bash
cloudflared tunnel route dns ginger ginger.noahtaylor.co
```

Then `~/.cloudflared/config.yml`:

```yaml
tunnel: ginger
credentials-file: /home/pi/.cloudflared/ginger.json
ingress:
  - hostname: ginger.noahtaylor.co
    service: http://127.0.0.1:8088
  - service: http_status:404
```

```bash
sudo cloudflared service install
```

**Then put Cloudflare Access in front of it.** Zero Trust → Access →
Applications → Self-hosted, `ginger.noahtaylor.co`, policy: allow these two
email addresses. Each of you gets a one-time code the first time; after that the
browser remembers. This is the part that matters — without it the URL is the
only secret, and URLs leak.

**Set `"trusted": []` in `ginger.conf` on a tunnelled host, and set a token.**
Belt and braces: Access is the lock, the token is the deadbolt.

### Tailscale (simpler, if everyone will install it)

```bash
curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up
```

The console is then at `http://ginger:8088` from any device on your tailnet, and
is reachable from nowhere else. Less to configure and genuinely private — the
cost is that the operator's phone needs the app and needs to be logged in. If
that is fine for your shop, prefer this.

---

## About the lock

- With no token set, anyone who can reach the port can print. That is fine on a
  shop LAN and **not** fine behind a tunnel.
- With a token set, callers from the ranges in `trusted` skip it — standing on
  the shop wifi is the credential — and everyone else must present it. The page
  asks once and remembers.
- A request arriving with `X-Forwarded-For`, `CF-Connecting-IP` or similar is
  never treated as local, however it looks. A tunnel connects from `127.0.0.1`,
  so without this rule every remote request would arrive wearing a trusted
  address and the token would never be asked for. This is the single easiest way
  to get a setup like this wrong.
- The typed gcode line is off unless you pass `--allow-console`.

---

## What is checked, and what is not

Every upload carries a SHA-256 to the machine, which refuses the file outright
if the bytes do not match. That covers the gateway-to-machine hop, which is the
one crossing the shop wifi or the tunnel.

Browser-to-gateway is checked by length, not digest: the gateway refuses a body
shorter than its `Content-Length` and nothing reaches the machine. A digest
there would need `crypto.subtle`, which browsers only expose over HTTPS, and the
shop LAN is plain HTTP. Length-checking is what is honestly available there.

Nothing is sent onward until the whole file has arrived. A dropped upload leaves
the machine untouched rather than half-fed.

---

## Two things worth knowing

**Layer numbers are missing, and that is fixable at the source.** Klipper only
reports a layer count if the gcode tells it one. IM1 does not currently emit it,
so the console hides the layer row rather than inventing it. Adding this to the
IM1 header would light it up:

```
SET_PRINT_STATS_INFO TOTAL_LAYER=44
```

and this at the top of each lap:

```
SET_PRINT_STATS_INFO CURRENT_LAYER=<n>
```

**A webcam will appear if Moonraker has one.** The gateway asks
`/server/webcams/list` and the page has no viewer for it yet. Say the word and
it is a small addition.

---

## Testing without a machine

`mock_ginger.py` is a fake Ginger: five heaters, two sensors, a print that
advances, pause and cancel that behave, and a multipart parser that checks the
upload digest. Useful for changing the page without standing in the shop.

```bash
python3 mock_ginger.py --port 7125 --seconds 120
```

```bash
python3 console.py --moonraker http://127.0.0.1:7125 --port 8088
```
