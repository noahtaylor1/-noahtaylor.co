#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
A fake Ginger: just enough Moonraker to prove the console against, with no
machine in the room.

It runs a believable print - temperatures climb to their targets, the file
advances, pause and cancel do what they say - and it parses the multipart upload
back apart, so the one piece of the gateway that cannot be checked by reading
documentation gets checked by something.

    python3 mock_ginger.py --port 7125 --seconds 90
"""

import argparse
import json
import re
import sys
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SIM = {
    'state': 'standby',
    'filename': '',
    'file_size': 0,
    'begun': 0.0,
    'paused_at': 0.0,
    'paused_total': 0.0,
    'seconds': 90.0,
    'message': '',
    'files': [
        {'path': 'bowl_03.gcode', 'size': 884_112, 'modified': time.time() - 86400},
        {'path': 'planter_tall_b.gcode', 'size': 2_210_488, 'modified': time.time() - 3600},
    ],
    'uploads': [],
}

HEATERS = {
    'extruder': {'target': 0.0, 'temp': 21.4},
    'heater_generic zone_1': {'target': 0.0, 'temp': 21.2},
    'heater_generic zone_2': {'target': 0.0, 'temp': 21.0},
    'heater_generic zone_3': {'target': 0.0, 'temp': 20.9},
    'heater_bed': {'target': 0.0, 'temp': 20.6},
}
SENSORS = {'temperature_sensor mcu_temp': 38.2, 'temperature_sensor chamber': 24.1}

OBJECTS = (['gcode', 'webhooks', 'configfile', 'toolhead', 'gcode_move', 'fan',
            'print_stats', 'virtual_sdcard', 'display_status', 'idle_timeout',
            'pause_resume', 'motion_report']
           + list(HEATERS) + list(SENSORS))

_last = [time.time()]


def tick():
    """Advance the simulation to now."""
    now = time.time()
    dt = max(0.0, now - _last[0])
    _last[0] = now
    printing = SIM['state'] == 'printing'
    for name, h in HEATERS.items():
        # 2 degrees a second toward target, and a slow drift back to the room.
        want = h['target'] if h['target'] > 0 else 21.0
        step = 2.0 * dt if h['target'] > 0 else 0.25 * dt
        if abs(want - h['temp']) <= step:
            h['temp'] = want + (0.3 if printing else 0.0)
        else:
            h['temp'] += step if want > h['temp'] else -step
    if printing and elapsed() >= SIM['seconds']:
        SIM['state'] = 'complete'
        for h in HEATERS.values():
            h['target'] = 0.0


def elapsed():
    if not SIM['begun']:
        return 0.0
    end = SIM['paused_at'] or time.time()
    return max(0.0, end - SIM['begun'] - SIM['paused_total'])


def progress():
    if SIM['state'] == 'complete':
        return 1.0
    if not SIM['begun']:
        return 0.0
    return min(1.0, elapsed() / SIM['seconds'])


def status_for(names):
    tick()
    p = progress()
    full = {
        'print_stats': {
            'filename': SIM['filename'], 'state': SIM['state'],
            'print_duration': elapsed(), 'total_duration': elapsed() + 11.0,
            'filament_used': 3383.0 * p, 'message': SIM['message'],
            'info': {'total_layer': None, 'current_layer': None},
        },
        'virtual_sdcard': {'progress': p, 'is_active': SIM['state'] == 'printing',
                           'file_position': int(SIM['file_size'] * p),
                           'file_size': SIM['file_size']},
        'display_status': {'progress': p, 'message': SIM['message']},
        'toolhead': {'position': [195.0 + 60 * p, 670.0 - 120 * p, 2.5 + 2.5 * 44 * p, 0.0],
                     'homed_axes': 'xyz', 'max_velocity': 300},
        'gcode_move': {'speed_factor': 1.0, 'extrude_factor': 1.0,
                       'gcode_position': [195.0, 670.0, 2.5, 0.0]},
        'fan': {'speed': 0.0},
        'idle_timeout': {'state': 'Printing' if SIM['state'] == 'printing' else 'Idle'},
        'pause_resume': {'is_paused': SIM['state'] == 'paused'},
    }
    for n, h in HEATERS.items():
        full[n] = {'temperature': round(h['temp'], 1), 'target': h['target'],
                   'power': 0.45 if h['target'] > 0 else 0.0}
    for n, t in SENSORS.items():
        full[n] = {'temperature': t + (3.0 * progress() if 'chamber' in n else 0.0)}
    return {k: v for k, v in full.items() if k in names}


class M(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *a):
        sys.stderr.write('  [ginger] %s\n' % (fmt % a))

    def _j(self, obj, status=200):
        b = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        p = u.path
        if p == '/server/info':
            return self._j({'result': {'klippy_state': 'ready', 'klippy_connected': True,
                                       'state_message': 'Printer is ready'}})
        if p == '/printer/info':
            return self._j({'result': {'state': 'ready', 'hostname': 'ginger',
                                       'software_version': 'v0.12.0-mock'}})
        if p == '/printer/objects/list':
            return self._j({'result': {'objects': OBJECTS}})
        if p == '/printer/objects/query':
            names = [k for k in q] or OBJECTS
            return self._j({'result': {'eventtime': time.time(), 'status': status_for(names)}})
        if p == '/server/files/list':
            return self._j({'result': SIM['files']})
        if p == '/server/files/metadata':
            fn = q.get('filename', [''])[0]
            for f in SIM['files']:
                if f['path'] == fn:
                    return self._j({'result': dict(f, estimated_time=None, object_height=110.0)})
            return self._j({'error': {'message': 'not found'}}, 404)
        if p == '/server/webcams/list':
            return self._j({'result': {'webcams': []}})
        return self._j({'error': {'message': 'mock has no ' + p}}, 404)

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        p = u.path
        n = int(self.headers.get('Content-Length') or 0)

        if p == '/printer/objects/query':
            body = json.loads(self.rfile.read(n) or b'{}')
            names = list((body.get('objects') or {}).keys()) or OBJECTS
            return self._j({'result': {'eventtime': time.time(), 'status': status_for(names)}})

        if p == '/server/files/upload':
            return self._upload(n)

        if p == '/printer/print/start':
            fn = q.get('filename', [''])[0]
            known = {f['path']: f for f in SIM['files']}
            if fn not in known:
                return self._j({'error': {'message': 'File %s not found' % fn}}, 404)
            begin(fn, known[fn]['size'])
            self.log_message('START %s', fn)
            return self._j({'result': 'ok'})

        if p == '/printer/print/pause':
            if SIM['state'] != 'printing':
                return self._j({'error': {'message': 'Print is not active'}}, 400)
            SIM['state'] = 'paused'
            SIM['paused_at'] = time.time()
            self.log_message('PAUSE')
            return self._j({'result': 'ok'})

        if p == '/printer/print/resume':
            if SIM['state'] != 'paused':
                return self._j({'error': {'message': 'Print is not paused'}}, 400)
            SIM['paused_total'] += time.time() - SIM['paused_at']
            SIM['paused_at'] = 0.0
            SIM['state'] = 'printing'
            self.log_message('RESUME')
            return self._j({'result': 'ok'})

        if p == '/printer/print/cancel':
            SIM['state'] = 'cancelled'
            for h in HEATERS.values():
                h['target'] = 0.0
            self.log_message('CANCEL')
            return self._j({'result': 'ok'})

        if p == '/printer/emergency_stop':
            SIM['state'] = 'error'
            SIM['message'] = 'Klipper state: Shutdown'
            self.log_message('EMERGENCY STOP')
            return self._j({'result': 'ok'})

        if p == '/printer/gcode/script':
            self.log_message('GCODE %s', q.get('script', [''])[0])
            return self._j({'result': 'ok'})

        if p == '/printer/firmware_restart':
            SIM['state'] = 'standby'
            SIM['message'] = ''
            return self._j({'result': 'ok'})

        return self._j({'error': {'message': 'mock has no ' + p}}, 404)

    def _upload(self, n):
        """Take the multipart apart again - this is the console's encoder on trial."""
        ctype = self.headers.get('Content-Type') or ''
        m = re.search(r'boundary=(?:"([^"]+)"|([^;]+))', ctype)
        if not m:
            return self._j({'error': {'message': 'no boundary in Content-Type'}}, 400)
        boundary = (m.group(1) or m.group(2)).strip()
        raw = b''
        left = n
        while left > 0:
            c = self.rfile.read(min(262144, left))
            if not c:
                break
            raw += c
            left -= len(c)
        if left > 0:
            return self._j({'error': {'message': 'body shorter than Content-Length'}}, 400)

        sep = ('--' + boundary).encode()
        chunks = [c for c in raw.split(sep) if c not in (b'', b'--\r\n', b'--')]
        fields, fname, payload = {}, None, b''
        for c in chunks:
            if b'\r\n\r\n' not in c:
                continue
            head, val = c.split(b'\r\n\r\n', 1)
            head = head.decode('utf-8', 'replace')
            val = val[:-2] if val.endswith(b'\r\n') else val
            nm = re.search(r'name="([^"]+)"', head)
            if not nm:
                continue
            fn = re.search(r'filename="([^"]+)"', head)
            if fn:
                fname, payload = fn.group(1), val
            else:
                fields[nm.group(1)] = val.decode('utf-8', 'replace')

        if not fname:
            return self._j({'error': {'message': 'no file part found'}}, 400)
        if 'checksum' in fields:
            import hashlib
            got = hashlib.sha256(payload).hexdigest()
            if got != fields['checksum'].strip().lower():
                self.log_message('CHECKSUM MISMATCH %s: sent %s, computed %s',
                                 fname, fields['checksum'][:16], got[:16])
                return self._j({'error': {'message': 'File checksum mismatch'}}, 422)
            self.log_message('checksum ok %s', got[:16])
        root = fields.get('root', 'gcodes')
        want_print = fields.get('print', 'false').lower() == 'true'
        self.log_message('UPLOAD %s  %d bytes  root=%s print=%s  fields=%s',
                         fname, len(payload), root, want_print, sorted(fields))
        # Keep a little of it, to prove the bytes arrived whole.
        SIM['uploads'].append({'name': fname, 'size': len(payload),
                               'head': payload[:120].decode('utf-8', 'replace'),
                               'tail': payload[-60:].decode('utf-8', 'replace'),
                               'print': want_print})
        SIM['files'] = [f for f in SIM['files'] if f['path'] != fname]
        SIM['files'].insert(0, {'path': fname, 'size': len(payload), 'modified': time.time()})
        if want_print:
            begin(fname, len(payload))
        return self._j({'item': {'path': fname, 'root': root, 'modified': time.time(),
                                 'size': len(payload), 'permissions': 'rw'},
                        'print_started': want_print, 'print_queued': False,
                        'action': 'create_file'}, 201)


def begin(fn, size):
    SIM.update({'state': 'printing', 'filename': fn, 'file_size': size,
                'begun': time.time(), 'paused_at': 0.0, 'paused_total': 0.0,
                'message': ''})
    for name, h in HEATERS.items():
        h['target'] = 75.0 if name == 'heater_bed' else 190.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=7125)
    ap.add_argument('--seconds', type=float, default=90.0,
                    help='how long a simulated print takes')
    a = ap.parse_args()
    SIM['seconds'] = a.seconds
    print('fake Ginger on http://127.0.0.1:%d  (a print takes %gs)' % (a.port, a.seconds))
    ThreadingHTTPServer(('127.0.0.1', a.port), M).serve_forever()


if __name__ == '__main__':
    main()
