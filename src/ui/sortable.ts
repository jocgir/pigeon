// Glisser-déposer pour réordonner une liste, à la souris comme au doigt (le même que dans Potluck).
// On attrape la poignée ⠿ ; au clavier, la poignée déplace la ligne avec les flèches haut et bas.
export function sortable(box: HTMLElement, rowSel: string, onDrop: (ids: string[]) => void): void {
  const rows = () => [...box.querySelectorAll<HTMLElement>(rowSel)];
  const done = () => onDrop(rows().map(r => r.dataset.wid as string));
  box.querySelectorAll<HTMLElement>('.grip').forEach(g => {
    const row = g.closest<HTMLElement>(rowSel)!;
    g.onkeydown = e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const sib = e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
      if (!sib) return;
      e.key === 'ArrowUp' ? box.insertBefore(row, sib) : box.insertBefore(sib, row);
      done(); g.focus();
    };
    g.onpointerdown = e => {
      e.preventDefault(); // écoute sur la fenêtre : déplacer la ligne dans la page ferait perdre la capture du pointeur
      const startY = e.clientY, start = row.offsetTop, before = rows().map(r => r.dataset.wid).join();
      const follow = (ev: PointerEvent) => { row.style.transform = `translateY(${ev.clientY - startY - (row.offsetTop - start)}px)`; };
      row.classList.add('dragging'); document.body.classList.add('sorting');
      const move = (ev: PointerEvent) => {
        // La ligne suit le pointeur ; elle change de place quand elle dépasse le milieu d'une voisine.
        follow(ev);
        const others = rows().filter(o => o !== row); if (!others.length) return;
        const next = others.find(o => { const r = o.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
        if (next ? row.nextElementSibling !== next : row !== others.at(-1)?.nextElementSibling) {
          next ? box.insertBefore(row, next) : others.at(-1)!.after(row);
          follow(ev);
        }
      };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
        row.classList.remove('dragging'); row.style.transform = ''; document.body.classList.remove('sorting');
        if (rows().map(r => r.dataset.wid).join() !== before) done();
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    };
  });
}
