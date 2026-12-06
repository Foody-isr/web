"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FramedImage } from "@/components/website-v3/FramedImage";
import { campaignHeroDesign, campaignSlides, type CampaignSlide } from "@/lib/campaignHero";
import { resolveRestaurantWebsiteHref } from "@/lib/restaurantWebsiteLink";
import { getSectionBg } from "./sectionBg";
import { ensureFont, getFieldStyle } from "./typography";
import type { SectionProps } from "./SectionRenderer";

/** A sequence of editorial chapters with photography that follows the reader's scroll. */
export function ScrollStoryHero({ section, restaurant }: SectionProps) {
  const settings = section.settings || {};
  const content = section.content || {};
  const slides = campaignSlides(content);
  const { imageFit } = campaignHeroDesign(settings);
  const bg = getSectionBg(settings, "site");
  const showMedia = settings.show_image_url !== false;
  const stage = useRef<HTMLDivElement>(null);
  const chapters = useRef<HTMLDivElement>(null);
  const [motionAllowed, setMotionAllowed] = useState(false);
  const animated = motionAllowed && showMedia && slides.length > 1 && slides.every(slide => slide.imageUrl);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: no-preference)");
    const update = () => setMotionAllowed(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    [settings.headline_font, settings.subheadline_font, settings.cta_font].forEach(font => {
      if (typeof font === "string") ensureFont(font);
    });
  }, [settings.headline_font, settings.subheadline_font, settings.cta_font]);

  useEffect(() => {
    const mediaStage = stage.current;
    const chapterList = chapters.current;
    if (!animated || !mediaStage || !chapterList) return;

    let frameId = 0;
    const update = () => {
      frameId = 0;
      const bounds = mediaStage.getBoundingClientRect();
      const stacked = mediaStage.offsetWidth === chapterList.offsetWidth;
      const paintLine = stacked ? bounds.bottom + 28 : bounds.top + bounds.height / 2;
      const fadeDistance = Math.min(164, bounds.height / 3);
      if (fadeDistance <= 0) return;

      let previous = 0;
      let mix = 0;
      for (let index = 1; index < chapterList.children.length; index++) {
        const distance = paintLine - chapterList.children[index].getBoundingClientRect().top;
        if (distance < -fadeDistance / 2) break;
        previous = index - 1;
        mix = Math.min(1, distance / fadeDistance + 0.5);
      }

      const active = mix >= 0.5 ? previous + 1 : previous;
      for (const [index, frame] of Array.from(mediaStage.children).entries()) {
        if (!(frame instanceof HTMLElement)) continue;
        frame.style.opacity = String(index === previous ? 1 : index === previous + 1 ? mix : 0);
        frame.toggleAttribute("data-active", index === active);
      }
    };

    const schedule = () => {
      if (!frameId) frameId = window.requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(mediaStage);
    observer.observe(chapterList);
    window.addEventListener("scroll", schedule, { passive: true });
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.cancelAnimationFrame(frameId);
    };
  }, [animated, slides.length]);

  const authored = Array.isArray(content.slides) && content.slides.length > 0;
  const editable = authored && content.slides.length <= 6
    && content.slides.every((value: unknown) => value && typeof value === "object" && !Array.isArray(value));
  const field = (index: number, name: string) => editable ? `slides.${index}.${name}` : authored ? undefined : name;
  const media = (slide: CampaignSlide, index: number, decorative: boolean) => (
    <div className="website-scroll-story-frame" key={slide.id} data-story-frame={index}
      data-active={index === 0 || undefined}
      style={{ backgroundColor: slide.backgroundColor }}>
      {slide.imageUrl && <FramedImage src={slide.imageUrl} alt={decorative ? "" : slide.imageAlt}
        data-editor-field={field(index, "image_url")}
        framing={slide.imageFraming} fill sizes="(max-width: 767px) 100vw, 60vw"
        priority={index === 0} style={{ objectFit: imageFit }} />}
    </div>
  );

  return (
    <section className={`website-scroll-story relative ${bg.className}`} style={bg.style}
      data-scroll-story={animated ? "animated" : "static"}>
      {bg.media}
      {animated && <div ref={stage} className="website-scroll-story-stage" aria-hidden="true">
        {slides.map((slide, index) => media(slide, index, true))}
      </div>}
      <div ref={chapters} className="website-scroll-story-chapters">
        {slides.map((slide, index) => {
          const Heading = index === 0 ? "h1" : "h2";
          const href = slide.ctaLink && resolveRestaurantWebsiteHref(slide.ctaLink, restaurant.slug || String(restaurant.id));
          const inlineImage = !animated && showMedia && Boolean(slide.imageUrl);
          return (
            <article key={slide.id} className="website-scroll-story-chapter" data-story-chapter={index}
              data-inline-image={inlineImage || undefined}>
              {inlineImage && media(slide, index, false)}
              {animated && slide.imageAlt && <span className="sr-only" role="img" aria-label={slide.imageAlt} />}
              <div className="website-scroll-story-copy">
                {slides.length > 1 && <span className="website-scroll-story-count" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")} / {String(slides.length).padStart(2, "0")}
                </span>}
                {slide.headline && settings.show_headline !== false && <Heading
                  data-editor-field={field(index, "headline")} style={getFieldStyle(settings, "headline")}>{slide.headline}</Heading>}
                {slide.subheadline && settings.show_subheadline !== false && <p
                  data-editor-field={field(index, "subheadline")} style={getFieldStyle(settings, "subheadline")}>{slide.subheadline}</p>}
                {href && slide.ctaText && settings.show_cta_text !== false && <Link
                  className="website-scroll-story-order" data-editor-field={field(index, "cta_text")} href={href}
                  style={{ ...getFieldStyle(settings, "cta"), backgroundColor: settings.cta_bg_color }}>{slide.ctaText}</Link>}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
