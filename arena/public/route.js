// Tries the direct entry before the first page. The request carries no cookie and is not recorded.
(async () => {
  'use strict';
  const box = document.getElementById('route'), { ping, to } = box.dataset;
  const reached = await fetch(ping, { mode: 'cors', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(4000) }).then(r => r.ok, () => false);
  if (reached) location.replace(to);
  else { document.getElementById('route-state').textContent = box.dataset.fallback; box.querySelector('form').submit(); }
})();
