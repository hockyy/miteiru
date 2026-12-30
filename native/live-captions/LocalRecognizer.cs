using System.IO;
using System.Threading.Channels;
using SherpaOnnx;

namespace Miteiru.LiveCaptionsBridge;

/// <summary>
/// One CPU decoder per capture session. Silero finds speech boundaries. SenseVoiceSmall
/// revises the current phrase, then makes one final pass over the detected speech.
/// </summary>
internal sealed class LocalRecognizer : IDisposable
{
    private const int SampleRate = 16_000;
    private const int FrameSize = 512; // 32 ms, Silero's frame size at 16 kHz.
    private const int PreRoll = 10 * FrameSize;
    private const int MaxPhrase = 8 * SampleRate;
    private readonly OfflineRecognizer recognizer;
    private readonly VoiceActivityDetector vad;
    private readonly Action<string, bool> caption;
    private readonly Action<Exception>? reportError;
    private readonly Channel<(long Index, float[] Samples)> frames;
    private readonly Task worker;
    private readonly PeriodicTimer? meter;
    private readonly Task? meterWorker;
    private double energy;
    private int measured;
    private volatile bool speech;

    private float[] input = new float[FrameSize];
    private int filled;
    private long frameIndex;
    private bool closed;
    private string last = "";

    public LocalRecognizer(string modelDirectory, string language, Action<string, bool> onCaption,
        Action<Exception>? onError = null, Action<float, bool>? onLevel = null)
    {
        if (language is not ("ja" or "zh" or "yue"))
            throw new ArgumentException("Choose Japanese, Mandarin or Cantonese for local captions.", nameof(language));

        caption = onCaption ?? throw new ArgumentNullException(nameof(onCaption));
        reportError = onError;
        string ModelFile(string name)
        {
            var path = Path.Combine(modelDirectory, name);
            if (!File.Exists(path) || new FileInfo(path).Length == 0)
                throw new FileNotFoundException($"Local captions need {name}. Download the offline captions pack again.", path);
            return path;
        }

        var config = new OfflineRecognizerConfig();
        config.ModelConfig.SenseVoice.Model = ModelFile("model.int8.onnx");
        config.ModelConfig.SenseVoice.Language = language;
        config.ModelConfig.SenseVoice.UseInverseTextNormalization = 1;
        config.ModelConfig.Tokens = ModelFile("tokens.txt");
        config.ModelConfig.NumThreads = Math.Min(2, Environment.ProcessorCount);

        var detector = new VadModelConfig();
        detector.SileroVad.Model = ModelFile("silero_vad.onnx");
        detector.SileroVad.MinSpeechDuration = 0.16f;
        // Keep a Japanese clause and its continuation together across a
        // roughly 600 ms pause, while still showing drafts during speech.
        detector.SileroVad.MinSilenceDuration = language == "ja" ? 0.72f : 0.48f;
        detector.SileroVad.MaxSpeechDuration = 6f;

        // Keep at most two seconds of unprocessed audio. If the CPU falls behind,
        // reset at the gap instead of joining words from two different times.
        frames = Channel.CreateBounded<(long, float[])>(new BoundedChannelOptions(64)
        {
            SingleReader = true,
            SingleWriter = true,
            FullMode = BoundedChannelFullMode.DropOldest,
        });
        recognizer = new OfflineRecognizer(config);
        try
        {
            vad = new VoiceActivityDetector(detector, bufferSizeInSeconds: 12);
        }
        catch
        {
            recognizer.Dispose();
            throw;
        }
        worker = Task.Run(ProcessAudio);
        if (onLevel != null)
        {
            meter = new PeriodicTimer(TimeSpan.FromMilliseconds(100));
            meterWorker = ReportLevels(meter, onLevel);
        }
    }

    // Meter the current mix even while the decoder is revising an utterance.
    // Never hold the producer's lock while serializing or writing to the pipe.
    private async Task ReportLevels(PeriodicTimer timer, Action<float, bool> report)
    {
        bool active = false;
        while (await timer.WaitForNextTickAsync())
        {
            double power;
            lock (frames)
            {
                if (closed) break;
                if (measured == 0 && !active) continue;
                power = measured > 0 ? energy / measured : 0;
                energy = 0;
                measured = 0;
            }
            // Map -60 to 0 dBFS to the visible range. A loud sound alone
            // is not speech. Only the Silero detector sets the speech flag.
            float level = power > 0 ? (float)Math.Clamp(1 + Math.Log10(power) / 6, 0, 1) : 0;
            active = level > 0;
            report(level, active && speech);
        }
    }

    // Never decode or wait for queue space on the capture thread.
    public void Accept(float[] samples)
    {
        lock (frames)
        {
            if (closed) return;
            if (meter != null)
            {
                foreach (var sample in samples) energy += sample * sample;
                measured += samples.Length;
            }
            var source = samples.AsSpan();
            while (!source.IsEmpty)
            {
                var n = Math.Min(FrameSize - filled, source.Length);
                source[..n].CopyTo(input.AsSpan(filled));
                filled += n;
                source = source[n..];
                if (filled < FrameSize) continue;
                frames.Writer.TryWrite((frameIndex++, input));
                input = new float[FrameSize];
                filled = 0;
            }
        }
    }

    // After suspend, discard the partial frame and signal the same discontinuity
    // as a full queue. Never decode two unrelated pieces of speech together.
    public void MarkGap()
    {
        lock (frames)
        {
            if (closed) return;
            if (filled != 0) Array.Clear(input);
            filled = 0;
            energy = 0;
            measured = 0;
            speech = false;
            frameIndex++;
        }
    }

    private async Task ProcessAudio()
    {
        // Keep the same audio window for interim and final passes. The VAD's
        // trimmed segments can lose initial consonants in quiet speech.
        var phrase = new float[MaxPhrase];
        var length = 0;
        var next = SampleRate / 2;
        long expected = 0;
        try
        {
            await foreach (var (index, frame) in frames.Reader.ReadAllAsync())
            {
                if (index != expected)
                {
                    // A chunk of audio was lost. Close the draft with the last
                    // words the user saw, then start a new history row.
                    if (last.Length > 0) caption(last, true);
                    vad.Reset();
                    length = 0;
                    next = SampleRate / 2;
                    last = "";
                }
                expected = index + 1;

                vad.AcceptWaveform(frame);
                frame.CopyTo(phrase, length);
                length += frame.Length;
                // Silero's max duration only makes endpointing more sensitive.
                // Also impose a hard limit for uninterrupted speech.
                if (length >= MaxPhrase) vad.Flush();
                var detected = vad.IsSpeechDetected();
                speech = detected;
                if (!vad.IsEmpty())
                {
                    vad.Pop();
                    Decode(phrase[..length], true);
                    length = 0;
                    next = SampleRate / 2;
                }
                else if (!detected)
                {
                    if (length <= PreRoll) continue;
                    phrase.AsSpan(length - PreRoll, PreRoll).CopyTo(phrase);
                    length = PreRoll;
                }
                else if (length >= next && frames.Reader.Count < 8)
                {
                    Decode(phrase[..length], false);
                    next = length + (length < 3 * SampleRate ? 12 : 20) * FrameSize;
                }
            }
            if (vad.IsSpeechDetected()) Decode(phrase[..length], true);
        }
        catch (Exception error)
        {
            frames.Writer.TryComplete();
            if (reportError == null) throw;
            reportError(error);
        }
        finally
        {
            vad.Dispose();
            recognizer.Dispose();
        }
    }

    private void Decode(float[] samples, bool final)
    {
        using var stream = recognizer.CreateStream();
        if (stream.Handle == IntPtr.Zero) throw new InvalidOperationException("Could not create a local caption stream.");
        stream.AcceptWaveform(SampleRate, samples);
        recognizer.Decode(stream);
        var text = stream.Result.Text.Trim();
        // Even an unchanged final result must close its provisional history row.
        if (final && text.Length == 0) text = last;
        if (text.Length > 0 && (final || text != last))
        {
            caption(text, final);
            last = text;
        }
        if (final) last = "";
    }

    public void Dispose()
    {
        lock (frames)
        {
            if (closed) return;
            closed = true;
            if (filled != 0) frames.Writer.TryWrite((frameIndex++, input));
            frames.Writer.TryComplete();
        }
        meter?.Dispose();
        meterWorker?.GetAwaiter().GetResult();
        worker.GetAwaiter().GetResult();
    }
}
