using System.Diagnostics;
using System.Text.Json;
using Miteiru.LiveCaptionsBridge;
using NAudio.Wave;
using static Miteiru.LiveCaptionsBridge.AudioSources;

// dotnet run --project tests/windowsAudioSources --artifacts-path dist/audio-source-tests
// By default only the test process's own handle is checked. The optional
// --silent-process-loopback check opens only this process's zero-filled stream.
static void Check(bool ok, string message)
{
    if (!ok) throw new Exception(message);
}

static void Reject<T>(Action action) where T : Exception
{
    try { action(); }
    catch (T) { return; }
    throw new Exception($"Expected {typeof(T).Name}.");
}

Validate("system", []);
Validate("mic", ["capture-endpoint"]);
Validate("apps", ["12:123", "13:124"]);
Reject<ArgumentException>(() => Validate("system", ["mic"]));
Reject<ArgumentException>(() => Validate("mic", []));
Reject<ArgumentException>(() => Validate("mic", ["mic1", "mic2"]));
Reject<ArgumentException>(() => Validate("apps", []));
Reject<ArgumentException>(() => Validate("apps", [""]));
Reject<ArgumentException>(() => Validate("apps", Enumerable.Range(1, 17).Select(pid => $"{pid}:100").ToArray()));
Reject<ArgumentException>(() => Validate("unknown", []));
Reject<OperationCanceledException>(() => Capture("system", [], _ => throw new Exception(), new CancellationToken(true)));

var tree = new App[] {
    new(1, 0, 100, "shell"),
    new(2, 1, 110, "Browser"),
    new(3, 2, 120, "Browser"),
    new(4, 2, 140, "Browser"),
    new(5, 2, 150, "Plugin"),
    new(6, 1, 130, "Music"),
    new(7, 2, 90, "Browser"), // Old parent exited; 2 belongs to a newer process.
}.ToDictionary(a => a.Pid);
var choices = AppChoices([3, 3, 4, 6, 7, 99], tree);
Check(choices.Select(c => c.id).SequenceEqual(["2:110", "7:90", "6:130"]), "group browser sessions without grouping reused PIDs");
Check(JsonSerializer.Serialize(choices[0]) == """{"id":"2:110","name":"Browser (2)"}""", "renderer source schema");
Check(SelectApps(["2:110", "3:120", "5:150", "6:130", "2:110"], tree)
    .Select(a => a.Pid).SequenceEqual([2, 6]), "capture each selected process tree once");
Check(SelectApps(["5:150"], tree).Single().Pid == 5, "a selected child never expands to its parent");
Reject<InvalidOperationException>(() => SelectApps(["2:99"], tree));
Reject<InvalidOperationException>(() => SelectApps(["2:110", "2:99"], tree));
Reject<InvalidOperationException>(() => SelectApps(["99:123"], tree));
Reject<InvalidOperationException>(() => SelectApps(["6"], tree));

using var self = Process.GetCurrentProcess();
var identity = new App(self.Id, 0, self.StartTime.ToUniversalTime().Ticks, "fixture");
using var pinned = PinProcess(identity);
Check(!pinned.IsInvalid, "hold the current process during capture");
Reject<InvalidOperationException>(() => PinProcess(identity with { Started = identity.Started + 1 }));

var mixer = new Mixer(Stopwatch.GetTimestamp());
var audio = new List<float[]>();
mixer.Add(0, [16384, 16384, -24576]);
mixer.Add(1, [24576, -16384, 8192]);
mixer.Add(320, [16384]);
mixer.Emit(1279, audio.Add);
Check(audio.Count == 0, "allow the other device to deliver its overlapping packet");
mixer.Emit(1600, audio.Add);
Check(audio.Count == 2 && audio.All(a => a.Length == 320), "20 ms blocks of 16 kHz mono samples");
Check(audio[0].Take(4).SequenceEqual([0.5f, 1f, -1f, 0.25f]), "mix on timeline with peak limiting");
Check(audio[1][0] == 0.5f && audio[1].Skip(1).All(s => s == 0), "silence does not reduce a single speaker's volume");
mixer.Add(0, [32767]);
for (int now = 1920; now < 24000; now += 320) mixer.Emit(now, audio.Add);
Check(audio.Skip(2).All(a => a.All(s => s == 0)), "no replay of late samples after ring wrap");
int before = audio.Count;
int gaps = 0;
mixer.Emit(1600000, audio.Add, onGap: () => gaps++);
Check(audio.Count == before && gaps == 1, "signal a gap instead of replaying a backlog after sleep");
using var cancelled = new CancellationTokenSource();
mixer.Emit(1603200, data =>
{
    audio.Add(data);
    cancelled.Cancel();
}, cancelled.Token, () => gaps++);
Check(audio.Count == before + 1 && gaps == 1, "stop even if more blocks are due");
Console.WriteLine("Audio source selection, identity and mixing passed.");

if (args is ["--silent-process-loopback"])
{
    using var output = new WasapiOut();
    output.Init(new Silence());
    output.Play();
    Check(ReceivesOwnPackets(), "Windows delivered no loopback packets for this test process");
    using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(12));
    int ready = 0, blocks = 0;
    Capture("apps", [identity.Id], samples =>
    {
        Check(ready == 1 && samples.Length == 320, "capture only after activation");
        Check(samples.All(s => Math.Abs(s) < 0.0001), "silent process input");
        if (++blocks == 30) stop.Cancel();
    }, stop.Token, () => ready++);
    Check(blocks == 30 && ready == 1, "silent application loopback timed out");
    Console.WriteLine("Single-process loopback started, streamed 30 silent blocks and stopped.");
}

file sealed class Silence : IWaveProvider
{
    public WaveFormat WaveFormat { get; } = new(48000, 16, 2);
    public int Read(byte[] buffer, int offset, int count)
    {
        Array.Clear(buffer, offset, count);
        return count;
    }
}

namespace Miteiru.LiveCaptionsBridge
{
    internal static partial class AudioSources
    {
        // Distinguish actual silent packets from the mixer's silence padding.
        internal static bool ReceivesOwnPackets()
        {
            using var signal = new AutoResetEvent(false);
            var client = ActivateProcess(Environment.ProcessId, CancellationToken.None);
            using var input = new Input(client);
            input.Initialize(signal, true);
            input.Start();
            for (int retry = 0; retry < 40; retry++)
            {
                signal.WaitOne(50);
                if (client.AudioCaptureClient.GetNextPacketSize() > 0) return true;
            }
            return false;
        }
    }
}
