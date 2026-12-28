import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Product } from "@/lib/data";
import { FeaturedProductsCarousel } from "@/components/marketplace/FeaturedProductsCarousel";

vi.mock("@/components/marketplace/ProductCard", () => ({
    ProductCard: ({ product, duplicate }: { product: { name: string }; duplicate?: boolean }) => (
        <button type="button" tabIndex={duplicate ? -1 : undefined}>{product.name}</button>
    ),
}));

const products = [
    { slug: "p1", name: "Palm oil" },
    { slug: "p2", name: "Groundnut oil" },
] as Product[];

describe("FeaturedProductsCarousel", () => {
    it("duplicates the product set for seamless looping and hides clones from keyboard/AT", () => {
        const { container } = render(<FeaturedProductsCarousel products={products} />);
        const sets = container.querySelectorAll(".oi-featured-track__set");
        expect(sets).toHaveLength(2);
        expect(sets[1].getAttribute("aria-hidden")).toBe("true");
        const palmOilButtons = screen.getAllByRole("button", { name: "Palm oil", hidden: true });
        expect(palmOilButtons).toHaveLength(2);
        expect(palmOilButtons[1].tabIndex).toBe(-1);
    });
});
