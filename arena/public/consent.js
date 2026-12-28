// Only the visitor's clock is read, so that later times can be given from the start of the session.
document.querySelector('form.consent')?.addEventListener('submit', () => { document.getElementById('client-epoch').value = String(performance.timeOrigin + performance.now()); });
