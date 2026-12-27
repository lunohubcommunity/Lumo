'use strict';
const assert = require('node:assert/strict');
const core = require('../ui/core');
const link = (label) =>
  'vless://2997f7cf-93e6-40cf-8995-8e93cc776345@server.example:443?security=tls#' +
  encodeURIComponent(label);
const message = link('📱 Kolv VPN · Нужна проверка устройств. Установите клиент');
const good = link('Сервер 1');
const base64 = (s) => Buffer.from(s).toString('base64');
for (const body of [message, base64(message), link('Device verification required')]) {
  assert.throws(() => core.subscription({body}), e => e.device && e.message.includes('HWID'));
}
assert.throws(() => core.subscription({device:'limit'}), /лимит устройств/);
assert.throws(() => core.subscription({device:'unsupported',body:good}), /HWID/);
assert.throws(() => core.subscription({body:link('Достигнут лимит устройств')}), /лимит устройств/);
const result = core.subscription({body:base64(message + '\n' + good)});
assert.equal(result.skipped, 1);
assert.deepEqual(result.nodes.map(p => p.name), ['Сервер 1']);
assert.equal(core.subscription({body:good}).nodes.length, 1);
assert.equal(core.subscription({body:link('HWID VPN')}).nodes.length, 1);
console.log('Subscription notices, base64, server list and device limits passed');
