// Both drivers read the public instructions. Only the server has the answer key.
import { texts } from '../i18n/index.mjs';

export function controls(kind, spec, lang) {
  switch (kind) {
    case 'form': return { ...spec.card, planId: '#plan-' + (spec.plans.indexOf(spec.card.plan) + 1) };
    case 'search': return { query: spec.query, hit: `.hit[data-model="${spec.model}"][data-color="${spec.color}"]` };
    case 'read': return spec.questions.map((q, i) => {
      const paragraph = spec.paragraphs[[0, 3, 6][i]];
      return `#${q.id}-${q.options.findIndex(option => paragraph.includes(option)) + 1}`;
    });
    case 'shop': {
      const o = spec.order;
      return {
        product: '#' + spec.products.find(p => p.name === o.name).id,
        color: '#color-' + (spec.colors.indexOf(o.color) + 1),
        size: '#size-' + (spec.sizes.indexOf(o.size) + 1),
        address: '#address-' + (spec.addresses.findIndex(a => a.text === o.address) + 1)
      };
    }
    case 'drag': return spec.cards.map(c => {
      const [category] = texts[lang].cardGroups.find(([, words]) => words.includes(c.word));
      return { card: '#' + c.id, bin: '#bin-' + (spec.bins.indexOf(category) + 1) };
    });
    case 'gesture': return { swipes: spec.slides.indexOf(spec.slide), tile: '#tile-' + (spec.tiles.indexOf(spec.tile) + 1) };
  }
}
