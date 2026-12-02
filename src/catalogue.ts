import { createClient } from "@supabase/supabase-js";
import fixture from "./mock-services.json";
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const db = url && key ? createClient(url, key) : null;
export interface Service {
  id: number;
  name: string;
  description?: string;
  category: string;
  type: string;
  min: number;
  max: number;
  refill: boolean;
  cancel: boolean;
  price: number;
  cost?: number;
  fixed?: number | null;
  visible?: boolean;
}
export interface Catalogue {
  source: "mock" | "live";
  markup: number | null;
  items: Service[];
}
export type CatalogueSort = "default" | "price-ascending" | "price-descending";
export function sortCatalogueItems<T extends Pick<Service, "id" | "name" | "price">>(
  items: readonly T[],
  sort: CatalogueSort,
) {
  if (sort === "default") return [...items];
  const direction = sort === "price-ascending" ? 1 : -1;
  return [...items].sort((a, b) => direction * (a.price - b.price) || a.name.localeCompare(b.name) || a.id - b.id);
}
const INT32_MAX = 2_147_483_647;
export function hasUsableQuantityRange(service: Pick<Service, "min" | "max">) {
  return Number.isSafeInteger(service.min) && Number.isSafeInteger(service.max) &&
    service.min >= 0 && service.max >= service.min &&
    !(service.min === INT32_MAX && service.max === INT32_MAX);
}
export function quantityRangeLabel(service: Pick<Service, "min" | "max">) {
  return hasUsableQuantityRange(service)
    ? `${service.min.toLocaleString()} – ${service.max.toLocaleString()}`
    : "Limits unavailable";
}
export const preview: Catalogue = {
  source: "mock",
  markup: null,
  items: fixture.map((r) => ({
    id: r.service,
    name: r.name,
    category: r.category,
    type: r.type,
    min: Number(r.min),
    max: Number(r.max),
    refill: r.refill,
    cancel: r.cancel,
    price: Number(r.rate) * 1.25,
  })),
};
export const money = (n: number) =>
  n.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
