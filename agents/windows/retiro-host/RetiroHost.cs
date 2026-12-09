using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;

internal static partial class RetiroHost
{
#if RETIRO_FIXTURE
    private const string Extension = "chrome-extension://gdgaiglmihpbokmmniiamlchcldnjhel/";
#endif
    private const string Marker = "Retirar · Notifica IA ";
    private const string OJV = "oficinajudicialvirtual.pjud.cl";
    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

    [STAThread]
    private static int Main(string[] args)
    {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
#if RETIRO_FIXTURE
        if (args.Length == 2 && args[0] == "--fixture")
        {
            var result = Click(args[1], Now() + 10000, true);
            Console.WriteLine(result);
            return result == "clicked" ? 0 : 1;
        }
#endif
        if (args.Length == 0 || args[0] != Extension) return 1;
        using (var input = new BinaryReader(Console.OpenStandardInput(), Encoding.UTF8))
        using (var output = new BinaryWriter(Console.OpenStandardOutput(), Encoding.UTF8))
        {
            string result = "invalid-request";
            try
            {
                int length = input.ReadInt32();
                var bytes = length > 0 && length <= 512 ? input.ReadBytes(length) : new byte[0];
                if (bytes.Length == length && length > 0)
                {
                    var message = Json.Deserialize<Dictionary<string, string>>(Encoding.UTF8.GetString(bytes));
                    string nonce, expiresAt, probe;
                    long deadline;
                    if (message != null && message.Count == 1 && message.TryGetValue("probe", out probe) && probe == "1")
                        result = "ready";
                    if (message != null && message.Count == 2 && message.TryGetValue("nonce", out nonce) &&
                        message.TryGetValue("expiresAt", out expiresAt) &&
                        long.TryParse(expiresAt, NumberStyles.None, CultureInfo.InvariantCulture, out deadline))
                        result = Click(nonce, deadline, false);
                }
            }
            catch { /* The host returns a fixed code without browser or request details. */ }
            byte[] reply = Encoding.UTF8.GetBytes(Json.Serialize(new { result = result }));
            output.Write(reply.Length);
            output.Write(reply);
            output.Flush();
        }
        return 0;
    }

    private static long Now() { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); }

    private static string Click(string nonce, long deadline, bool fixture)
    {
        Guid parsed;
        if (!Guid.TryParseExact(nonce, "D", out parsed) || nonce != parsed.ToString("D")) return "invalid-request";
        var now = Now();
        if (deadline <= now || deadline > now + 10000) return "expired";
        var foreground = GetForegroundWindow();
        var type = new StringBuilder(256);
        if (foreground == IntPtr.Zero || GetClassName(foreground, type, type.Capacity) == 0 ||
            type.ToString() != "Chrome_WidgetWin_1") return "browser-not-active";
        try
        {
            uint pid;
            GetWindowThreadProcessId(foreground, out pid);
            using (var process = Process.GetProcessById((int)pid))
                if (!process.ProcessName.Equals("chrome", StringComparison.OrdinalIgnoreCase)) return "browser-not-active";

            var root = AutomationElement.FromHandle(foreground);
            if (!CheckAddress(root, fixture)) return "wrong-site";
            var targets = root.FindAll(TreeScope.Descendants, new AndCondition(
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
                new PropertyCondition(AutomationElement.NameProperty, Marker + nonce)))
                .Cast<AutomationElement>().Where(target => target.Current.IsEnabled && !target.Current.IsOffscreen).ToArray();
            if (targets.Length != 1 || !IsWithinDocument(targets[0])) return "confirmation-not-found";
            var button = targets[0];
            Point point;
            if (!button.TryGetClickablePoint(out point) || !ContainsPoint(button, point)) return "confirmation-obscured";
            return ClickPoint(foreground, button, point, deadline);
        }
        catch
        {
            return "desktop-check-failed";
        }
    }

    private static bool CheckAddress(AutomationElement root, bool fixture)
    {
        var bars = root.FindAll(TreeScope.Descendants, new AndCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
            new PropertyCondition(AutomationElement.AutomationIdProperty, "view_1012")));
        if (bars.Count != 1 || IsWithinDocument(bars[0])) return false;
        object pattern;
        if (!bars[0].TryGetCurrentPattern(ValuePattern.Pattern, out pattern)) return false;
        var value = ((ValuePattern)pattern).Current.Value;
        bool schemeShown = value.Contains("://");
        Uri address;
        if (!Uri.TryCreate(schemeShown ? value : (fixture ? "http://" : "https://") + value, UriKind.Absolute, out address)
            || address.UserInfo.Length != 0) return false;
        if (fixture) return address.Scheme == "http" && address.Host == "127.0.0.1" && address.Port == 43972;
        return address.Scheme == "https" && address.Host == OJV && address.IsDefaultPort &&
            (address.AbsolutePath == "/indexN.php" || address.AbsolutePath == "/" ||
             address.AbsolutePath.StartsWith("/home/", StringComparison.Ordinal));
    }

    private static bool IsWithinDocument(AutomationElement element)
    {
        var parent = TreeWalker.RawViewWalker.GetParent(element);
        while (parent != null)
        {
            if (parent.Current.ControlType == ControlType.Document) return true;
            parent = TreeWalker.RawViewWalker.GetParent(parent);
        }
        return false;
    }

    private static bool ContainsPoint(AutomationElement button, Point point)
    {
        var element = AutomationElement.FromPoint(point);
        while (element != null)
        {
            if (Automation.Compare(element, button)) return true;
            element = TreeWalker.RawViewWalker.GetParent(element);
        }
        return false;
    }

    private static string ClickPoint(IntPtr window, AutomationElement button, Point point, long deadline)
    {
        var x = (int)Math.Round(point.X);
        var y = (int)Math.Round(point.Y);
        NativePoint previous;
        if (GetForegroundWindow() != window || !GetCursorPos(out previous) || !SetCursorPos(x, y)) return "browser-not-active";
        try
        {
            NativePoint current;
            if (GetForegroundWindow() != window || !GetCursorPos(out current) || current.X != x || current.Y != y ||
                !ContainsPoint(button, new Point(x, y))) return "confirmation-obscured";
            if (Now() >= deadline) return "expired";
            var input = new[]
            {
                new Input { Mouse = new MouseInput { Flags = 0x0002 } },
                new Input { Mouse = new MouseInput { Flags = 0x0004 } },
            };
            var inserted = SendInput((uint)input.Length, input, Marshal.SizeOf(typeof(Input)));
            if (inserted == 1) SendInput(1, new[] { input[1] }, Marshal.SizeOf(typeof(Input)));
            return inserted == input.Length ? "clicked" : "input-uncertain";
        }
        finally
        {
            NativePoint current;
            if (GetCursorPos(out current) && current.X == x && current.Y == y) SetCursorPos(previous.X, previous.Y);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NativePoint { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)]
    private struct MouseInput
    {
        public int Dx, Dy;
        public uint Data, Flags, Time;
        public UIntPtr ExtraInfo;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct Input { public uint Type; public MouseInput Mouse; }

    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder name, int size);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out NativePoint point);
    [DllImport("user32.dll")] private static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] private static extern uint SendInput(uint count, [In] Input[] inputs, int size);
}
