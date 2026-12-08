/**
 * Approved product photos of the public bottle passport (owner 2026-12-08). A photo shows ONLY
 * for a product whose catalogue name is exactly one of these approved names (case, spaces and the
 * ® sign ignored). Any other or unknown product keeps the generic illustration — a photo of one
 * variant is never shown for another. The volume is the one printed on that variant's label.
 */
export type ProductVisualKey = 'hair-body-wash';

export interface ProductVisual {
  key: ProductVisualKey;
  /** The volume on the label of this variant, as photographed. */
  volume: string;
}

const APPROVED: Readonly<Record<string, ProductVisual>> = {
  'ayvo hair & body wash': { key: 'hair-body-wash', volume: '330 ml' },
  'hair & body wash': { key: 'hair-body-wash', volume: '330 ml' },
};

/** The normalized form of a catalogue name: no ®, single spaces, lower case. */
export const normalizeProductName = (name: string) =>
  name.replace(/®/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** The approved photo of this product, or null (illustration) for anything else. */
export function productVisual(productName: string | null): ProductVisual | null {
  if (!productName) return null;
  return APPROVED[normalizeProductName(productName)] ?? null;
}
