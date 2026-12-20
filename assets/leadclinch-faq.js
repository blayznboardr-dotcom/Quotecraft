(() => {
  const form = document.getElementById('faq-search');
  const input = document.getElementById('faq-query');
  const status = document.getElementById('faq-status');
  const clear = document.getElementById('faq-clear');
  const groups = [...document.querySelectorAll('.faq-group')];
  if (!form || !input || !status || !clear || !groups.length) return;
  form.hidden = false;
  function filter() {
    const search = input.value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    let total = 0;
    for (const group of groups) {
      let count = 0;
      for (const item of group.querySelectorAll('.faq-item')) {
        const text = item.textContent.toLocaleLowerCase();
        const show = search.every(word => text.includes(word));
        item.hidden = !show;
        if (show) count++;
      }
      group.hidden = count === 0;
      total += count;
    }
    status.textContent = search.length ? (total ? total + (total === 1 ? ' question found.' : ' questions found.') : 'No matching questions. Try a different search or contact support.') : '';
  }
  input.addEventListener('input', filter);
  clear.addEventListener('click', () => { input.value = ''; filter(); input.focus(); });
  document.querySelectorAll('.section-nav a[href^="#"]').forEach(a => {
    a.addEventListener('click', () => { if (input.value.trim()) { input.value = ''; filter(); } });
  });
})();
