package app.lumo.client;
import android.app.*;
import android.content.*;
import android.net.VpnService;
import android.os.*;
import java.util.concurrent.*;
import org.json.*;
import libv2ray.*;

public final class Tunnel extends VpnService {
 static volatile String state="off";
 static volatile long since=0;
 static volatile String errorMessage;
 static volatile String reserveId="";
 static final String CHANNEL="lumo_vpn";
 static final ExecutorService queue=Executors.newSingleThreadExecutor();
 static volatile Tunnel active;
 volatile ParcelFileDescriptor device;
 volatile CoreController core;
 volatile boolean ending=false;
 static boolean isReady(){
  Tunnel t=active;
  if(t==null||t.ending||!"on".equals(state))return false;
  ParcelFileDescriptor fd=t.device;
  CoreController controller=t.core;
  try{return fd!=null&&fd.getFileDescriptor().valid()&&controller!=null&&controller.getIsRunning();}
  catch(Exception e){return false;}
 }
 static JSONObject status(String err){
  try{return new JSONObject().put("state",state).put("since",since).put("reserveId",reserveId).put("error",err==null?errorMessage:err);}
  catch(Exception e){return new JSONObject();}
 }
 static void signal(String s,String problem){
  state=s;errorMessage=problem;
  MainActivity a=MainActivity.foreground;
  if(a!=null){a.send(status(problem));errorMessage=null;}
 }
 Notification notice(String text){
  NotificationManager nm=getSystemService(NotificationManager.class);
  nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Подключение VPN",NotificationManager.IMPORTANCE_LOW));
  PendingIntent show=PendingIntent.getActivity(this,1,new Intent(this,MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
  PendingIntent stop=PendingIntent.getService(this,2,new Intent(this,Tunnel.class).setAction("STOP"),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
  return new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.ic_lock_lock)
   .setContentTitle("Lumo").setContentText(text).setOngoing(true).setOnlyAlertOnce(true)
   .setContentIntent(show).addAction(new Notification.Action.Builder(null,"Отключить",stop).build()).build();
 }
 @Override public int onStartCommand(Intent i,int flags,int id){
  if(i==null||"STOP".equals(i.getAction())||!i.hasExtra("config")){
   if(active==this)finishTunnel();else stopSelf(id);
   return START_NOT_STICKY;
  }
  if(active==this)return START_NOT_STICKY;
  ending=false;
  active=this;
  startForeground(9,notice("Подключение VPN…"));
  signal("busy",null);
  queue.execute(()->{
   try{
    if(ending||core!=null)return;
    go.Seq.setContext(getApplicationContext());
    Libv2ray.initCoreEnv(getFilesDir().getAbsolutePath(),"");
    Builder b=new Builder().setSession("Lumo").setMtu(1400)
     .addAddress("172.28.77.1",30).addAddress("fd71:5:77::1",126)
     .addRoute("0.0.0.0",0).addRoute("::",0).addDnsServer(i.getStringExtra("dns"))
     .addDisallowedApplication(getPackageName()).setBlocking(false);
    if(Build.VERSION.SDK_INT>=29)b.setMetered(false);
    String excluded=i.getStringExtra("excluded");
    for(String name:(excluded==null?"":excluded).split("\n")){
     if(name.length()>0&&!name.equals(getPackageName()))b.addDisallowedApplication(name);
    }
    device=b.establish();
    if(device==null)throw new IllegalStateException();
    if(ending||active!=this)return;
    core=Libv2ray.newCoreController(new CoreCallbackHandler(){
     public long onEmitStatus(long code,String text){return 0;}
     public long startup(){return 0;}
     public long shutdown(){finishTunnel();return 0;}
    });
    core.startLoop(i.getStringExtra("config"),device.getFd());
    if(!core.getIsRunning())throw new IllegalStateException();
    if(!ending&&active==this){
     since=System.currentTimeMillis();signal("on",null);
     getSystemService(NotificationManager.class).notify(9,notice(reserveId.isEmpty()?"VPN запущен":"VPN запущен · настроен резерв"));
    }
   }catch(Throwable e){
    errorMessage=e instanceof android.content.pm.PackageManager.NameNotFoundException?"Исключённое приложение не найдено. Проверьте имена пакетов.":"Не удалось запустить VPN. Проверьте конфигурацию, порт и разрешение Android.";
    finishTunnel();
   }
  });
  return START_NOT_STICKY;
 }
 @Override public void onRevoke(){
  errorMessage="Android отозвал разрешение VPN. Проверьте, не включён ли другой VPN.";
  finishTunnel();
 }
 static void disconnect(){
  Tunnel current=active;
  if(current!=null)current.finishTunnel();
 }
 // Android may keep a VpnService bound until its TUN descriptor closes.
 // Release it before stopSelf, even if onDestroy has not been called.
 private synchronized void finishTunnel(){
  if(ending||active!=this)return;
  ending=true;
  queue.execute(()->{
   try{if(core!=null)core.stopLoop();}catch(Throwable ignored){}
   core=null;
   try{if(device!=null)device.close();}catch(Exception ignored){}
   device=null;
   new Handler(Looper.getMainLooper()).post(()->{
    if(active!=this)return;
    stopForeground(STOP_FOREGROUND_REMOVE);
    stopSelf();
    active=null;since=0;reserveId="";signal("off",errorMessage);
   });
  });
 }
 @Override public void onDestroy(){
  finishTunnel();
  super.onDestroy();
 }
}
