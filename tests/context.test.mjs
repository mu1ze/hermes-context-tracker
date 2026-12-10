import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
const base = fileURLToPath(new URL("../", import.meta.url));
const screenshots = path.join(base, "screenshots");
await mkdir(screenshots, { recursive: true });
const source = await readFile(`${base}/desktop/plugin.js`, "utf8").catch(() => null);
assert.ok(
  source,
  "Context tracker plugin must exist and contribute a status bar context ring",
);
const result = await build({
  stdin: {
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';import plugin from ${JSON.stringify(path.join(base, "desktop", "plugin.js"))};const stored=new Map();window.mount=()=>{const root=createRoot(document.getElementById('toolbar'));const disposers=[];plugin.register({register:c=>{window.contribution=c;root.render(React.createElement(QueryClientProvider,{client:new QueryClient()},c.render()));},onDispose:fn=>disposers.push(fn),storage:{get:(key,fallback)=>stored.has(key)?stored.get(key):fallback,set:(key,value)=>stored.set(key,JSON.parse(JSON.stringify(value)))}});window.unmount=()=>{root.unmount();disposers.forEach(fn=>fn());};};`,
    resolveDir: base,
  },
  bundle: true,
  write: false,
  format: "iife",
  plugins: [
    {
      name: "sdk-fixture",
      setup(b) {
        b.onResolve({ filter: /^@hermes\/plugin-sdk$/ }, () => ({
          path: "sdk",
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: `import React from 'react';import {Popover as P} from 'radix-ui';export const Popover=P.Root;export const PopoverTrigger=P.Trigger;export const PopoverContent=({children,...props})=>React.createElement(P.Portal,null,React.createElement(P.Content,props,children));export const Button=({size,variant,...props})=>React.createElement('button',{...props,'data-fixture-button':''});export {useQuery,useQueryClient} from '@tanstack/react-query';export const host=window.host;export const STATUSBAR_AREAS={left:'statusBar.left',right:'statusBar.right'};export const useValue=a=>React.useSyncExternalStore(a.subscribe,a.get);export const gatewayActivationEpoch=()=>window.values.epoch||0;export const useGatewayActivationEpoch=()=>React.useSyncExternalStore(fn=>{window.listeners.add(fn);return()=>window.listeners.delete(fn);},()=>window.values.epoch||0);export const usePortalShell=()=>React.useSyncExternalStore(fn=>{window.listeners.add(fn);return()=>window.listeners.delete(fn);},()=>Boolean(window.values.portal));export function Tip({label,children,className}){const [open,setOpen]=React.useState(false);if(!label)return children;return React.createElement('div',{onMouseEnter:()=>setOpen(true),onMouseLeave:()=>setOpen(false),onFocus:()=>setOpen(true),onKeyDown:e=>e.key==='Escape'&&setOpen(false)},children,open&&React.createElement('div',{role:'tooltip',className:'tooltip-bubble '+(className||''),style:{position:'absolute',top:80,padding:12}},label,React.createElement('svg',{'data-slot':'tooltip-arrow',width:10,height:5},React.createElement('path',{d:'M0 0h10L5 5Z'}))));}`,
          resolveDir: base,
        }));
      },
    },
  ],
});
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    locale: "en-US",
    viewport: { width: 800, height: 650 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(
    `<style>.tooltip-bubble{background:var(--ui-text-primary);color:var(--ui-bg-elevated)}.tooltip-bubble [data-slot="tooltip-arrow"]{fill:var(--foreground,var(--ui-text-primary))}:root{--ui-text-primary:#e4e1db;--ui-text-secondary:#bdb9b1;--ui-stroke-secondary:#55514b;--ui-bg-elevated:#302d29;--ui-accent:#d0ac78;--ui-control-hover-background:#403b35}body{font:12px system-ui;background:#24221f;color:var(--ui-text-primary)}#toolbar{display:flex}[data-fixture-button]{font:inherit;color:var(--ui-text-primary);background:var(--ui-bg-elevated);border:1px solid var(--ui-stroke-secondary);border-radius:5px;padding:4px 8px}</style><p>Context tracker · synthetic test fixture</p><div id="toolbar"></div>`,
  );
  await page.evaluate(() => {
    window.values = {
      id: "session-a",
      usage: {
        context_used: 25000,
        context_max: 100000,
        input: 48200,
        output: 8700,
        compressions: 2,
      },
      busy: false,
      profile: "default",
      gateway: "open",
    };
    window.listeners = new Set();
    const atom = (k) => ({
      get: () => window.values[k],
      subscribe: (fn) => {
        window.listeners.add(fn);
        return () => window.listeners.delete(fn);
      },
    });
    window.update = (v) => {
      Object.assign(window.values, v);
      window.listeners.forEach((fn) => fn());
    };
    window.host = {
      activeConnectionId: () => window.values.connection || "fixture",
      state: {
        connectionId: atom("connection"),
        focusedSessionId: atom("id"),
        focusedUsage: atom("usage"),
        busy: atom("busy"),
        focusedSessionProfile: atom("profile"),
        focusedSessionOwner: atom("owner"),
        gateway: atom("gateway"),
      },
      request: async (method, args) => {
        window.lastRequest = { method, args };
        return {
          model: "anthropic/claude-sonnet-4-6",
          context_used: 25000,
          context_max: 100000,
          context_percent: 25,
          context_estimated: false,
          categories: [
            { id: "system", label: "System prompt", tokens: 4000 },
            { id: "messages", label: "Conversation", tokens: 21000 },
          ],
        };
      },
    };
  });
  await page.addScriptTag({ content: result.outputFiles[0].text });
  await page.evaluate(() => window.mount());
  const ring = page.locator("[data-context-tracker]");
  await ring.waitFor();
  assert.equal(
    await page.evaluate(() => window.contribution.area),
    "statusBar.right",
  );
  await ring.hover();
  await page
    .getByRole("tooltip")
    .getByText("25,000", { exact: true })
    .waitFor();
  assert.match(await page.getByRole("tooltip").innerText(), /100,000/);
  assert.match(await page.getByRole("tooltip").innerText(), /75,000/);
  const preview = page.getByRole("tooltip");
  assert.match(await preview.innerText(), /25% full/);
  assert.doesNotMatch(
    await preview.innerText(),
    /System prompt|Session usage|Compact session/,
  );
  await ring.click();
  const overview = page.getByRole("dialog", { name: "Context details" });
  await overview
    .getByText("Session usage", { exact: true })
    .waitFor({ timeout: 2000 });
  const readout = overview.getByRole("group", {
    name: "48,200 input tokens, 8,700 output tokens",
  });
  await readout.waitFor({ timeout: 2000 });
  assert.match(await readout.innerText(), /Input\s*48\.2K\s+Output\s*8\.7K/);
  const metricTops = await readout
    .locator(".ctx-ring-token-metric")
    .evaluateAll((metrics) =>
      metrics.map((metric) => metric.getBoundingClientRect().top),
    );
  assert.equal(metricTops[0], metricTops[1]);
  const split = overview.locator(".ctx-ring-token-split");
  const shares = () =>
    split
      .locator("i")
      .evaluateAll((segments) =>
        segments.map((segment) => segment.getBoundingClientRect().width),
      );
  const [inputWidth, outputWidth] = await shares();
  assert.ok(
    Math.abs(inputWidth / (inputWidth + outputWidth) - 48200 / 56900) < 0.001,
  );
  assert.notEqual(
    await split
      .locator("i")
      .nth(1)
      .evaluate((el) => getComputedStyle(el).backgroundImage),
    "none",
  );
  await readout.hover();
  const exactTip = page
    .getByRole("tooltip")
    .filter({ hasText: "48,200 input · 8,700 output tokens" });
  await exactTip.waitFor({ timeout: 2000 });
  await page.mouse.move(700, 600);
  await exactTip.waitFor({ state: "hidden" });
  await overview.getByRole("button", { name: "Context breakdown" }).focus();
  await page.keyboard.press("Tab");
  await exactTip.waitFor({ timeout: 2000 });
  await page.evaluate(() =>
    window.update({ usage: { ...window.values.usage, input: 0 } }),
  );
  const usageGroup = overview.getByRole("group");
  await usageGroup.getByText("0", { exact: true }).waitFor({ timeout: 2000 });
  assert.deepEqual(await shares().then((widths) => widths.map((w) => w > 0)), [
    false,
    true,
  ]);
  await page.evaluate(() =>
    window.update({ usage: { ...window.values.usage, output: 0 } }),
  );
  await overview
    .getByRole("group", { name: "0 input tokens, 0 output tokens" })
    .waitFor({ timeout: 2000 });
  assert.equal(await split.locator("i").count(), 0);
  await page.evaluate(() =>
    window.update({
      usage: { ...window.values.usage, input: undefined, output: 8700 },
    }),
  );
  await overview
    .getByRole("group", { name: "Input unavailable, 8,700 output tokens" })
    .getByText("—", { exact: true })
    .waitFor({ timeout: 2000 });
  assert.equal(await split.locator("i").count(), 0);
  await page.evaluate(() =>
    window.update({
      usage: { ...window.values.usage, input: undefined, output: undefined },
    }),
  );
  await overview
    .getByRole("group", { name: "Input unavailable, Output unavailable" })
    .waitFor({ timeout: 2000 });
  assert.equal(await usageGroup.getByText("—", { exact: true }).count(), 2);
  await page.evaluate(() =>
    window.update({
      usage: { ...window.values.usage, input: 48200, output: 8700 },
    }),
  );
  await readout.waitFor();
  console.log(
    "PASS: split-bar shares, exact hover and keyboard values, zero and unavailable counts",
  );
  const badge = overview.locator(".ctx-ring-model");
  const logos = [
    ["anthropic/claude-sonnet-4-6", "claude"],
    ["gpt-6.2-sol", "openai"],
    ["google/gemini-3-pro", "gemini"],
    ["deepseek-ai/DeepSeek-V4", "deepseek"],
    ["Qwen/Qwen3.8-27B", "qwen"],
    ["huihui-ai/Huihui-Qwen3.8-27B-abliterated-GGUF", "qwen"],
    ["x-ai/grok-4", "grok"],
    ["moonshotai/kimi-k2.5", "kimi"],
    ["mistralai/codestral-latest", "mistral"],
    ["meta-llama/Llama-4-Scout", "meta"],
    ["cohere/command-r-plus", "cohere"],
    ["z-ai/glm-5", "zai"],
    ["minimax/minimax-m2", "minimax"],
    ["perplexity/sonar-pro", "perplexity"],
    ["nvidia/nemotron-3", "nvidia"],
    ["ai21/jamba-1.5", "ai21"],
    ["custom/my-gpt-router", null],
    ["custom/unknown-model", null],
  ];
  for (const [model, logo] of logos) {
    await page.evaluate(
      (model) => window.update({ usage: { ...window.values.usage, model } }),
      model,
    );
    await badge.getByText(model, { exact: true }).waitFor({ timeout: 2000 });
    assert.equal(await badge.innerText(), model);
    assert.equal(await badge.locator("svg").count(), logo ? 1 : 0);
    if (logo) {
      assert.equal(
        await badge.locator("svg").getAttribute("data-model-logo"),
        logo,
      );
      assert.equal(
        await badge.locator("svg").getAttribute("aria-hidden"),
        "true",
      );
      assert.ok(await badge.locator("svg path").count());
    }
  }
  await page.evaluate(() =>
    window.update({ usage: { ...window.values.usage, model: undefined } }),
  );
  await badge
    .getByText("anthropic/claude-sonnet-4-6", { exact: true })
    .waitFor({ timeout: 2000 });
  console.log(
    "PASS: local model-family logos, plain-name fallback and session model label",
  );
  assert.equal(
    await overview.getByText("System prompt", { exact: true }).isVisible(),
    false,
  );
  const disclosure = overview.getByRole("button", {
    name: "Context breakdown",
  });
  await disclosure.waitFor({ timeout: 2000 });
  assert.equal(await disclosure.innerText(), "");
  assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
  assert.doesNotMatch(await overview.innerText(), /What fills the window/);
  await disclosure.focus();
  await page.keyboard.press("Enter");
  const category = overview.getByText("System prompt", { exact: true });
  await category.waitFor({ timeout: 2000 });
  assert.equal(await disclosure.getAttribute("aria-expanded"), "true");
  assert.match(await overview.innerText(), /Estimated breakdown/);
  await page.keyboard.press("Escape");
  await overview.waitFor({ state: "hidden" });
  await ring.click();
  await category.waitFor({ timeout: 2000 });
  await page.evaluate(() => {
    window.unmount();
    window.mount();
  });
  await overview.waitFor({ state: "hidden" });
  await ring.click();
  await category.waitFor({ timeout: 2000 });
  assert.equal(await disclosure.getAttribute("aria-expanded"), "true");
  await disclosure.click();
  await category.waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  await overview.waitFor({ state: "hidden" });
  await page.evaluate(() => {
    window.unmount();
    window.mount();
  });
  await ring.click();
  await disclosure.waitFor();
  assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
  assert.equal(await category.isVisible(), false);
  await page.keyboard.press("Escape");
  await overview.waitFor({ state: "hidden" });
  console.log(
    "PASS: icon disclosure remembers open and closed across panel and plugin remounts",
  );
  await page.mouse.move(700, 600);
  await ring.hover();
  await preview.waitFor();
  assert.equal(
    await page.evaluate(() => window.lastRequest.method),
    "session.context_breakdown",
  );
  assert.equal(
    await ring.locator('[role="meter"]').getAttribute("aria-valuenow"),
    "25",
  );
  await page.evaluate(() =>
    window.update({
      busy: true,
      usage: {
        context_used: 60000,
        context_max: 100000,
        context_estimated: true,
      },
    }),
  );
  await page.waitForFunction(
    () =>
      document.querySelector('[role="meter"]').getAttribute("aria-valuenow") ===
      "60",
  );
  assert.match(await page.getByRole("tooltip").innerText(), /Estimated/);
  await page.evaluate(() => window.update({ id: "session-b", usage: null }));
  await page.waitForFunction(
    () =>
      !document.querySelector('[role="meter"]').hasAttribute("aria-valuenow"),
  );
  assert.match(
    await page.getByRole("tooltip").innerText(),
    /unavailable|Waiting/i,
  );
  await page.evaluate(() =>
    window.update({ usage: { context_used: 120000, context_max: 100000 } }),
  );
  await page.waitForFunction(
    () =>
      document.querySelector('[role="meter"]').getAttribute("aria-valuenow") ===
      "100",
  );
  await page.evaluate(() =>
    window.update({ usage: { context_used: 0, context_max: 100000 } }),
  );
  await page.waitForFunction(
    () =>
      document.querySelector('[role="meter"]').getAttribute("aria-valuenow") ===
      "0",
  );
  await page.evaluate(() =>
    window.update({
      id: "session-a",
      busy: false,
      usage: {
        context_used: 25000,
        context_max: 100000,
        compressions: 2,
        input: 48200,
        output: 8700,
        model: "anthropic/claude-sonnet-4-6",
      },
    }),
  );
  await page
    .getByRole("tooltip")
    .getByText("25,000", { exact: true })
    .waitFor();
  for (const theme of ["dark", "light"]) {
    if (theme === "light")
      await page.evaluate(() => {
        document.documentElement.style.cssText =
          "--ui-text-primary:#25231f;--ui-text-secondary:#56524b;--ui-bg-elevated:#fbfaf8;--ui-stroke-secondary:#c4bfb6;--ui-accent:#80603b";
        document.body.style.background = "#f1eee8";
      });
    const contrast = await page.evaluate(() => {
      const tip = document.querySelector('[role="tooltip"]'),
        bg = getComputedStyle(tip).backgroundColor;
      const c = document.createElement("canvas").getContext("2d");
      const rgba = (s) => {
        c.clearRect(0, 0, 1, 1);
        c.fillStyle = s;
        c.fillRect(0, 0, 1, 1);
        return [...c.getImageData(0, 0, 1, 1).data];
      };
      const expected = getComputedStyle(
        document.documentElement,
      ).getPropertyValue("--ui-bg-elevated");
      if (rgba(bg).join() !== rgba(expected).join())
        throw Error(
          "Tooltip must use the live elevated app surface, not inverted foreground",
        );
      if (rgba(bg)[3] !== 255) throw Error("Tooltip must be opaque");
      if (
        rgba(
          getComputedStyle(tip.querySelector('[data-slot="tooltip-arrow"]'))
            .fill,
        ).join() !== rgba(bg).join()
      )
        throw Error("Arrow must match tooltip surface");
      const lum = (rgb) =>
        rgb
          .slice(0, 3)
          .map((v) => {
            v /= 255;
            return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
          })
          .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratios = [
        ...tip.querySelectorAll(
          ".ctx-ring-label,.ctx-ring-value,.ctx-ring-footnote,.ctx-ring-model,strong",
        ),
      ].map((n) => {
        const fg = rgba(getComputedStyle(n).color),
          base = rgba(bg),
          composed = fg.map((v, i) =>
            i < 3 ? (v * fg[3]) / 255 + base[i] * (1 - fg[3] / 255) : 255,
          ),
          a = lum(composed),
          b = lum(base);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      const min = Math.min(...ratios);
      if (min < 4.5) throw Error("Tooltip text contrast below 4.5:1: " + min);
      return min;
    });
    console.log(
      theme + " tooltip minimum contrast: " + contrast.toFixed(2) + ":1",
    );
    assert.equal(
      await ring.evaluate((e) => e.getBoundingClientRect().width),
      22,
    );
    await page.screenshot({
      path: path.join(screenshots, `context-tracker-${theme}.png`),
    });
    await ring.click();
    const pinnedPanel = page.getByRole("dialog", { name: "Context details" });
    await pinnedPanel.waitFor();
    const surface = await pinnedPanel.evaluate((e) => ({
      bg: getComputedStyle(e).backgroundColor,
      expected: getComputedStyle(document.documentElement)
        .getPropertyValue("--ui-bg-elevated")
        .trim(),
      color: getComputedStyle(e).color,
    }));
    assert.ok(surface.bg && surface.color);
    await pinnedPanel
      .getByRole("group", { name: "48,200 input tokens, 8,700 output tokens" })
      .waitFor();
    await page.screenshot({
      path: path.join(screenshots, `context-tracker-pinned-${theme}.png`),
    });
    await page.keyboard.press("Escape");
    await pinnedPanel.waitFor({ state: "hidden" });
    await ring.hover();
    await page.getByRole("tooltip").waitFor();
  }
  // Clicking pins an interactive dialog; leaving the trigger must not dismiss it.
  await ring.click();
  const details = page.getByRole("dialog", { name: "Context details" });
  await details.waitFor({ timeout: 2000 });
  await page.mouse.move(700, 600);
  assert.equal(await details.isVisible(), true);
  assert.equal(await page.getByRole("tooltip").count(), 0);
  await page.keyboard.press("Escape");
  await details.waitFor({ state: "hidden" });
  await ring.click();
  await details.waitFor();
  await page.locator("body").click({ position: { x: 700, y: 600 } });
  await details.waitFor({ state: "hidden" });
  console.log(
    "PASS: click pins, pointer-leave persists, Escape/outside click dismiss",
  );
  // Compaction is an explicit click, scoped to the focused session and owner.
  await ring.click();
  await details.waitFor();
  const compact = details.getByRole("button", {
    name: "Compact session",
    exact: true,
  });
  await compact.waitFor({ timeout: 2000 });
  await page.evaluate(() => {
    window.compressRequests = [];
    const original = window.host.request;
    window.host.request = async (method, args, timeout) => {
      if (method !== "session.compress") return original(method, args);
      window.compressRequests.push({ args, timeout });
      return new Promise((resolve, reject) => {
        window.completeCompress = resolve;
        window.failCompress = () =>
          reject(new Error("Gateway refused compaction"));
      });
    };
  });
  await page.evaluate(() => window.update({ busy: true }));
  assert.equal(await compact.isDisabled(), true);
  await page.evaluate(() => window.update({ busy: false }));
  await compact.click();
  await page.waitForFunction(() => window.compressRequests.length === 1);
  assert.deepEqual(await page.evaluate(() => window.compressRequests[0]), {
    args: { session_id: "session-a", profile: "default" },
    timeout: 660000,
  });
  assert.equal(
    await details.getByRole("button", { name: "Compacting…" }).isDisabled(),
    true,
  );
  await page.evaluate(() => {
    window.compacted = true;
    window.completeCompress({
      status: "ok",
      summary: { headline: "Compacted context" },
    });
  });
  await details
    .getByRole("status")
    .getByText("Compacted context", { exact: true })
    .waitFor();
  assert.equal(await compact.isDisabled(), false);
  await compact.click();
  await page.evaluate(() => window.failCompress());
  await details
    .getByRole("alert")
    .getByText(/Gateway refused compaction/)
    .waitFor();
  await compact.click();
  await page.evaluate(() => window.completeCompress({ status: "pending" }));
  await details
    .getByRole("status")
    .getByText(/still running/i)
    .waitFor();
  assert.equal(
    await details.getByRole("button", { name: "Compacting…" }).isDisabled(),
    true,
  );
  await page.evaluate(() =>
    window.update({
      usage: { context_used: 10000, context_max: 100000, compressions: 3 },
    }),
  );
  await details
    .getByRole("status")
    .getByText("Session compacted.", { exact: true })
    .waitFor();
  await page.evaluate(() =>
    window.update({ id: "session-b", profile: "other" }),
  );
  await details.waitFor({ state: "hidden" });
  await ring.click();
  await details.waitFor();
  await details
    .getByRole("button", { name: "Compact session", exact: true })
    .click();
  assert.deepEqual(
    await page.evaluate(() => window.compressRequests.at(-1).args),
    { session_id: "session-b", profile: "other" },
  );
  await page.evaluate(() => window.update({ id: "session-c" }));
  await details.waitFor({ state: "hidden" });
  await page.evaluate(() =>
    window.completeCompress({
      status: "ok",
      summary: { headline: "Late result for B" },
    }),
  );
  await ring.click();
  await details.waitFor();
  assert.doesNotMatch(await details.innerText(), /Late result for B/);
  console.log(
    "PASS: busy guard, scoped compaction RPC, progress, success, error, pending, completion and late-result isolation",
  );
  await ring.click();
  await details.waitFor({ state: "hidden" });
  await ring.focus();
  await page.keyboard.press("Enter");
  await details.waitFor();
  await page.keyboard.press("Escape");
  await details.waitFor({ state: "hidden" });
  await ring.click();
  await details.waitFor();
  await page.evaluate(() => window.update({ gateway: "closed" }));
  assert.equal(await compact.isDisabled(), true);
  await page.evaluate(() => window.update({ gateway: "open", id: null }));
  await details.waitFor({ state: "hidden" });
  await ring.click();
  await details.waitFor();
  assert.equal(await compact.isDisabled(), true);
  await page.evaluate(() => window.update({ id: "session-a" }));
  await details.waitFor({ state: "hidden" });
  await ring.click();
  await details.waitFor();
  await compact.click();
  await page.evaluate(() =>
    window.completeCompress({ summary: { noop: true } }),
  );
  await details
    .getByRole("status")
    .getByText("No compaction needed.", { exact: true })
    .waitFor();
  await compact.click();
  await page.evaluate(() =>
    window.completeCompress({
      summary: { aborted: true, note: "Insufficient context." },
    }),
  );
  await details
    .getByRole("alert")
    .getByText("Insufficient context.", { exact: true })
    .waitFor();
  await page.evaluate(() =>
    window.update({ id: "session-c", connection: "another-host" }),
  );
  await details.waitFor({ state: "hidden" });
  await ring.click();
  await details.waitFor();
  await compact.click();
  await page.evaluate(() => window.completeCompress({}));
  await details
    .getByRole("alert")
    .getByText(/did not confirm/)
    .waitFor();
  await page.evaluate(() => window.update({ connection: "third-host" }));
  await details.waitFor({ state: "hidden" });
  console.log(
    "PASS: toggle/keyboard, offline/no-session guards, no-op, aborted, unconfirmed result and connection isolation",
  );
  await ring.click();
  await details.waitFor();
  await page.evaluate(() =>
    window.update({
      owner: { connectionId: "different-gateway", profile: "other" },
    }),
  );
  await details.waitFor({ state: "hidden", timeout: 2000 });
  await ring.click();
  await details.waitFor();
  assert.equal(await compact.isDisabled(), true);
  assert.match(await details.innerText(), /Session gateway unavailable/);
  console.log("PASS: no mutation through a different gateway");

  // Hermes v1.0.0 portal shell: tokens, chrome geometry, copy, epoch fencing, and style idempotency.
  await page.keyboard.press("Escape");
  await details.waitFor({ state: "hidden" });
  await page.evaluate(() => {
    window.update({
      portal: true,
      epoch: 1,
      connection: "local",
      owner: { connectionId: "local", profile: "default" },
      id: "session-a",
      profile: "default",
      gateway: "open",
      busy: false,
      usage: {
        context_used: 25000,
        context_max: 100000,
        compressions: 2,
        input: 48200,
        output: 8700,
        model: "anthropic/claude-sonnet-4-6",
      },
    });
    document.documentElement.dataset.shell = "portal";
  });
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => {
      document.documentElement.classList.toggle("dark", t === "dark");
      document.documentElement.style.cssText =
        t === "dark"
          ? "--ui-bg-elevated:#302d29;--portal-surface-elevated:#0d0d1e;--portal-surface-floating:#202033;--portal-stroke-floating:rgba(255,255,255,0.10);--portal-stroke-floating-menu:rgba(255,255,255,0.14);--portal-stroke-hairline:rgba(255,255,255,0.08);--portal-shadow-floating:0 8px 24px rgba(0,0,0,0.5);--portal-radius-floating:8px;--portal-radius-surface:4px;--portal-radius-control:3px;--portal-radius-chip:2px;--portal-status-bar-height:26px;--portal-status-chip-fill:rgba(255,255,255,0.06);--portal-text-primary:#f5f5fa;--portal-text-secondary:rgba(245,245,250,0.72);--portal-focus-ring-color:#6b7cff;--portal-surface-chrome-hover:rgba(255,255,255,0.08);--portal-surface-chrome-pressed:rgba(255,255,255,0.14);--portal-surface-floating-hover:rgba(255,255,255,0.07);--ui-text-primary:var(--portal-text-primary);--ui-text-secondary:var(--portal-text-secondary);--ui-stroke-secondary:rgba(255,255,255,0.14);--ui-accent:#d0ac78"
          : "--ui-bg-elevated:#fbfaf8;--portal-surface-elevated:#ffffff;--portal-stroke-floating:rgba(11,11,36,0.10);--portal-stroke-hairline:rgba(11,11,36,0.08);--portal-shadow-floating:0 1px 2px rgba(0,0,0,0.04), 0 8px 24px rgba(0,0,0,0.08);--portal-radius-floating:8px;--portal-radius-surface:4px;--portal-radius-control:3px;--portal-radius-chip:2px;--portal-status-bar-height:26px;--portal-status-chip-fill:rgba(11,11,36,0.06);--portal-text-primary:#0b0b24;--portal-text-secondary:rgba(11,11,36,0.70);--portal-focus-ring-color:#0000f2;--portal-surface-chrome-hover:rgba(11,11,36,0.06);--portal-surface-chrome-pressed:rgba(11,11,36,0.10);--portal-surface-floating-hover:rgba(11,11,36,0.07);--ui-text-primary:var(--portal-text-primary);--ui-text-secondary:var(--portal-text-secondary);--ui-stroke-secondary:rgba(11,11,36,0.14);--ui-accent:#80603b";
      document.body.style.background = t === "dark" ? "#0e0e23" : "#f2f2f2";
    }, theme);
    assert.equal(
      await ring.evaluate((e) => e.getBoundingClientRect().width),
      26,
    );
    assert.equal(
      await ring.evaluate((e) => getComputedStyle(e).borderRadius),
      "4px",
    );
    await ring.hover();
    await page.getByRole("tooltip").waitFor();
    const portalContrast = await page.evaluate((t) => {
      const tip = document.querySelector('[role="tooltip"]');
      const cs = getComputedStyle(tip);
      const bg = cs.backgroundColor;
      const c = document.createElement("canvas").getContext("2d");
      const rgba = (s) => {
        c.clearRect(0, 0, 1, 1);
        c.fillStyle = s;
        c.fillRect(0, 0, 1, 1);
        return [...c.getImageData(0, 0, 1, 1).data];
      };
      const expectedToken =
        t === "dark" ? "--portal-surface-floating" : "--portal-surface-elevated";
      const expected = getComputedStyle(
        document.documentElement,
      ).getPropertyValue(expectedToken);
      if (rgba(bg).join() !== rgba(expected).join())
        throw Error(`Portal ${t} tooltip must use ${expectedToken}`);
      if (cs.boxShadow === "none")
        throw Error(`Portal ${t} tooltip must apply floating shadow`);
      const lum = (rgb) =>
        rgb
          .slice(0, 3)
          .map((v) => {
            v /= 255;
            return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
          })
          .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratios = [
        ...tip.querySelectorAll(
          ".ctx-ring-label,.ctx-ring-value,.ctx-ring-footnote,.ctx-ring-model,strong",
        ),
      ].map((n) => {
        const fg = rgba(getComputedStyle(n).color),
          base = rgba(bg),
          composed = fg.map((v, i) =>
            i < 3 ? (v * fg[3]) / 255 + base[i] * (1 - fg[3] / 255) : 255,
          ),
          a = lum(composed),
          b = lum(base);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      const min = Math.min(...ratios);
      if (min < 4.5)
        throw Error(`Portal ${t} tooltip contrast below 4.5:1: ` + min);
      return min;
    }, theme);
    console.log(
      `portal ${theme} tooltip minimum contrast: ${portalContrast.toFixed(2)}:1`,
    );
    await page.screenshot({
      path: path.join(screenshots, `context-tracker-${theme}.png`),
    });
    await ring.click();
    await details.waitFor();
    await details.getByText("Chat usage", { exact: true }).waitFor();
    await details
      .getByRole("button", { name: "Compact chat", exact: true })
      .waitFor();
    const portalSurface = await details.evaluate((el) => ({
      bg: getComputedStyle(el).backgroundColor,
      shadow: getComputedStyle(el).boxShadow,
      radius: getComputedStyle(el).borderRadius,
    }));
    assert.equal(portalSurface.radius, "8px");
    assert.notEqual(portalSurface.shadow, "none");
    await page.screenshot({
      path: path.join(screenshots, `context-tracker-pinned-${theme}.png`),
    });
    await page.keyboard.press("Escape");
    await details.waitFor({ state: "hidden" });
    await page.mouse.move(700, 600);
  }

  // Portal copy for disconnected, unrouted, and empty states.
  await ring.click();
  await details.waitFor();
  await page.evaluate(() => window.update({ gateway: "closed" }));
  await details.getByText("Machine disconnected", { exact: true }).waitFor();
  await page.evaluate(() =>
    window.update({
      gateway: "open",
      owner: { connectionId: "other-machine", profile: "default" },
    }),
  );
  await details.waitFor({ state: "hidden" });
  await ring.click();
  await details.waitFor();
  await details
    .getByText("Chat machine unavailable", { exact: true })
    .waitFor();
  await page.evaluate(() =>
    window.update({
      id: null,
      owner: { connectionId: "local", profile: "default" },
    }),
  );
  await details.waitFor({ state: "hidden" });
  await ring.click();
  await details.waitFor();
  await details.getByText("No chat selected", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await details.waitFor({ state: "hidden" });
  console.log(
    "PASS: Hermes v1.0.0 portal shell tokens, floating surfaces, chrome geometry, contrast and copy",
  );

  // Gateway activation epoch fencing: isolates compaction & closes panel on epoch bump.
  await page.evaluate(() => {
    window.breakdownCount = 0;
    window.compressRequests = [];
    window.host.request = async (method, args, timeout) => {
      if (method === "session.context_breakdown") {
        window.breakdownCount += 1;
        return {
          model: "anthropic/claude-sonnet-4-6",
          context_used: 25000,
          context_max: 100000,
          context_percent: 25,
          context_estimated: false,
          categories: [
            { id: "system", label: "System prompt", tokens: 4000 },
            { id: "messages", label: "Conversation", tokens: 21000 },
          ],
        };
      }
      if (method === "session.compress") {
        window.compressRequests.push({ args, timeout });
        return new Promise((resolve) => {
          window.completeCompress = resolve;
        });
      }
    };
    window.update({
      id: "session-a",
      epoch: 10,
      connection: "local",
      owner: { connectionId: "local", profile: "default" },
    });
  });
  await page.waitForFunction(() => window.breakdownCount >= 1);
  const beforeEpochCount = await page.evaluate(() => window.breakdownCount);
  await ring.click();
  await details.waitFor();
  await details
    .getByRole("button", { name: "Compact chat", exact: true })
    .click();
  await page.waitForFunction(() => window.compressRequests.length === 1);
  await page.evaluate(() => window.update({ epoch: 11 }));
  await details.waitFor({ state: "hidden" });
  await page.waitForFunction((n) => window.breakdownCount > n, beforeEpochCount);
  await page.evaluate(() =>
    window.completeCompress({
      status: "ok",
      summary: { headline: "Late epoch-10 result" },
    }),
  );
  await ring.click();
  await details.waitFor();
  assert.doesNotMatch(await details.innerText(), /Late epoch-10 result/);
  assert.equal(
    await details
      .getByRole("button", { name: "Compact chat", exact: true })
      .isDisabled(),
    false,
  );
  console.log("PASS: gateway activation epoch fencing isolates compaction and refetches breakdown");

  // Idempotent style injection across remounts.
  await page.evaluate(() => {
    window.unmount();
    window.mount();
    window.mount();
  });
  assert.equal(
    await page.evaluate(
      () =>
        document.querySelectorAll('style[data-plugin-style="context-tracker"]')
          .length,
    ),
    1,
  );
  await page.evaluate(() => window.unmount());
  assert.equal(
    await page.evaluate(
      () =>
        document.querySelectorAll('style[data-plugin-style="context-tracker"]')
          .length,
    ),
    0,
  );
  console.log("PASS: idempotent style injection and cleanup on dispose");
  assert.deepEqual(errors, []);
  console.log(
    "PASS: status-bar contribution, focused-session RPC, ring occupancy, full hover details, live updates, estimates, session isolation, unknown, zero, over-capacity, dark/light rendering.",
  );
} finally {
  await browser.close();
}
