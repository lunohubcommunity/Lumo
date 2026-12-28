using System;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Threading.Tasks;

// Test both forms of sockaddr against the Windows routing table, without adding routes.
class WindowsRoutes {
 static void Main(string[] args){
  var app=Assembly.LoadFrom(args[0]).GetType("Lumo");
  var flags=BindingFlags.NonPublic|BindingFlags.Static;
  var route=app.GetMethod("ThroughTun",flags);
  foreach(var address in new[]{IPAddress.Loopback,IPAddress.IPv6Loopback}){
   bool v6=address.AddressFamily==AddressFamily.InterNetworkV6;
   if(v6&&!Socket.OSSupportsIPv6){Console.WriteLine("IPv6 unavailable, skipped");continue;}
   int local=v6?NetworkInterface.IPv6LoopbackInterfaceIndex:NetworkInterface.LoopbackInterfaceIndex;
   if(!(bool)route.Invoke(null,new object[]{address,local}))throw new Exception("loopback "+address);
   foreach(int wrong in new[]{-1,local+1000}){
    if((bool)route.Invoke(null,new object[]{address,wrong}))throw new Exception("wrong route "+address);
   }
   Console.WriteLine("Route accepted only on correct interface for "+address);
  }
  var find=app.GetMethod("InterfaceFor",flags);
  if((int)find.Invoke(null,new object[]{IPAddress.Parse("172.28.77.1")})<0 &&
     (int)find.Invoke(null,new object[]{IPAddress.Parse("fd71:5:77::1")})<0){
   foreach(bool secondary in new[]{false,true}){
    var status=(Task<int>)app.GetMethod("TunCheck",flags).Invoke(null,new object[]{secondary});
    if(status.Result!=-2)throw new Exception("accepted missing TUN");
   }
   Console.WriteLine("Missing TUN rejected");
  }
 }
}
