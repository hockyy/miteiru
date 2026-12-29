using Miteiru.LiveCaptionsBridge;

// dotnet run --project tests/windowsLiveCaptions --artifacts-path dist/caption-tests
// Only exercise the text stream. Never start the Windows Live Captions app.
internal static class CaptionStreamTests
{
    private static void Equal(string? expected, string? actual)
    {
        if (expected != actual)
            throw new Exception($"Expected '{expected}', got '{actual}'.");
    }

    public static void Main()
    {
        // The default Windows provider needs no model. Local mode must not
        // fall back to the copy shipped alongside an older bridge.
        var missingPack = System.IO.Path.Combine(System.IO.Path.GetTempPath(), Guid.NewGuid().ToString("N"));
        foreach (var invalid in new[] { null, "", ".\\model", AppContext.BaseDirectory, missingPack })
        {
            try
            {
                Program.LoadCaptionPack(invalid);
                throw new Exception("Missing local caption pack was accepted.");
            }
            catch (InvalidOperationException error) when (error.Message.Contains("Download")) { }
        }

        // Closing Miteiru before startup must not open (or restart) Windows captions.
        try
        {
            Program.LaunchLiveCaptions(new CancellationToken(true));
            throw new Exception("A cancelled startup tried to open Windows Live Captions.");
        }
        catch (OperationCanceledException) { }

        var stream = new Program.CaptionStream();
        const string first = "Hello! This is the first sentence. Here is another one.";
        const string next = first + " Here is a third one.";
        Equal(null, stream.Update(""));
        Equal(first, stream.Update(first));
        Equal("third one.", stream.Update(next));
        Equal(next, stream.HistoryText);
        var correction = next.Replace("another", "a newer");
        Equal("third one.", stream.Update(correction));
        Equal(correction, stream.HistoryText);
        Equal("A new sentence.", stream.Update("A new sentence."));
        Equal("A new sentence.", stream.HistoryText);

        stream = new Program.CaptionStream();
        Equal(null, stream.Update("Cached words."));
        Equal(null, stream.Update("Cached\r\nwords."));
        Equal("Fresh words.", stream.Update("Cached words. Fresh words."));
        Equal("Fresh words.", stream.HistoryText);
        Equal(null, stream.Update("Cached words. Fresh words."));
        Equal("", stream.Update(""));
        Equal("", stream.HistoryText);

        stream = new Program.CaptionStream();
        Equal(null, stream.Update("A. B."));
        Equal("C.", stream.Update("B. C."));
        Equal("C.", stream.HistoryText);
        Equal("C. D.", stream.Update("B.\r\nC. D."));
        Equal(null, stream.Update("C. D."));
        Equal("C. D.", stream.HistoryText);
        Equal("B. E.", stream.Update("B. E.")); // The cache is gone. B. may be spoken again.

        stream = new Program.CaptionStream();
        Equal(null, stream.Update("A. B. C."));
        Equal(null, stream.Update("B. C."));
        Equal("D.", stream.Update("C. D."));
        Equal(null, stream.Update("D."));
        Equal("D. D.", stream.Update("D. D."));
        Equal("D. D.", stream.HistoryText);

        // A newly spoken line can repeat the last cached one. When the cached
        // copy scrolls out, the fresh copy must neither disappear nor double.
        stream = new Program.CaptionStream();
        Equal(null, stream.Update("A. B."));
        Equal("B. C.", stream.Update("B. B. C."));
        Equal(null, stream.Update("B. C."));
        Equal("B. C.", stream.HistoryText);
        Equal("B. C. D.", stream.Update("B. C. D."));

        stream = new Program.CaptionStream();
        Equal(null, stream.Update("昨日。今日。"));
        Equal("明日。", stream.Update("今日。明日。"));
        Equal("明日。", stream.HistoryText);

        stream = new Program.CaptionStream();
        Equal(null, stream.Update("Tell me if I"));
        Equal("I won!", stream.Update("I won!"));
        stream = new Program.CaptionStream();
        Equal(null, stream.Update("I saw the"));
        Equal("the new place", stream.Update("the new place"));
        stream = new Program.CaptionStream();
        Equal(null, stream.Update("A cart"));
        Equal("art class", stream.Update("art class"));
        stream = new Program.CaptionStream();
        Equal(null, stream.Update("A. New"));
        Equal("Newcastle", stream.Update("Newcastle"));

        stream = new Program.CaptionStream();
        Equal(null, stream.Update(new string('字', 600) + " B."));
        Equal("C.", stream.Update(new string('字', 550) + " B. C."));
        Equal(null, stream.Update("B. C."));
        Equal("C.", stream.HistoryText);

        const string manyWords = "one two three four five six seven eight nine ten 11 12 13";
        Equal(manyWords[4..], stream.Update(manyWords));
        Equal(manyWords, stream.HistoryText);
        Equal(new string('字', 10), stream.Update(new string('字', 600)));
        Equal(new string('字', 512), stream.HistoryText);

        // A line scrolled out of the rolling UIA buffer. A fixed character
        // offset into the old buffer must not truncate the next spoken words.
        stream = new Program.CaptionStream();
        Equal(null, stream.Update(""));
        var prefix = new string('前', 65);
        const string last = "呢幾個字都表達唔到。";
        Equal(last, stream.Update(prefix + last));
        Equal(last + "之後", stream.Update(prefix[5..] + last + "之後"));
        Equal("我哋出去食嘢。", stream.Update("我哋出去食嘢。"));

        stream = new Program.CaptionStream();
        Equal(null, stream.Update(""));
        // The 10- and 512-code-unit tails can start inside a supplementary
        // Han character. Both must remain well-formed UTF-16.
        var tail = "𠵱" + new string('字', 9);
        var history = "𠵱" + new string('前', 500) + tail;
        Equal(tail, stream.Update(history));
        Equal(history, stream.HistoryText);
    }
}
