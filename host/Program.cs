// Inkwell native host: a WinForms window around the preinstalled WebView2 runtime.
// Written in C# 5 so it builds with the compiler that ships inside Windows (no SDK needed).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Inkwell
{
    static class Program
    {
        internal static string LocalDir;
        static readonly Dictionary<string, Assembly> loaded = new Dictionary<string, Assembly>();

        [STAThread]
        static void Main()
        {
            LocalDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Inkwell");
            Directory.CreateDirectory(LocalDir);
            AppDomain.CurrentDomain.AssemblyResolve += Resolve;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Run();
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static void Run()
        {
            Application.Run(new MainForm());
        }

        // The WebView2 managed DLLs are embedded in the exe so it stays a single file.
        static Assembly Resolve(object sender, ResolveEventArgs e)
        {
            string name = new AssemblyName(e.Name).Name;
            Assembly asm;
            if (loaded.TryGetValue(name, out asm)) return asm;
            byte[] bytes = Res("lib/" + name + ".dll");
            if (bytes == null) return null;
            asm = Assembly.Load(bytes);
            loaded[name] = asm;
            return asm;
        }

        internal static byte[] Res(string name)
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (s == null) return null;
                using (MemoryStream m = new MemoryStream())
                {
                    s.CopyTo(m);
                    return m.ToArray();
                }
            }
        }
    }

    class MainForm : Form
    {
        const string Origin = "https://app.inkwell/";
        readonly WebView2 web = new WebView2();
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        readonly string boardsDir, thumbsDir;
        bool ready, closeOk, closeAsked, full;
        FormWindowState prevState;

        public MainForm()
        {
            Text = "Inkwell";
            BackColor = Color.FromArgb(244, 241, 234);
            ClientSize = new Size(1280, 800);
            MinimumSize = new Size(640, 480);
            StartPosition = FormStartPosition.CenterScreen;
            WindowState = FormWindowState.Maximized;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            string custom = Environment.GetEnvironmentVariable("INKWELL_DIR");
            boardsDir = string.IsNullOrEmpty(custom) ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Inkwell") : custom;
            thumbsDir = Path.Combine(boardsDir, ".thumbs");
            web.Dock = DockStyle.Fill;
            web.DefaultBackgroundColor = BackColor;
            Controls.Add(web);
            Load += async (s, e) =>
            {
                try { await Init(); }
                catch (Exception ex)
                {
                    MessageBox.Show(this, "Inkwell could not start its drawing surface.\n\n" + ex.Message +
                        "\n\nIt needs the Microsoft Edge WebView2 Runtime, which normally ships with Windows 11.",
                        "Inkwell", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    Close();
                }
            };
        }

        async Task Init()
        {
            Directory.CreateDirectory(boardsDir);
            DirectoryInfo ti = Directory.CreateDirectory(thumbsDir);
            ti.Attributes |= FileAttributes.Hidden;

            // One exe for every Windows CPU: pick the native WebView2 loader that matches this process.
            string arch = !Environment.Is64BitProcess ? "x86"
                : System.Runtime.InteropServices.RuntimeInformation.ProcessArchitecture == System.Runtime.InteropServices.Architecture.Arm64 ? "arm64" : "x64";
            string bin = Path.Combine(Program.LocalDir, "bin", arch);
            Directory.CreateDirectory(bin);
            string loader = Path.Combine(bin, "WebView2Loader.dll");
            byte[] lb = Program.Res("native/" + arch + "/WebView2Loader.dll");
            if (!File.Exists(loader) || new FileInfo(loader).Length != lb.Length) File.WriteAllBytes(loader, lb);
            CoreWebView2Environment.SetLoaderDllFolderPath(bin);

            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.LocalDir, "WebView2"), null);
            await web.EnsureCoreWebView2Async(env);
            CoreWebView2 c = web.CoreWebView2;
            c.Settings.AreDefaultContextMenusEnabled = false;
            c.Settings.AreDevToolsEnabled = false;
            c.Settings.IsStatusBarEnabled = false;
            c.Settings.IsZoomControlEnabled = false;
            c.Settings.AreBrowserAcceleratorKeysEnabled = false;
            c.Settings.IsPinchZoomEnabled = false;
            c.Settings.IsSwipeNavigationEnabled = false;
            c.Settings.IsPasswordAutosaveEnabled = false;
            c.Settings.IsGeneralAutofillEnabled = false;

            // The UI is served from resources embedded in this exe; nothing is fetched from the network.
            c.AddWebResourceRequestedFilter(Origin + "*", CoreWebView2WebResourceContext.All);
            c.WebResourceRequested += (s, e) =>
            {
                string p = new Uri(e.Request.Uri).AbsolutePath.TrimStart('/');
                if (p.Length == 0) p = "index.html";
                byte[] b = Program.Res("web/" + p);
                if (b == null) e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "");
                else e.Response = env.CreateWebResourceResponse(new MemoryStream(b), 200, "OK", "Content-Type: " + Mime(p) + "\r\nCache-Control: no-store");
            };
            c.WebMessageReceived += OnMessage;
            c.DocumentTitleChanged += (s, e) => { Text = string.IsNullOrEmpty(c.DocumentTitle) ? "Inkwell" : c.DocumentTitle; };
            c.ContainsFullScreenElementChanged += (s, e) => SetFull(c.ContainsFullScreenElement);
            c.NewWindowRequested += (s, e) => { e.Handled = true; };
            c.NavigationStarting += (s, e) => { if (!e.Uri.StartsWith(Origin, StringComparison.OrdinalIgnoreCase)) e.Cancel = true; };
            c.PermissionRequested += (s, e) =>
            {
                if (e.Uri.StartsWith(Origin, StringComparison.OrdinalIgnoreCase) && e.PermissionKind == CoreWebView2PermissionKind.ClipboardRead)
                    e.State = CoreWebView2PermissionState.Allow;
            };
            ready = true;
            c.Navigate(Origin + "index.html");
        }

        static string Mime(string p)
        {
            switch (Path.GetExtension(p).ToLowerInvariant())
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js": return "text/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".svg": return "image/svg+xml";
                case ".png": return "image/png";
                case ".webmanifest": return "application/manifest+json";
                default: return "application/octet-stream";
            }
        }

        void SetFull(bool on)
        {
            if (on == full) return;
            full = on;
            if (on)
            {
                prevState = WindowState;
                WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Maximized;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                WindowState = prevState;
            }
        }

        // Ask the page to flush its autosave before the window goes away.
        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (ready && !closeOk && web.CoreWebView2 != null)
            {
                e.Cancel = true;
                if (!closeAsked)
                {
                    closeAsked = true;
                    try { web.CoreWebView2.PostWebMessageAsJson("{\"event\":\"closing\"}"); } catch { closeOk = true; }
                    System.Windows.Forms.Timer t = new System.Windows.Forms.Timer { Interval = 3000 };
                    t.Tick += (s, a) => { t.Stop(); closeOk = true; Close(); };
                    t.Start();
                }
                return;
            }
            base.OnFormClosing(e);
        }

        void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!e.Source.StartsWith(Origin, StringComparison.OrdinalIgnoreCase)) return;
            int id = 0;
            try
            {
                Dictionary<string, object> m = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                id = Convert.ToInt32(m["id"]);
                Dictionary<string, object> a = m.ContainsKey("args") ? m["args"] as Dictionary<string, object> : null;
                Reply(id, Dispatch((string)m["op"], a ?? new Dictionary<string, object>()), null);
            }
            catch (Exception ex) { Reply(id, null, ex.Message); }
        }

        void Reply(int id, object result, string error)
        {
            Dictionary<string, object> r = new Dictionary<string, object>();
            r["id"] = id; r["result"] = result; r["error"] = error;
            web.CoreWebView2.PostWebMessageAsJson(json.Serialize(r));
        }

        static string Arg(Dictionary<string, object> a, string key)
        {
            object v;
            return a.TryGetValue(key, out v) && v != null ? v.ToString() : "";
        }

        static string Clean(string name)
        {
            char[] bad = Path.GetInvalidFileNameChars();
            string s = new string((name ?? "").Where(ch => Array.IndexOf(bad, ch) < 0).ToArray()).Trim().Trim('.').Trim();
            if (s.Length > 80) s = s.Substring(0, 80).Trim();
            return s.Length == 0 ? "Untitled board" : s;
        }

        string BoardPath(string name) { return Path.Combine(boardsDir, Clean(name) + ".inkwell"); }
        string ThumbPath(string name) { return Path.Combine(thumbsDir, Clean(name) + ".png"); }

        string Unique(string name)
        {
            name = Clean(name);
            if (!File.Exists(BoardPath(name))) return name;
            for (int i = 2; ; i++)
            {
                string n = name + " " + i;
                if (!File.Exists(BoardPath(n))) return n;
            }
        }

        object Dispatch(string op, Dictionary<string, object> a)
        {
            string name = Arg(a, "name");
            switch (op)
            {
                case "where":
                    return boardsDir;
                case "list":
                {
                    List<object> list = new List<object>();
                    DateTime epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
                    foreach (FileInfo f in new DirectoryInfo(boardsDir).GetFiles("*.inkwell").OrderByDescending(x => x.LastWriteTimeUtc))
                    {
                        string n = Path.GetFileNameWithoutExtension(f.Name);
                        Dictionary<string, object> d = new Dictionary<string, object>();
                        d["name"] = n;
                        d["modified"] = (f.LastWriteTimeUtc - epoch).TotalMilliseconds;
                        string tp = ThumbPath(n);
                        d["thumb"] = File.Exists(tp) ? "data:image/png;base64," + Convert.ToBase64String(File.ReadAllBytes(tp)) : "";
                        list.Add(d);
                    }
                    return list;
                }
                case "load":
                    return File.ReadAllText(BoardPath(name), Encoding.UTF8);
                case "save":
                {
                    string p = BoardPath(name), tmp = p + ".tmp";
                    File.WriteAllText(tmp, Arg(a, "json"), new UTF8Encoding(false));
                    File.Copy(tmp, p, true);
                    File.Delete(tmp);
                    string thumb = Arg(a, "thumb");
                    int comma = thumb.IndexOf(',');
                    if (comma > 0) File.WriteAllBytes(ThumbPath(name), Convert.FromBase64String(thumb.Substring(comma + 1)));
                    return true;
                }
                case "create":
                {
                    string n = Unique(name);
                    File.WriteAllText(BoardPath(n), "{}", new UTF8Encoding(false));
                    return n;
                }
                case "rename":
                {
                    string from = Clean(name), to = Clean(Arg(a, "to"));
                    if (from == to) return from;
                    if (!string.Equals(from, to, StringComparison.OrdinalIgnoreCase)) to = Unique(to);
                    File.Move(BoardPath(from), BoardPath(to));
                    if (File.Exists(ThumbPath(from)))
                    {
                        if (!string.Equals(from, to, StringComparison.OrdinalIgnoreCase) && File.Exists(ThumbPath(to))) File.Delete(ThumbPath(to));
                        File.Move(ThumbPath(from), ThumbPath(to));
                    }
                    return to;
                }
                case "duplicate":
                {
                    string n = Unique(Clean(name) + " copy");
                    File.Copy(BoardPath(name), BoardPath(n));
                    if (File.Exists(ThumbPath(name))) File.Copy(ThumbPath(name), ThumbPath(n), true);
                    return n;
                }
                case "delete":
                {
                    string p = BoardPath(name);
                    if (File.Exists(p))
                        Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile(p, Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs, Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
                    if (File.Exists(ThumbPath(name))) File.Delete(ThumbPath(name));
                    return true;
                }
                case "export":
                {
                    using (SaveFileDialog dlg = new SaveFileDialog())
                    {
                        dlg.Title = "Save board as image";
                        dlg.Filter = "PNG image (*.png)|*.png";
                        dlg.FileName = Clean(Path.GetFileNameWithoutExtension(name)) + ".png";
                        dlg.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyPictures);
                        if (dlg.ShowDialog(this) != DialogResult.OK) return null;
                        File.WriteAllBytes(dlg.FileName, Convert.FromBase64String(Arg(a, "data")));
                        return dlg.FileName;
                    }
                }
                case "reveal":
                    Process.Start("explorer.exe", "\"" + boardsDir + "\"");
                    return true;
                case "closed":
                    closeOk = true;
                    BeginInvoke(new Action(Close));
                    return true;
                default:
                    throw new InvalidOperationException("Unknown operation: " + op);
            }
        }
    }
}
