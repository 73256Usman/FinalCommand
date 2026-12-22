using System;
using System.IO;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Reflection;
[assembly: AssemblyTitle("FinalCommand")]
[assembly: AssemblyProduct("FinalCommand")]
[assembly: AssemblyVersion("1.0.0.0")]
class Launcher {
 [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr attr,string name);
 [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr h,int cls,IntPtr buf,int size);
 [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr h,IntPtr process);
 [DllImport("kernel32.dll")] static extern uint SetErrorMode(uint mode);
 [DllImport("shell32.dll", CharSet=CharSet.Unicode)] static extern int SetCurrentProcessExplicitAppUserModelID(string id);
 [STAThread] static int Main(string[] args) {
  try {
   SetErrorMode(0x8001);
   SetCurrentProcessExplicitAppUserModelID("FinalCommand.Portable.Desktop");
   string root=AppDomain.CurrentDomain.BaseDirectory;
   Directory.SetCurrentDirectory(root);
   IntPtr job=CreateJobObject(IntPtr.Zero,null);
   int size=144; // x64 JOBOBJECT_EXTENDED_LIMIT_INFORMATION
   IntPtr buf=Marshal.AllocHGlobal(size);
   Marshal.Copy(new byte[size],0,buf,size);
   Marshal.WriteInt32(buf,16,0x2000);
   if(job==IntPtr.Zero||!SetInformationJobObject(job,9,buf,size)||!AssignProcessToJobObject(job,Process.GetCurrentProcess().Handle))
    throw new Exception("Windows could not create the process group for safe shutdown. Try starting directly from Explorer.");
   Marshal.FreeHGlobal(buf);
   string data=Path.Combine(root,"data");
   foreach(string sub in new[]{"temp","profile","cuda","cache","chats","crash"}) Directory.CreateDirectory(Path.Combine(data,sub));
   var p=new ProcessStartInfo(Path.Combine(root,@"runtime\desktop\FinalCommand.Desktop.exe"));
   p.UseShellExecute=false;p.WorkingDirectory=root;
   p.Arguments="--user-data-dir=\""+Path.Combine(data,"profile")+"\" --disable-background-networking --disable-component-update --disable-sync --no-first-run";
   
   p.EnvironmentVariables["TEMP"]=p.EnvironmentVariables["TMP"]=Path.Combine(data,"temp");
   p.EnvironmentVariables["CUDA_CACHE_PATH"]=Path.Combine(data,"cuda");
   p.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
   p.EnvironmentVariables.Remove("NODE_OPTIONS");
   using(Process child=Process.Start(p)){child.WaitForExit();return child.ExitCode;}
  } catch(Exception ex) {MessageBox.Show(ex.Message,"FinalCommand",MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;}
 }
}

