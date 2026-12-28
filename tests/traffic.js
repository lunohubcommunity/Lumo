// Real loopback request through the packaged host, Xray client, Xray server and HTTP endpoint.
const cp = require('node:child_process'),
  http = require('node:http'),
  net = require('node:net'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const Core = require('../ui/core'),
  bin = path.resolve(process.argv[2] || 'bin');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function port() {
  let t = net.createServer();
  await new Promise((r) => t.listen(0, '127.0.0.1', r));
  const n = t.address().port;
  await new Promise((r) => t.close(r));
  return n;
}
async function run() {
  const endpoint = http.createServer((req, res) => {
    res.end('lumo-test-' + req.url);
  });
  await new Promise((r) => endpoint.listen(0, '127.0.0.1', r));
  try {
    const certDir = process.env.LUMO_TEST_CERT_DIR;
    for (const protocol of ['socks', 'vless', 'vmess', 'shadowsocks', 'trojan', 'ss-chacha', 'ss2022',
      ...(certDir ? ['hysteria'] : [])]) {
      const a = await port(),
        b = await port(),
        uuid = '2997f7cf-93e6-40cf-8995-8e93cc776345';
      let link = protocol + '://' + uuid + '@127.0.0.1:' + a;
      let settings = { clients: [{ id: uuid }], decryption: 'none' };
      if (protocol === 'socks') {
        settings = { auth: 'noauth' };
        link = 'socks://127.0.0.1:' + a;
      }
      if (protocol === 'vmess')
        link =
          'vmess://' +
          Buffer.from(JSON.stringify({ id: uuid, add: '127.0.0.1', port: a })).toString('base64');
      if (protocol === 'shadowsocks') {
        settings = { method: 'aes-128-gcm', password: 'test-password', network: 'tcp' };
        link = 'ss://aes-128-gcm:test-password@127.0.0.1:' + a;
      }
      if (protocol === 'trojan') {
        settings = { clients: [{ password: uuid }] };
        link += '?security=none';
      }
      const cfg = {
        log: { loglevel: 'warning' },
        inbounds: [{ listen: '127.0.0.1', port: a, protocol, settings }],
        outbounds: [
          {
            protocol: 'freedom',
            settings: {
              firewall: [
                { action: 'allow', ip: ['127.0.0.1'], port: endpoint.address().port },
                { action: 'block' },
              ],
            },
          },
        ],
      };
      if (protocol.startsWith('ss')) {
        const method = protocol === 'ss2022' ? '2022-blake3-aes-128-gcm' : 'chacha20-ietf-poly1305';
        const password = protocol === 'ss2022' ? Buffer.alloc(16, 7).toString('base64') : 'test:@+%23';
        cfg.inbounds[0].protocol = 'shadowsocks';
        cfg.inbounds[0].settings = { method, password, network: 'tcp' };
        const user = protocol === 'ss2022' ? method + ':' + encodeURIComponent(password)
          : Buffer.from(method + ':' + password).toString('base64url');
        link = 'ss://' + user + '@127.0.0.1:' + a;
      }
      const certificateFile = certDir && path.join(certDir, 'cert.pem');
      if (protocol === 'hysteria') {
        cfg.inbounds[0].settings = {version:2, users:[{auth:uuid}]};
        cfg.inbounds[0].streamSettings = {network:'hysteria',security:'tls',hysteriaSettings:{version:2},
          tlsSettings:{alpn:['h3'], certificates:[{certificateFile,keyFile:path.join(certDir,'key.pem')}]}};
        link = 'hy2://' + uuid + '@127.0.0.1:' + a + '?sni=localhost&congestion=bbr';
      }
      const client = Core.config(Core.parse(link), { port: b });
      if (protocol === 'hysteria') {
        client.outbounds[0].streamSettings.tlsSettings.certificates = [{usage:'verify',certificateFile}];
      }
      const server = cp.spawn(path.join(bin, 'xray.exe'), ['run', '-c', 'stdin:'], {
        windowsHide: true,
      });
      server.stdout.on('data', (x) => {
        if (x.toString().includes('Failed')) console.error(x.toString());
      });
      server.stdin.end(JSON.stringify(cfg));
      const host = cp.spawn(path.join(bin, 'LumoHost.exe'), [], { windowsHide: true });
      host.stdin.write(JSON.stringify(client) + '\n');
      try {
        await sleep(900);
        const msg = await new Promise((resolve, reject) => {
          const req = http.get(
            {
              host: '127.0.0.1',
              port: b,
              path: 'http://127.0.0.1:' + endpoint.address().port + '/ok',
              headers: { host: '127.0.0.1:' + endpoint.address().port },
              agent: false,
              timeout: 4000,
            },
            (res) => {
              let s = '';
              res.on('data', (x) => (s += x));
              res.on('end', () => resolve(s));
            },
          );
          req.on('timeout', () => req.destroy(Error('timeout')));
          req.on('error', reject);
        });
        assert.equal(msg, 'lumo-test-/ok');
        console.log(protocol, 'HTTP OK');
      } catch (e) {
        console.error(protocol, e.message, host.exitCode, server.exitCode);
        process.exitCode = 1;
      } finally {
        server.kill();
        host.stdin.end();
        for (let i = 0; i < 60 && host.exitCode === null; i++) await sleep(100);
        if (host.exitCode === null) {
          host.kill();
          throw Error('Host did not exit');
        }
        await new Promise((resolve, reject) => {
          let socket = net.connect(b, '127.0.0.1', () => {
            socket.destroy();
            reject(Error('Port not released'));
          });
          socket.on('error', resolve);
        });
      }
    }
  } finally {
    endpoint.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
