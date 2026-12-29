using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;
using NAudio.Wasapi.CoreAudioApi.Interfaces;

namespace Miteiru.LiveCaptionsBridge;

internal static partial class AudioSources
{
    internal record App(int Pid, int ParentPid, long Started, string Name)
    {
        public string Id => FormattableString.Invariant($"{Pid}:{Started}");
    }

    private static IEnumerable<App> Ancestors(App child, IReadOnlyDictionary<int, App> tree)
    {
        var seen = new HashSet<int> { child.Pid };
        while (tree.TryGetValue(child.ParentPid, out var parent) &&
               parent.Started <= child.Started && seen.Add(parent.Pid))
        {
            yield return parent;
            child = parent;
        }
    }

    internal static Source[] AppChoices(IEnumerable<int> pids, IReadOnlyDictionary<int, App> tree)
    {
        var apps = new Dictionary<int, App>();
        foreach (int pid in pids)
        {
            if (!tree.TryGetValue(pid, out var app)) continue;
            // Browsers often put the audio session in a short-lived utility process.
            // Stop at a different executable: never expand a browser to the shell.
            foreach (var parent in Ancestors(app, tree))
            {
                if (!parent.Name.Equals(app.Name, StringComparison.OrdinalIgnoreCase)) break;
                app = parent;
            }
            apps[app.Pid] = app;
        }
        return apps.Values.OrderBy(a => a.Name, StringComparer.OrdinalIgnoreCase).ThenBy(a => a.Pid)
            .Select(a => new Source(a.Id, $"{a.Name} ({a.Pid})")).ToArray();
    }

    internal static App[] SelectApps(string[] ids, IReadOnlyDictionary<int, App>? tree = null)
    {
        var selected = new Dictionary<int, string>();
        foreach (string id in ids)
        {
            int colon = id.IndexOf(':');
            if (colon < 1 || !int.TryParse(id.AsSpan(0, colon), NumberStyles.None, CultureInfo.InvariantCulture, out int pid)
                || pid <= 0 || (selected.TryGetValue(pid, out var old) && old != id))
                throw StaleApp();
            selected[pid] = id;
        }
        tree ??= ProcessTree(selected.Keys);
        foreach (var (pid, id) in selected)
            if (!tree.TryGetValue(pid, out var current) || current.Id != id) throw StaleApp();
        // INCLUDE_TARGET_PROCESS_TREE already covers selected descendants, even
        // those using a different executable. Mixing them twice would echo.
        return selected.Keys.Select(pid => tree[pid])
            .Where(app => !Ancestors(app, tree).Any(parent => selected.ContainsKey(parent.Pid))).ToArray();
    }

    private static InvalidOperationException StaleApp() =>
        new("A selected app closed or restarted. Refresh audio sources and choose it again.");

    private const uint QueryLimitedInformation = 0x1000;
    private const uint Synchronize = 0x00100000;
    private const uint WaitTimeout = 258;

    private static long Started(SafeProcessHandle handle) =>
        !handle.IsInvalid && GetProcessTimes(handle, out long created, out _, out _, out _)
            ? DateTime.FromFileTimeUtc(created).Ticks : 0;

    // Keep the process object alive throughout activation and capture. Never
    // resolve just the numeric PID again if Windows reuses it after an exit.
    internal static SafeProcessHandle PinProcess(App app)
    {
        var handle = OpenProcess(QueryLimitedInformation | Synchronize, false, app.Pid);
        if (app.Started > 0 && Started(handle) == app.Started && WaitForSingleObject(handle, 0) == WaitTimeout)
            return handle;
        handle.Dispose();
        throw StaleApp();
    }

    private static Dictionary<int, App> ProcessTree(IEnumerable<int> pids)
    {
        const uint processes = 2; // TH32CS_SNAPPROCESS
        using var snapshot = CreateToolhelp32Snapshot(processes, 0);
        var item = new ProcessEntry { Size = Marshal.SizeOf<ProcessEntry>() };
        if (snapshot.IsInvalid || !Process32FirstW(snapshot, ref item))
            throw new InvalidOperationException("Windows could not list the audio apps. Refresh and try again.");
        var parents = new Dictionary<int, (int Parent, string Name)>();
        do
        {
            parents[item.Pid] = (item.ParentPid, item.Exe);
        } while (Process32NextW(snapshot, ref item));

        var tree = new Dictionary<int, App>();
        foreach (int pid in pids)
        {
            int current = pid;
            while (current > 0 && !tree.ContainsKey(current) && parents.TryGetValue(current, out var entry))
            {
                using var process = OpenProcess(QueryLimitedInformation, false, current);
                long start = Started(process);
                if (start == 0) break;
                tree[current] = new App(current, entry.Parent, start, Path.GetFileNameWithoutExtension(entry.Name));
                current = entry.Parent;
            }
        }
        return tree;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct ProcessEntry
    {
        public int Size, Usage, Pid;
        public UIntPtr Heap;
        public int Module, Threads, ParentPid, Priority, Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Exe;
    }

    [DllImport("kernel32.dll")]
    private static extern SafeFileHandle CreateToolhelp32Snapshot(uint flags, int processId);
    [DllImport("kernel32.dll", ExactSpelling = true)]
    private static extern bool Process32FirstW(SafeFileHandle snapshot, ref ProcessEntry entry);
    [DllImport("kernel32.dll", ExactSpelling = true)]
    private static extern bool Process32NextW(SafeFileHandle snapshot, ref ProcessEntry entry);
    [DllImport("kernel32.dll")]
    private static extern SafeProcessHandle OpenProcess(uint access, bool inheritHandle, int id);
    [DllImport("kernel32.dll")]
    private static extern bool GetProcessTimes(SafeProcessHandle process, out long created, out long exited,
        out long kernel, out long user);
    [DllImport("kernel32.dll")]
    private static extern uint WaitForSingleObject(SafeProcessHandle process, uint milliseconds);

    // audioclientactivationparams.h defines a VT_BLOB with three 32-bit fields.
    // Use only INCLUDE_TARGET_PROCESS_TREE (0), never the inverse or device loopback.
    [StructLayout(LayoutKind.Sequential)]
    private struct ActivationBlob
    {
        public ulong VariantTypeAndReserved;
        public uint Size;
        public IntPtr Data;
    }

    [DllImport("Mmdevapi.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int ActivateAudioInterfaceAsync(string path, in Guid iid, in ActivationBlob activation,
        IActivateAudioInterfaceCompletionHandler callback, out IActivateAudioInterfaceAsyncOperation operation);

    [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
    private sealed class Activation : IActivateAudioInterfaceCompletionHandler
    {
        public readonly TaskCompletionSource<IAudioClient> Result = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation)
        {
            try
            {
                operation.GetActivateResult(out int hr, out object activated);
                Marshal.ThrowExceptionForHR(hr);
                Result.TrySetResult((IAudioClient)activated);
            }
            catch (Exception error) { Result.TrySetException(error); }
        }
    }

    private static AudioClient ActivateProcess(int pid, CancellationToken cancellation)
    {
        var parameters = GCHandle.Alloc(new int[] { 1, pid, 0 }, GCHandleType.Pinned);
        try
        {
            var blob = new ActivationBlob { VariantTypeAndReserved = 65, Size = 12, Data = parameters.AddrOfPinnedObject() };
            var callback = new Activation();
            Marshal.ThrowExceptionForHR(ActivateAudioInterfaceAsync(@"VAD\Process_Loopback",
                typeof(IAudioClient).GUID, blob, callback, out var operation));
            try
            {
                var client = callback.Result.Task.WaitAsync(TimeSpan.FromSeconds(8), cancellation).GetAwaiter().GetResult();
                return new AudioClient(client);
            }
            finally { Marshal.ReleaseComObject(operation); }
        }
        finally { parameters.Free(); }
    }
}
