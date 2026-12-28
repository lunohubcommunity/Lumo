'use strict';
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const Core = require('../ui/core');
const select = require('../ui/select');

async function run() {
  const key = Buffer.alloc(32, 5).toString('base64url');
  const uuid = '2997f7cf-93e6-40cf-8995-8e93cc776345';
  const uri = 'vless://' + uuid + '@example.org:443?security=reality&sni=example.org&pbk=' +
    key + '&fp=chrome&flow=xtls-rprx-vision&sid=1234&type=';
  const manual = Core.parse('ss://aes-128-gcm:demo@example.org:443#Авто выбор 🚀');
  const tcp = Core.parse(uri + 'tcp');
  const raw = Core.parse(uri.replace('example.org:', 'other.example.org:') + 'raw');
  const other = [manual, Core.parse(uri + 'grpc'), Core.parse(uri.replace('reality','tls') + 'tcp'),
    Core.parse('hy2://demo@other.example.org:443')];
  assert(Core.autoName(manual.name));
  assert(Core.autoName('Автоподбор'));
  assert(Core.autoName('Auto_Select'));
  assert(!other.some(Core.isReality));
  const json = {
    remarks: 'Авто выбор 🚀',
    inbounds: [{listen:'0.0.0.0'}],
    outbounds: [Core.outbound(manual), {protocol:'freedom'}, Core.outbound(tcp),
      {...Core.outbound(raw), settings:{vnext:[{address:raw.host, port:raw.port,
        users:[{id:uuid, flow:'xtls-rprx-vision', encryption:'none'}]}]}},
      {...Core.outbound(tcp), proxySettings:{tag:'chain'}}],
  };
  const peers = Core.subscription({body:JSON.stringify([json])}).nodes;
  assert.equal(peers.length, 2);
  assert(peers.every(Core.isReality));
  assert.equal(peers[1].key,uuid);
  const upper = JSON.parse(JSON.stringify(json));
  upper.outbounds[2].streamSettings.network='RAW';
  upper.outbounds[2].streamSettings.security='REALITY';
  assert.equal(Core.list(JSON.stringify(upper)).nodes.filter(Core.isReality).length,2);
  const pool = [...other,...peers].map((p,id)=>({...p,id}));
  const seen = [];
  const io = { eligible:Core.isReality, preferred:0, reserve:true,
    cancelled:()=>false, cleanup:async()=>{}, progress(){}, result(){}, failed(){},
    ping:async p=>{seen.push(p);return 1;}, probe:async p=>{seen.push(p); return p.id;},
  };
  const {candidate, reserve} = await select(pool,io);
  assert.equal(seen.length,4);
  assert(seen.every(Core.isReality));
  assert.equal(candidate.host,tcp.host);
  assert.equal(reserve.host,raw.host);
  await assert.rejects(select(other,io), /REALITY/);
  await assert.rejects(select(pool,{...io,probe:async()=>-1}), /HTTPS/);
  assert.throws(()=>Core.config(manual,{smart:'reality'}), /REALITY/);
  assert.throws(()=>Core.config(tcp,{smart:'reality',backupProfile:manual}), /REALITY/);
  for (const opts of [{mode:'proxy'}, {mode:'tun'}, {android:true}]) {
    const config = Core.config(candidate,{...opts,smart:'reality',backupProfile:reserve});
    assert.equal(config.inbounds[0].listen,'127.0.0.1');
    assert.equal(config.routing.balancers[0].fallbackTag,'reserve');
    for (const tag of ['proxy','reserve']) {
      const out = config.outbounds.find(o=>o.tag===tag);
      assert.equal(out.protocol,'vless');
      assert.equal(out.settings.flow,'xtls-rprx-vision');
      assert.equal(out.streamSettings.network,'tcp');
      assert.equal(out.streamSettings.security,'reality');
      assert.equal(out.streamSettings.realitySettings.publicKey,key);
      assert.equal(out.streamSettings.realitySettings.shortId,'1234');
    }
    const proc=cp.spawnSync(process.argv[2] || 'xray.exe', ['run','-test','-c','stdin:'],
      {input:JSON.stringify(config),windowsHide:true});
    assert.equal(proc.status,0,proc.error?.message || proc.stdout?.toString());
  }
  console.log('REALITY-only selection, JSON import, fail-closed, reserve, Windows Proxy/TUN and Android JSON passed');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
