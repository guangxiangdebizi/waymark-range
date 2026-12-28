// An original text for this site. Draw the same facts in the same order in each language.
import { format, texts, defaultLang } from '../../i18n/index.mjs';

export function ARTICLE(r, article = texts[defaultLang].article) {
  const facts = {};
  for (const key of ['keeper', 'helper', 'period', 'steps', 'paint', 'oil', 'bird', 'lost']) facts[key] = r.pick(article[key]);
  const paragraphs = article.paragraphs.map(p => format(p, facts));
  const questions = ['period', 'oil', 'lost'].map((key, i) => {
    const answer = facts[key], options = r.shuffle([answer, ...article[key].filter(w => w !== answer)]);
    return { id: `q${i + 1}`, text: article.questions[i], answer, options };
  });
  return { paragraphs, questions };
}
