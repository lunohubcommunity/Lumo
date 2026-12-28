package app.lumo.client;

import java.io.*;
import java.math.BigInteger;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.RSAPublicKeySpec;
import java.util.Base64;
import java.util.function.IntConsumer;

final class Release {
 static final String CURRENT="1.5.1";
 static final String INDEX="https://raw.githubusercontent.com/lunohubcommunity/Lumo/main/updates/latest.txt";
 static final String MODULUS="pSEV0/dhjQoqy4tJTk58piQyl5XtWEKxJ7YVZL8knLGr0AjicsMQDaGoHKNLGb9w/WN8OPu8PCJNPLuOG8Lasht6hUNjMs5cgnfE9M+NvXBtL12uWXvWbiaytY3kJXY5vrxf/LMaoiWNkFveT3YZpQ0njfhenb6mMTTiU0lQkXP2tXnYz5OPIJV63H1EnNwJn7jNG37AQBGC1WxZAWRHxXWT/Q5EsDB7XBOajbjRELmP8vmHT1iQIP/h3wt1abY1YLDuLzz/aDgBJmyy8NVFl0g5vpCcRn0GW8DaePb0ziLSSRu1PtZw0vUNg5IA2YRpF8uw/UFwGbhahgnsxHWADrOOjodhvsrULVTlu40VO1F3sfgB6kl760PzLrgNG6YzUe0AfZKa6LBc1ef+HOFc3OXPYRlRr0nqXkJsTQT312kr3muQ+/ohoC5EKj0i59XGjicup4yTGr1awm1/Vx6ymKAb8OYiORkWJ9eva28/RAdEKHGTxpTxRYX46hqYBghF";
 final String version;
 final int size;
 final String digest;
 private Release(String[] parts)throws IOException{
  version=parts[1];size=Integer.parseInt(parts[4]);digest=parts[5];
  if(size<1000000||size>209715200)throw new IOException();
 }
 boolean newer(){
  String[] a=version.split("\\."), b=CURRENT.split("\\.");
  for(int i=0;i<3;i++){
   int delta=Integer.parseInt(a[i])-Integer.parseInt(b[i]);
   if(delta!=0)return delta>0;
  }
  return false;
 }
 static Release parse(String text)throws Exception{
  String[] lines=text.trim().split("\\r?\\n");
  if(lines.length!=2||!lines[0].matches("Lumo1\\|[0-9]{1,4}\\.[0-9]{1,4}\\.[0-9]{1,4}(\\|[0-9]{1,9}\\|[0-9a-f]{64}){2}"))
   throw new IOException();
  PublicKey key=KeyFactory.getInstance("RSA").generatePublic(new RSAPublicKeySpec(
   new BigInteger(1,Base64.getDecoder().decode(MODULUS)),BigInteger.valueOf(65537)));
  Signature sig=Signature.getInstance("SHA256withRSA");
  sig.initVerify(key);
  sig.update(lines[0].getBytes(StandardCharsets.US_ASCII));
  if(!sig.verify(Base64.getDecoder().decode(lines[1])))throw new SignatureException();
  return new Release(lines[0].split("\\|"));
 }
 static Release check()throws Exception{
  ByteArrayOutputStream out=new ByteArrayOutputStream();
  read(INDEX,out,4096,null);
  return parse(out.toString("US-ASCII"));
 }
 static void read(String url,OutputStream out,int max,IntConsumer progress)throws Exception{
  URL u=new URL(url);
  for(int i=0;i<5;i++){
   String h=u.getHost();
   if(!"https".equals(u.getProtocol())||u.getUserInfo()!=null||(u.getPort()!=-1&&u.getPort()!=443)||
      !(h.equals("github.com")||h.equals("raw.githubusercontent.com")||h.equals("release-assets.githubusercontent.com")||h.equals("objects.githubusercontent.com")))throw new IOException();
   HttpURLConnection c=(HttpURLConnection)u.openConnection();
   try{
    c.setConnectTimeout(20000);c.setReadTimeout(30000);c.setUseCaches(false);c.setInstanceFollowRedirects(false);
    c.setRequestProperty("User-Agent","Lumo/"+CURRENT);c.setRequestProperty("Cache-Control","no-cache");
    int status=c.getResponseCode();
    if(status>=300&&status<400){u=new URL(u,c.getHeaderField("Location"));continue;}
    if(status!=200||c.getContentLengthLong()>max)throw new IOException();
    try(InputStream in=c.getInputStream()){
     int n,total=0,last=-1;byte[] bytes=new byte[65536];
     while((n=in.read(bytes))!=-1){
      if(Thread.currentThread().isInterrupted()||(total+=n)>max)throw new IOException();
      out.write(bytes,0,n);
      int percent=(int)(100L*total/max);
      if(progress!=null&&last!=percent){last=percent;progress.accept(percent);}
     }
    }
    return;
   }finally{c.disconnect();}
  }
  throw new IOException();
 }
 void verify(File file)throws Exception{
  if(file.length()!=size)throw new SignatureException();
  MessageDigest md=MessageDigest.getInstance("SHA-256");
  try(InputStream in=new FileInputStream(file)){
   byte[] b=new byte[65536];int n;
   while((n=in.read(b))!=-1)md.update(b,0,n);
  }
  if(!String.format(java.util.Locale.ROOT,"%064x",new BigInteger(1,md.digest())).equals(digest))throw new SignatureException();
 }
 void download(File file,IntConsumer progress)throws Exception{
  if(!newer())throw new IOException();
  if(file.isFile()&&file.length()==size){
   try{verify(file);return;}catch(SignatureException ignored){}
  }
  File tmp=File.createTempFile("lumo-",".part",file.getParentFile());
  try{
   try(FileOutputStream out=new FileOutputStream(tmp)){
    read("https://github.com/lunohubcommunity/Lumo/releases/download/v"+version+"/Lumo-Android.apk",out,size,progress);
   }
   verify(tmp);
   if(!tmp.renameTo(file))throw new IOException();
  }finally{tmp.delete();}
 }
}
