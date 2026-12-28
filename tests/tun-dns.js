'use strict';
// Exercise the real DNS outbound with the TUN destinations, without changing OS routes.
const assert = require('node:assert/strict');
const dns = require('node:dns/promises');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const core = require('../ui/core');
const id = '2997f7cf-93e6-40cf-8995-8e93cc776345';
const local = '127.0.0.1';
const live = process.argv.includes('--live');
const children = [];
async function port(){
  const listener=net.createServer();
  await new Promise((ok,fail)=>listener.once('error',fail).listen(0,local,ok));
  const p=listener.address().port;
  await new Promise(ok=>listener.close(ok));
  return p;
}
function run(cfg){
  const p=spawn(process.argv[2],['run','-c','stdin:'],{windowsHide:true});
  children.push(p);
  p.stdout.on('data',data=>{if(/failed to start/i.test(data))console.error(String(data));});
  p.stderr.pipe(process.stderr);
  p.stdin.end(JSON.stringify(cfg));
  return p;
}
async function check(mode){
  const remote=await port();
  const cfg=core.config(core.parse('vless://'+id+'@'+local+':'+remote),
    {mode:'tun',lan:true,dnsV4Only:mode==='v4'});
  const peers=cfg.inbounds[1].settings.dns;
  const endpoints=[];
  for(const address of peers) endpoints.push({
    tag:'vpn',listen:local,port:await port(),protocol:'dokodemo-door',
    settings:{network:'tcp,udp',address,port:53}
  });
  if(live){
    const allowed=mode==='backup'?['1.0.0.1']:['1.0.0.1','1.1.1.1'];
    run({log:{loglevel:'warning'},
      inbounds:[{protocol:'vless',listen:local,port:remote,settings:{decryption:'none',clients:[{id}]}}],
      outbounds:[{protocol:'freedom',settings:{firewall:[{action:'allow',ip:allowed,port:443},{action:'block'}]}}]});
  }else{
    cfg.dns.hosts={'full:lumo.test':['192.0.2.44','2001:db8::44']};
  }
  const name=live?'www.gstatic.com':'lumo.test';
  for(const endpoint of endpoints){
    const client=run({...cfg,inbounds:[endpoint]});
    try{
      await sleep(550);
      assert.equal(client.exitCode,null,'Xray stopped');
      const r=new dns.Resolver({timeout:9500,tries:1});
      r.setServers([local+':'+endpoint.port]);
      const v4=await r.resolve4(name);
      assert(v4.length>0);
      if(!live)assert.deepEqual(v4,['192.0.2.44']);
      if(mode==='v4')await assert.rejects(r.resolve6(name),{code:'ENODATA'});
      else{
        const v6=await r.resolve6(name);
        assert(v6.length>0);
        if(!live)assert.deepEqual(v6,['2001:db8::44']);
      }
      console.log(mode,endpoint.settings.address,'A + AAAA OK');
    }finally{client.kill();}
  }
}
(async()=>{
  try{
    await check('dual');
    await check(live?'backup':'v4');
  }finally{for(const p of children)if(p.exitCode===null&&!p.killed)p.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
