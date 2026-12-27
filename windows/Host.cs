using System;
using System.IO;
using System.Diagnostics;
using System.Threading;
using System.Text;
using System.Runtime.InteropServices;

// Dedicated console lets Xray receive Ctrl+C without affecting the desktop client.
// Closing the owner's pipe, even on a crash, also closes the tunnel.
class Host {
 [DllImport("kernel32.dll")] static extern bool GenerateConsoleCtrlEvent(uint type,uint group);
 [DllImport("kernel32.dll")] static extern bool SetConsoleCtrlHandler(IntPtr callback,bool add);
 static int Main(){
  Console.InputEncoding=new UTF8Encoding(false);
  string config=Console.ReadLine();
  if(String.IsNullOrEmpty(config))return 1;
  string root=AppDomain.CurrentDomain.BaseDirectory;
  var info=new ProcessStartInfo(Path.Combine(root,"xray.exe"),"run -c stdin:"){
    UseShellExecute=false,WorkingDirectory=root,RedirectStandardInput=true,
    RedirectStandardError=true,RedirectStandardOutput=true
  };
  using(var p=new Process{StartInfo=info}){
   p.OutputDataReceived+=(s,e)=>{};
   p.ErrorDataReceived+=(s,e)=>{};
   p.Start();p.BeginErrorReadLine();p.BeginOutputReadLine();
   SetConsoleCtrlHandler(IntPtr.Zero,true);
   var bytes=new UTF8Encoding(false).GetBytes(config);
   p.StandardInput.BaseStream.Write(bytes,0,bytes.Length);
   p.StandardInput.Close();
   var waiter=new Thread(delegate(){
    try{Console.ReadLine();}catch{}
    try{if(!p.HasExited){GenerateConsoleCtrlEvent(0,0);if(!p.WaitForExit(3500))p.Kill();}}catch{}
   });
   waiter.IsBackground=true;waiter.Start();p.WaitForExit();
   return p.ExitCode;
  }
 }
}
