/** A colour per product category, as a Tailwind gradient, for tiles and stripes. */
export const CATEGORY_TONE: Record<string, string> = {
  Antimalarial: 'from-orange-500 to-amber-400',
  Antibiotic: 'from-sky-600 to-cyan-400',
  'Pain and fever': 'from-rose-500 to-pink-400',
  Vitamins: 'from-lime-500 to-emerald-400',
  Cardiovascular: 'from-red-500 to-rose-400',
  Diabetes: 'from-indigo-600 to-blue-400',
  'Cough and cold': 'from-cyan-500 to-sky-400',
  Digestive: 'from-amber-500 to-yellow-400',
  "Women's health": 'from-fuchsia-500 to-pink-400',
  "Men's health": 'from-blue-600 to-indigo-400',
  Skin: 'from-orange-400 to-rose-300',
  Respiratory: 'from-teal-500 to-cyan-400',
  Allergy: 'from-violet-500 to-purple-400',
  Devices: 'from-slate-500 to-slate-400',
  'First aid': 'from-red-600 to-orange-400',
};
export const toneFor = (category: string) => CATEGORY_TONE[category] ?? 'from-teal-600 to-emerald-400';

