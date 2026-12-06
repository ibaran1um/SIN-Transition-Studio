export function buildSegmented(container, items, getActive, onPick) {
  container.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.textContent = it.label;
    b.dataset.value = it.value;
    b.addEventListener('click', () => onPick(it.value));
    container.appendChild(b);
  }
  return () => container.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.value === String(getActive())));
}
