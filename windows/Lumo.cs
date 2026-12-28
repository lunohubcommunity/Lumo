using System;
using System.IO;
using System.Drawing;
using System.Text;
using System.Net;
using System.Net.Sockets;
using System.Net.NetworkInformation;
using System.Net.Security;
using System.Threading;
using System.Threading.Tasks;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Win32;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;

class Request {
 public int id,port;
 public string op,value,host,url,mode,dns;
 public bool system,secondary;
}
class Lumo:Form {
 static readonly string Root=AppDomain.CurrentDomain.BaseDirectory;
 static readonly string Data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"LumoClient");
 static readonly string Profile=Path.Combine(Data,"profiles.dat"),Backup=Path.Combine(Data,"restore.json");
 const string Key=@"Software\Microsoft\Windows\CurrentVersion\Internet Settings";
 const string Origin="https://lumo.local/index.html";
 readonly NotifyIcon tray=new NotifyIcon();
 readonly WebView2 web=new WebView2();
 readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=24000000};
 Process proc;
 bool tunActive;
 [DllImport("iphlpapi.dll")] static extern uint GetBestInterfaceEx([In] byte[] address,out uint index);
 static readonly IPAddress TunnelAddress=IPAddress.Parse("172.28.77.1");
 static readonly IPAddress TunnelAddress6=IPAddress.Parse("fd71:5:77::1");
 static int InterfaceFor(IPAddress source){
  try{
   foreach(var nic in NetworkInterface.GetAllNetworkInterfaces()){
    if(nic.Name!="Lumo"||nic.OperationalStatus!=OperationalStatus.Up)continue;
    var props=nic.GetIPProperties();
    foreach(var a in props.UnicastAddresses){
     if(!a.Address.Equals(source)||a.DuplicateAddressDetectionState!=DuplicateAddressDetectionState.Preferred)continue;
     return source.AddressFamily==AddressFamily.InterNetworkV6?
      props.GetIPv6Properties().Index:props.GetIPv4Properties().Index;
    }
   }
  }catch(NetworkInformationException){}
  return -1;
 }
 static int TunIndex(){return InterfaceFor(TunnelAddress);}
 static bool ThroughTun(IPAddress address,int index){
  if(index<=0)return false;
  var socketAddress=new IPEndPoint(address,0).Serialize();
  var bytes=new byte[socketAddress.Size];
  for(int i=0;i<bytes.Length;i++)bytes[i]=socketAddress[i];
  uint best;
  return GetBestInterfaceEx(bytes,out best)==0&&best==(uint)index;
 }
 // Only try addresses routed to Lumo. A stalled address family must not block the other.
 static async Task<int> TunCheck(bool secondary){
  int index=TunIndex(),index6=InterfaceFor(TunnelAddress6);
  if(index<0&&index6<0)return -2;
  string host=secondary?"cp.cloudflare.com":"www.gstatic.com";
  var sw=Stopwatch.StartNew();
  IPAddress[] addresses;
  try{
   var lookup=Dns.GetHostAddressesAsync(host);
   if(await Task.WhenAny(lookup,Task.Delay(8500))!=lookup)return -3;
   addresses=await lookup;
   if(addresses.Length==0)return -3;
  }catch{return -3;}
  var v4=Array.Find(addresses,ip=>ip.AddressFamily==AddressFamily.InterNetwork&&ThroughTun(ip,index));
  var v6=Array.Find(addresses,ip=>ip.AddressFamily==AddressFamily.InterNetworkV6&&ThroughTun(ip,index6));
  if(v4==null&&v6==null)return -2;
  using(var stop=new CancellationTokenSource(6500)){
   var attempts=new List<Task<bool>>();
   if(v6!=null)attempts.Add(TunRequest(host,TunnelAddress6,v6,stop.Token));
   if(v4!=null)attempts.Add(TunRequest(host,TunnelAddress,v4,stop.Token));
   while(attempts.Count>0){
    var done=await Task.WhenAny(attempts);
    attempts.Remove(done);
    if(await done){stop.Cancel();return Math.Max(1,(int)sw.ElapsedMilliseconds);}
   }
  }
  return -1;
 }
 static async Task<bool> TunRequest(string host,IPAddress source,IPAddress dest,CancellationToken cancel){
  try{
   using(var client=new TcpClient(new IPEndPoint(source,0)))
   using(cancel.Register(client.Close)){
    await client.ConnectAsync(dest,443);
    using(var tls=new SslStream(client.GetStream(),false)){
     await tls.AuthenticateAsClientAsync(host,null,System.Security.Authentication.SslProtocols.Tls12,false);
     var data=Encoding.ASCII.GetBytes("GET /generate_204 HTTP/1.1\r\nHost: "+host+"\r\nConnection: close\r\n\r\n");
     await tls.WriteAsync(data,0,data.Length,cancel);
     using(var reader=new StreamReader(tls,Encoding.ASCII)){
      var status=await reader.ReadLineAsync();
      return status!=null&&(status.StartsWith("HTTP/1.1 204 ")||status.StartsWith("HTTP/1.0 204 "));
     }
    }
   }
  }catch{return false;}
 }
 readonly string updateDir=Path.Combine(Data,"Updates");
 Updates available;
 bool updateBusy;
 readonly HashSet<Process> probes=new HashSet<Process>();
 long since;
 bool connecting,closing;
 [DllImport("wininet.dll",SetLastError=true)] static extern bool InternetSetOption(IntPtr h,int option,IntPtr buf,int size);
 [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
 [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h,int a,ref int v,int l);
 static void Signal(){InternetSetOption(IntPtr.Zero,39,IntPtr.Zero,0);InternetSetOption(IntPtr.Zero,37,IntPtr.Zero,0);}
 [STAThread] static void Main(){
  try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{}
  Application.EnableVisualStyles();
  Application.SetCompatibleTextRenderingDefault(false);
  bool first;
  using(var mutex=new Mutex(true,@"Local\LumoClient-1",out first)){
   if(!first){MessageBox.Show("Окно Lumo уже открыто.","Lumo");return;}
   Directory.CreateDirectory(Data);
   ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
   Application.Run(new Lumo());
  }
 }
 Lumo(){
  Text="Lumo 1.5.3";Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
  BackColor=Color.FromArgb(20,22,27);
  StartPosition=FormStartPosition.CenterScreen;
  double ratio;
  using(var g=Graphics.FromHwnd(IntPtr.Zero))ratio=g.DpiX/96.0;
  Rectangle bounds=Screen.PrimaryScreen.WorkingArea;
  ClientSize=new Size(Math.Min((int)(1000*ratio),bounds.Width-64),Math.Min((int)(646*ratio),bounds.Height-84));
  MinimumSize=new Size(380,490);
  web.Dock=DockStyle.Fill;web.DefaultBackgroundColor=BackColor;Controls.Add(web);
  tray.Icon=Icon;tray.Text="Lumo";
  tray.DoubleClick+=(s,e)=>ShowWindow();
  tray.BalloonTipClicked+=(s,e)=>ShowWindow();
  var menu=new ContextMenuStrip();
  menu.Items.Add("Открыть Lumo",null,(s,e)=>ShowWindow());
  menu.Items.Add("Отключить",null,(s,e)=>{if(proc!=null){Stop();Send(State());}});
  menu.Items.Add("Выход",null,(s,e)=>Close());
  tray.ContextMenuStrip=menu;
  Resize+=(s,e)=>{if(WindowState==FormWindowState.Minimized){tray.Visible=true;Hide();}};
  Shown+=Ready;
  FormClosing+=(s,e)=>{closing=true;tray.Visible=false;tray.Dispose();Stop();};
 }
 void ShowWindow(){Show();WindowState=FormWindowState.Normal;Activate();tray.Visible=false;}
 async void Ready(object sender,EventArgs args){
  try{
   int v=1;DwmSetWindowAttribute(Handle,20,ref v,4);
   Restore();
   var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Data,"WebView"));
   await web.EnsureCoreWebView2Async(env);
   var w=web.CoreWebView2;
   w.Settings.AreDevToolsEnabled=false;w.Settings.IsStatusBarEnabled=false;
   w.Settings.IsZoomControlEnabled=false;w.Settings.AreDefaultContextMenusEnabled=false;
   w.Settings.AreBrowserAcceleratorKeysEnabled=false;w.Settings.IsPasswordAutosaveEnabled=false;w.Settings.IsGeneralAutofillEnabled=false;
   w.SetVirtualHostNameToFolderMapping("lumo.local",Path.Combine(Root,"ui"),CoreWebView2HostResourceAccessKind.DenyCors);
   w.NavigationStarting+=(s,e)=>{if(e.Uri!=Origin)e.Cancel=true;};
   w.NewWindowRequested+=(s,e)=>{e.Handled=true;};
   w.PermissionRequested+=(s,e)=>{e.State=CoreWebView2PermissionState.Deny;};
   w.WebMessageReceived+=Message;
   w.Navigate(Origin);
  }catch(Exception e){MessageBox.Show("Не удалось запустить Lumo. Проверьте WebView2 и файлы приложения.\n"+e.Message,"Lumo");Close();}
 }
 void Send(object message){
  if(!closing&&web.CoreWebView2!=null)web.CoreWebView2.PostWebMessageAsJson(json.Serialize(message));
 }
 void Save(string value){
  var encrypted=ProtectedData.Protect(Encoding.UTF8.GetBytes(value),null,DataProtectionScope.CurrentUser);
  File.WriteAllBytes(Profile+".tmp",encrypted);
  if(File.Exists(Profile))File.Replace(Profile+".tmp",Profile,null);
  else File.Move(Profile+".tmp",Profile);
 }
 string LoadProfiles(){
  if(!File.Exists(Profile))return "";
  return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(Profile),null,DataProtectionScope.CurrentUser));
 }
 void Apply(int port){
  using(var k=Registry.CurrentUser.OpenSubKey(Key,true)){
   string own="127.0.0.1:"+port;
   string old=k.GetValue("ProxyServer") as string;
   object enabled=k.GetValue("ProxyEnable");
   File.WriteAllText(Backup,json.Serialize(new Dictionary<string,object>{{"own",own},{"old",old},{"enabled",enabled}}));
   k.SetValue("ProxyServer",own);k.SetValue("ProxyEnable",1,RegistryValueKind.DWord);
  }
  Signal();
 }
 void Restore(){
  if(!File.Exists(Backup))return;
  var saved=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(Backup));
  using(var k=Registry.CurrentUser.OpenSubKey(Key,true)){
   if((string)k.GetValue("ProxyServer")== (string)saved["own"]){
    if(saved["old"]==null)k.DeleteValue("ProxyServer",false);else k.SetValue("ProxyServer",saved["old"]);
    if(saved["enabled"]==null)k.DeleteValue("ProxyEnable",false);else k.SetValue("ProxyEnable",Convert.ToInt32(saved["enabled"]),RegistryValueKind.DWord);
    Signal();
   }
  }
  File.Delete(Backup);
 }
 void Stop(){
  CancelProbes();
  var p=proc;proc=null;since=0;connecting=false;tunActive=false;
  try{Restore();}catch{if(!closing)MessageBox.Show("Проверьте системные настройки прокси Windows. Восстановление не удалось.","Lumo");}
  if(p!=null){
   try{p.StandardInput.Close();if(!p.WaitForExit(5500))p.Kill();}catch{}
   p.Dispose();
  }
 }
 object State(){return new{state=connecting?"busy":proc==null?"off":"on",since=since};}
 async Task Start(Request r){
  if(proc!=null)throw new Exception("Сначала отключитесь");
  if(r.mode=="tun"&&!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator))
   throw new Exception("Закройте Lumo и запустите от имени администратора для TUN");
  if(r.port<1024||r.port>65535)throw new Exception("Проверьте локальный порт");
  var test=new TcpListener(IPAddress.Loopback,r.port);
  try{test.ExclusiveAddressUse=true;test.Start();}catch{throw new Exception("Порт занят. Выберите другой в настройках.");}finally{test.Stop();}
  var si=new ProcessStartInfo(Path.Combine(Root,"LumoHost.exe")){UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,WorkingDirectory=Root};
  var p=new Process{StartInfo=si,EnableRaisingEvents=true};
  p.Exited+=(s,e)=>{
   if(!closing&&IsHandleCreated)try{BeginInvoke((Action)delegate{
    if(proc!=p||connecting)return;
    Stop();Send(new{state="off",error="Ядро Xray завершило работу"});
   });}catch{}
  };
  connecting=true;proc=p;
  try{
   p.Start();
   var b=Encoding.UTF8.GetBytes(r.value+"\n");p.StandardInput.BaseStream.Write(b,0,b.Length);p.StandardInput.BaseStream.Flush();
   bool ready=false;
   for(int i=0;i<100;i++){
    await Task.Delay(110);
    if(closing||p!=proc||p.HasExited)break;
    try{using(var t=new TcpClient()){await t.ConnectAsync(IPAddress.Loopback,r.port);ready=true;}break;}catch(SocketException){}
   }
   if(!ready||p!=proc||p.HasExited)throw new Exception("Xray не запустился. Проверьте ключ, порт и права для TUN.");
   if(r.mode=="tun"){
    for(int i=0;i<40 && p==proc && !p.HasExited;i++){
     if(TunIndex()>0||InterfaceFor(TunnelAddress6)>0){tunActive=true;break;}
     await Task.Delay(125);
    }
    if(!tunActive)throw new Exception("Не удалось открыть адаптер Lumo. Проверьте Wintun и другие VPN.");
   }
   if(r.mode=="proxy"&&r.system)Apply(r.port);
   since=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();connecting=false;Send(State());
  }catch{if(proc==p)Stop();throw;}
 }
 void EndProbe(Process p){
  if(!probes.Remove(p))return;
  try{p.StandardInput.Close();}catch{}
  Task.Run(delegate{
   try{if(!p.WaitForExit(5500))p.Kill();}catch{}finally{p.Dispose();}
  });
 }
 void CancelProbes(){
  foreach(var p in new List<Process>(probes))EndProbe(p);
 }
 // Independent temporary loopback ports keep the foreground connection and proxy settings untouched.
 async Task<int> Probe(Request r){
  if(proc!=null||closing||probes.Count>=3)return -1;
  var listener=new TcpListener(IPAddress.Loopback,0);
  try{listener.Start();r.port=((IPEndPoint)listener.LocalEndpoint).Port;}
  finally{listener.Stop();}
  var config=json.Deserialize<Dictionary<string,object>>(r.value);
  config["inbounds"]=new[]{new{tag="local",listen="127.0.0.1",port=r.port,protocol="mixed",settings=new{udp=false}}};
  var bytes=Encoding.UTF8.GetBytes(json.Serialize(config)+"\n");
  r.mode="probe";r.system=false;r.value=r.secondary?"secondary":null;
  var si=new ProcessStartInfo(Path.Combine(Root,"LumoHost.exe")){UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,WorkingDirectory=Root};
  var p=new Process{StartInfo=si};
  probes.Add(p);
  try{
   p.Start();
   p.StandardInput.BaseStream.Write(bytes,0,bytes.Length);p.StandardInput.BaseStream.Flush();
   for(int i=0;i<45;i++){
    await Task.Delay(65);
    if(!probes.Contains(p)||p.HasExited)return -1;
    try{using(var t=new TcpClient()){await t.ConnectAsync(IPAddress.Loopback,r.port);}}
    catch(SocketException){continue;}
    if(!probes.Contains(p)||p.HasExited)return -1;
    var result=await Task.Run(()=>(int)Fetch(r,true));
    return probes.Contains(p)&&!p.HasExited?result:-1;
   }
   return -1;
  }catch{return -1;}
  finally{EndProbe(p);}
 }
 static int Ping(string host,int port){
  using(var c=new TcpClient()){
   var sw=Stopwatch.StartNew();
   try{var ar=c.BeginConnect(host,port,null,null);using(ar.AsyncWaitHandle){if(!ar.AsyncWaitHandle.WaitOne(3500))return -1;}c.EndConnect(ar);return Math.Max(1,(int)sw.ElapsedMilliseconds);}
   catch{return -1;}
  }
 }
 // Never send the registry value itself. Each subscription host gets its own pseudonym.
 static string DeviceId(string machine,string host){
  if(String.IsNullOrWhiteSpace(machine))throw new InvalidOperationException();
  using(var sha=SHA256.Create()){
   var bytes=Encoding.UTF8.GetBytes("app.lumo.client/v1\n"+host.ToLowerInvariant()+"\n"+machine);
   return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
  }
 }
 static void SubscriptionHeaders(HttpWebRequest req){
  var machine=Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Cryptography","MachineGuid",null) as string;
  req.Headers["X-HWID"]=DeviceId(machine,req.RequestUri.IdnHost);
  req.Headers["X-Device-OS"]="Windows";
  req.Headers["X-Device-Model"]="PC x64";
  string build=Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion","CurrentBuildNumber",null) as string;
  int b;
  if(Int32.TryParse(build,out b))req.Headers["X-Ver-OS"]=b>=22000?"11":"10";
 }
 static string DeviceStatus(WebHeaderCollection h){
  Func<string,bool> yes=k=>String.Equals(h[k],"true",StringComparison.OrdinalIgnoreCase)||h[k]=="1";
  if(yes("x-hwid-max-devices-reached")||yes("x-hwid-limit"))return "limit";
  return yes("x-hwid-not-supported")?"unsupported":null;
 }
 static object Fetch(Request r,bool check){
  Uri u;
  string site=r.value=="secondary"?"https://cp.cloudflare.com/generate_204":"https://www.gstatic.com/generate_204";
  if(!Uri.TryCreate(check?site:r.url,UriKind.Absolute,out u)||u.Scheme!="https"||!String.IsNullOrEmpty(u.UserInfo))throw new Exception("Нужна ссылка HTTPS");
  var sw=Stopwatch.StartNew();
  var origin=u.GetLeftPart(UriPartial.Authority);
  try{
   for(int i=0;i<5;i++){
    var req=(HttpWebRequest)WebRequest.Create(u);
    req.AllowAutoRedirect=false;req.Timeout=check?7000:16000;req.ReadWriteTimeout=req.Timeout;req.KeepAlive=false;
    req.UserAgent="Lumo/1.5.3 (Windows; Xray)";req.AutomaticDecompression=DecompressionMethods.Deflate|DecompressionMethods.GZip;
    if(r.mode=="probe")req.Timeout=req.ReadWriteTimeout=4000;
    if(!check&&u.GetLeftPart(UriPartial.Authority)==origin)SubscriptionHeaders(req);
    req.Proxy=check?new WebProxy("http://127.0.0.1:"+r.port,false):null;
    using(var res=(HttpWebResponse)req.GetResponse()){
     if(check){if((int)res.StatusCode!=204)throw new Exception();return Math.Max(1,(int)sw.ElapsedMilliseconds);}
     var device=DeviceStatus(res.Headers);
     if(device!=null)return new{device};
     if((int)res.StatusCode>=300){
      u=new Uri(u,res.Headers["Location"]);if(u.Scheme!="https"||u.UserInfo.Length!=0)throw new Exception();continue;
     }
     using(var stream=res.GetResponseStream())using(var ms=new MemoryStream()){
      byte[] buf=new byte[16384];int n;
      while((n=stream.Read(buf,0,buf.Length))>0){if(ms.Length+n>2000000)throw new Exception();ms.Write(buf,0,n);}
      return new{body=Encoding.UTF8.GetString(ms.ToArray()),title=res.Headers["profile-title"],info=res.Headers["subscription-userinfo"]};
     }
    }
   }
  }catch(WebException e){
   using(var error=e.Response){
    if(!check&&error!=null){
     var device=DeviceStatus(error.Headers);
     if(device!=null)return new{device};
    }
   }
  }catch{}
  throw new Exception(check?"Нет ответа от тестового сайта через прокси. Проверьте сервер.":"Подписка не загрузилась. Проверьте ссылку и подключение.");
 }
 async void Message(object sender,CoreWebView2WebMessageReceivedEventArgs e){
  if(e.Source!=Origin)return;
  Request r=null;
  try{
   r=json.Deserialize<Request>(e.TryGetWebMessageAsString());
   object result=null;
   switch(r.op){
    case "checkUpdate":
     if(updateBusy)throw new Exception("Уже идёт обновление");
     updateBusy=true;
     try{
      var release=await Task.Run(()=>Updates.Check());
      if(closing)return;
      if(release.Newer&&tray.Visible&&(available==null||available.VersionName!=release.VersionName))
       tray.ShowBalloonTip(6000,"Доступна Lumo "+release.VersionName,"Откройте Lumo и нажмите «Обновить».",ToolTipIcon.Info);
      available=release.Newer?release:null;
      result=new{version=release.VersionName,size=release.Size,newer=release.Newer};
     }catch{throw new Exception("Не удалось проверить обновления. Повторите позже.");}
     finally{updateBusy=false;}
     break;
    case "updateApp":
     if(available==null||r.value!=available.VersionName||updateBusy)throw new Exception("Сначала проверьте версию");
     if(proc!=null||probes.Count>0)throw new Exception("Сначала отключитесь от сервера");
     updateBusy=true;
     try{
      var install=available;
      var progress=new Progress<int>(n=>Send(new{updateProgress=n}));
      await Task.Run(()=>install.Download(updateDir,((IProgress<int>)progress).Report));
      if(closing)return;
      if(proc!=null||probes.Count>0)throw new InvalidOperationException();
      install.Install(updateDir);
      Close();return;
     }catch(InvalidDataException){throw new Exception("Проверка файла не пройдена. Установка отменена.");}
     catch{throw new Exception("Не удалось обновить Lumo. Проверьте сеть и повторите.");}
     finally{updateBusy=false;}
    case "load":result=LoadProfiles();break;
    case "save":Save(r.value);break;
    case "paste":result=Clipboard.GetText();break;
    case "copy":Clipboard.SetText(r.value);break;
    case "fetch":result=await Task.Run(()=>Fetch(r,false));break;
    case "test":
     if(tunActive)result=await Task.Run(()=>TunCheck(r.value=="secondary"));
     else result=await Task.Run(()=>Fetch(r,true));
     break;
    case "proxyStatus":
     using(var k=Registry.CurrentUser.OpenSubKey(Key)){
      var server="127.0.0.1:"+r.port;
      result=k!=null&&Convert.ToInt32(k.GetValue("ProxyEnable",0))!=0&&server.Equals(k.GetValue("ProxyServer"));
     }
     break;
    case "ping":result=await Task.Run(()=>Ping(r.host,r.port));break;
    case "probe":result=await Probe(r);break;
    case "cancelProbes":CancelProbes();break;
    case "start":await Start(r);break;
    case "stop":Stop();Send(State());break;
    case "status":result=State();break;
    default:throw new Exception("Неизвестная операция");
   }
   Send(new{id=r.id,value=result});
  }catch(Exception ex){
   if(r!=null)Send(new{id=r.id,error=ex.Message});
  }
 }
}


