using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;
using NAudio.Wave;

namespace Miteiru.LiveCaptionsBridge;

internal static partial class AudioSources
{
    internal record Source(string id, string name);

    public static object List()
    {
        using var devices = new MMDeviceEnumerator();
        var microphones = new List<Source>();
        foreach (var device in devices.EnumerateAudioEndPoints(DataFlow.Capture, DeviceState.Active))
        {
            using (device)
            {
                try { microphones.Add(new Source(device.ID, device.FriendlyName)); }
                catch (COMException) { /* Disconnected during enumeration. */ }
            }
        }

        var apps = OperatingSystem.IsWindowsVersionAtLeast(10, 0, 20348)
            ? AudioApps(devices) : Array.Empty<Source>();
        return new { apps, microphones };
    }

    private static Source[] AudioApps(MMDeviceEnumerator devices)
    {
        // Include paused sessions and apps routed to a non-default output. Never
        // enumerate window titles, document names or command lines.
        var pids = new HashSet<int>();
        foreach (var device in devices.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active))
        {
            using (device)
            {
                try
                {
                    var sessions = device.AudioSessionManager.Sessions;
                    for (var i = 0; i < sessions.Count; i++)
                    {
                        try
                        {
                            using var session = sessions[i];
                            if (session.State == AudioSessionState.AudioSessionStateExpired || session.IsSystemSoundsSession)
                                continue;
                            int pid = (int)session.GetProcessID;
                            if (pid > 0 && pid != Environment.ProcessId) pids.Add(pid);
                        }
                        catch (COMException) { /* One app exited. Keep listing the other sessions. */ }
                    }
                }
                catch (COMException) { /* An endpoint disappeared. Other endpoints are still usable. */ }
            }
        }
        return pids.Count == 0 ? [] : AppChoices(pids, ProcessTree(pids));
    }

    internal static void Validate(string kind, string[] ids)
    {
        if (ids.Any(string.IsNullOrWhiteSpace))
            throw new ArgumentException("Refresh the audio sources and choose again.");
        switch (kind)
        {
            case "system" when ids.Length == 0:
            case "mic" when ids.Length == 1:
            case "apps" when ids.Length is > 0 and <= 16:
                return;
            case "apps": throw new ArgumentException("Choose between 1 and 16 apps to caption.");
            case "mic": throw new ArgumentException("Choose one microphone to caption.");
            default: throw new ArgumentException("Invalid audio source selection.");
        }
    }

    public static void Capture(string kind, string[] ids, Action<float[]> onAudio,
        CancellationToken cancellation, Action? onReady = null, Action? onGap = null)
    {
        Validate(kind, ids);
        cancellation.ThrowIfCancellationRequested();
        using var signal = new AutoResetEvent(false);
        var streams = new List<Input>();
        try
        {
            if (kind == "apps")
            {
                if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 20348))
                    throw new PlatformNotSupportedException("Capturing individual apps requires Windows 11 or newer.");
                foreach (var app in SelectApps(ids))
                {
                    cancellation.ThrowIfCancellationRequested();
                    streams.Add(Input.OpenApp(app, cancellation));
                }
            }
            else
            {
                using var devices = new MMDeviceEnumerator();
                using var device = kind == "system"
                    ? devices.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia)
                    : devices.GetDevice(ids[0]);
                if (device.State != DeviceState.Active ||
                    device.DataFlow != (kind == "mic" ? DataFlow.Capture : DataFlow.Render))
                    throw new InvalidOperationException("The selected audio device is unavailable. Refresh the list and choose again.");
                streams.Add(new Input(device.AudioClient));
            }

            foreach (var stream in streams) stream.Initialize(signal, kind != "mic");
            var mixer = new Mixer(Stopwatch.GetTimestamp());
            foreach (var stream in streams) stream.Start();
            cancellation.ThrowIfCancellationRequested();
            onReady?.Invoke();
            var handles = new WaitHandle[] { cancellation.WaitHandle, signal };
            // Loopback stops producing packets in silence. Keep the recognition
            // clock moving so the recognizer can finalize the last utterance.
            while (WaitHandle.WaitAny(handles, 20) != 0)
            {
                foreach (var stream in streams) stream.Drain(mixer, cancellation);
                mixer.Emit(mixer.Now, onAudio, cancellation, onGap);
            }
        }
        catch (COMException ex)
        {
            var source = kind switch { "mic" => "microphone", "apps" => "selected apps", _ => "default audio output" };
            throw new InvalidOperationException(
                $"Windows could not capture the {source} (0x{ex.HResult:X8}). Check device access and refresh the source list.", ex);
        }
        finally
        {
            foreach (var stream in streams) stream.Dispose();
        }
    }

    private sealed class Input(AudioClient client, SafeProcessHandle? owner = null) : IDisposable
    {
        private AudioCaptureClient capture = null!;
        private short[] samples = [];
        private bool started;
        private long? nextFrame;

        public static Input OpenApp(App app, CancellationToken cancellation)
        {
            var process = PinProcess(app);
            try { return new Input(ActivateProcess(app.Pid, cancellation), process); }
            catch { process.Dispose(); throw; }
        }

        public void Initialize(AutoResetEvent signal, bool loopback)
        {
            // Ask WASAPI to downmix and resample before it delivers PCM. The
            // virtual process device doesn't implement GetMixFormat.
            var flags = AudioClientStreamFlags.AutoConvertPcm | AudioClientStreamFlags.SrcDefaultQuality |
                AudioClientStreamFlags.EventCallback;
            if (loopback) flags |= AudioClientStreamFlags.Loopback;
            client.Initialize(AudioClientShareMode.Shared, flags, 0, 0, new WaveFormat(Mixer.Rate, 16, 1), Guid.Empty);
            client.SetEventHandle(signal.SafeWaitHandle.DangerousGetHandle());
            capture = client.AudioCaptureClient;
            samples = new short[client.BufferSize];
        }

        private void CheckOwner()
        {
            if (owner != null && WaitForSingleObject(owner, 0) != WaitTimeout)
                throw new InvalidOperationException("A selected app closed. Refresh the audio sources and choose again.");
        }

        public void Start()
        {
            CheckOwner();
            client.Start();
            started = true;
        }

        public void Drain(Mixer mixer, CancellationToken cancellation)
        {
            CheckOwner();
            while (capture.GetNextPacketSize() > 0)
            {
                cancellation.ThrowIfCancellationRequested();
                var ptr = capture.GetBuffer(out int count, out var flags, out _, out long timestamp);
                try
                {
                    if (count == 0) break;
                    long start = mixer.PacketStart(timestamp, flags, count, nextFrame);
                    nextFrame = start + count;
                    if ((flags & AudioClientBufferFlags.Silent) != 0) continue;
                    if (samples.Length < count) samples = new short[count];
                    Marshal.Copy(ptr, samples, 0, count);
                    mixer.Add(start, samples.AsSpan(0, count));
                }
                finally { capture.ReleaseBuffer(count); }
            }
        }

        public void Dispose()
        {
            try { if (started) client.Stop(); }
            catch (COMException) { /* Device removal can also make Stop fail. */ }
            finally { client.Dispose(); owner?.Dispose(); }
        }
    }

    // Every WASAPI packet has the same QPC time base. Mix on this timeline,
    // leaving silent gaps rather than concatenating apps or blocking on a quiet one.
    internal sealed class Mixer(long origin)
    {
        public const int Rate = 16000;
        private const int Block = Rate / 50;
        private const int Latency = Block * 3;
        private const long TicksPerSample = TimeSpan.TicksPerSecond / Rate;
        private readonly long originTicks = (long)(origin * (double)TimeSpan.TicksPerSecond / Stopwatch.Frequency);
        private readonly float[] ring = new float[Rate];
        private long cursor;

        public long Now => Stopwatch.GetElapsedTime(origin).Ticks / TicksPerSample;

        public long PacketStart(long timestamp, AudioClientBufferFlags flags, int count, long? expected)
        {
            long now = Now;
            long start = (timestamp - originTicks) / TicksPerSample;
            if (timestamp == 0 || (flags & AudioClientBufferFlags.TimestampError) != 0 ||
                start < now - Rate || start > now + Block)
                start = Math.Max(0, now - count);
            if (expected.HasValue && (flags & AudioClientBufferFlags.DataDiscontinuity) == 0 &&
                Math.Abs(expected.Value - start) <= Block / 2)
                return expected.Value;
            return start;
        }

        public void Add(long start, ReadOnlySpan<short> data)
        {
            for (int i = 0; i < data.Length; i++)
            {
                long frame = start + i;
                if (frame >= cursor && frame < cursor + ring.Length)
                    ring[frame % ring.Length] += data[i] / 32768f;
            }
        }

        public void Emit(long now, Action<float[]> onAudio, CancellationToken cancellation = default,
            Action? onGap = null)
        {
            if (now - cursor >= ring.Length)
            {
                // A suspended computer should never deliver a backlog of stale words.
                Array.Clear(ring);
                cursor = now - Latency;
                onGap?.Invoke();
            }
            while (cursor + Block + Latency <= now && !cancellation.IsCancellationRequested)
            {
                var block = new float[Block];
                for (int i = 0; i < block.Length; i++, cursor++)
                {
                    long index = cursor % ring.Length;
                    block[i] = Math.Clamp(ring[index], -1f, 1f);
                    ring[index] = 0;
                }
                onAudio(block);
            }
        }
    }
}
