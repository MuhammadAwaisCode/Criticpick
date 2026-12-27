// Preserve the vendor's wording. Only display sections that actually exist.
const named = [
  [/^(quick facts|key benefits|benefits|features|color and appearance|colour and appearance)$/i, 'Key benefits'],
  [/^(ingredients|ingredients and storage|composition)$/i, 'Ingredients'],
  [/^(how to use|directions|usage|application|choosing your shade)$/i, 'How to use'],
  [/^(safety|safety information|warnings|precautions)$/i, 'Safety information'],
  [/^(specifications|what is in the box|box contents|contents|storage)$/i, 'Specifications'],
  [/^(description|product description|product overview|overview)$/i, 'Description'],
];
export function descriptionSections(description) {
  const sections = [];
  const content = typeof description === 'string' ? description.trim() : '';
  if (!content) return sections;
  let label = 'Description', lines = [];
  function flush() {
    const body = lines.join('\n').trim();
    if (body) sections.push({ label, body });
    lines = [];
  }
  for (const line of content.split(/\r?\n/)) {
    const candidate = line.trim().replace(/:$/, '');
    const known = named.find(([pattern]) => pattern.test(candidate));
    if (known || /^[A-Z][A-Z0-9 &'’/–-]{2,79}$/.test(candidate) ||
        /^(frequently asked questions|اکثر پوچھے گئے سوالات اور استعمال)$/i.test(candidate)) {
      flush();
      label = known?.[1] ?? candidate;
    } else lines.push(line);
  }
  flush();
  // Keep repeated sections distinguishable and preserve every line.
  return sections;
}
export function descriptionOverview(description) {
  const sections = descriptionSections(description);
  const source = sections.find(x => x.label === 'Description')?.body ?? sections.find(x => x.label === 'Key benefits')?.body ?? '';
  if (!source) return '';
  const paragraph = source.split(/\n\s*\n/)[0].replace(/\s+/g, ' ');
  if (paragraph.length <= 300) return paragraph;
  const cut = paragraph.lastIndexOf(' ', 300);
  return paragraph.slice(0, cut > 0 ? cut : 300) + '…';
}
export function productGalleryImages(product) {
  return [...new Set([product.image, ...(product.images ?? [])].filter(Boolean))];
}
