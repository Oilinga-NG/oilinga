import { apiFetch, reportReadError, resolveApiAssetUrl } from "@/lib/api-client";
export { reportReadError, resolveApiAssetUrl } from "@/lib/api-client";
import { mapCategory, mapOrder, mapPaymentRecord, mapProduct, mapRefundRecord, mapReview, mapShop } from "@/lib/backend-mappers";

/** Compatibility adapter for the views' established data shapes; all persistence is served by oilinga_BE. */
export function slugifyShopName(value: string) {
    return value.toLowerCase().trim().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function normalizeProductStatus(value: unknown) {
    const status = String(value ?? "").toLowerCase();
    if (status === "active") return "ACTIVE";
    if (status === "out of stock" || status === "out_of_stock" || status === "outofstock") return "OUT_OF_STOCK";
    return "INACTIVE";
}

export function toBackendProductPayload(product: Record<string, any>) {
    const media = Array.isArray(product.media)
        ? product.media
            .map((item: Record<string, any>) => typeof item === "string" ? { url: item } : item)
            .filter((item: Record<string, any>) => Boolean(item?.url))
            .map((item: Record<string, any>) => ({ url: String(item.url), alt: item.alt ?? null }))
        : [];
    const category = product.category ?? product.categoryId;
    return {
        ...(product.shopId || product.shop ? { shopId: String(product.shopId ?? product.shop) } : {}),
        name: String(product.name ?? ""),
        ...(product.slug ? { slug: String(product.slug) } : {}),
        ...(typeof category === "string" && category.trim() ? { categoryId: category.trim() } : {}),
        description: product.description || null,
        price: Number(product.price),
        size: product.size || null,
        stock: Number(product.stock ?? 0),
        status: normalizeProductStatus(product.status),
        imageUrl: product.imageUrl || null,
        media
    };
}

function toBackendShopPayload(shop: Record<string, any>) {
    return {
        ...(shop.slug ? { slug: String(shop.slug) } : {}),
        ...(shop.name ? { name: String(shop.name) } : {}),
        ...(shop.owner || shop.ownerName ? { owner: String(shop.owner ?? shop.ownerName) } : {}),
        ...(shop.location ? { location: String(shop.location) } : {}),
        ...(shop.imageUrl !== undefined ? { imageUrl: shop.imageUrl || null } : {}),
        tagline: shop.tagline ?? null,
        description: shop.description ?? null
    };
}

function queryOf(params: Record<string, string>) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
    });
    const text = query.toString();
    return text ? `?${text}` : "";
}

const SUBSCRIPTION_PLAN_IDS = ["starter", "growth", "pro"] as const;
const SUBSCRIPTION_STATUSES = ["Active", "Paused", "Cancelled"] as const;
const BILLING_CYCLES = ["monthly", "annual"] as const;

function assertSubscriptionValue<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
    const text = String(value ?? "");
    if (!allowed.some(item => item === text)) throw new Error(`Unsupported ${label}: ${text || "empty"}`);
    return text as T;
}

function subscriptionDateValue(value: unknown): string | null {
    if (value === undefined || value === null || value === "") return null;
    const text = String(value);
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00.000Z`) : new Date(text);
    if (Number.isNaN(parsed.getTime())) throw new Error("Invalid subscription billing date");
    return parsed.toISOString();
}

export async function readBackendData<T>(view: string, params: Record<string, string> = {}): Promise<T> {
    let result: unknown;
    if (view === "marketplace") {
        const [productRows, shopRows, categoryRows] = await Promise.all([
            apiFetch<{ items: Record<string, unknown>[] }>("/products?limit=100"),
            apiFetch<Record<string, unknown>[]>("/shops"),
            apiFetch<Record<string, unknown>[]>("/products/categories")
        ]);
        const products = productRows.items.map(mapProduct);
        result = {
            products,
            // Attach the mapped listings so mapShop can derive shop categories and
            // specialties consistently with the rest of the compatibility layer.
            shops: shopRows.map(row => mapShop({ ...row, products: products.filter(product => product.shopSlug === row.slug) })),
            categories: categoryRows.map(mapCategory)
        };
    } else if (view === "product-media") {
        result = await apiFetch(`/products/${encodeURIComponent(params.id ?? "")}/media`);
    } else if (view === "product") {
        try { const row = await apiFetch<Record<string, unknown>>(`/products/${encodeURIComponent(params.slug ?? "")}`); result = { product: mapProduct(row), shop: mapShop(row.shop as Record<string, unknown>) }; }
        catch (error) { if (error instanceof Error && "status" in error && error.status === 404) result = { product: null, shop: null }; else throw error; }
    } else if (view === "shop") {
        try { const row = await apiFetch<Record<string, unknown>>(`/shops/${encodeURIComponent(params.slug ?? "")}`); result = { shop: mapShop(row) }; }
        catch (error) { if (error instanceof Error && "status" in error && error.status === 404) result = { shop: null }; else throw error; }
    } else if (view === "seller") {
        const shops = await apiFetch<Record<string, unknown>[]>("/shops/mine");
        const rows = await apiFetch<Record<string, unknown>[]>("/products/mine");
        const orders = await apiFetch<Record<string, unknown>[]>("/orders/seller");
        result = { shop: shops[0] ? legacyShop(shops[0], rows) : null, orders: orders.map(row => ({ ...row, status: normalizeStatus(String(row.status)) })) };
    } else if (view === "seller-dashboard") {
        result = await apiFetch("/seller/dashboard");
    } else if (view === "seller-analytics") {
        result = await apiFetch(`/seller/analytics${queryOf(params)}`);
    } else if (view === "seller-performance") {
        result = await apiFetch("/seller/products/performance");
    } else if (view === "seller-orders") {
        result = await apiFetch(`/seller/orders${queryOf(params)}`);
    } else if (view === "seller-inventory") {
        result = await apiFetch(`/seller/inventory${queryOf(params)}`);
    } else if (view === "seller-shop") {
        result = await apiFetch("/seller/shop");
    } else if (view === "seller-earnings") {
        result = await apiFetch(`/seller/earnings${queryOf(params)}`);
    } else if (view === "seller-payouts") {
        result = await apiFetch(`/seller/payouts${queryOf(params)}`);
    } else if (view === "seller-notifications") {
        result = await apiFetch(`/seller/notifications${queryOf(params)}`);
    } else if (view === "orders") {
        result = { orders: (await apiFetch<Record<string, unknown>[]>("/orders")).map(mapOrder) };
    } else if (view === "payments") {
        const query = params.orderId ? `?orderId=${encodeURIComponent(params.orderId)}` : "";
        result = { payments: (await apiFetch<Record<string, unknown>[]>(`/payments${query}`)).map(mapPaymentRecord) };
    } else if (view === "order") {
        try { result = { order: mapOrder(await apiFetch<Record<string, unknown>>(`/orders/${encodeURIComponent(params.id ?? "")}`)) }; }
        catch (error) { if (error instanceof Error && "status" in error && error.status === 404) result = { order: null }; else throw error; }
    } else if (view === "wishlist") {
        const rows = await apiFetch<Record<string, unknown>[]>("/wishlist");
        result = { items: rows.map(row => ({ product: mapProduct(row.product as Record<string, unknown>) })) };
    } else if (["reviews", "my-reviews", "my-shop-reviews"].includes(view)) {
        const query = new URLSearchParams();
        if (view === "my-reviews") query.set("mine", "true");
        if (view === "my-shop-reviews") query.set("myShop", "true");
        if (view === "reviews") { query.set("targetType", params.targetType === "shop" ? "SHOP" : "PRODUCT"); if (params.targetId) query.set("targetId", params.targetId); }
        result = { reviews: (await apiFetch<Record<string, unknown>[]>(`/reviews?${query}`)).map(mapReview) };
    } else if (view === "rating-stats") {
        result = await apiFetch("/reviews/stats");
    } else if (view === "admin-dashboard") {
        result = await apiFetch("/admin/dashboard");
    } else if (view === "admin-permissions") {
        result = await apiFetch("/admin/permissions");
    } else if (view === "admin-audit-logs") {
        result = await apiFetch(`/admin/audit-logs${queryOf(params)}`);
    } else if (view === "admin-settings") {
        result = await apiFetch("/admin/settings");
    } else if (view === "admin-reviews") {
        result = await apiFetch(`/admin/reviews${queryOf(params)}`);
    } else if (view === "admin-pending-shops") {
        result = await apiFetch("/admin/shops/pending");
    } else if (view === "admin-moderation-products") {
        result = await apiFetch(`/admin/products/moderation${queryOf(params)}`);
    } else if (view === "admin-user-permissions") {
        result = await apiFetch(`/admin/users/${encodeURIComponent(params.id ?? "")}/permissions`);
    } else if (view === "admin-subscriptions") {
        result = await apiFetch(`/admin/subscriptions${queryOf(params)}`);
    } else if (view === "admin-subscription-users") {
        result = await apiFetch(`/admin/subscription-users${queryOf(params)}`);
    } else if (view === "admin-payouts") {
        result = await apiFetch(`/admin/payouts${queryOf(params)}`);
    } else if (view === "admin-payout-detail") {
        result = await apiFetch(`/admin/payouts/${encodeURIComponent(params.id ?? "")}`);
    } else if (view === "admin-settlements") {
        result = await apiFetch(`/admin/settlements${queryOf(params)}`);
    } else if (view === "admin-finance-report") {
        result = await apiFetch(`/admin/finance/report${queryOf(params)}`);
    } else if (view === "admin") {
        const data = await apiFetch<Record<string, any>>("/admin/data");
        result = {
            ...data,
            shops: data.shops.map((shop: Record<string, any>) => ({ ...legacyShop(shop), shopStatus: shop.status === "Suspended" || shop.status === "Paused" ? "Paused" : "Active" })),
            categories: (data.categories ?? []).map(mapCategory),
            orders: data.orders.map(mapOrder),
            paymentRecords: (data.paymentRecords ?? []).map(mapPaymentRecord),
            refundRecords: (data.refundRecords ?? []).map(mapRefundRecord),
            settlements: (data.settlements ?? []).map((settlement: Record<string, any>) => ({
                ...settlement,
                status: settlement.status === "Recorded locally" ? "Recorded" : settlement.status
            }))
        };
    } else {
        throw new Error(`Unsupported backend data view: ${view}`);
    }
    return result as T;
}

export async function uploadImage(file: File, folder = "uploads"): Promise<{ url: string; key: string }> {
  const body = new FormData();
  body.append("file", file);
  body.append("folder", folder);
  const result = await apiFetch<{ url: string; key: string }>("uploads/image", { method: "POST", body });
  return { ...result, url: resolveApiAssetUrl(result.url) ?? result.url };
}

export async function mutateBackendData<T = { ok: boolean }>(action: string, payload: Record<string, unknown>): Promise<T> {
    /** Public contact form delivery. The backend persists the enquiry and returns the saved record. */
    if (action === "send-contact") {
        const { name, email, subject, message } = payload as { name: string; email: string; subject: string; message: string };
        return await apiFetch<T>("/contact", {
            method: "POST",
            body: JSON.stringify({ name, email, subject, message })
        });
    }
    if (action === "create-shop") {
        const shop = payload.shop as Record<string, any>;
        return await apiFetch<T>("/shops", {
            method: "POST",
            body: JSON.stringify({
                name: shop.name,
                slug: shop.slug ?? slugifyShopName(String(shop.name ?? "")),
                ownerName: shop.ownerName ?? shop.owner,
                location: shop.location,
                tagline: shop.tagline ?? null,
                description: shop.description ?? null
            })
        });
    }
    if (action === "update-shop" || action === "upsert-shop") {
        const shop = payload.shop as Record<string, any>;
        return await apiFetch<T>("/shops/mine", { method: "PATCH", body: JSON.stringify(toBackendShopPayload(shop)) });
    }
    if (action === "request-verification") return await apiFetch<T>("/shops/mine/verification-request", { method: "POST" });
    if (action === "seller-update-stock") {
        return await apiFetch<T>(`/seller/inventory/${encodeURIComponent(String(payload.productId))}/stock`, {
            method: "PATCH",
            body: JSON.stringify({ stock: Number(payload.stock) })
        });
    }
    if (action === "seller-update-shop") {
        const shop = payload.shop as Record<string, any>;
        return await apiFetch<T>("/seller/shop", {
            method: "PATCH",
            body: JSON.stringify({
                name: shop.name,
                ownerName: shop.ownerName ?? shop.owner,
                location: shop.location,
                tagline: shop.tagline || null,
                description: shop.description || null
            })
        });
    }
    if (action === "seller-request-verification") return await apiFetch<T>("/seller/shop/verification-request", { method: "POST" });
    if (action === "seller-update-order-status") {
        const { orderId, status, note } = payload as { orderId: string; status: string; note?: string };
        return await apiFetch<T>(`/seller/orders/${encodeURIComponent(orderId)}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status, ...(note ? { note } : {}) })
        });
    }
    if (action === "seller-read-notification") return await apiFetch<T>(`/seller/notifications/${encodeURIComponent(String(payload.id))}/read`, { method: "PATCH" });
    if (action === "seller-read-all-notifications") return await apiFetch<T>("/seller/notifications/read-all", { method: "PATCH" });
    if (action === "set-shop-publication") {
        const publication = payload.publication as Record<string, any>;
        return await apiFetch<T>("/shops/mine/publication", {
            method: "POST",
            body: JSON.stringify({ published: Boolean(publication.published), activateProducts: Boolean(publication.activateProducts) })
        });
    }
    if (action === "create-product") {
        const product = payload.product as Record<string, any>;
        return await apiFetch<T>("/products", { method: "POST", body: JSON.stringify(toBackendProductPayload(product)) });
    }
    if (action === "update-product") {
        const product = payload.product as Record<string, any>;
        const id = String(payload.id ?? product.dbId ?? product.id ?? "");
        return await apiFetch<T>(`/products/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(toBackendProductPayload(product)) });
    }
    if (action === "delete-product") return await apiFetch<T>(`/products/${encodeURIComponent(String(payload.id))}`, { method: "DELETE" });

    /* Product gallery media. These actions use the dedicated media endpoints so
       sellers can persist a gallery independently of the legacy inline media array.
       Payload shape: { productId, [mediaId], [media | url | alt | isPrimary] }. */
    if (action === "list-product-media") {
        return await apiFetch<T>(`/products/${encodeURIComponent(String(payload.productId))}/media`);
    }
    if (action === "add-product-media") {
        const media = (payload.media ?? { url: payload.url, alt: payload.alt, isPrimary: payload.isPrimary }) as Record<string, unknown>;
        return await apiFetch<T>(`/products/${encodeURIComponent(String(payload.productId))}/media`, {
            method: "POST",
            body: JSON.stringify({
                url: String(media.url ?? ""),
                ...(media.alt !== undefined ? { alt: media.alt } : {}),
                ...(media.isPrimary !== undefined ? { isPrimary: Boolean(media.isPrimary) } : {})
            })
        });
    }
    if (action === "update-product-media") {
        const changes = (payload.media ?? payload.patch ?? {}) as Record<string, unknown>;
        return await apiFetch<T>(`/products/${encodeURIComponent(String(payload.productId))}/media/${encodeURIComponent(String(payload.mediaId))}`, {
            method: "PATCH",
            body: JSON.stringify({
                ...(changes.url !== undefined ? { url: String(changes.url) } : {}),
                ...(changes.alt !== undefined ? { alt: changes.alt } : {}),
                ...(changes.isPrimary !== undefined ? { isPrimary: Boolean(changes.isPrimary) } : {})
            })
        });
    }
    if (action === "remove-product-media") {
        return await apiFetch<T>(`/products/${encodeURIComponent(String(payload.productId))}/media/${encodeURIComponent(String(payload.mediaId))}`, { method: "DELETE" });
    }
    if (action === "set-primary-product-media") {
        return await apiFetch<T>(`/products/${encodeURIComponent(String(payload.productId))}/media/${encodeURIComponent(String(payload.mediaId))}`, {
            method: "PATCH",
            body: JSON.stringify({ isPrimary: true })
        });
    }

    if (action === "delete-shop") return await apiFetch<T>("/shops/mine", { method: "DELETE" });
    if (action === "update-order") {
        const { orderId, status, note } = payload as { orderId: string; status: string; note?: string };
        return await apiFetch<T>(`/orders/${encodeURIComponent(orderId)}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status, ...(note ? { note } : {}) })
        });
    }
    if (action === "cancel-order") {
        const { orderId, reason } = payload as { orderId: string; reason?: string };
        return await apiFetch<T>(`/orders/${encodeURIComponent(orderId)}/cancel`, {
            method: "POST",
            body: JSON.stringify(reason ? { reason } : {})
        });
    }
    if (action === "refund-order") {
        const { orderId, reason } = payload as { orderId: string; reason?: string };
        return await apiFetch<T>(`/orders/${encodeURIComponent(orderId)}/refund`, {
            method: "POST",
            body: JSON.stringify(reason ? { reason } : {})
        });
    }
    if (action === "admin-upsert-shop") {
        const shop = payload.shop as Record<string, any>;
        const shopStatus = shop.shopStatus ?? shop.status;
        return await apiFetch<T>(`/admin/shops/${encodeURIComponent(String(shop.id))}`, {
            method: "PATCH",
            body: JSON.stringify({
                verified: Boolean(shop.verified),
                published: Boolean(shop.published),
                status: String(shopStatus).toLowerCase() === "paused" ? "Paused" : "Active",
                ...(shop.decisionNote ? { note: String(shop.decisionNote) } : {})
            })
        });
    }
    if (action === "admin-set-product-status") {
        const product = payload.product as Record<string, any>;
        return await apiFetch<T>(`/admin/products/${encodeURIComponent(String(payload.id ?? product.id))}`, {
            method: "PATCH",
            body: JSON.stringify({
                status: normalizeProductStatus(product.status),
                ...(product.price !== undefined ? { price: Number(product.price) } : {}),
                ...(product.stock !== undefined ? { stock: Number(product.stock) } : {})
            })
        });
    }
    /** Moderator-only: update a shop's subscription lifecycle state. */
    if (action === "admin-set-subscription-status") {
        const status = assertSubscriptionValue(payload.status, SUBSCRIPTION_STATUSES, "subscription status");
        return await apiFetch<T>(`/admin/subscriptions/${encodeURIComponent(String(payload.shopId))}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status })
        });
    }
    if (action === "admin-create-subscription") {
        const plan = assertSubscriptionValue(payload.plan, SUBSCRIPTION_PLAN_IDS, "subscription plan");
        const subscriptionStatus = assertSubscriptionValue(payload.subscriptionStatus ?? "Active", SUBSCRIPTION_STATUSES, "subscription status");
        const billingCycle = assertSubscriptionValue(payload.billingCycle ?? "monthly", BILLING_CYCLES, "billing cycle");
        return await apiFetch<T>(`/admin/users/${encodeURIComponent(String(payload.userId))}/subscriptions`, {
            method: "POST",
            body: JSON.stringify({
                ...(payload.shopId ? { shopId: String(payload.shopId) } : {}),
                plan,
                subscriptionStatus,
                billingCycle,
                nextBillingDate: subscriptionDateValue(payload.nextBillingDate)
            })
        });
    }
    if (action === "admin-update-subscription") {
        const body: Record<string, unknown> = {};
        if (payload.plan !== undefined) body.plan = assertSubscriptionValue(payload.plan, SUBSCRIPTION_PLAN_IDS, "subscription plan");
        if (payload.subscriptionStatus !== undefined) body.subscriptionStatus = assertSubscriptionValue(payload.subscriptionStatus, SUBSCRIPTION_STATUSES, "subscription status");
        if (payload.billingCycle !== undefined) body.billingCycle = assertSubscriptionValue(payload.billingCycle, BILLING_CYCLES, "billing cycle");
        if (payload.nextBillingDate !== undefined) body.nextBillingDate = subscriptionDateValue(payload.nextBillingDate);
        if (!Object.keys(body).length) throw new Error("No subscription changes provided");
        return await apiFetch<T>(`/admin/subscriptions/${encodeURIComponent(String(payload.shopId))}`, {
            method: "PATCH",
            body: JSON.stringify(body)
        });
    }
    if (action === "admin-delete-subscription") {
        return await apiFetch<T>(`/admin/subscriptions/${encodeURIComponent(String(payload.shopId))}`, { method: "DELETE" });
    }
    if (action === "upsert-category") {
        const category = await apiFetch<Record<string, unknown>>("/admin/categories", { method: "POST", body: JSON.stringify(payload.category) });
        return mapCategory(category) as T;
    }
    if (action === "update-category") {
        const category = payload.category as Record<string, any>;
        const updated = await apiFetch<Record<string, unknown>>(`/admin/categories/${encodeURIComponent(String(category.id))}`, {
            method: "PATCH",
            body: JSON.stringify({
                name: category.name,
                caption: category.caption,
                glyph: category.glyph,
                ...(category.imageUrl !== undefined ? { imageUrl: category.imageUrl || null } : {})
            })
        });
        return mapCategory(updated) as T;
    }
    if (action === "delete-category") return await apiFetch<T>(`/admin/categories/${encodeURIComponent(String(payload.id))}`, { method: "DELETE" });
    if (action === "get-payment-gateways") {
        return await apiFetch<T>("/payments/gateways");
    }

    if (action === "set-payment-gateway") {
        return await apiFetch<T>("/admin/settings/payment-gateway", {
            method: "PUT",
            body: JSON.stringify({ provider: payload.provider })
        });
    }
    if (action === "initialize-payment") {
        const { orderId, callbackUrl, idempotencyKey } = payload as { orderId: string; callbackUrl?: string; idempotencyKey?: string };
        return await apiFetch<T>("/payments/initialize", {
            method: "POST",
            headers: idempotencyKey ? { "idempotency-key": idempotencyKey } : {},
            body: JSON.stringify({
                orderId,
                ...(callbackUrl ? { callbackUrl } : {}),
                ...(idempotencyKey ? { idempotencyKey } : {})
            })
        });
    }
    if (action === "verify-payment") {
        const { reference } = payload as { reference: string };
        return await apiFetch<T>("/payments/verify", {
            method: "POST",
            body: JSON.stringify({ reference })
        });
    }
    if (action === "admin-verify-payment") {
        const { reference } = payload as { reference: string };
        return await apiFetch<T>(`/admin/payments/${encodeURIComponent(reference)}/verify`, { method: "POST" });
    }
    if (action === "reconcile-payments") {
        return await apiFetch<T>("/admin/payments/reconcile");
    }
    if (action === "set-payment") {
        const { orderId, status } = payload as { orderId: string; status: string };
        // A refund changes the order lifecycle, not just the payment record.
        if (status === "Refunded") return await apiFetch<T>(`/orders/${encodeURIComponent(orderId)}/refund`, { method: "POST", body: "{}" });
        return await apiFetch<T>(`/admin/orders/${encodeURIComponent(orderId)}/payment`, { method: "PATCH", body: JSON.stringify({ status }) });
    }
    if (action === "set-settings") {
        const settings = payload.settings as { commissionRate: number };
        return await apiFetch<T>("/admin/settings/commission", { method: "PUT", body: JSON.stringify({ rate: settings.commissionRate }) });
    }
    if (action === "admin-approve-shop") {
        return await apiFetch<T>(`/admin/shops/${encodeURIComponent(String(payload.id))}/approve`, {
            method: "POST",
            body: JSON.stringify(payload.note ? { note: String(payload.note) } : {})
        });
    }
    if (action === "admin-reject-shop") {
        return await apiFetch<T>(`/admin/shops/${encodeURIComponent(String(payload.id))}/reject`, {
            method: "POST",
            body: JSON.stringify({ reason: String(payload.reason ?? "").trim() })
        });
    }
    if (action === "admin-moderate-product") {
        return await apiFetch<T>(`/admin/products/${encodeURIComponent(String(payload.id))}/moderate`, {
            method: "POST",
            body: JSON.stringify({ status: String(payload.status), ...(payload.note ? { note: String(payload.note) } : {}) })
        });
    }
    if (action === "admin-moderate-review") {
        return await apiFetch<T>(`/admin/reviews/${encodeURIComponent(String(payload.id))}/moderate`, {
            method: "POST",
            body: JSON.stringify({ status: String(payload.status), ...(payload.note ? { note: String(payload.note) } : {}) })
        });
    }
    if (action === "admin-delete-review") {
        return await apiFetch<T>(`/admin/reviews/${encodeURIComponent(String(payload.id))}`, { method: "DELETE" });
    }
    if (action === "admin-set-review-moderation") {
        return await apiFetch<T>("/admin/settings/review-moderation", {
            method: "PUT",
            body: JSON.stringify({ enabled: Boolean(payload.enabled) })
        });
    }
    if (action === "admin-update-user-permissions") {
        return await apiFetch<T>(`/admin/users/${encodeURIComponent(String(payload.id))}/permissions`, {
            method: "PATCH",
            body: JSON.stringify(payload.permissions)
        });
    }
    if (action === "admin-revoke-sessions") {
        return await apiFetch<T>(`/admin/users/${encodeURIComponent(String(payload.id))}/revoke-sessions`, { method: "POST" });
    }
    if (action === "create-settlement") {
        const settlement = payload.settlement as { sellerId: string; shopId?: string; amount: number; reference: string };
        return await apiFetch<T>("/admin/settlements", {
            method: "POST",
            body: JSON.stringify({
                sellerId: settlement.sellerId,
                ...(settlement.shopId ? { shopId: settlement.shopId } : {}),
                amount: settlement.amount,
                reference: settlement.reference
            })
        });
    }
    if (action === "request-payout") {
        return await apiFetch<T>("/seller/payouts", { method: "POST", body: JSON.stringify(payload.payout) });
    }
    if (action === "cancel-payout") {
        return await apiFetch<T>(`/seller/payouts/${encodeURIComponent(String(payload.id))}/cancel`, { method: "POST" });
    }
    if (action === "approve-payout" || action === "reject-payout" || action === "mark-payout-paid" || action === "fail-payout") {
        const paths: Record<string, string> = {
            "approve-payout": "approve",
            "reject-payout": "reject",
            "mark-payout-paid": "mark-paid",
            "fail-payout": "fail"
        };
        return await apiFetch<T>(`/admin/payouts/${encodeURIComponent(String(payload.id))}/${paths[action]}`, {
            method: "POST",
            body: JSON.stringify(payload.body ?? {})
        });
    }
    if (action === "save-wishlist") {
        const items = payload.items as { product: { id?: string } }[];
        await apiFetch("/wishlist", { method: "PUT", body: JSON.stringify({ productIds: items.map(item => item.product.id).filter(Boolean) }) });
        return { ok: true } as T;
    }
    if (action === "add-review") {
        const review = payload.review as Record<string, any>;
        const saved = await apiFetch<Record<string, unknown>>("/reviews", { method: "POST", body: JSON.stringify({ targetType: review.targetType === "shop" ? "SHOP" : "PRODUCT", targetId: review.targetId ?? review.productSlug, rating: review.rating, text: review.text }) });
        return { review: mapReview(saved) } as T;
    }
    throw new Error(`Unsupported backend write action: ${action}`);
}

function normalizeStatus(status: string) {
    return ({ PENDING: "New", PROCESSING: "Processing", SHIPPED: "Shipped", DELIVERED: "Delivered", CANCELLED: "Cancelled", REFUNDED: "Refunded" } as Record<string, string>)[status] ?? status;
}

function displayProductStatus(status: unknown) {
    const value = String(status ?? "").toLowerCase();
    if (value === "active") return "Active";
    if (value === "out_of_stock" || value === "out of stock") return "Out of stock";
    return "Draft";
}

function legacyShop(row: Record<string, any>, productRows?: Record<string, any>[]) {
    const rawProducts = productRows ?? row.products ?? [];
    return {
        ...row,
        id: String(row.id ?? row.slug ?? ""),
        slug: row.slug,
        name: row.name,
        owner: row.ownerName ?? row.owner,
        location: row.location ?? "",
        tagline: row.tagline ?? "",
        description: row.description ?? "",
        verified: Boolean(row.verified),
        published: Boolean(row.published),
        verificationRequestedAt: row.verificationRequestedAt ?? null,
        status: row.status === "SUSPENDED" ? "Paused" : row.status === "DRAFT" ? "Active" : row.status ?? "Active",
        plan: row.plan ?? "Free",
        subscriptionStatus: row.subscriptionStatus ?? "Active",
        products: rawProducts.map((product: Record<string, any>) => {
            const category = product.categoryId ?? product.category ?? "";
            return {
                ...product,
                dbId: String(product.id ?? ""),
                id: String(product.legacyId ?? product.id ?? "").split(":").at(-1),
                slug: product.slug,
                price: String(product.price),
                stock: String(product.stock),
                categoryId: category,
                category,
                status: displayProductStatus(product.status),
                imageUrl: product.imageUrl ?? null,
                media: product.media ?? [],
                description: product.description ?? "",
                size: product.size ?? ""
            };
        })
    };
}
