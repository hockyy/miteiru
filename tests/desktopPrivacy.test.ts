import assert from "node:assert/strict";
import {afterEach, test} from "node:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {registerNetworkHandlers} from "../main/handler/common/networkHandlers";
import {dispatchInvoke, ipcMain} from "../renderer/platform/backend/shims/desktop";
import {HomeSystemPanel} from "../renderer/components/Home/HomeSystemPanel";
import {GistManager} from "../renderer/components/Data/GistManager";
import {requestImageText} from "../renderer/components/Utils/ImageOCR";
import {OpenRouterSettings} from "../renderer/components/VideoPlayer/OpenRouterSettings";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

test("settings link to the privacy policy and AI reporting instructions without requiring a key", () => {
  const noop = () => undefined;
  const home = renderToStaticMarkup(React.createElement(HomeSystemPanel, {
    liveCaptionsSupported: false, toolsCheckOk: 0, toolsCheckMessage: "", toolsCheckInProgress: false,
    isDownloading: false, onRefreshTools: noop, onOpenToolsFolder: noop, onDownloadTool: noop,
    isRemovingCache: false, cacheCheckOk: 0, cacheCheckMessage: "", showCacheStatus: false,
    onRemoveDictCaches: noop, onApprovedClear: async () => {}, languageBusy: false,
  }));
  const ai = renderToStaticMarkup(React.createElement(OpenRouterSettings));
  for (const html of [home, ai]) assert.ok(html.includes('href="https://miteiru.hocky.id/privacy"'));
  assert.ok(ai.includes('href="https://miteiru.hocky.id/privacy#report"'));
  assert.match(ai, /Report inappropriate AI output/);
  assert.match(renderToStaticMarkup(React.createElement(GistManager, {lang: "ja"})), /Anyone with the link can read it/);
});

test("Vision keeps keys out of URLs and hides provider and network errors", async () => {
  const annotation = {textAnnotations: [{description: "local test"}]};
  let request: {url: string; init: RequestInit};
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    request = {url, init};
    return Response.json({responses: [annotation]});
  }) as typeof fetch;
  assert.deepEqual(await requestImageText("encoded-image", " demo-key ", "ja"), annotation);
  assert.equal(request.url, "https://vision.googleapis.com/v1/images:annotate");
  assert.equal(new Headers(request.init.headers).get("x-goog-api-key"), "demo-key");
  assert.equal(JSON.parse(String(request.init.body)).requests[0].image.content, "encoded-image");
  for (const failure of [
    async () => Response.json({responses: [{error: {message: "private file"}}]}),
    async () => new Response("private file", {status: 403}),
    async () => { throw new Error("private file"); },
  ]) {
    globalThis.fetch = failure as typeof fetch;
    assert.equal(await requestImageText("image", "key", "ja"), null);
  }
});

test("Gist request failures never return provider error details to the desktop", async () => {
  const requests = {
    createGitHubGist: ["learn.json", "{}", "learning", false, "test-token"],
    loadGitHubGists: ["learner", "test-token"],
    getGitHubGistContent: ["id", "test-token"],
  };
  globalThis.fetch = (async () => Response.json({message: "private data"}, {status: 403})) as typeof fetch;
  registerNetworkHandlers();
  try {
    for (const [method, args] of Object.entries(requests)) {
      const result = await dispatchInvoke(method, args) as {success: boolean; error: string};
      assert.equal(result.success, false);
      assert.doesNotMatch(result.error, /private data/);
    }
  } finally {
    for (const method of [...Object.keys(requests), "gtrans"]) ipcMain.removeHandler(method);
  }
});
