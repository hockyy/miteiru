using System.Diagnostics;
using System.Text.Json;
using System.Windows.Automation;

namespace Miteiru.LiveCaptionsBridge;

internal static class Program
{
    private const string ProcessName = "LiveCaptions";
    private const string CaptionAutomationId = "CaptionsTextBlock";
    private const int MaxCaptionChars = 70;
    private const int CaptionCharsToKeepAfterOverflow = 10;
    private const int MaxCaptionWords = 12;
    private static AutomationElement? captionsTextBlock;

    public static int Main()
    {
        Console.OutputEncoding = System.Text.Encoding.UTF8;

        try
        {
            using var cancellation = new CancellationTokenSource();
            Console.CancelKeyPress += (_, eventArgs) =>
            {
                eventArgs.Cancel = true;
                cancellation.Cancel();
            };
            StopWhenAppCloses(cancellation);

            WriteMessage("debug", "Helper process started.");
            var window = LaunchLiveCaptions();
            WriteMessage("state", "started");
            StreamCaptions(window, cancellation.Token);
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

    private static AutomationElement LaunchLiveCaptions()
    {
        var existingWindow = FindWindowByClassName("LiveCaptionsDesktopWindow");
        if (existingWindow != null)
        {
            WriteMessage("debug", "Found existing Live Captions desktop window.");
            return existingWindow;
        }

        WriteMessage("debug", "Looking for existing Windows Live Captions process.");
        var existingProcesses = Process.GetProcessesByName(ProcessName);
        if (existingProcesses.Length > 0)
        {
            WriteMessage("debug", $"Found {existingProcesses.Length} LiveCaptions process(es), but no window. Restarting stale process(es).");
            foreach (var existingProcess in existingProcesses)
            {
                try
                {
                    existingProcess.Kill();
                    existingProcess.WaitForExit(3000);
                }
                catch (Exception error)
                {
                    WriteMessage("debug", $"Could not stop stale LiveCaptions process {existingProcess.Id}: {error.Message}");
                }
            }
        }

        var process = Process.Start(ProcessName);

        WriteMessage(
            "debug",
            $"Started LiveCaptions process {process?.Id}.");

        if (process == null)
        {
            throw new InvalidOperationException("Failed to start Windows Live Captions.");
        }

        for (var attempt = 0; attempt < 400; attempt++)
        {
            if (process.HasExited)
            {
                throw new InvalidOperationException($"Windows Live Captions exited early with code {process.ExitCode}.");
            }

            var window = FindWindowByProcessId(process.Id) ?? FindWindowByClassName("LiveCaptionsDesktopWindow");
            if (window != null && window.Current.ClassName == "LiveCaptionsDesktopWindow")
            {
                WriteMessage("debug", "Found Live Captions desktop window.");
                return window;
            }

            if (attempt % 40 == 0)
            {
                WriteMessage("debug", $"Waiting for Live Captions window... attempt {attempt}/400.");
            }

            Thread.Sleep(50);
        }

        throw new TimeoutException("Timed out waiting for Windows Live Captions.");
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
                window = LaunchLiveCaptions();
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
                WriteCaption(text);
            }

            Thread.Sleep(80);
        }

        cancellationToken.ThrowIfCancellationRequested();
    }

    private sealed class CaptionStream
    {
        private string? lastRaw;
        private string? startupBuffer;
        private string lastText = string.Empty;
        private int windowStart;
        private char[] scratch = [];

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
                    startupBuffer = buffer.ToString();
                    WriteMessage("debug", $"Skipped initial cached Live Captions text ({buffer.Length} chars).");
                }

                return null;
            }

            if (startupBuffer != null)
            {
                if (buffer.SequenceEqual(startupBuffer))
                {
                    return null;
                }

                startupBuffer = null;
            }

            var window = ExtractCaptionWindow(buffer, ref windowStart);
            if (window.SequenceEqual(lastText))
            {
                return null;
            }

            // Reuse the original string only when the span points at the entire input.
            lastText = window == rawText.AsSpan() ? rawText : window.ToString();
            return lastText;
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

    private static ReadOnlySpan<char> ExtractCaptionWindow(ReadOnlySpan<char> rollingBuffer, ref int windowStart)
    {
        windowStart = Math.Clamp(windowStart, 0, rollingBuffer.Length);

        if (rollingBuffer.Length - windowStart > MaxCaptionChars)
        {
            windowStart = Math.Max(0, rollingBuffer.Length - CaptionCharsToKeepAfterOverflow);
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

    private static AutomationElement? FindWindowByProcessId(int processId)
    {
        var condition = new PropertyCondition(AutomationElement.ProcessIdProperty, processId);
        return AutomationElement.RootElement.FindFirst(TreeScope.Children, condition);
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

    private static void WriteCaption(string text)
    {
        WriteJson(new
        {
            type = "caption",
            text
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
