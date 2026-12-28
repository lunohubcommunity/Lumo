'use strict';
const assert = require('node:assert/strict');
const selectServer = require('../ui/select');
const core = require('../ui/core');
async function run() {
  const nodes = [1, 2, 3, 4, 5, 6].map((id) => ({
    id,
    host: 'node' + id + '.example',
    port: 443,
    type: 'vless',
    net: 'tcp',
  }));
  const tried = [];
  const io = {
    ping: async (p) => p.id * 10,
    result() {},
    progress() {},
    failed() {},
    cleanup: async () => {},
    cancelled: () => false,
    probe: async (p) => {
      tried.push(p.id);
      return p.id === 1 ? -1 : 100;
    },
  };
  const best = await selectServer([...nodes].reverse(), io);
  assert.deepEqual(tried.slice(0, 3), [1, 2, 3]);
  assert.equal(best.candidate.id, 2);
  let probes = 0;
  await assert.rejects(
    selectServer(nodes, {
      ...io,
      probe: async () => {
        probes++;
        return -1;
      },
    }),
    /вручную/,
  );
  assert.equal(probes, 6);
  const quick = await selectServer(nodes, { ...io, probe: async (p) => (p.id === 1 ? 2900 : 180) });
  assert.equal(quick.candidate.id, 2);
  const udp = await selectServer([{ ...nodes[1], type: 'hysteria' }], {
    ...io,
    ping: () => assert.fail(),
  });
  assert.equal(udp.candidate.id, 2);
  let cancelled = false;
  const stop = await selectServer(nodes, {
    ...io,
    cancelled: () => cancelled,
    probe: async () => {
      cancelled = true;
      return 5;
    },
  });
  assert.equal(stop, undefined);
  await assert.rejects(selectServer(nodes, { ...io, ping: async () => -1 }), /Нет ответа/);
  const profile = core.parse('socks://localhost:1024');
  for (const opt of [{ mode: 'tun' }, { android: true }]) {
    const cfg = core.config(profile, opt);
    assert.equal(cfg.dns.servers[0], 'https://1.1.1.1/dns-query');
    assert.equal(cfg.routing.rules[0].outboundTag, 'proxy');
    assert.equal(cfg.routing.rules[1].outboundTag, 'dns-out');
    assert.equal(core.config(profile, { ...opt, dns: '9.9.9.9' }).dns, undefined);
    assert.equal(core.config(profile, { ...opt, doh: false }).dns, undefined);
  }
  assert.equal(core.config(profile, {}).dns, undefined);
  const parallel = { ...io, reserve: true };
  const pair = await selectServer(nodes, {
    ...parallel,
    probe: async (p) => (p.id === 1 ? -1 : p.id * 10),
  });
  assert.equal(pair.candidate.id, 2);
  assert.equal(pair.reserve.id, 3);
  const solo = await selectServer(nodes.slice(1, 2), parallel);
  assert.equal(solo.reserve, undefined);
  assert.equal(solo.candidate.id, 2);
  let cleaned = 0;
  let abort = false;
  const cancelledPair = await selectServer(nodes, {
    ...parallel,
    cancelled: () => abort,
    probe: async () => {
      abort = true;
      return 1;
    },
    cleanup: async () => {
      cleaned++;
    },
  });
  assert.equal(cancelledPair, undefined);
  assert.equal(cleaned, 1);
  const multi = core.config(profile, {
    android: true,
    lan: true,
    backupProfile: core.parse('socks://localhost:1025'),
  });
  assert.equal(multi.routing.rules[0].balancerTag, 'resilient');
  assert.equal(multi.routing.rules.at(-1).balancerTag, 'resilient');
  assert.equal(multi.routing.balancers[0].fallbackTag, 'reserve');
  assert.equal(multi.outbounds.find((out) => out.tag === 'reserve').settings.port, 1025);
  assert(!core.config(profile, { reserve: true }).observatory);
  console.log('Auto selection, fallback, delayed server, UDP, cancellation and DNS tests passed');
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
