"""Exercise the deployed nginx rules with actual encoded files and release paths."""
import gzip
import http.client
import importlib.util
import os
from pathlib import Path
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import unittest
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('nginx_delivery', ROOT / 'scripts/nginx_delivery.py')
delivery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(delivery)
sys.path.insert(0, str(ROOT / 'scripts'))
from publish_libraries import publish_libraries


def nginx_temp_paths(root):
    return "\n".join(f"{name}_temp_path {root}/{name};" for name in
                     ("client_body", "proxy", "fastcgi", "uwsgi", "scgi"))


class NginxDelivery(unittest.TestCase):
    def test_hostname_redirects_and_tls_selection(self):
        nginx = os.environ.get('DYNLEX_NGINX') or shutil.which('nginx')
        self.assertIsNotNone(nginx, 'Install nginx or set DYNLEX_NGINX to its executable')
        openssl = shutil.which('openssl')
        self.assertIsNotNone(openssl, 'Install openssl for the HTTPS delivery test')
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / 'dynlex.com'
            (root / 'current').mkdir(parents=True)
            (root / 'current/index.html').write_text('DynLex homepage')
            for name in ['dynlex.com', 'unrelated.test']:
                names = f'DNS:{name}' + (',DNS:www.dynlex.com' if name == 'dynlex.com' else '')
                subprocess.run([openssl, 'req', '-x509', '-newkey', 'ec', '-pkeyopt',
                                'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1',
                                '-subj', f'/CN={name}', '-addext', f'subjectAltName={names}',
                                '-keyout', str(root / f'{name}.key'),
                                '-out', str(root / f'{name}.pem')],
                               check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            with socket.socket() as http_address, socket.socket() as https_address:
                http_address.bind(('127.0.0.1', 0))
                https_address.bind(('127.0.0.1', 0))
                http_port = http_address.getsockname()[1]
                https_port = https_address.getsockname()[1]
            production = delivery.configuration(root)
            for production_port, test_port in [(80, http_port), (443, https_port)]:
                production = production.replace(f'listen {production_port}', f'listen 127.0.0.1:{test_port}')
                production = production.replace(f'listen [::]:{production_port}', f'listen [::1]:{test_port}')
            production = production.replace('/etc/letsencrypt/live/dynlex.com/fullchain.pem',
                                            str(root / 'dynlex.com.pem'))
            production = production.replace('/etc/letsencrypt/live/dynlex.com/privkey.pem',
                                            str(root / 'dynlex.com.key'))
            config = root / 'nginx.conf'
            config.write_text(f'''pid {root}/nginx.pid;
error_log stderr;
events {{}}
http {{
    access_log off;
    {nginx_temp_paths(root)}
    server {{
        listen 127.0.0.1:{http_port} default_server;
        listen 127.0.0.1:{https_port} ssl http2 default_server;
        server_name unrelated.test;
        ssl_certificate {root}/unrelated.test.pem;
        ssl_certificate_key {root}/unrelated.test.key;
        return 404;
    }}
    {production}
}}
''')
            server = subprocess.Popen([nginx, '-p', str(root) + '/', '-c', str(config),
                                       '-g', 'daemon off;'], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            context = ssl.create_default_context(cafile=str(root / 'dynlex.com.pem'))
            try:
                for _ in range(100):
                    if server.poll() is not None:
                        self.fail(server.stderr.read().decode())
                    try:
                        with socket.create_connection(('127.0.0.1', http_port), timeout=1):
                            break
                    except OSError:
                        time.sleep(0.02)
                else:
                    self.fail('nginx did not start')
                for hostname in ['dynlex.com', 'www.dynlex.com']:
                    for target in ['/', '/libraries/?download=1&name=a%20b']:
                        with self.subTest(scheme='http', hostname=hostname, target=target):
                            connection = http.client.HTTPConnection('127.0.0.1', http_port, timeout=5)
                            try:
                                connection.request('GET', target, headers={'Host': hostname})
                                response = connection.getresponse()
                                self.assertEqual(response.status, 301)
                                self.assertEqual(response.getheader('Location'), 'https://dynlex.com' + target)
                                response.read()
                            finally:
                                connection.close()
                        with self.subTest(scheme='https', hostname=hostname, target=target):
                            with socket.create_connection(('127.0.0.1', https_port), timeout=5) as connection:
                                with context.wrap_socket(connection, server_hostname=hostname) as secure:
                                    secure.sendall(f'GET {target} HTTP/1.1\r\nHost: {hostname}\r\nConnection: close\r\n\r\n'.encode())
                                    response = http.client.HTTPResponse(secure)
                                    response.begin()
                                    if hostname == 'www.dynlex.com':
                                        self.assertEqual(response.status, 301)
                                        self.assertEqual(response.getheader('Location'), 'https://dynlex.com' + target)
                                        response.read()
                                    else:
                                        self.assertEqual(response.status, 200)
                                        self.assertEqual(response.read(), b'DynLex homepage')
            finally:
                server.terminate()
                server.wait(timeout=10)
                server.stderr.close()

    def test_production_representations_and_release_roots(self):
        nginx = os.environ.get('DYNLEX_NGINX') or shutil.which('nginx')
        self.assertIsNotNone(nginx, 'Install nginx or set DYNLEX_NGINX to its executable')
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            current = root / 'current'
            release = root / 'releases' / ('a' * 40)
            data = b'precompiled application' * 100
            for target in [current, release]:
                target.mkdir(parents=True)
                for extension in ['wasm', 'js', 'json', 'zip', 'html', 'css', 'svg', 'dl', 'f32', 'u32']:
                    (target / ('application.' + extension)).write_bytes(data)
                    (target / ('application.' + extension + '.gz')).write_bytes(gzip.compress(data, mtime=0))
                    (target / ('application.' + extension + '.br')).write_bytes(b'prebuilt brotli')
                (target / 'raw.woff2').write_bytes(b'font')
                (target / 'index.html').write_text('current home' if target == current else 'release home')
            archive_name = 'c' * 64 + '.zip'
            archive = release / 'libraries/example' / archive_name
            archive.parent.mkdir(parents=True)
            archive.write_bytes(b'pinned SDK archive')
            publish_libraries(root)
            (current / 'libraries').mkdir()
            (current / 'libraries/index.html').write_text('library directory')
            (current / 'libraries/index.json').write_text('{"schema":1}')
            with socket.socket() as address:
                address.bind(('127.0.0.1', 0))
                port = address.getsockname()[1]
            config = root / 'nginx.conf'
            config.write_text(f'pid {root}/nginx.pid;\nerror_log stderr;\nevents {{}}\nhttp {{\n'
                              + nginx_temp_paths(root)
                              + delivery.maps(root)
                              + f'\nserver {{listen 127.0.0.1:{port}; access_log off;\n'
                              + delivery.locations() + '\n}}\n')
            server = subprocess.Popen([nginx, '-p', str(root) + '/', '-c', str(config),
                                       '-g', 'daemon off;'], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            origin = f'http://127.0.0.1:{port}'
            try:
                for _ in range(100):
                    if server.poll() is not None:
                        self.fail(server.stderr.read().decode())
                    try:
                        with urlopen(origin):
                            break
                    except URLError:
                        time.sleep(0.02)
                else:
                    self.fail('nginx did not start')
                for path in ['/discord', '/discord/?from=docs']:
                    with self.subTest(path=path):
                        connection = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
                        try:
                            connection.request('GET', path)
                            response = connection.getresponse()
                            self.assertEqual(response.status, 302)
                            self.assertRegex(response.getheader('Location'), r'^https://discord\.gg/[\w-]+$')
                            self.assertEqual(response.getheader('Cache-Control'), 'no-store')
                        finally:
                            connection.close()
                for prefix in ['', '/releases/' + 'a' * 40]:
                    for extension, media_type in [('wasm', 'application/wasm'), ('js', 'text/javascript'),
                                                  ('json', 'application/json'), ('zip', 'application/zip'), ('html', 'text/html'),
                                                  ('css', 'text/css'), ('svg', 'image/svg+xml'),
                                                  ('dl', 'text/plain'), ('f32', 'application/octet-stream'),
                                                  ('u32', 'application/octet-stream')]:
                        for accepts, encoding in [('br, gzip', 'br'), ('gzip', 'gzip'),
                                                   ('br;q=0,gzip', 'gzip'), ('br;q=0.0, gzip;q=0', None),
                                                   ('br;q=0.1, gzip', 'br'), ('identity', None)]:
                            request = Request(origin + prefix + '/application.' + extension + '?v=1',
                                              headers={'Accept-Encoding': accepts})
                            with urlopen(request) as response:
                                self.assertEqual(response.headers.get('Content-Encoding'), encoding)
                                self.assertEqual(response.headers['Content-Type'], media_type)
                                payload = response.read()
                                self.assertEqual(payload, b'prebuilt brotli' if encoding == 'br'
                                                 else gzip.compress(data, mtime=0) if encoding == 'gzip' else data)
                                self.assertIn('immutable' if prefix else 'no-cache', response.headers['Cache-Control'])
                                self.assertEqual(response.headers['Vary'], 'Accept-Encoding')
                    with urlopen(Request(origin + prefix + '/application.wasm', method='HEAD',
                                         headers={'Accept-Encoding': 'br'})) as response:
                        self.assertEqual(response.headers['Content-Encoding'], 'br')
                        self.assertEqual(int(response.headers['Content-Length']), len(b'prebuilt brotli'))
                        self.assertEqual(response.read(), b'')
                    with urlopen(origin + prefix + '/raw.woff2') as response:
                        self.assertEqual(response.read(), b'font')
                    with self.assertRaises(HTTPError) as failure:
                        urlopen(Request(origin + prefix + '/missing.wasm', headers={'Accept-Encoding': 'br'}))
                    self.assertEqual(failure.exception.code, 404)
                    self.assertIsNone(failure.exception.headers.get('Content-Encoding'))
                    failure.exception.close()
                shutil.rmtree(release)
                with urlopen(origin + '/libraries/example/' + archive_name + '?download=1') as response:
                    self.assertEqual(response.read(), b'pinned SDK archive')
                    self.assertEqual(response.headers['Content-Type'], 'application/zip')
                    self.assertIn('immutable', response.headers['Cache-Control'])
                for suffix, body in [('', b'library directory'), ('index.json', b'{"schema":1}')]:
                    with urlopen(origin + '/libraries/' + suffix) as response:
                        self.assertEqual(response.read(), body)
                        self.assertNotIn('immutable', response.headers['Cache-Control'])
            finally:
                server.terminate()
                server.wait(timeout=10)
                server.stderr.close()


if __name__ == '__main__':
    unittest.main()
