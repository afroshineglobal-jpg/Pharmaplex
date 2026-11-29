/** The active ingredients (salts) in a generic name: "Artemether + Lumefantrine" -> ["Artemether", "Lumefantrine"]. */
export function saltsOf(genericName: string): string[] {
  return genericName.split(/\s*(?:\+|,|\/|\band\b)\s*/i).map((s) => s.trim()).filter(Boolean);
}

/** Products with the same salts share this key, however the generic name is written or ordered. */
export function saltKey(genericName: string): string {
  return saltsOf(genericName).map((s) => s.toLowerCase().replace(/\s+/g, ' ')).sort().join('+');
}
