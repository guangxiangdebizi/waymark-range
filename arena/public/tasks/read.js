(() => {
  'use strict';
  const { spec, h, show, finish, reveal, step } = ArenaTask;
  const parts = spec.paragraphs.map((text, i) => h(`p#para-${i + 1}`, {}, text));
  const seen = new IntersectionObserver(list => { for (const e of list) ArenaRecorder.mark('section', { section: e.target.id, ratio: e.intersectionRatio, active: e.isIntersecting }); }, { threshold: [0, 0.5, 1] });
  parts.forEach(p => seen.observe(p));
  function quiz() {
    seen.disconnect(); step('questions');
    const form = h('form#quiz', { onsubmit: e => { e.preventDefault(); finish(Object.fromEntries(new FormData(form))); } }, spec.questions.map(q => h('fieldset', {}, h('legend', {}, q.text), h('div.choices', {}, q.options.map((o, i) => h('label.check', {}, h(`input#${q.id}-${i + 1}`, { type: 'radio', name: q.id, value: o, required: true }), h('span', {}, o)))))), h('button#submit.primary', {}, '提交答案'));
    const box = h('section.sheet', {}, h('h1', {}, '根据文章回答'), form);
    show(box); reveal(box); scrollTo(0, 0);
  }
  show(h('article.sheet.reading', {}, h('h1', {}, spec.title), h('p.fine', {}, '读完后有三个问题，答题时不能再看文章。'), parts, h('button#to-quiz.primary', { type: 'button', onclick: quiz }, '读完了，去答题')));
})();
