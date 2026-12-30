using System;
using System.IO;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Reflection;
using System.Drawing;
using System.Drawing.Drawing2D;
[assembly: AssemblyTitle("FinalCommand")]
[assembly: AssemblyProduct("FinalCommand")]
[assembly: AssemblyVersion("1.0.0.0")]
// A message in the look of the app. It is only needed when the app itself cannot open.
class Note : Form {
 [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr w,int what,ref int value,int size);
 [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
 [DllImport("user32.dll")] static extern bool ReleaseCapture();
 [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr w,int m,IntPtr a,IntPtr b);
 Note(string title,string text) {
  AutoScaleDimensions=new SizeF(96,96);AutoScaleMode=AutoScaleMode.Dpi;
  Text="FinalCommand";FormBorderStyle=FormBorderStyle.None;StartPosition=FormStartPosition.CenterScreen;ClientSize=new Size(460,186);
  BackColor=Color.FromArgb(22,22,23);ForeColor=Color.FromArgb(241,241,243);Font=new Font("Segoe UI",10f);TopMost=true;
  try {Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);} catch {}
  var head=new Label{Text=title,Font=new Font("Segoe UI Semibold",13f),Location=new Point(26,22),Size=new Size(408,30)};
  var body=new Label{Text=text,ForeColor=Color.FromArgb(187,187,187),Location=new Point(27,58),Size=new Size(406,66)};
  var ok=new Button{Text="OK",FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(241,241,243),ForeColor=Color.FromArgb(22,22,23),Size=new Size(96,36),Location=new Point(338,130),DialogResult=DialogResult.OK,Cursor=Cursors.Hand};
  ok.FlatAppearance.BorderSize=0;ok.FlatAppearance.MouseOverBackColor=Color.White;
  // Round and smooth, like the buttons of the app.
  ok.Paint+=delegate(object o,PaintEventArgs e){
   float r=ok.Height*0.6f;var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;g.Clear(BackColor);
   using(var shape=new GraphicsPath())using(var fill=new SolidBrush(ok.BackColor)) {
    float w=ok.Width-1,h=ok.Height-1;shape.AddArc(0,0,r,r,180,90);shape.AddArc(w-r,0,r,r,270,90);shape.AddArc(w-r,h-r,r,r,0,90);shape.AddArc(0,h-r,r,r,90,90);shape.CloseFigure();g.FillPath(fill,shape);
   }
   TextRenderer.DrawText(g,ok.Text,ok.Font,ok.ClientRectangle,ok.ForeColor,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
  };
  Controls.AddRange(new Control[]{head,body,ok});AcceptButton=CancelButton=ok;
  MouseEventHandler move=delegate{ReleaseCapture();SendMessage(Handle,0xA1,(IntPtr)2,IntPtr.Zero);};
  MouseDown+=move;head.MouseDown+=move;body.MouseDown+=move;
 }
 protected override void OnHandleCreated(EventArgs e) {base.OnHandleCreated(e);int round=2;try {DwmSetWindowAttribute(Handle,33,ref round,4);} catch {}}
 public static void Show(string title,string text) {
  try {SetProcessDPIAware();Application.EnableVisualStyles();using(var n=new Note(title,text)) n.ShowDialog();}
  catch {MessageBox.Show(text,title,MessageBoxButtons.OK,MessageBoxIcon.Information);}
 }
}
class Launcher {
 [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr attr,string name);
 [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr h,int cls,IntPtr buf,int size);
 [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr h,IntPtr process);
 [DllImport("kernel32.dll")] static extern uint SetErrorMode(uint mode);
 [DllImport("shell32.dll", CharSet=CharSet.Unicode)] static extern int SetCurrentProcessExplicitAppUserModelID(string id);
 // The setup of an update works on after the app has closed for it, so it is not ended together with the app.
 static bool Updating(string root) {
  try {return !Process.GetProcessById(int.Parse(File.ReadAllText(Path.Combine(root,@".setup\beside")))).HasExited;} catch {return false;}
 }
 static bool Back(string root) {
  string node=Path.Combine(root,@".setup\node.exe"),setup=Path.Combine(root,@".setup\source\setup\install.cjs");
  int code=2;
  if(File.Exists(node)&&File.Exists(setup)) {
   var u=new ProcessStartInfo(node,"\""+setup+"\"");
   u.UseShellExecute=false;u.CreateNoWindow=true;u.WorkingDirectory=root;
   u.EnvironmentVariables["FC_SETUP"]="{\"undo\":true,\"root\":\""+root.TrimEnd('\\').Replace("\\","/")+"\"}";
   u.EnvironmentVariables.Remove("NODE_OPTIONS");
   // The setup holds this file as long as it is at work, so two never move files at the same time.
   try {
    using(new FileStream(Path.Combine(root,@".setup\lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.Inheritable,8,FileOptions.DeleteOnClose))
    using(Process p=Process.Start(u)){p.WaitForExit();code=p.ExitCode;}
   } catch(IOException) {code=5;}
  }
  if(code==0) return true;
  if(code==5) Note.Show("FinalCommand is being updated","It is ready again in a moment.");
  else Note.Show("The last update was cut off","Please run the setup again. Your chats, projects and models are safe.");
  return false;
 }
 [STAThread] static int Main(string[] args) {
  try {
   SetErrorMode(0x8001);
   SetCurrentProcessExplicitAppUserModelID("FinalCommand.Portable.Desktop");
   string root=AppDomain.CurrentDomain.BaseDirectory;
   Directory.SetCurrentDirectory(root);
   // An update that was cut off, for example by a power cut, is taken back before anything starts.
   if(File.Exists(Path.Combine(root,@".setup\swap.json"))&&!Back(root)) return 0;
   IntPtr job=CreateJobObject(IntPtr.Zero,null);
   int size=144; // x64 JOBOBJECT_EXTENDED_LIMIT_INFORMATION
   IntPtr buf=Marshal.AllocHGlobal(size);
   Marshal.Copy(new byte[size],0,buf,size);
   Marshal.WriteInt32(buf,16,0x2000);
   if(job==IntPtr.Zero||!SetInformationJobObject(job,9,buf,size)||!AssignProcessToJobObject(job,Process.GetCurrentProcess().Handle))
    throw new Exception("Windows could not create the process group for safe shutdown. Try starting directly from Explorer.");
   Marshal.FreeHGlobal(buf);
   IntPtr free=Marshal.AllocHGlobal(size);
   string data=Path.Combine(root,"data");
   foreach(string sub in new[]{"temp","profile","cuda","cache","chats","crash"}) Directory.CreateDirectory(Path.Combine(data,sub));
   var p=new ProcessStartInfo(Path.Combine(root,@"runtime\desktop\FinalCommand.Desktop.exe"));
   p.UseShellExecute=false;p.WorkingDirectory=root;
   p.Arguments="--user-data-dir=\""+Path.Combine(data,"profile")+"\" --disable-background-networking --disable-component-update --disable-sync --no-first-run";
   // Windows starts the app with this word after the sign-in. The window stays closed then (stay.cjs).
   if(Array.IndexOf(args,"--with-windows")>=0) p.Arguments+=" --with-windows";
   
   p.EnvironmentVariables["TEMP"]=p.EnvironmentVariables["TMP"]=Path.Combine(data,"temp");
   p.EnvironmentVariables["CUDA_CACHE_PATH"]=Path.Combine(data,"cuda");
   p.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
   p.EnvironmentVariables.Remove("NODE_OPTIONS");
   using(Process child=Process.Start(p)){child.WaitForExit();if(Updating(root)) {Marshal.Copy(new byte[size],0,free,size);SetInformationJobObject(job,9,free,size);}return child.ExitCode;}
  } catch(Exception ex) {
   bool gone=ex is System.ComponentModel.Win32Exception||ex is FileNotFoundException||ex is DirectoryNotFoundException;
   Note.Show("FinalCommand could not open",gone?"A part of FinalCommand is missing or blocked. Run the setup again to bring it back. Your chats, projects and models are safe.":ex.Message);return 1;}
 }
}

