// What a store can say it sells, as a plain list (plan docs/plans/2026-11-23-c1-category-packs.md, C1b·2; speed review
// 2026-11-29). The Settings form's own file (src/domains/settings/sections.ts) checks against it, and a client component
// imports that file, so this one imports nothing: no pack data rides into the Settings script. check:packs rule 6 holds it
// equal to the registry's keys, in PACKS order (append only, as the CHECK).
export const SELL_KEY_LIST: readonly string[] = ['women', 'men', 'kids', 'ethnic', 'accessories', 'footwear', 'jewellery', 'beauty', 'wellness']
