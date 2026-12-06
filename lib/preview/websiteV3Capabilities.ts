export const WEBSITE_V3_PREVIEW_PROTOCOL = "foody.website-v3" as const;
export const WEBSITE_V3_PREVIEW_PROTOCOL_VERSION = 1 as const;
export const WEBSITE_V3_PUBLICATION_MARKER = "foody_renderer_version" as const;
export const WEBSITE_V3_RENDERER_VERSION = 1 as const;

export const WEBSITE_V3_PREVIEW_CAPABILITIES = {
  protocol: WEBSITE_V3_PREVIEW_PROTOCOL,
  mobile_experience: 1,
  mobile_app_home: 1,
  site_typography: 1,
  version: WEBSITE_V3_PREVIEW_PROTOCOL_VERSION,
  editor_catalog: 2,
  animated_text: true,
  component_animations: 1,
  text_image_backgrounds: 1,
  text_section_dimensions: 1,
  order_list_styles: 1,
  order_wolt_preset: 1,
  video_playback: 1,
  video_height: 1,
  video_carousel: 1,
  responsive_video_sections: 1,
  web_story_player: 1,
  receipt_editor: 1,
  campaign_hero: 1,
  campaign_scroll_story: 1,
  kitchen_story_video: 1,
  campaign_products: 1,
  campaign_layout_controls: 1,
  display_typography: 1,
  page_types: ["landing", "content", "order", "catering"],
  surfaces: ["page", "checkout", "branches"],
  publication: {
    marker: WEBSITE_V3_PUBLICATION_MARKER,
    version: WEBSITE_V3_RENDERER_VERSION,
  },
} as const;
