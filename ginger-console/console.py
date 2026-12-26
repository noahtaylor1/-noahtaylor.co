#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Ginger console - send a file to the machine, then watch it print.

A small gateway that stands in front of Moonraker, the HTTP API every Klipper
machine already speaks. The operator never touches Moonraker: they get one
address, one page, and the four buttons that matter.

Standard library only, Python 3.8+. No pip, no node, no build step. This has to
still start in two years, and it has to be able to run on the printer's own host,
where installing things is how you break a printer.

    python3 console.py --moonraker http://ginger.local:7125

Settings can also come from ginger.conf beside this file, or the environment:
GINGER_MOONRAKER, GINGER_PORT, GINGER_TOKEN, GINGER_API_KEY, GINGER_MACHINE.

    python3 console.py --probe      # say what the machine actually has, and quit
"""

import argparse
import hashlib
import hmac
import io
import ipaddress
import json
import os
import re
import socket
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(HERE, 'static')

CFG = {
    'moonraker': 'http://ginger.local:7125',
    'machine': 'Ginger',
    'host': '0.0.0.0',
    'port': 8088,
    # A shared word the page must send with every API call. Empty means no gate,
    # which is only safe while nothing outside the shop can reach this port.
    'token': '',
    # Moonraker's own key, if it is not configured to trust this host outright.
    'api_key': '',
    # Callers from these ranges skip the token: the shop's own wifi, where
    # standing at the machine is the credential.
    'trusted': ['127.0.0.1/32', '::1/128', '10.0.0.0/8', '172.16.0.0/12',
                '192.168.0.0/16', 'fd00::/8'],
    # Allow a free-typed gcode line. Off by default: an operator does not need it
    # and a tunnel from outside should not carry it.
    'allow_console': False,
}

GCODE_EXT = ('.gcode', '.gco', '.g', '.nc', '.ngc')


# ---------------------------------------------------------------- upstream

class Upstream(Exception):
    """The machine said no, or did not answer at all."""

    def __init__(self, msg, status=502):
        super().__init__(msg)
        self.status = status


def _open(req, timeout=15):
    if CFG['api_key']:
        req.add_header('X-Api-Key', CFG['api_key'])
        req.add_header('Authorization', 'Bearer ' + CFG['api_key'])
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        detail = ''
        try:
            body = json.loads(e.read().decode('utf-8', 'replace'))
            detail = (body.get('error') or {}).get('message') or ''
        except Exception:
            pass
        raise Upstream(detail or ('the machine returned %d' % e.code), e.code)
    except urllib.error.URLError as e:
        raise Upstream('cannot reach the machine at %s (%s)'
                       % (CFG['moonraker'], getattr(e, 'reason', e)))
    except socket.timeout:
        raise Upstream('the machine did not answer in time')


def mr(path, method='GET', body=None, ctype=None, timeout=15):
    """One Moonraker call. Returns the parsed body, or None when there is none."""
    url = CFG['moonraker'].rstrip('/') + path
    req = urllib.request.Request(url, data=body, method=method)
    if ctype:
        req.add_header('Content-Type', ctype)
    raw = _open(req, timeout)
    if not raw:
        return None
    try:
        return json.loads(raw.decode('utf-8', 'replace'))
    except ValueError:
        return {'result': raw.decode('utf-8', 'replace')}


# ------------------------------------------------------- what the machine has

# Rather than hardcode this machine's heaters, ask it. The Ginger's three barrel
# zones arrive as heater_generic, and a machine that gains a fourth gets a fourth
# card on the page without anyone editing this file.
HEATER_RE = re.compile(r'^(extruder\d*|heater_bed|heater_generic .+)$')
SENSOR_RE = re.compile(r'^(temperature_sensor .+|temperature_fan .+)$')
CORE = ['print_stats', 'virtual_sdcard', 'display_status', 'toolhead',
        'gcode_move', 'idle_timeout', 'pause_resume', 'fan']

_obj = {'at': 0.0, 'all': [], 'heaters': [], 'sensors': []}
_obj_lock = threading.Lock()


def objects(force=False):
    with _obj_lock:
        fresh = _obj['all'] and (time.time() - _obj['at']) < 60
        if fresh and not force:
            return dict(_obj)
        got = mr('/printer/objects/list')
        names = ((got or {}).get('result') or {}).get('objects') or []
        _obj['all'] = names
        _obj['heaters'] = sorted([n for n in names if HEATER_RE.match(n)], key=_heat_order)
        _obj['sensors'] = sorted([n for n in names if SENSOR_RE.match(n)])
        _obj['at'] = time.time()
        return dict(_obj)


def _heat_order(name):
    """Nozzle, then the barrel zones in their own order, then the bed."""
    if name.startswith('extruder'):
        return (0, name)
    if name.startswith('heater_generic'):
        return (1, name)
    return (2, name)


def label(name):
    if name == 'heater_bed':
        return 'Bed'
    if name == 'extruder':
        return 'Extruder'
    base = name.split(' ', 1)[1] if ' ' in name else name
    return base.replace('_', ' ').strip().title()


def snapshot():
    """Everything the page needs for one frame, in one call to the machine."""
    out = {'ok': True, 'machine': CFG['machine'], 'at': time.time()}

    srv = {}
    try:
        srv = (mr('/server/info', timeout=8) or {}).get('result') or {}
    except Upstream as e:
        return {'ok': False, 'machine': CFG['machine'], 'error': str(e),
                'klippy': 'unreachable', 'at': time.time()}
    out['klippy'] = srv.get('klippy_state') or 'unknown'

    if out['klippy'] != 'ready':
        # Klipper is down or still starting; asking for objects would only 503.
        out['state'] = out['klippy']
        out['heaters'] = []
        out['message'] = srv.get('state_message') or ''
        return out

    objs = objects()
    want = [n for n in CORE if n in objs['all']] + objs['heaters'] + objs['sensors']
    got = mr('/printer/objects/query', 'POST',
             json.dumps({'objects': {n: None for n in want}}).encode('utf-8'),
             'application/json', timeout=8)
    st = ((got or {}).get('result') or {}).get('status') or {}

    ps = st.get('print_stats') or {}
    vsd = st.get('virtual_sdcard') or {}
    ds = st.get('display_status') or {}

    prog = vsd.get('progress')
    if prog is None:
        prog = ds.get('progress')
    prog = float(prog or 0.0)

    elapsed = float(ps.get('print_duration') or 0.0)
    # Klipper does not publish an ETA. Measured rate beats the slicer's guess:
    # once a fraction of the file is through, the rest is that fraction's pace.
    eta = None
    if ps.get('state') == 'printing' and prog > 0.004 and elapsed > 20:
        eta = max(0.0, elapsed / prog - elapsed)

    info = ps.get('info') or {}
    heaters = []
    for n in objs['heaters']:
        d = st.get(n) or {}
        heaters.append({'key': n, 'name': label(n), 'kind': 'heater',
                        'temp': d.get('temperature'), 'target': d.get('target'),
                        'power': d.get('power')})
    for n in objs['sensors']:
        d = st.get(n) or {}
        heaters.append({'key': n, 'name': label(n), 'kind': 'sensor',
                        'temp': d.get('temperature'), 'target': d.get('target'),
                        'power': None})

    tool = st.get('toolhead') or {}
    gm = st.get('gcode_move') or {}
    out.update({
        'state': ps.get('state') or 'standby',
        'filename': ps.get('filename') or '',
        'message': ps.get('message') or ds.get('message') or '',
        'progress': prog,
        'elapsed': elapsed,
        'total_elapsed': float(ps.get('total_duration') or 0.0),
        'eta': eta,
        'layer': info.get('current_layer'),
        'total_layer': info.get('total_layer'),
        'heaters': heaters,
        'position': tool.get('position') or gm.get('gcode_position'),
        'speed_factor': gm.get('speed_factor'),
        'extrude_factor': gm.get('extrude_factor'),
        'fan': (st.get('fan') or {}).get('speed'),
        'file_position': vsd.get('file_position'),
        'file_size': vsd.get('file_size'),
        'idle': (st.get('idle_timeout') or {}).get('state'),
    })
    return out


def files():
    got = mr('/server/files/list?root=gcodes', timeout=20)
    items = (got or {}).get('result') or []
    if isinstance(items, dict):
        items = items.get('files') or []
    out = []
    for it in items:
        if not isinstance(it, dict):
            continue
        p = it.get('path') or ''
        if p.lower().endswith(GCODE_EXT):
            out.append({'path': p, 'size': it.get('size'), 'modified': it.get('modified')})
    out.sort(key=lambda d: d.get('modified') or 0, reverse=True)
    return out[:60]


# ------------------------------------------------------------------- upload

class Chained(io.RawIOBase):
    """head + the spooled file + tail, read as one stream, so a big shelf never
    has to sit in memory on top of sitting on disk."""

    def __init__(self, head, path, tail):
        self._parts = [io.BytesIO(head), open(path, 'rb'), io.BytesIO(tail)]
        self._i = 0

    def readable(self):
        return True

    def read(self, n=-1):
        out = b''
        while self._i < len(self._parts):
            want = -1 if n is None or n < 0 else n - len(out)
            if want == 0:
                break
            got = self._parts[self._i].read(want)
            if got:
                out += got
            else:
                self._i += 1
        return out

    def close(self):
        for p in self._parts:
            try:
                p.close()
            except Exception:
                pass
        super().close()


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def push(local, name, start):
    """Hand a spooled file to Moonraker, optionally starting it on arrival.

    The digest goes with it. Moonraker checks it and answers 422 if the bytes do
    not match, which is the difference between a file that failed to arrive and
    a file that printed wrong for twenty hours."""
    boundary = '----ginger%d' % int(time.time() * 1000)
    parts = ['--%s\r\nContent-Disposition: form-data; name="root"\r\n\r\ngcodes\r\n' % boundary,
             '--%s\r\nContent-Disposition: form-data; name="checksum"\r\n\r\n%s\r\n'
             % (boundary, sha256(local))]
    if start:
        parts.append('--%s\r\nContent-Disposition: form-data; name="print"\r\n\r\ntrue\r\n' % boundary)
    parts.append('--%s\r\nContent-Disposition: form-data; name="file"; filename="%s"\r\n'
                 'Content-Type: application/octet-stream\r\n\r\n' % (boundary, name))
    head = ''.join(parts).encode('utf-8')
    tail = ('\r\n--%s--\r\n' % boundary).encode('utf-8')
    size = os.path.getsize(local)

    body = Chained(head, local, tail)
    req = urllib.request.Request(CFG['moonraker'].rstrip('/') + '/server/files/upload',
                                 data=body, method='POST')
    req.add_header('Content-Type', 'multipart/form-data; boundary=%s' % boundary)
    req.add_header('Content-Length', str(len(head) + size + len(tail)))
    try:
        raw = _open(req, timeout=300)
    finally:
        body.close()
    try:
        return json.loads(raw.decode('utf-8', 'replace'))
    except ValueError:
        return {'result': 'ok'}


# -------------------------------------------------------------------- server

def trusted(ip):
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    for net in CFG['trusted']:
        try:
            if a in ipaddress.ip_network(net, strict=False):
                return True
        except ValueError:
            pass
    return False


def human(n):
    for u in ('B', 'kB', 'MB', 'GB'):
        if n < 1024 or u == 'GB':
            return '%.0f%s' % (n, u) if u == 'B' else '%.1f%s' % (n, u)
        n /= 1024.0


class H(BaseHTTPRequestHandler):
    server_version = 'ginger-console/1'
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *a):
        sys.stderr.write('%s  %s\n' % (time.strftime('%H:%M:%S'), fmt % a))

    # -- plumbing

    def _send(self, body, ctype, status=200, extra=None):
        if isinstance(body, str):
            body = body.encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def _json(self, obj, status=200):
        self._send(json.dumps(obj), 'application/json', status)

    def _fail(self, msg, status=400):
        self._json({'ok': False, 'error': msg}, status)

    def _proxied(self):
        """Did this arrive through a tunnel or reverse proxy?

        It matters more than it looks. cloudflared, ngrok and nginx all connect
        to this port from the loopback address, so a request from the far side of
        the world arrives wearing 127.0.0.1 - which the trusted list would wave
        straight through without a token. Any of these headers means the socket
        address is the proxy's, not the caller's, so it proves nothing about who
        is asking and the token is required."""
        for h in ('X-Forwarded-For', 'CF-Connecting-IP', 'X-Real-IP',
                  'Forwarded', 'True-Client-IP'):
            if self.headers.get(h):
                return True
        return False

    def _authed(self, q):
        if not CFG['token']:
            return True
        if not self._proxied() and trusted(self.client_address[0]):
            return True
        given = (self.headers.get('X-Ginger-Token') or q.get('t', [''])[0] or '')
        return hmac.compare_digest(given.encode('utf-8'), CFG['token'].encode('utf-8'))

    # -- routes

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        path = u.path

        if path == '/' or path == '/index.html':
            return self._file(os.path.join(STATIC, 'index.html'), 'text/html; charset=utf-8')
        if path.startswith('/static/'):
            rel = os.path.normpath(path[len('/static/'):]).lstrip('/')
            full = os.path.join(STATIC, rel)
            if not full.startswith(STATIC) or not os.path.isfile(full):
                return self._fail('no such file', 404)
            kind = 'text/css' if full.endswith('.css') else \
                   'application/javascript' if full.endswith('.js') else 'text/plain'
            return self._file(full, kind)
        if path == '/healthz':
            return self._send('ok', 'text/plain')

        if not path.startswith('/api/'):
            return self._fail('no such endpoint', 404)
        if not self._authed(q):
            return self._json({'ok': False, 'error': 'token required', 'need_token': True}, 401)

        try:
            if path == '/api/state':
                return self._json(snapshot())
            if path == '/api/files':
                return self._json({'ok': True, 'files': files()})
            if path == '/api/webcams':
                try:
                    got = mr('/server/webcams/list', timeout=6) or {}
                    return self._json({'ok': True, 'webcams': (got.get('result') or {}).get('webcams') or []})
                except Upstream:
                    return self._json({'ok': True, 'webcams': []})
            if path == '/api/meta':
                fn = q.get('filename', [''])[0]
                got = mr('/server/files/metadata?filename=' + urllib.parse.quote(fn), timeout=20)
                return self._json({'ok': True, 'meta': (got or {}).get('result') or {}})
        except Upstream as e:
            return self._fail(str(e), e.status)
        return self._fail('no such endpoint', 404)

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        path = u.path

        if not path.startswith('/api/'):
            return self._fail('no such endpoint', 404)
        if not self._authed(q):
            return self._json({'ok': False, 'error': 'token required', 'need_token': True}, 401)

        try:
            if path == '/api/upload':
                return self._upload(q)
            if path == '/api/job/start':
                fn = q.get('filename', [''])[0]
                if not fn:
                    return self._fail('no filename')
                mr('/printer/print/start?filename=' + urllib.parse.quote(fn), 'POST')
                self.log_message('START %s', fn)
                return self._json({'ok': True})
            if path in ('/api/job/pause', '/api/job/resume', '/api/job/cancel'):
                verb = path.rsplit('/', 1)[1]
                mr('/printer/print/' + verb, 'POST')
                self.log_message('%s', verb.upper())
                return self._json({'ok': True})
            if path == '/api/estop':
                mr('/printer/emergency_stop', 'POST')
                self.log_message('EMERGENCY STOP')
                return self._json({'ok': True})
            if path == '/api/firmware_restart':
                mr('/printer/firmware_restart', 'POST')
                return self._json({'ok': True})
            if path == '/api/gcode':
                if not CFG['allow_console']:
                    return self._fail('the gcode line is switched off on this gateway', 403)
                n = int(self.headers.get('Content-Length') or 0)
                script = self.rfile.read(n).decode('utf-8', 'replace').strip()
                if not script:
                    return self._fail('nothing to send')
                mr('/printer/gcode/script?script=' + urllib.parse.quote(script), 'POST', timeout=60)
                self.log_message('GCODE %s', script)
                return self._json({'ok': True})
        except Upstream as e:
            return self._fail(str(e), e.status)
        return self._fail('no such endpoint', 404)

    def _upload(self, q):
        name = os.path.basename((q.get('name', [''])[0] or '').strip())
        if not name or not name.lower().endswith(GCODE_EXT):
            return self._fail('that is not a gcode file')
        n = int(self.headers.get('Content-Length') or 0)
        if n <= 0:
            return self._fail('empty upload')
        start = q.get('start', ['0'])[0] in ('1', 'true', 'yes', 'on')

        # Spool the whole file before a byte of it goes to the machine: shop wifi
        # drops, and a half-sent file that starts printing is the worst outcome
        # available.
        tmp = tempfile.NamedTemporaryFile(prefix='ginger-', suffix='.gcode', delete=False)
        try:
            left = n
            while left > 0:
                chunk = self.rfile.read(min(262144, left))
                if not chunk:
                    break
                tmp.write(chunk)
                left -= len(chunk)
            tmp.close()
            if left > 0:
                return self._fail('the upload was cut short - nothing was sent to the machine')
            self.log_message('UPLOAD %s (%s)%s', name, human(n), ' + start' if start else '')
            res = push(tmp.name, name, start)
            return self._json({'ok': True, 'name': name, 'started': start,
                               'result': (res or {}).get('item') or res})
        except Upstream as e:
            return self._fail(str(e), e.status)
        finally:
            try:
                os.unlink(tmp.name)
            except OSError:
                pass

    def _file(self, full, ctype):
        try:
            with open(full, 'rb') as f:
                return self._send(f.read(), ctype)
        except OSError:
            return self._fail('missing ' + os.path.basename(full), 404)


# ---------------------------------------------------------------------- main

def load_conf():
    p = os.path.join(HERE, 'ginger.conf')
    if os.path.isfile(p):
        try:
            with open(p) as f:
                CFG.update(json.load(f))
        except Exception as e:
            sys.stderr.write('ginger.conf ignored: %s\n' % e)
    for k, env in (('moonraker', 'GINGER_MOONRAKER'), ('token', 'GINGER_TOKEN'),
                   ('api_key', 'GINGER_API_KEY'), ('machine', 'GINGER_MACHINE'),
                   ('host', 'GINGER_HOST')):
        if os.environ.get(env):
            CFG[k] = os.environ[env]
    if os.environ.get('GINGER_PORT'):
        CFG['port'] = int(os.environ['GINGER_PORT'])


def probe():
    print('asking %s what it is...\n' % CFG['moonraker'])
    try:
        info = (mr('/printer/info') or {}).get('result') or {}
        srv = (mr('/server/info') or {}).get('result') or {}
    except Upstream as e:
        print('  no: %s' % e)
        return 1
    print('  klipper   %s' % (info.get('software_version') or '?'))
    print('  host      %s' % (info.get('hostname') or '?'))
    print('  state     %s / klippy %s' % (info.get('state'), srv.get('klippy_state')))
    o = objects(force=True)
    print('\n  heaters:')
    for n in o['heaters']:
        print('    %-28s -> %s' % (n, label(n)))
    print('  sensors:')
    for n in o['sensors']:
        print('    %-28s -> %s' % (n, label(n)))
    missing = [n for n in ('print_stats', 'virtual_sdcard', 'display_status') if n not in o['all']]
    if missing:
        print('\n  WARNING missing %s - progress will be thin' % ', '.join(missing))
    s = snapshot()
    print('\n  state     %s' % s.get('state'))
    print('  file      %s' % (s.get('filename') or '-'))
    print('  progress  %.1f%%' % (100 * (s.get('progress') or 0)))
    try:
        fl = files()
        print('  gcodes    %d on the machine' % len(fl))
        for f in fl[:5]:
            print('    %s' % f['path'])
    except Upstream as e:
        print('  gcodes    unreadable: %s' % e)
    return 0


def main():
    load_conf()
    ap = argparse.ArgumentParser(description='Ginger console')
    ap.add_argument('--moonraker', help='e.g. http://ginger.local:7125')
    ap.add_argument('--port', type=int)
    ap.add_argument('--host')
    ap.add_argument('--token', help='word the page must send; blank for none')
    ap.add_argument('--api-key', dest='api_key')
    ap.add_argument('--machine')
    ap.add_argument('--allow-console', action='store_true',
                    help='let the page send a typed gcode line')
    ap.add_argument('--probe', action='store_true', help='report what the machine has, then quit')
    a = ap.parse_args()
    for k in ('moonraker', 'port', 'host', 'token', 'api_key', 'machine'):
        if getattr(a, k) is not None:
            CFG[k] = getattr(a, k)
    if a.allow_console:
        CFG['allow_console'] = True
    if not CFG['moonraker'].startswith(('http://', 'https://')):
        CFG['moonraker'] = 'http://' + CFG['moonraker']

    if a.probe:
        return probe()

    srv = ThreadingHTTPServer((CFG['host'], CFG['port']), H)
    srv.daemon_threads = True
    me = CFG['host'] if CFG['host'] not in ('0.0.0.0', '::') else (lan_ip() or 'localhost')
    print('Ginger console')
    print('  machine    %s at %s' % (CFG['machine'], CFG['moonraker']))
    print('  operator   http://%s:%d' % (me, CFG['port']))
    print('  gate       %s' % ('token, except from the shop network'
                               if CFG['token'] else 'OPEN - anyone who can reach this port can print'))
    print('  gcode line %s' % ('on' if CFG['allow_console'] else 'off'))
    print('  ctrl-c to stop\n')
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print('\nstopped')
    return 0


def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('10.255.255.255', 1))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return None


if __name__ == '__main__':
    sys.exit(main())
