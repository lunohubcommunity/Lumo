'use strict';
const assert = require('node:assert/strict');
const core = require('../ui/core');
assert.equal(core.dnsAddress(' 2001:0db8::1 ', true),'2001:db8::1');
assert.equal(core.dnsAddress('1.01.1.1',false),'1.1.1.1');
assert.throws(()=>core.dnsAddress('2001:db8::1',false));
for(const bad of ['::',':::/','1234:','1.2.3.256','[::1]:53','::1?','not-an-ip','ff00::1'])
  assert.throws(()=>core.dnsAddress(bad,true));
const profile = core.parse('vless://2997f7cf-93e6-40cf-8995-8e93cc776345@example.org:443?type=tcp');
const backupProfile = {...profile,host:'other.example.org'};
for (const android of [true,false]) {
  for (const reserve of [false,true]) {
    const opts = {mode:'tun',android,lan:true,bypass:'example.org',backupProfile:reserve?backupProfile:null};
    const cfg = core.config(profile,opts);
    const tun=cfg.inbounds.find(x=>x.protocol==='tun');
    assert.equal(tun.tag,'vpn');
    assert.equal(tun.settings.mtu,1400);
    assert.equal(cfg.inbounds[0].listen,'127.0.0.1');
    if (android) {
      assert.deepEqual(tun.settings,{name:'lumo',mtu:1400});
    } else {
      assert.deepEqual(tun.settings.autoSystemRoutingTable,['0.0.0.0/0','::/0']);
      assert.deepEqual(tun.settings.dns,['172.28.77.2','fd71:5:77::2']);
      assert.deepEqual(cfg.dns.servers,['https://1.1.1.1/dns-query','https://1.0.0.1/dns-query']);
      for(const peer of tun.settings.dns) assert(cfg.routing.rules[1].ip.includes(peer));
      for(const dns of ['9.9.9.9','2606:4700:4700::1111']){
        const custom=core.config(profile,{...opts,dns});
        assert.deepEqual(custom.inbounds[1].settings.dns,[dns]);
        assert.equal(custom.dns,undefined);
      }
      assert.deepEqual(core.config(profile,{...opts,doh:false}).inbounds[1].settings.dns,['1.1.1.1']);
      assert.deepEqual(tun.settings.autoSystemWfpBlockLeak,['dns','misconfigtun']);
      assert.equal(tun.settings.autoOutboundsInterface,'auto');
    }
    const rules=cfg.routing.rules;
    assert.equal(rules[0].inboundTag[0],cfg.dns.tag);
    assert.equal(reserve?rules[0].balancerTag:rules[0].outboundTag,reserve?'resilient':'proxy');
    assert.equal(rules[1].inboundTag[0],tun.tag);
    assert.equal(rules[1].port,'53');
    assert.equal(rules[1].network,'tcp,udp');
    if(android)assert.deepEqual(rules[1].ip,['1.1.1.1']);
    assert.equal(rules[1].outboundTag,'dns-out');
    assert.equal(cfg.outbounds.find(x=>x.tag==='dns-out').protocol,'dns');
    assert.deepEqual(cfg.outbounds.find(x=>x.tag==='dns-out').settings,{});
    const compat=core.config(profile,{...opts,dnsV4Only:true});
    assert.deepEqual(compat.outbounds.find(x=>x.tag==='dns-out').settings,
      android?{}:{rules:[{qType:28,action:'return',rCode:0}]});
    assert.equal(core.config(profile,{...opts,doh:false}).dns,undefined);
    assert.equal(core.config(profile,{...opts,dns:'9.9.9.9'}).dns,undefined);
  }
}
assert.equal(core.config(profile,{mode:'proxy'}).inbounds.length,1);
console.log('TUN platform settings, DNS priority, LAN exclusions and reserve passed');
