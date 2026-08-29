export type CompositionId = string & { readonly __compositionId: unique symbol };

export function asCompositionId(value: string): CompositionId {
  const normalized = value.trim();
  if (!normalized || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(normalized)) {
    throw new Error("CompositionId güvenli ve boş olmayan bir değer olmalıdır.");
  }
  return normalized as CompositionId;
}
