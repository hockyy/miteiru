// node scripts/prepareLocalCaptions.mjs --if-needed --test-wavs
// dotnet run --project tests/localRecognizer -c Release --artifacts-path native/live-captions/bin/tests
// These are the upstream spoken examples. No microphone, desktop audio or network access.
using System.Diagnostics;
using Miteiru.LiveCaptionsBridge;

Console.OutputEncoding = System.Text.Encoding.UTF8;
foreach (var (language, expected) in new[] { ("ja", "弁当"), ("yue", "表达唔到"), ("zh", "开放时间") })
{
    var results = new List<(string Text, bool Final)>();
    var clock = new Stopwatch();
    using (var recognizer = new LocalRecognizer(language, (text, final) =>
    {
        Console.WriteLine($"{language} {clock.ElapsedMilliseconds,5} ms {(final ? "final" : "draft")} {text}");
        results.Add((text, final));
    }))
    {
        var audio = Sample(language);
        Array.Resize(ref audio, audio.Length + 16000);
        clock.Start();
        Play(recognizer, audio);
    }
    if (results.Count < 2 || !results.Any(r => !r.Final) || !results[^1].Final ||
        results.Count(r => r.Final) != 1 || !results[^1].Text.Replace(" ", "").Contains(expected))
        throw new Exception($"Unexpected draft or final caption for {language}.");
}

// Loop a voiced excerpt without the clip's leading / trailing silence. One row
// must finish while speech continues and the last must close on disposal.
var voice = Sample("ja")[16000..32000];
var finals = 0;
using (var recognizer = new LocalRecognizer("ja", (_, final) =>
{
    if (final) Interlocked.Increment(ref finals);
}))
{
    Play(recognizer, Enumerable.Repeat(voice, 10).SelectMany(part => part).ToArray());
    if (Volatile.Read(ref finals) == 0) throw new Exception("No boundary during continuous speech.");
}
if (finals < 2) throw new Exception("Unfinished final speech on disposal.");
Console.WriteLine($"Continuous speech finished in {finals} rows.");

// Stall the consumer while the producer fills more than four seconds of the
// two-second queue. The last visible draft must be committed before the gap.
using var blocked = new ManualResetEventSlim();
using var resume = new ManualResetEventSlim();
var interrupted = new List<(string Text, bool Final)>();
using (var recognizer = new LocalRecognizer("ja", (text, final) =>
{
    interrupted.Add((text, final));
    if (!final)
    {
        blocked.Set();
        if (!resume.Wait(TimeSpan.FromSeconds(4))) throw new Exception("Capture waited for inference.");
    }
}))
{
    recognizer.Accept(voice);
    if (!blocked.Wait(TimeSpan.FromSeconds(4))) throw new Exception("No live draft before overload.");
    try { recognizer.Accept(new float[5 * 16000]); }
    finally { resume.Set(); }
}
if (interrupted.Count != 2 || interrupted[0].Final || interrupted[1] != (interrupted[0].Text, true))
    throw new Exception("Dropped audio left a stale draft or silence generated new text.");
Console.WriteLine("Capture stayed responsive and closed the interrupted row.");

// A suspended computer jumps forward without overflowing the producer queue.
// The speech on either side of that gap belongs in separate history rows.
int afterSleep = 0;
using (var recognizer = new LocalRecognizer("ja", (_, final) =>
{
    if (final) Interlocked.Increment(ref afterSleep);
}))
{
    Play(recognizer, voice);
    recognizer.MarkGap();
    Play(recognizer, voice);
}
if (afterSleep != 2) throw new Exception($"Expected two speech rows around sleep, got {afterSleep}.");
Console.WriteLine("Speech before and after sleep stayed separate.");

var errors = new List<Exception>();
using (var recognizer = new LocalRecognizer("ja", (_, _) => throw new IOException("pipe closed"), errors.Add))
    recognizer.Accept(voice);
if (errors.Count != 1 || errors[0].Message != "pipe closed")
    throw new Exception("Decoder worker did not report its failure.");

static void Play(LocalRecognizer recognizer, float[] samples)
{
    var clock = Stopwatch.StartNew();
    for (var offset = 0; offset < samples.Length; offset += 320)
    {
        recognizer.Accept(samples[offset..Math.Min(offset + 320, samples.Length)]);
        var due = (offset + 320) / 16 - (int)clock.ElapsedMilliseconds;
        if (due > 0) Thread.Sleep(due);
    }
}

static float[] Sample(string language)
{
    var wav = File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "test_wavs", language + ".wav"));
    if (BitConverter.ToInt32(wav, 24) != 16000 || BitConverter.ToInt16(wav, 22) != 1 ||
        BitConverter.ToInt16(wav, 34) != 16 || !wav.AsSpan(36, 4).SequenceEqual("data"u8))
        throw new InvalidDataException("Expected a mono 16 kHz PCM sample with a 44-byte WAV header.");
    var samples = new float[(wav.Length - 44) / 2];
    for (var i = 0; i < samples.Length; ++i)
        samples[i] = BitConverter.ToInt16(wav, 44 + 2 * i) / 32768f;
    return samples;
}
