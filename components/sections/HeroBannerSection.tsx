"use client";

import { FramedImage as Image } from "@/components/website-v3/FramedImage";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PauseIcon, PlayIcon } from "@heroicons/react/24/solid";
import { useI18n } from "@/lib/i18n";
import { SectionProps } from "./SectionRenderer";
import {
  getHeadingClass,
  getBodyClass,
  getFieldStyle,
  getFieldSizeClass,
  ensureFont,
} from "./typography";
import { getSectionBg } from "./sectionBg";
import { CampaignHero } from "./CampaignHero";
import { ScrollStoryHero } from "./ScrollStoryHero";

// Defensive clamp — admin already constrains [0, 100], but stale or
// hand-edited section content could slip through. Two layers, both cheap.
function focalPosition(x: unknown, y: unknown): string {
  const cx =
    typeof x === "number" && !Number.isNaN(x)
      ? Math.max(0, Math.min(100, x))
      : 50;
  const cy =
    typeof y === "number" && !Number.isNaN(y)
      ? Math.max(0, Math.min(100, y))
      : 50;
  return `${cx}% ${cy}%`;
}

/** Returns whether the Hero's foreground media should receive its dark veil. */
export function heroMediaOverlayEnabled(
  settings: Record<string, unknown> | undefined,
): boolean {
  return settings?.bg_overlay !== false;
}

/**
 * Resolve a CTA link relative to the restaurant base path.
 * Absolute URLs (http/https) and anchors (#) are returned as-is.
 * Relative paths like "/order" are prefixed with /r/{slug}.
 */
function resolveCtaLink(link: string, slug: string): string {
  if (!link) return "#";
  if (
    link.startsWith("http://") ||
    link.startsWith("https://") ||
    link.startsWith("#")
  )
    return link;
  const path = link.startsWith("/") ? link : `/${link}`;
  return `/r/${slug}${path}`;
}

/**
 * Hero banner section with support for centered, left-aligned, and split layouts.
 * Content: headline, subheadline, image_url, video_url, cta_text, cta_link
 * Settings: height, color_style, text_alignment
 */
export function HeroBannerSection({ section, restaurant }: SectionProps) {
  if (section.layout === "campaign") {
    return section.settings?.campaign_presentation === "scroll_story"
      ? <ScrollStoryHero section={section} restaurant={restaurant} />
      : <CampaignHero section={section} restaurant={restaurant} />;
  }
  const {
    headline,
    subheadline,
    image_url: originalImage,
    video_url: originalVideo,
    cta_text,
    cta_link,
    image_focal_x,
    image_focal_y,
  } = section.content;
  const objectPosition = focalPosition(image_focal_x, image_focal_y);
  const slug = restaurant?.slug || restaurant?.id?.toString() || "";
  const layout = section.layout || "centered";
  const settings = section.settings || {};
  const image_url = settings.show_image_url === false ? "" : originalImage;
  const video_url = settings.show_image_url === false ? "" : originalVideo;
  const height = settings.height || "medium";
  const colorStyle = settings.color_style || "brand";
  const textAlignment = settings.text_alignment || "center";
  const bg = getSectionBg(settings, "brand");
  const showMediaOverlay =
    Boolean(video_url || image_url) && heroMediaOverlayEnabled(settings);
  const framedKitchenVideo = layout === "centered" && settings.theme_layout === "kitchen-story" && Boolean(video_url);

  // Text placement inside the banner. Horizontal from text_align (falls back to
  // the layout), vertical from vertical_align — together giving 9-way placement
  // (e.g. bottom-left). Applied to the standard layout below.
  const halign =
    (settings.text_align as string) ||
    (layout === "left_aligned" ? "left" : "center");
  const valign = (settings.vertical_align as string) || "center";
  const hClass =
    halign === "left"
      ? "items-start text-start"
      : halign === "right"
        ? "items-end text-end"
        : "items-center text-center";
  const vClass =
    valign === "top"
      ? "justify-start"
      : valign === "bottom"
        ? "justify-end"
        : "justify-center";

  // Optional CTA button styling: background color (cta_bg_color) + text
  // typography (cta_color/font/size/weight via the shared field helpers).
  const hasCtaType =
    settings.cta_color ||
    settings.cta_font ||
    settings.cta_size ||
    settings.cta_weight ||
    settings.cta_italic ||
    settings.cta_uppercase;
  const ctaStyle = {
    ...(settings.theme_layout ? { backgroundColor: "var(--brand)", color: "var(--ink-on-accent)" } : {}),
    ...(settings.cta_bg_color
      ? { backgroundColor: settings.cta_bg_color as string }
      : {}),
    ...(hasCtaType ? getFieldStyle(settings, "cta") : {}),
  };
  const ctaSizeClass = settings.cta_size
    ? getFieldSizeClass(settings, "cta", false)
    : "";
  if (typeof window !== "undefined") ensureFont(settings.cta_font);

  // Per-field typography: use field-specific settings if present, else fall back to section-level
  const hasFieldHeadline =
    settings.headline_color ||
    settings.headline_font ||
    settings.headline_size ||
    settings.headline_weight ||
    settings.headline_italic ||
    settings.headline_uppercase;
  const hasFieldSubheadline =
    settings.subheadline_color ||
    settings.subheadline_font ||
    settings.subheadline_size ||
    settings.subheadline_weight ||
    settings.subheadline_italic ||
    settings.subheadline_uppercase;

  // Load custom fonts
  if (typeof window !== "undefined") {
    ensureFont(settings.headline_font);
    ensureFont(settings.subheadline_font);
  }

  const heightClasses: Record<string, string> = {
    auto: "min-h-[300px]",
    compact: "min-h-[250px]",
    medium: "min-h-[400px]",
    tall: "min-h-[550px]",
    fullscreen: "min-h-screen",
  };

  const alignClasses: Record<string, string> = {
    left: "text-start items-start",
    center: "text-center items-center",
    right: "text-end items-end",
  };

  if (layout === "inset")
    return (
      <section
        className={`relative grid place-items-center min-h-[620px] py-12 px-6 overflow-hidden ${bg.className}`}
        style={bg.style}
      >
      {bg.media}
        {image_url && (
          <Image
            data-editor-field="image_url"
            framing={section.content.image_framing} src={image_url}
            alt={headline || ""}
            fill
            className="object-cover"
            style={{ objectPosition }}
            sizes="100vw"
            priority
          />
        )}
        <div
          className="relative z-10 w-full max-w-[496px] py-12 px-10 text-center space-y-7"
          style={{
            background: settings.inset_bg || "var(--bg-page)",
            color: settings.inset_ink || "var(--text)",
          }}
        >
          {headline && settings.show_headline !== false && (
            <h1
              data-editor-field="headline"
              style={getFieldStyle(settings, "headline")}
              className="text-[length:calc(clamp(48px,6.28vw,81px)*var(--site-text-scale,1))] leading-[.9]"
            >
              {headline}
            </h1>
          )}
          {subheadline && settings.show_subheadline !== false && (
            <p
              data-editor-field="subheadline"
              style={getFieldStyle(settings, "subheadline")}
            >
              {subheadline}
            </p>
          )}
          {cta_text && cta_link && settings.show_cta_text !== false && (
            <Link
              data-editor-field="cta_text"
              href={resolveCtaLink(cta_link, slug)}
              className="inline-flex px-7 py-3.5 rounded-full bg-[var(--brand)] text-[var(--ink-on-accent)]"
              style={ctaStyle}
            >
              {cta_text}
            </Link>
          )}
        </div>
      </section>
    );

  if (layout === "split") {
    return (
      <section
        className={`relative flex ${settings.mobile_media_first === true ? "flex-col-reverse" : "flex-col"} md:flex-row ${heightClasses[height] || heightClasses.medium} ${bg.className}`}
        style={bg.style}
      >
      {bg.media}
        <div
          data-motion-part="text"
          className={`relative z-10 flex-1 flex flex-col justify-center gap-4 p-8 md:p-16 ${alignClasses[textAlignment] || alignClasses.center}`}
        >
          {headline && settings.show_headline !== false && (
            <h1
              data-editor-field="headline"
              className={`${hasFieldHeadline ? getFieldSizeClass(settings, "headline", true) : getHeadingClass(settings)} leading-tight`}
              style={
                hasFieldHeadline
                  ? { fontWeight: "var(--site-text-weight, 700)", ...getFieldStyle(settings, "headline") }
                  : undefined
              }
            >
              {headline}
            </h1>
          )}
          {subheadline && settings.show_subheadline !== false && (
            <p
              data-editor-field="subheadline"
              className={`${hasFieldSubheadline ? getFieldSizeClass(settings, "subheadline", false) : getBodyClass(settings)} opacity-90 max-w-xl`}
              style={
                hasFieldSubheadline
                  ? getFieldStyle(settings, "subheadline")
                  : undefined
              }
            >
              {subheadline}
            </p>
          )}
          {cta_text && cta_link && settings.show_cta_text !== false && (
            <Link
              data-editor-field="cta_text"
              href={resolveCtaLink(cta_link, slug)}
              style={ctaStyle}
              className={`inline-block mt-4 px-8 py-3 rounded-full font-semibold hover:opacity-90 transition-opacity w-fit ${ctaSizeClass} ${
                settings.cta_bg_color ? "" : "bg-white text-[var(--brand)]"
              }`}
            >
              {cta_text}
            </Link>
          )}
        </div>
        {(video_url || image_url) && (
          <div className="flex-1 relative min-h-[250px]" data-motion-part="media">
            {video_url ? (
              <HeroVideo
                src={video_url}
                poster={image_url}
                objectPosition={objectPosition}
                hidePlaybackButton={settings.hide_video_playback_button === true}
              />
            ) : (
              <Image
                data-editor-field="image_url"
                framing={section.content.image_framing} src={image_url}
                alt={headline || "Hero banner"}
                fill
                className="object-cover"
                style={{ objectPosition }}
                sizes="(max-width: 768px) 100vw, 50vw"
                priority
              />
            )}
          </div>
        )}
      </section>
    );
  }

  const heroMedia = video_url ? (
    <HeroVideo
      src={video_url}
      poster={image_url}
      objectPosition={objectPosition}
      contain={framedKitchenVideo}
    />
  ) : image_url ? (
    <Image
      data-editor-field="image_url"
      framing={section.content.image_framing}
      src={image_url}
      alt={headline || "Hero banner"}
      fill
      className="object-cover"
      style={{ objectPosition }}
      sizes="100vw"
      priority
    />
  ) : null;

  return (
    <section
      className={`relative flex ${framedKitchenVideo ? "flex-col" : heightClasses[height] || heightClasses.medium} ${bg.className} overflow-hidden`}
      style={bg.style}
    >
      {bg.media}
      {!framedKitchenVideo && heroMedia}
      {showMediaOverlay && !framedKitchenVideo && <div className="absolute inset-0 bg-black/40" />}
      <div
        className={`relative z-10 flex flex-col w-full px-6 md:px-16 ${vClass} ${hClass} ${framedKitchenVideo ? "gap-2 pt-7 pb-5 md:pt-9 md:pb-6" : "gap-4 py-12"}`}
      >
        {headline && settings.show_headline !== false && (
          <h1
            data-editor-field="headline"
            className={`${hasFieldHeadline ? getFieldSizeClass(settings, "headline", true) : getHeadingClass(settings)} leading-tight max-w-3xl`}
            style={
              hasFieldHeadline
                ? { fontWeight: "var(--site-text-weight, 700)", ...getFieldStyle(settings, "headline") }
                : undefined
            }
          >
            {headline}
          </h1>
        )}
        {subheadline && settings.show_subheadline !== false && (
          <p
            data-editor-field="subheadline"
            className={`${hasFieldSubheadline ? getFieldSizeClass(settings, "subheadline", false) : getBodyClass(settings)} opacity-90 max-w-2xl`}
            style={
              hasFieldSubheadline
                ? getFieldStyle(settings, "subheadline")
                : undefined
            }
          >
            {subheadline}
          </p>
        )}
        {cta_text && cta_link && settings.show_cta_text !== false && (
          <Link
            data-editor-field="cta_text"
            href={resolveCtaLink(cta_link, slug)}
            style={ctaStyle}
            className={`inline-block mt-4 px-8 py-3 rounded-full font-semibold transition-colors w-fit ${ctaSizeClass} ${
              settings.cta_bg_color
                ? "hover:opacity-90"
                : video_url || image_url || bg.hasBgImage
                  ? "bg-[var(--brand)] text-[var(--ink-on-accent)] hover:bg-[var(--brand-dark)]"
                  : colorStyle === "brand"
                    ? "bg-white text-[var(--brand)] hover:opacity-90"
                    : "bg-[var(--brand)] text-[var(--ink-on-accent)] hover:bg-[var(--brand-dark)]"
            }`}
          >
            {cta_text}
          </Link>
        )}
      </div>
      {framedKitchenVideo && (
        <div className="relative mx-auto aspect-video w-full max-w-5xl overflow-hidden bg-black">
          {heroMedia}
        </div>
      )}
    </section>
  );
}

function HeroVideo({
  src,
  poster,
  objectPosition,
  hidePlaybackButton = false,
  contain = false,
}: {
  src: string;
  poster?: string;
  objectPosition: string;
  hidePlaybackButton?: boolean;
  contain?: boolean;
}) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const userChoice = useRef<"play" | "pause" | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let inView = false;
    userChoice.current = null;
    // Set both the initial muted state and the live property before requesting play in WebKit.
    video.defaultMuted = true;
    video.muted = true;
    const syncPlayback = () => {
      const wantsPlayback = userChoice.current === "play" || (userChoice.current === null && !preference.matches);
      video.autoplay = wantsPlayback && inView && !document.hidden;
      if (!video.autoplay) video.pause();
      else if (video.paused) void video.play().catch(() => {
        // A browser can still require a tap. Keep the poster and Play button available.
      });
    };
    const observer = new IntersectionObserver(([entry]) => {
      inView = Boolean(entry?.isIntersecting && entry.intersectionRatio >= 0.15);
      syncPlayback();
    }, { threshold: 0.15 });
    observer.observe(video);
    preference.addEventListener("change", syncPlayback);
    document.addEventListener("visibilitychange", syncPlayback);
    return () => {
      observer.disconnect();
      preference.removeEventListener("change", syncPlayback);
      document.removeEventListener("visibilitychange", syncPlayback);
      video.autoplay = false;
      video.pause();
    };
  }, [src]);

  function togglePlayback() {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) {
      userChoice.current = "pause";
      video.autoplay = false;
      video.pause();
    } else {
      userChoice.current = "play";
      void video.play().catch(() => undefined);
    }
  }

  return (
    <>
      <video
        ref={videoRef}
        src={src}
        poster={poster || undefined}
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => setPlaying(false)}
        className={`absolute inset-0 h-full w-full ${contain ? "object-contain" : "object-cover"}`}
        style={{ objectPosition }}
      />
      <button
        type="button"
        onClick={togglePlayback}
        aria-label={t(playing ? "websiteHeroVideoPause" : "websiteHeroVideoPlay")}
        className={hidePlaybackButton
          ? "absolute inset-0 z-20 !border-0 !bg-transparent !shadow-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
          : "absolute bottom-4 end-4 z-20 grid h-11 w-11 place-items-center rounded-full bg-black/70 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"}
      >
        {!hidePlaybackButton && (playing ? <PauseIcon className="h-5 w-5" /> : <PlayIcon className="h-5 w-5" />)}
      </button>
    </>
  );
}
