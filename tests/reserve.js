// Local traffic stays on loopback. Only the Xray observatory makes its normal HTTPS request.
const { spawn } = require('node:child_process');
const net = require('node:net'),
  http = require('node:http'),
  path = require('node:path');
const assert = require('node:assert/strict');
const core = require('../ui/core');
const bin = path.resolve(process.argv[2] || '.build/Lumo');
const ip = '127.0.0.1',
  uuid = '2997f7cf-93e6-40cf-8995-8e93cc776345';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const children = [];
const listen = (s) => new Promise((r) => s.listen(0, ip, () => r(s.address().port)));
async function port() {
  const s = net.createServer(),
    p = await listen(s);
  await new Promise((r) => s.close(r));
  return p;
}
function launch(config) {
  const p = spawn(path.join(bin, 'xray.exe'), ['run', '-c', 'stdin:'], { windowsHide: true });
  children.push(p);
  p.stdin.end(JSON.stringify(config));
  p.reads = 0;
  p.stdout.on('data', (buf) => {
    const txt = buf.toString();
    if (txt.includes('accepted tcp:127.0.0.1:')) p.reads++;
    if (txt.includes('Failed to start')) console.error(txt);
  });
  p.stderr.resume();
  return p;
}
async function main() {
  const endpoint = http.createServer((req, res) => res.end('received'));
  const target = await listen(endpoint);
  const local = await port(),
    first = await port(),
    second = await port();
  const node = (p) => core.parse('vless://' + uuid + '@' + ip + ':' + p);
  const server = (p) =>
    launch({
      log: { loglevel: 'warning' },
      inbounds: [
        {
          protocol: 'vless',
          port: p,
          listen: ip,
          settings: { clients: [{ id: uuid }], decryption: 'none' },
        },
      ],
      outbounds: [
        {
          protocol: 'freedom',
          settings: {
            firewall: [
              { action: 'allow', ip: [ip], port: target },
              { action: 'allow', port: 443 },
              { action: 'block' },
            ],
          },
        },
      ],
    });
  const fetch = () =>
    new Promise((resolve) => {
      const host = ip + ':' + target;
      const req = http.get(
        {
          host: ip,
          port: local,
          path: 'http://' + host + '/',
          headers: { host },
          agent: false,
          timeout: 2000,
        },
        (res) => {
          let data = '';
          res.on('data', (x) => (data += x));
          res.on('end', () => resolve(data === 'received'));
        },
      );
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve(false));
    });
  const via = async (p, ttl) => {
    const end = Date.now() + ttl;
    while (Date.now() < end) {
      const count = p.reads;
      const ok = await fetch();
      await wait(250);
      if (ok && p.reads > count) return;
      await wait(500);
    }
    throw Error('No response via expected route');
  };
  try {
    const a = server(first),
      b = server(second);
    const config = core.config(node(first), { port: local, backupProfile: node(second) });
    config.observatory.probeInterval = '3s';
    await wait(500);
    const client = launch(config);
    await wait(1700);
    await via(a, 6000);
    console.log('Primary delivers HTTP');
    a.kill();
    await via(b, 22000);
    console.log('New connections use the reserve after primary failure');
    const restored = server(first);
    await via(restored, 22000);
    assert.equal(client.exitCode, null);
    console.log('Primary restored without restarting the client');
  } finally {
    children.forEach((p) => {
      if (p.exitCode === null) p.kill();
    });
    endpoint.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
