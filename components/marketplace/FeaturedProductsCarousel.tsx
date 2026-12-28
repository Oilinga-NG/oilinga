"use client";

import { useEffect, useRef } from "react";
import type { Product } from "@/lib/data";
import { ProductCard } from "@/components/marketplace/ProductCard";

interface FeaturedProductsCarouselProps {
    products: Product[];
    /** Auto-scroll speed in pixels per second. */
    speed?: number;
}

/** Continuously scrolls featured products horizontally, looping seamlessly. */
export function FeaturedProductsCarousel({ products, speed = 34 }: FeaturedProductsCarouselProps) {
    const trackRef = useRef<HTMLDivElement | null>(null);
    const firstSetRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const track = trackRef.current;
        const firstSet = firstSetRef.current;
        if (!track || !firstSet || products.length < 2) return;

        const reducedMotion = typeof window.matchMedia === "function"
            ? window.matchMedia("(prefers-reduced-motion: reduce)")
            : { matches: false };
        let frame = 0;
        let lastTime = 0;
        let hoveredOrFocused = false;
        let interactionUntil = 0;

        function setWidth() {
            const gap = Number.parseFloat(window.getComputedStyle(track!).columnGap || "0") || 0;
            return firstSet!.getBoundingClientRect().width + gap;
        }

        function step(now: number) {
            if (lastTime) {
                const delta = Math.min((now - lastTime) / 1000, 0.05);
                if (!hoveredOrFocused && !reducedMotion.matches && document.visibilityState === "visible" && now >= interactionUntil) {
                    const width = setWidth();
                    if (width > 0) {
                        const next = track!.scrollLeft + speed * delta;
                        track!.scrollLeft = next >= width ? next - width : next;
                    }
                }
            }
            lastTime = now;
            frame = window.requestAnimationFrame(step);
        }

        const pause = () => { hoveredOrFocused = true; };
        const resume = () => { hoveredOrFocused = false; };
        const handleFocusOut = (event: FocusEvent) => {
            if (!track.contains(event.relatedTarget as Node | null)) resume();
        };
        const pauseForInteraction = () => { interactionUntil = performance.now() + 3000; };

        track.addEventListener("mouseenter", pause);
        track.addEventListener("mouseleave", resume);
        track.addEventListener("focusin", pause);
        track.addEventListener("focusout", handleFocusOut);
        track.addEventListener("pointerdown", pauseForInteraction);
        track.addEventListener("touchstart", pauseForInteraction, { passive: true });
        track.addEventListener("wheel", pauseForInteraction, { passive: true });

        frame = window.requestAnimationFrame(step);
        return () => {
            window.cancelAnimationFrame(frame);
            track.removeEventListener("mouseenter", pause);
            track.removeEventListener("mouseleave", resume);
            track.removeEventListener("focusin", pause);
            track.removeEventListener("focusout", handleFocusOut);
            track.removeEventListener("pointerdown", pauseForInteraction);
            track.removeEventListener("touchstart", pauseForInteraction);
            track.removeEventListener("wheel", pauseForInteraction);
        };
    }, [products.length, speed]);

    return (
        <div className="oi-featured-carousel">
            <div className="oi-featured-track" ref={trackRef} role="region" aria-label="Featured products" tabIndex={0}>
                <div className="oi-featured-track__set" ref={firstSetRef}>
                    {products.map(product => <ProductCard key={product.slug} product={product} />)}
                </div>
                <div className="oi-featured-track__set" aria-hidden="true">
                    {products.map(product => <ProductCard key={`clone-${product.slug}`} product={product} duplicate />)}
                </div>
            </div>
        </div>
    );
}
