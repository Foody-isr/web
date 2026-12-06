import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { GET } from "../../../app/api/website-v3-capabilities/route";
import {
  WEBSITE_V3_PREVIEW_CAPABILITIES,
  WEBSITE_V3_PREVIEW_PROTOCOL,
  WEBSITE_V3_PREVIEW_PROTOCOL_VERSION,
} from "../websiteV3Capabilities";

test("website v3 capability endpoint advertises the complete renderer contract", async () => {
  const response = await GET();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("cache-control"), "no-store, no-cache, must-revalidate");
  assert.deepEqual(await response.json(), WEBSITE_V3_PREVIEW_CAPABILITIES);
  assert.equal(WEBSITE_V3_PREVIEW_PROTOCOL, "foody.website-v3");
  assert.equal(WEBSITE_V3_PREVIEW_PROTOCOL_VERSION, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.animated_text, true);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.component_animations, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.text_image_backgrounds, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.text_section_dimensions, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.order_list_styles, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.order_wolt_preset, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.video_playback, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.video_height, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.web_story_player, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.receipt_editor, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.campaign_hero, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.kitchen_story_video, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.campaign_products, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.display_typography, 1);
  assert.equal(WEBSITE_V3_PREVIEW_CAPABILITIES.site_typography, 1);
  assert.deepEqual(WEBSITE_V3_PREVIEW_CAPABILITIES.publication, {
    marker: "foody_renderer_version",
    version: 1,
  });
});

test("the deploy contract cannot outlive the website v3 preview renderer", () => {
  const requiredSources = [
    "components/website-v3/WebsitePagePreviewBridge.tsx",
    "components/website-v3/WebsitePageRenderer.tsx",
    "lib/preview/websiteV3Protocol.ts",
  ];

  for (const source of requiredSources) {
    assert.equal(existsSync(resolve(process.cwd(), source)), true, `${source} is required`);
  }

  const bridge = readFileSync(
    resolve(process.cwd(), "components/website-v3/WebsitePagePreviewBridge.tsx"),
    "utf8",
  );
  assert.match(bridge, /WEBSITE_V3_READY/);
  assert.match(bridge, /WEBSITE_V3_APPLIED/);
  assert.match(bridge, /case "order"/);
});

test("the bundled Kitchen Story video and poster are deployable with the capability", () => {
  const directory = resolve(process.cwd(), "public/theme-media/kitchen-story");
  const video = readFileSync(resolve(directory, "margherita-hero.mp4"));
  assert.equal(video.toString("ascii", 4, 8), "ftyp");
  assert.equal(existsSync(resolve(directory, "margherita-hero.jpg")), true);
});
