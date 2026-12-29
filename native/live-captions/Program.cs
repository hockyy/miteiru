using System.Diagnostics;
using System.IO;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Runtime.Loader;
using System.Text.Json;
using System.Windows.Automation;

namespace Miteiru.LiveCaptionsBridge;

internal static class Program
{
    private const string CaptionAutomationId = "CaptionsTextBlock";
    private const int MaxCaptionChars = 70;
    private const int CaptionCharsToKeepAfterOverflow = 10;
    private const int MaxCaptionWords = 12;
    private const int MaxHistoryChars = 512;
    private static AutomationElement? captionsTextBlock;

    public static int Main(string[] args)
    {
        Console.OutputEncoding = System.Text.Encoding.UTF8;

        try
        {
            if (args is ["--list-sources"])
            {
                WriteJson(AudioSources.List());
                return 0;
            }

            using var cancellation = new CancellationTokenSource();
            Console.CancelKeyPress += (_, eventArgs) =>
            {
                eventArgs.Cancel = true;
                cancellation.Cancel();
            };
            StopWhenAppCloses(cancellation);

            WriteMessage("debug", "Helper process started.");
            if (args is ["--local", var language, var kind, .. var ids])
            {
                var model = LoadCaptionPack(Environment.GetEnvironmentVariable("MITEIRU_CAPTION_PACK"));
                StreamLocalCaptions(model, language, kind, ids, cancellation);
            }
            else if (args.Length == 0)
            {
                var window = LaunchLiveCaptions(cancellation.Token);
                WriteMessage("state", "started");
                StreamCaptions(window, cancellation.Token);
            }
            else
            {
                throw new ArgumentException("Unknown Live Captions options.");
            }
            WriteMessage("state", "stopped");
            return 0;
        }
        catch (OperationCanceledException)
        {
            WriteMessage("state", "stopped");
            return 0;
        }
        catch (Exception error)
        {
            WriteMessage("error", error.Message);
            return 1;
        }
    }

    // The app verifies this pack before spawning us. Load the managed binding
    // and both native libraries from that exact install, never PATH or a copy
    // left beside the bridge by an older version. They live for this process.
    internal static string LoadCaptionPack(string? root)
    {
        const string missing = "Download the offline captions pack in Miteiru to use this audio source.";
        if (string.IsNullOrWhiteSpace(root) || !Path.IsPathFullyQualified(root))
            throw new InvalidOperationException(missing);
        root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root));
        if (root.Equals(Path.TrimEndingDirectorySeparator(AppContext.BaseDirectory), StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException(missing);
        var bindings = Path.Combine(root, "sherpa-onnx.dll");
        var runtime = Path.Combine(root, "onnxruntime.dll");
        var api = Path.Combine(root, "sherpa-onnx-c-api.dll");
        var model = Path.Combine(root, "model");
        if (!File.Exists(bindings) || !File.Exists(runtime) || !File.Exists(api) || !Directory.Exists(model))
            throw new InvalidOperationException(missing);

        var assembly = AssemblyLoadContext.Default.LoadFromAssemblyPath(bindings);
        if (!bindings.Equals(assembly.Location, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Reinstall Miteiru to remove an incompatible caption helper.");
        NativeLibrary.Load(runtime, assembly, DllImportSearchPath.System32);
        var handle = NativeLibrary.Load(api, assembly, DllImportSearchPath.System32);
        NativeLibrary.SetDllImportResolver(assembly, (name, _, _) =>
            name == "sherpa-onnx-c-api" ? handle : throw new DllNotFoundException(name));
        // Sherpa marshals model paths through the Windows ANSI code page.
        // Change only this dedicated helper's working directory so even a
        // Unicode user profile yields ASCII filenames in the native calls.
        Directory.SetCurrentDirectory(model);
        return ".";
    }

    // Do not resolve Sherpa types until the optional pack has been loaded.
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void StreamLocalCaptions(string model, string language, string kind, string[] ids, CancellationTokenSource cancellation)
    {
        Exception? failure = null;
        using var recognizer = new LocalRecognizer(model, language,
            (text, final) => WriteJson(new { type = "caption", text, final }),
            error =>
            {
                failure = error;
                cancellation.Cancel();
            },
            (level, speech) => WriteJson(new { type = "level", level, speech }));
        try
        {
            AudioSources.Capture(kind, ids, recognizer.Accept, cancellation.Token,
                () => WriteMessage("state", "started"), recognizer.MarkGap);
        }
        catch (OperationCanceledException) when (failure != null)
        {
            throw failure;
        }
        if (failure != null) throw failure;
    }

    /// <summary>
    /// Miteiru keeps this helper's stdin open and never writes to it. When the app goes away (quit,
    /// crash or killed), Windows closes the pipe and stdin ends. Stop then: otherwise the helper keeps
    /// polling Live Captions with nobody listening, and keeps its files open so an update can't replace them.
    /// </summary>
    private static void StopWhenAppCloses(CancellationTokenSource cancellation)
    {
        if (!Console.IsInputRedirected)
        {
            return; // Started by hand in a console: Ctrl+C stops it.
        }

        var watcher = new Thread(() =>
        {
            try
            {
                using var input = Console.OpenStandardInput();
                var buffer = new byte[256];
                while (input.Read(buffer, 0, buffer.Length) > 0)
                {
                }
            }
            catch (System.IO.IOException)
            {
            }

            try
            {
                cancellation.Cancel();
            }
            catch (ObjectDisposedException)
            {
                // Main has already finished.
            }
        })
        {
            IsBackground = true,
            Name = "Miteiru stdin watcher",
        };
        watcher.Start();
    }

    internal static AutomationElement LaunchLiveCaptions(CancellationToken cancellation)
    {
        cancellation.ThrowIfCancellationRequested();
        var existingWindow = FindWindowByClassName("LiveCaptionsDesktopWindow");
        if (existingWindow != null)
        {
            WriteMessage("debug", "Found existing Live Captions desktop window.");
            return existingWindow;
        }

        // Windows can still be starting or re-creating its UI. Never kill the
        // user's accessibility app. The launcher may hand off to another PID.
        cancellation.ThrowIfCancellationRequested();
        using var launcher = Process.Start(System.IO.Path.Combine(Environment.SystemDirectory, "LiveCaptions.exe"));
        var elapsed = Stopwatch.StartNew();
        while (elapsed.Elapsed < TimeSpan.FromSeconds(12))
        {
            cancellation.ThrowIfCancellationRequested();
            var window = FindWindowByClassName("LiveCaptionsDesktopWindow");
            if (window != null)
            {
                WriteMessage("debug", "Found Live Captions desktop window.");
                return window;
            }
            cancellation.WaitHandle.WaitOne(100);
        }

        throw new TimeoutException("Open Windows Live Captions with Win+Ctrl+L, finish setup, then try again.");
    }

    private static void StreamCaptions(AutomationElement window, CancellationToken cancellationToken)
    {
        var captions = new CaptionStream();
        var missingCaptionElementCount = 0;
        WriteMessage("debug", "Starting caption polling loop.");

        while (!cancellationToken.IsCancellationRequested)
        {
            string? rawText;
            try
            {
                captionsTextBlock ??= FindElementByAutomationId(window, CaptionAutomationId);
                rawText = captionsTextBlock?.Current.Name;
            }
            catch (ElementNotAvailableException)
            {
                WriteMessage("debug", "Live Captions automation element disappeared. Relaunching.");
                captionsTextBlock = null;
                window = LaunchLiveCaptions(cancellationToken);
                captions = new CaptionStream();
                missingCaptionElementCount = 0;
                WriteMessage("state", "restarted");
                Thread.Sleep(200);
                continue;
            }

            if (captionsTextBlock == null)
            {
                missingCaptionElementCount++;
                if (missingCaptionElementCount % 25 == 0)
                {
                    WriteMessage("debug", "CaptionsTextBlock not found yet. Is Windows Live Captions fully configured?");
                }
            }
            else if (captions.Update(rawText ?? string.Empty) is { } text)
            {
                WriteCaption(text, captions.HistoryText);
            }

            Thread.Sleep(80);
        }

        cancellationToken.ThrowIfCancellationRequested();
    }

    internal sealed class CaptionStream
    {
        private string? lastRaw;
        private string startupTail = string.Empty;
        private int cachedChars;
        private string lastText = string.Empty;
        private int windowStart;
        private char[] scratch = [];

        public string HistoryText { get; private set; } = string.Empty;

        // null means no update. An empty string clears the displayed caption.
        public string? Update(string rawText)
        {
            if (rawText == lastRaw)
            {
                return null;
            }

            var initial = lastRaw == null;
            lastRaw = rawText;
            var buffer = NormalizeLiveCaptionsBuffer(rawText);

            // Cached text must not advance the window or reappear after a line rewrap.
            if (initial)
            {
                if (!buffer.IsEmpty)
                {
                    cachedChars = buffer.Length;
                    startupTail = buffer[^Math.Min(buffer.Length, MaxHistoryChars)..].ToString();
                    WriteMessage("debug", $"Skipped initial cached Live Captions text ({buffer.Length} chars).");
                }

                return null;
            }

            if (cachedChars > 0)
            {
                cachedChars = CachedPrefix(buffer);
                if (cachedChars == 0) startupTail = string.Empty;
                buffer = buffer[cachedChars..].TrimStart();
            }

            // Several words can arrive in one poll. The short overlay can skip some of
            // them on overflow, so history follows a longer, bounded window of its own.
            if (windowStart > 0 && lastText.Length > 0 &&
                (windowStart >= buffer.Length || !buffer[windowStart..].TrimStart().StartsWith(lastText.AsSpan())))
            {
                // A scroll or a correction before the visible line moves its
                // start. A correction inside the line keeps the same prefix.
                int anchor = buffer.LastIndexOf(lastText.AsSpan());
                if (anchor >= 0) windowStart = anchor;
                else if (windowStart >= buffer.Length ||
                    !buffer[..windowStart].EndsWith(HistoryText.AsSpan(0, HistoryText.Length - lastText.Length)))
                    windowStart = 0;
            }
            var window = ExtractCaptionWindow(buffer, ref windowStart);
            var history = buffer[TailStart(buffer, MaxHistoryChars)..];
            if (window.SequenceEqual(lastText) && history.SequenceEqual(HistoryText))
            {
                return null;
            }

            // Reuse the original string only when the span points at the entire input.
            lastText = window == rawText.AsSpan() ? rawText : window.ToString();
            HistoryText = history == window ? lastText : history.ToString();
            return lastText;
        }

        // Windows can scroll away the first cached line at the same time it
        // appends fresh speech. Only the remaining suffix can still be cached.
        private int CachedPrefix(ReadOnlySpan<char> buffer)
        {
            var tail = startupTail.AsSpan();
            var limit = Math.Min(cachedChars, buffer.Length);
            if (cachedChars > tail.Length)
            {
                // Locate the end of a long cache by its bounded tail, even after a scroll.
                int start = buffer[..limit].LastIndexOf(tail);
                if (start >= 0) return start + tail.Length;
            }
            else
            {
                tail = tail[^cachedChars..];
            }

            for (int n = Math.Min(limit, tail.Length); n > 0; n--)
            {
                if (!buffer[..n].SequenceEqual(tail[^n..])) continue;
                // A shared part of a word or a lone initial is weak evidence of a scroll.
                // Allow unspaced Chinese and Japanese to continue across the cut.
                if (n < buffer.Length && char.IsAsciiLetterOrDigit(buffer[n - 1]) && char.IsAsciiLetterOrDigit(buffer[n]))
                    continue;
                if (n < tail.Length)
                {
                    if (n < 2 || (n <= 3 && char.IsAsciiLetterOrDigit(buffer[n - 1]))) continue;
                    if (char.IsAsciiLetterOrDigit(tail[^(n + 1)]) && char.IsAsciiLetterOrDigit(buffer[0])) continue;
                }
                // A repeated line may be genuine speech. If the untrimmed buffer
                // continues the fresh text and the candidate cut breaks it, keep it.
                if (HistoryText.Length >= n && buffer.StartsWith(HistoryText.AsSpan()) &&
                    !buffer[n..].TrimStart().StartsWith(HistoryText.AsSpan())) return 0;
                return n;
            }
            return 0;
        }

        private ReadOnlySpan<char> NormalizeLiveCaptionsBuffer(string rawText)
        {
            var text = rawText.AsSpan().Trim();
            if (text.IndexOfAny('\r', '\n', '\t') < 0 && text.IndexOf("  ") < 0)
            {
                return text;
            }

            if (scratch.Length < text.Length)
            {
                scratch = new char[Math.Max(text.Length, scratch.Length * 2)];
            }

            // Trim Unicode whitespace at line edges only. Inside a line only ASCII
            // spaces and tabs collapse, so e.g. ideographic spaces remain intact.
            var written = 0;
            var pendingSpace = false;
            while (!text.IsEmpty)
            {
                var end = text.IndexOfAny('\r', '\n');
                var line = (end < 0 ? text : text[..end]).Trim();
                foreach (var ch in line)
                {
                    if (ch is ' ' or '\t')
                    {
                        pendingSpace = true;
                        continue;
                    }

                    if (pendingSpace)
                    {
                        scratch[written++] = ' ';
                        pendingSpace = false;
                    }

                    scratch[written++] = ch;
                }

                if (end < 0)
                {
                    break;
                }

                text = text[(end + 1)..];
                pendingSpace = written > 0;
            }

            return scratch.AsSpan(0, written);
        }
    }

    // The limits are in UTF-16 code units. Keep both halves of an astral character.
    private static int TailStart(ReadOnlySpan<char> text, int length)
    {
        int start = Math.Max(0, text.Length - length);
        return start > 0 && char.IsLowSurrogate(text[start]) ? start - 1 : start;
    }

    private static ReadOnlySpan<char> ExtractCaptionWindow(ReadOnlySpan<char> rollingBuffer, ref int windowStart)
    {
        // Windows can replace an entire rolling buffer without an intervening blank.
        if (windowStart >= rollingBuffer.Length)
        {
            windowStart = 0;
        }

        if (rollingBuffer.Length - windowStart > MaxCaptionChars)
        {
            windowStart = TailStart(rollingBuffer, CaptionCharsToKeepAfterOverflow);
        }

        // The normalized buffer has single separators and no trailing spaces.
        var window = rollingBuffer[windowStart..].TrimStart();
        var spaces = 0;
        for (var i = window.Length - 1; i >= 0; i--)
        {
            if (window[i] == ' ' && ++spaces == MaxCaptionWords)
            {
                return window[(i + 1)..];
            }
        }

        return window;
    }

    private static AutomationElement? FindWindowByClassName(string className)
    {
        var condition = new PropertyCondition(AutomationElement.ClassNameProperty, className);
        return AutomationElement.RootElement.FindFirst(TreeScope.Children, condition);
    }

    private static AutomationElement? FindElementByAutomationId(AutomationElement window, string automationId)
    {
        var condition = new PropertyCondition(AutomationElement.AutomationIdProperty, automationId);
        return window.FindFirst(TreeScope.Descendants, condition);
    }

    private static void WriteCaption(string text, string historyText)
    {
        WriteJson(new
        {
            type = "caption",
            text,
            historyText
        });
    }

    private static void WriteMessage(string type, string message)
    {
        WriteJson(new
        {
            type,
            message
        });
    }

    private static void WriteJson(object payload)
    {
        try
        {
            Console.WriteLine(JsonSerializer.Serialize(payload));
            Console.Out.Flush();
        }
        catch (System.IO.IOException)
        {
            // The app has gone and took the pipe with it: there is nobody left to tell.
        }
    }
}
