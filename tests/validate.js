const c = require('../ui/core'),
  assert = require('node:assert/strict'),
  cp = require('node:child_process');
const uuid = '2997f7cf-93e6-40cf-8995-8e93cc776345';
const b64 = (x) => Buffer.from(x).toString('base64');
const samples = [
  'socks://localhost:1024',
  'socks5://u:p@localhost:1025',
  'ss://' + b64('aes-128-gcm:secret') + '@127.0.0.1:4141#SS',
  'trojan://pa%3Ass@server.example:443?sni=server.example',
  'vless://' + uuid + '@127.0.0.1:2211?type=tcp',
  'vless://' +
    uuid +
    '@example.com:443?security=tls&type=ws&path=%2Fa&host=example.com#%D0%A2%D0%B5%D1%81%D1%82',
  'vless://' +
    uuid +
    '@example.com:443?security=reality&sni=example.com&pbk=' +
    Buffer.alloc(32, 5).toString('base64url') +
    '&flow=xtls-rprx-vision&sid=1234',
  'vmess://' +
    b64(JSON.stringify({ add: 'example.org', id: uuid, port: '443', net: 'ws', tls: 'tls' })),
  'hysteria2://secret@example.org:443',
  'hy2://pass%3Aword@example.org?congestion=bbr',
  'hy2://secret@example.org:443,500-550?obfs=salamander&obfs-password=pass',
  'ss://' + b64('chacha20-ietf-poly1305:test%20@127.0.0.1:4141'),
  'ss://2022-blake3-aes-128-gcm:' + encodeURIComponent(Buffer.alloc(16, 7).toString('base64')) + '@example.org:443',
  'vless://' + uuid + '@example.com:443?type=xhttp&security=tls',
  'vless://' + uuid + '@example.com:443?type=grpc&security=tls&serviceName=test',
];
const extra = {
  xmux: { maxConnections: 3, cMaxReuseTimes: '10-20', hKeepAlivePeriod: 15 },
  scMaxBufferedPosts: 30,
  scMinPostsIntervalMs: '30-40',
  xPaddingBytes: '20-60',
  scMaxEachPostBytes: 1000000,
  uplinkHTTPMethod: 'POST',
  uplinkDataPlacement: 'body',
  uplinkChunkSize: '2048-4096',
  uplinkDataKey: 'payload',
};
const xhttp =
  'vless://' + uuid + '@example.com:443?type=xhttp&security=tls&mode=packet-up&path=%2Fx&extra=';
samples.push(xhttp + encodeURIComponent(JSON.stringify(extra)));
const xsettings = c.outbound(c.parse(samples.at(-1))).streamSettings.xhttpSettings;
assert.deepEqual(xsettings, { path: '/x', host: '', mode: 'packet-up', ...extra });
const roundTrip = c.list(JSON.stringify(c.config(c.parse(samples.at(-1))))).nodes[0];
assert.deepEqual(c.outbound(roundTrip).streamSettings.xhttpSettings, xsettings);
assert.throws(() => c.outbound(c.parse(xhttp + '%7B')), /XHTTP/);
assert.equal(c.list(b64(samples.join('\n'))).nodes.length, samples.length);
assert.equal(c.list(samples[5]).nodes[0].name, 'Тест');
assert.throws(() => c.list('bad'));
assert.throws(() => c.list('socks://localhost:65536'));
assert.equal(c.list('socks://a:111\nsocks://a:111\nbad').skipped, 1);
assert.equal(c.parse(samples[9]).port,443);
assert.equal(c.parse(samples[9]).key,'pass:word');
assert.equal(c.parse(samples[11]).key,'test%20');
assert.throws(()=>c.outbound(c.parse('hy2://secret@example.org:800-400')));
let count = 0;
for (let raw of samples) {
  const p = c.parse(raw);
  const exported = JSON.stringify(c.config(p, {}));
  const again = c.list(exported).nodes[0];
  assert.equal(again.host, p.host);
  assert.equal(again.type, p.type);
  assert.equal(again.port, p.port);
  assert.equal(again.key, p.key);
  assert.equal(again.net, p.net);
  assert.equal(again.security, p.security);
  for (let opts of [
    { mode: 'proxy' },
    { mode: 'tun', lan: true, bypass: 'example.org' },
    { android: true },
    { android: true, backupProfile: c.parse(samples[0]) },
    { mode: 'tun', backupProfile: c.parse(samples[0]) },
  ]) {
    const j = c.config(p, opts);
    const r = cp.spawnSync(process.argv[2] || 'xray.exe', ['run', '-test', '-c', 'stdin:'], {
      input: JSON.stringify(j),
    });
    if (r.error) throw r.error;
    if (r.status) {
      console.log(raw, opts, r.stdout.toString().slice(-600));
      process.exitCode = 1;
      break;
    }
    count++;
  }
}
console.log(count, 'configurations accepted');
