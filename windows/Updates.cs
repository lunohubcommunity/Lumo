using System;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using System.Diagnostics;

internal sealed class Updates {
 internal const string Current="1.5.1";
 const string Index="https://raw.githubusercontent.com/lunohubcommunity/Lumo/main/updates/latest.txt";
 const string PublicModulus="pSEV0/dhjQoqy4tJTk58piQyl5XtWEKxJ7YVZL8knLGr0AjicsMQDaGoHKNLGb9w/WN8OPu8PCJNPLuOG8Lasht6hUNjMs5cgnfE9M+NvXBtL12uWXvWbiaytY3kJXY5vrxf/LMaoiWNkFveT3YZpQ0njfhenb6mMTTiU0lQkXP2tXnYz5OPIJV63H1EnNwJn7jNG37AQBGC1WxZAWRHxXWT/Q5EsDB7XBOajbjRELmP8vmHT1iQIP/h3wt1abY1YLDuLzz/aDgBJmyy8NVFl0g5vpCcRn0GW8DaePb0ziLSSRu1PtZw0vUNg5IA2YRpF8uw/UFwGbhahgnsxHWADrOOjodhvsrULVTlu40VO1F3sfgB6kl760PzLrgNG6YzUe0AfZKa6LBc1ef+HOFc3OXPYRlRr0nqXkJsTQT312kr3muQ+/ohoC5EKj0i59XGjicup4yTGr1awm1/Vx6ymKAb8OYiORkWJ9eva28/RAdEKHGTxpTxRYX46hqYBghF";
 internal readonly string VersionName;
 internal readonly int Size;
 readonly string digest;
 internal bool Newer {get{return new Version(VersionName)>new Version(Current);}}
 Updates(string[] fields){
  VersionName=fields[1];Size=int.Parse(fields[2]);digest=fields[3];
  if(Size<1000000||Size>209715200)throw new InvalidDataException();
 }
 internal static Updates Parse(string text){
  var lines=text.Trim().Replace("\r\n","\n").Split('\n');
  if(lines.Length!=2||!Regex.IsMatch(lines[0],@"^Lumo1\|\d{1,4}\.\d{1,4}\.\d{1,4}(\|\d{1,9}\|[0-9a-f]{64}){2}$"))throw new InvalidDataException();
  using(var rsa=RSA.Create()){
   rsa.ImportParameters(new RSAParameters{Modulus=Convert.FromBase64String(PublicModulus),Exponent=new byte[]{1,0,1}});
   if(!rsa.VerifyData(Encoding.ASCII.GetBytes(lines[0]),Convert.FromBase64String(lines[1]),HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1))throw new InvalidDataException();
  }
  return new Updates(lines[0].Split('|'));
 }
 static void Read(string url,Stream output,int limit,Action<int> progress){
  Uri uri=new Uri(url);
  for(int i=0;i<5;i++){
   if(uri.Scheme!="https"||uri.Port!=443||uri.UserInfo.Length!=0||
     !(uri.Host=="raw.githubusercontent.com"||uri.Host=="github.com"||uri.Host=="release-assets.githubusercontent.com"||uri.Host=="objects.githubusercontent.com"))
     throw new InvalidDataException();
   var req=(HttpWebRequest)WebRequest.Create(uri);
   req.AllowAutoRedirect=false;req.Timeout=20000;req.ReadWriteTimeout=30000;
   req.UserAgent="Lumo/"+Current;req.Headers["Cache-Control"]="no-cache";
   using(var res=(HttpWebResponse)req.GetResponse()){
    if((int)res.StatusCode>=300&&(int)res.StatusCode<400){
     uri=new Uri(uri,res.Headers["Location"]);continue;
    }
    if((int)res.StatusCode!=200||res.ContentLength>limit)throw new InvalidDataException();
    using(var source=res.GetResponseStream()){
     var buffer=new byte[65536];int n,total=0,last=-1;
     while((n=source.Read(buffer,0,buffer.Length))!=0){
      total+=n;if(total>limit)throw new InvalidDataException();
      output.Write(buffer,0,n);
      int percent=(int)(100L*total/limit);
      if(progress!=null&&last!=percent){last=percent;progress(percent);}
     }
    }
    return;
   }
  }
  throw new InvalidDataException();
 }
 internal static Updates Check(){
  using(var stream=new MemoryStream()){
   Read(Index,stream,4096,null);
   return Parse(Encoding.ASCII.GetString(stream.ToArray()));
  }
 }
 internal void Download(string folder,Action<int> progress){
  if(!Newer)throw new InvalidOperationException();
  Directory.CreateDirectory(folder);
  string url="https://github.com/lunohubcommunity/Lumo/releases/download/v"+VersionName+"/Lumo-Setup-x64.exe";
  var path=Path.Combine(folder,"Lumo-"+VersionName+".exe");
  var temp=path+"."+Guid.NewGuid().ToString("N")+".part";
  try{
   using(var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
    Read(url,stream,Size,progress);
   }
   using(var stream=File.OpenRead(temp))Verify(stream);
   if(File.Exists(path))File.Replace(temp,path,null);else File.Move(temp,path);
  }finally{if(File.Exists(temp))File.Delete(temp);}
 }
 internal void Verify(Stream stream){
  using(var sha=SHA256.Create()){
   if(stream.Length!=Size||!string.Equals(BitConverter.ToString(sha.ComputeHash(stream)).Replace("-",""),digest,StringComparison.OrdinalIgnoreCase))
    throw new InvalidDataException();
  }
 }
 internal void Install(string folder){
  if(!Newer)throw new InvalidOperationException();
  var path=Path.Combine(folder,"Lumo-"+VersionName+".exe");
  using(var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
   Verify(file);
   var start=new ProcessStartInfo(path,"/SILENT /NORESTART /LUMOUPDATE=1"){
    WorkingDirectory=folder,UseShellExecute=false
   };
   if(Process.Start(start)==null)throw new IOException();
  }
 }
}
