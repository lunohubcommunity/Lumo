package app.lumo.client;

import android.app.*;
import android.content.*;
import android.net.*;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.util.Base64;
import android.security.keystore.*;
import java.util.concurrent.*;
import java.nio.charset.StandardCharsets;
import java.net.*;
import java.io.*;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

public final class MainActivity extends Activity {
 static final int REQUEST_VPN=21, REQUEST_FILE=22;
 WebView web;
 ValueCallback<Uri[]> chooser;
 JSONObject consent,scan;
 volatile Release update;
 JSONObject waitingUpdate;
 final java.util.concurrent.atomic.AtomicBoolean updating=new java.util.concurrent.atomic.AtomicBoolean();
 final ExecutorService pool=Executors.newFixedThreadPool(7);
 final java.util.concurrent.atomic.AtomicInteger probeEpoch=new java.util.concurrent.atomic.AtomicInteger();
 final ExecutorService storage=Executors.newSingleThreadExecutor();
 static final String HOME="https://lumo.invalid/";
 static volatile MainActivity foreground;
 @Override public void onCreate(Bundle b){
  super.onCreate(b);
  web=new WebView(this);
  web.setBackgroundColor(0xff090c0b);
  android.widget.FrameLayout root=new android.widget.FrameLayout(this);
  root.setBackgroundColor(0xff090c0b);
  root.addView(web,new android.widget.FrameLayout.LayoutParams(-1,-1));
  if(Build.VERSION.SDK_INT>=30){
   getWindow().setDecorFitsSystemWindows(false);
   root.setOnApplyWindowInsetsListener((v,insets)->{
    android.graphics.Insets gap=insets.getInsets(WindowInsets.Type.systemBars()
     |WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
    v.setPadding(gap.left,gap.top,gap.right,gap.bottom);
    return WindowInsets.CONSUMED;
   });
  }
  setContentView(root);
  WebSettings prefs=web.getSettings();
  prefs.setJavaScriptEnabled(true);
  prefs.setAllowFileAccess(false);prefs.setAllowContentAccess(false);
  prefs.setSaveFormData(false);
  prefs.setDomStorageEnabled(false);prefs.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return true;}
   @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest request){
    String u=request.getUrl().toString();
    if(u.startsWith(HOME)){
     String name=u.substring(HOME.length());
     if(name.matches("(flags/)?[a-zA-Z0-9_-]+\\.(js|css|html|svg)")){
      String type=name.endsWith(".js")?"application/javascript":name.endsWith(".css")?"text/css":name.endsWith(".svg")?"image/svg+xml":"text/html";
      try{return new WebResourceResponse(type,"UTF-8",getAssets().open("ui/"+name));}catch(Exception ignored){}
     }
    }
    return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
   }
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> result,FileChooserParams params){
    if(chooser!=null)chooser.onReceiveValue(null);
    chooser=result;Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
    String[] types=params.getAcceptTypes();
    i.setType(types.length==1&&types[0].startsWith("image/")?"image/*":"*/*");
    try{startActivityForResult(i,REQUEST_FILE);}catch(Exception e){chooser.onReceiveValue(null);chooser=null;}
    return true;
   }
  });
  web.addJavascriptInterface(new Bridge(),"LumoNative");
  web.loadUrl(HOME+"index.html");
 }
 @Override protected void onResume(){super.onResume();foreground=this;send(Tunnel.status(null));}
 @Override protected void onPause(){if(foreground==this)foreground=null;super.onPause();}
 @Override protected void onDestroy(){
  pool.shutdownNow();storage.shutdown();
  if(chooser!=null)chooser.onReceiveValue(null);
  if(web.getParent() instanceof ViewGroup)((ViewGroup)web.getParent()).removeView(web);
  web.removeJavascriptInterface("LumoNative");web.destroy();web=null;super.onDestroy();
 }
 @Override public void onBackPressed(){
  web.evaluateJavascript("window.back && window.back()",result->{if(!"true".equals(result))moveTaskToBack(true);});
 }
 void send(JSONObject m){
  runOnUiThread(()->{
   if(web!=null&&!isFinishing())web.evaluateJavascript("window.receive && window.receive("+m.toString()+")",null);
  });
 }
 void reply(JSONObject req,Object value,String error){
  try{send(new JSONObject().put("id",req.getInt("id")).put("value",value).put("error",error));}catch(Exception ignored){}
 }
 final class Bridge {
  @JavascriptInterface public void post(String raw){
   try{
    JSONObject r=new JSONObject(raw);String op=r.getString("op");
    switch(op){
     case "checkUpdate":case "updateApp":updateRequest(r,op.equals("checkUpdate"));break;
     case "load":case "save":
      storage.execute(()->{
       try{
        if(op.equals("save")){save(r.getString("value"));reply(r,true,null);}
        else reply(r,load(),null);
       }catch(Exception e){reply(r,null,"Не удалось открыть хранилище профилей");}
      });break;
     case "cancelProbes":
      probeEpoch.incrementAndGet();reply(r,true,null);break;
     case "tunStatus":
      pool.execute(()->reply(r,Tunnel.isReady(),null));break;
     case "probe":
      int epoch=probeEpoch.get();
      pool.execute(()->{
       try{
        if(epoch!=probeEpoch.get()||!"off".equals(Tunnel.state)){reply(r,-1,null);return;}
        go.Seq.setContext(getApplicationContext());
        libv2ray.Libv2ray.initCoreEnv(getFilesDir().getAbsolutePath(),"");
        String site=r.optBoolean("secondary")?"https://cp.cloudflare.com/generate_204":"https://www.gstatic.com/generate_204";
        long delay=libv2ray.Libv2ray.measureOutboundDelay(r.getString("value"),site);
        reply(r,epoch!=probeEpoch.get()||delay<0?-1:Math.max(1,delay),null);
       }catch(Throwable e){reply(r,-1,null);}
      });break;
     case "ping":case "test":case "fetch":
      pool.execute(()->{
       try{
        if(op.equals("ping")){
         long start=SystemClock.elapsedRealtime();
         try(Socket s=new Socket()){
          s.connect(new InetSocketAddress(r.getString("host"),r.getInt("port")),3500);
          reply(r,Math.max(1,SystemClock.elapsedRealtime()-start),null);
         }catch(Exception ex){reply(r,-1,null);}
        }else reply(r,download(r,op.equals("test")),null);
       }catch(Exception e){reply(r,null,op.equals("test")?"Нет ответа от тестового сайта через прокси. Проверьте сервер.":"Подписка не загрузилась. Проверьте ссылку и подключение.");}
      });break;
     default:runOnUiThread(()->ui(r,op));
    }
   }catch(Exception ignored){}
  }
 }
 void updateRequest(JSONObject r,boolean check){
  if(!updating.compareAndSet(false,true)){reply(r,null,"Проверка уже запущена");return;}
  pool.execute(()->{
   try{
    if(check){
     Release found=Release.check();
     update=found.newer()?found:null;
     reply(r,new JSONObject().put("version",found.version).put("size",found.size).put("newer",found.newer()),null);
     return;
    }
    Release target=update;
    if(target==null||!target.version.equals(r.optString("value"))||!"off".equals(Tunnel.state))throw new IOException();
    File apk=UpdateProvider.apk(this);
    target.download(apk,n->{try{send(new JSONObject().put("updateProgress",n));}catch(Exception ignored){}});
    android.content.pm.PackageManager pm=getPackageManager();
    android.content.pm.PackageInfo next=pm.getPackageArchiveInfo(apk.getAbsolutePath(),android.content.pm.PackageManager.GET_SIGNATURES);
    android.content.pm.PackageInfo current=pm.getPackageInfo(getPackageName(),android.content.pm.PackageManager.GET_SIGNATURES);
    if(next==null||!getPackageName().equals(next.packageName)||next.versionCode<=current.versionCode||
       next.signatures==null||next.signatures.length!=1||!java.util.Arrays.equals(current.signatures,next.signatures))
      throw new java.security.SignatureException();
    runOnUiThread(()->{
     try{
      if(foreground!=this||!"off".equals(Tunnel.state)){reply(r,null,"Вернитесь в Lumo и нажмите «Обновить»");return;}
      if(!pm.canRequestPackageInstalls()){
       waitingUpdate=r;
       startActivityForResult(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())),26);
       return;
      }
      Intent install=new Intent(Intent.ACTION_VIEW).setDataAndType(UpdateProvider.URI,UpdateProvider.MIME);
      install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      startActivity(install);reply(r,true,null);
     }catch(Exception ex){waitingUpdate=null;reply(r,null,"Не удалось открыть установщик Android");}
    });
   }catch(java.security.SignatureException ex){reply(r,null,"Проверка подписи не пройдена. Установка отменена.");}
   catch(Exception ex){reply(r,null,check?"Не удалось проверить обновления. Повторите позже.":"Не удалось загрузить обновление. Проверьте сеть и повторите.");}
   finally{updating.set(false);}
  });
 }
 void ui(JSONObject r,String op){
  try{
   ClipboardManager cb=(ClipboardManager)getSystemService(CLIPBOARD_SERVICE);
   switch(op){
    case "scan":
     scan=r;
     if(checkSelfPermission(android.Manifest.permission.CAMERA)==0)startActivityForResult(new Intent(this,Scanner.class),24);
     else requestPermissions(new String[]{android.Manifest.permission.CAMERA},25);
     return;
    case "status":reply(r,Tunnel.status(null),null);return;
    case "paste":
     ClipData d=cb.getPrimaryClip();
     reply(r,d!=null&&d.getItemCount()>0?String.valueOf(d.getItemAt(0).getText()):"",null);return;
    case "copy":
     ClipData clip=ClipData.newPlainText("Lumo",r.getString("value"));
     if(Build.VERSION.SDK_INT>=33){PersistableBundle flags=new PersistableBundle();flags.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE,true);clip.getDescription().setExtras(flags);}
     cb.setPrimaryClip(clip);reply(r,true,null);return;
    case "start":
     if(consent!=null||!"off".equals(Tunnel.state))throw new IllegalStateException();
     Intent i=VpnService.prepare(this);
     if(i!=null){consent=r;startActivityForResult(i,REQUEST_VPN);}
     else launch(r);
     return;
    case "stop":
     Tunnel.disconnect();reply(r,true,null);return;
    default:throw new IllegalArgumentException();
   }
  }catch(Exception e){consent=null;reply(r,null,"Не удалось выполнить действие. Проверьте разрешения.");}
 }
 void launch(JSONObject r){
  try{
   Tunnel.errorMessage=null;Tunnel.state="busy";Tunnel.reserveId=r.optString("reserveId","");
   Intent i=new Intent(this,Tunnel.class).putExtra("config",r.getString("value")).putExtra("dns",r.getString("dns")).putExtra("excluded",r.optString("excluded",""));
   startForegroundService(i);reply(r,true,null);
  }catch(Exception e){
   Tunnel.state="off";Tunnel.reserveId="";Tunnel.since=0;
   send(Tunnel.status(null));reply(r,null,"Не удалось запустить VPN");return;
  }
  try{
   if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=0)
    requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},23);
  }catch(Exception ignored){ /* Notification permission does not determine VPN state. */ }
 }
 @Override public void onRequestPermissionsResult(int code,String[] names,int[] results){
  super.onRequestPermissionsResult(code,names,results);
  if(code==25&&scan!=null){
   if(results.length>0&&results[0]==0)startActivityForResult(new Intent(this,Scanner.class),24);
   else{reply(scan,null,"Доступ к камере не разрешён. Выберите QR-код из изображения.");scan=null;}
  }
 }
 @Override protected void onActivityResult(int request,int result,Intent data){
  super.onActivityResult(request,result,data);
  if(request==26&&waitingUpdate!=null){
   JSONObject ticket=waitingUpdate;waitingUpdate=null;
   if(getPackageManager().canRequestPackageInstalls())getWindow().getDecorView().post(()->updateRequest(ticket,false));
   else reply(ticket,null,"Установка из Lumo не разрешена. Обновление отменено.");
   return;
  }
  if(request==24&&scan!=null){
   reply(scan,result==RESULT_OK&&data!=null?data.getStringExtra("value"):"",null);scan=null;
  }else if(request==REQUEST_VPN&&consent!=null){
   JSONObject r=consent;consent=null;
   if(result==RESULT_OK)launch(r);else reply(r,null,"Подключение VPN отменено");
  }else if(request==REQUEST_FILE&&chooser!=null){
   Uri uri=result==RESULT_OK&&data!=null?data.getData():null;
   chooser.onReceiveValue(uri!=null&&"content".equals(uri.getScheme())?new Uri[]{uri}:null);chooser=null;
  }
 }
 static String deviceId(String androidId,String host)throws Exception{
  if(androidId==null||androidId.isEmpty())throw new IOException();
  String input="app.lumo.client/v1\n"+host.toLowerCase(java.util.Locale.ROOT)+"\n"+androidId;
  byte[] hash=java.security.MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8));
  StringBuilder hex=new StringBuilder(64);
  for(byte b:hash)hex.append(Character.forDigit((b>>4)&15,16)).append(Character.forDigit(b&15,16));
  return hex.toString();
 }
 void subscriptionHeaders(HttpURLConnection c)throws Exception{
  String id=android.provider.Settings.Secure.getString(getContentResolver(),android.provider.Settings.Secure.ANDROID_ID);
  c.setRequestProperty("X-HWID",deviceId(id,java.net.IDN.toASCII(c.getURL().getHost())));
  c.setRequestProperty("X-Device-OS","Android");
  c.setRequestProperty("X-Ver-OS",Build.VERSION.RELEASE.replaceAll("[^ -~]",""));
  c.setRequestProperty("X-Device-Model",Build.MODEL.replaceAll("[^ -~]","").trim());
 }
 static boolean flag(HttpURLConnection c,String key){
  String value=c.getHeaderField(key);
  return "true".equalsIgnoreCase(value)||"1".equals(value);
 }
 Object download(JSONObject r,boolean check)throws Exception{
  String site="secondary".equals(r.optString("value",""))?"https://cp.cloudflare.com/generate_204":"https://www.gstatic.com/generate_204";
  URL url=new URL(check?site:r.getString("url"));
  String origin=url.getAuthority();
  long start=SystemClock.elapsedRealtime();
  for(int n=0;n<5;n++){
   if(!"https".equals(url.getProtocol())||url.getUserInfo()!=null)throw new IOException();
   java.net.Proxy proxy=check?new java.net.Proxy(java.net.Proxy.Type.HTTP,new InetSocketAddress("127.0.0.1",r.getInt("port"))):java.net.Proxy.NO_PROXY;
   HttpURLConnection c=(HttpURLConnection)url.openConnection(proxy);
   try{
    c.setInstanceFollowRedirects(false);c.setUseCaches(false);
    c.setRequestProperty("User-Agent","Lumo/1.5.3 (Android; Xray)");
    if(!check&&origin.equalsIgnoreCase(url.getAuthority()))subscriptionHeaders(c);
    c.setConnectTimeout(check?6000:15000);c.setReadTimeout(check?6000:15000);
    int status=c.getResponseCode();
    if(check){if(status!=204)throw new IOException();return Math.max(1,SystemClock.elapsedRealtime()-start);}
    if(flag(c,"x-hwid-max-devices-reached")||flag(c,"x-hwid-limit"))return new JSONObject().put("device","limit");
    if(flag(c,"x-hwid-not-supported"))return new JSONObject().put("device","unsupported");
    if(status>=300&&status<400){url=new URL(url,c.getHeaderField("Location"));continue;}
    if(status!=200)throw new IOException();
    try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
     byte[] b=new byte[16384];int len;
     while((len=in.read(b))!=-1){if(out.size()+len>2000000)throw new IOException();out.write(b,0,len);}
     return new JSONObject().put("body",out.toString("UTF-8")).put("title",c.getHeaderField("profile-title")).put("info",c.getHeaderField("subscription-userinfo"));
    }
   }finally{c.disconnect();}
  }
  throw new IOException();
 }
 SecretKey key()throws Exception{
  KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
  if(ks.containsAlias("lumo"))return (SecretKey)ks.getKey("lumo",null);
  KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
  gen.init(new KeyGenParameterSpec.Builder("lumo",KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
  return gen.generateKey();
 }
 void save(String value)throws Exception{
  Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,key());
  byte[] enc=c.doFinal(value.getBytes(StandardCharsets.UTF_8));
  if(!getSharedPreferences("private",MODE_PRIVATE).edit().putString("iv",Base64.encodeToString(c.getIV(),Base64.NO_WRAP))
    .putString("data",Base64.encodeToString(enc,Base64.NO_WRAP)).commit())throw new IOException();
 }
 String load()throws Exception{
  SharedPreferences prefs=getSharedPreferences("private",MODE_PRIVATE);
  if(!prefs.contains("data"))return "";
  Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
  c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(prefs.getString("iv",""),Base64.NO_WRAP)));
  return new String(c.doFinal(Base64.decode(prefs.getString("data",""),Base64.NO_WRAP)),StandardCharsets.UTF_8);
 }
}

