// Drag and drop to reorder a list, with a mouse or a finger (the same as in Potluck).
// One grabs the ⠿ handle; with the keyboard, the handle moves the row with the up and down arrows.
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
      done();
      g.focus();
    };
    g.onpointerdown = e => {
      e.preventDefault(); // listens on the window: moving the row in the page would lose the pointer capture
      const startY = e.clientY,
        start = row.offsetTop,
        before = rows()
          .map(r => r.dataset.wid)
          .join();
      const follow = (ev: PointerEvent) => {
        row.style.transform = `translateY(${ev.clientY - startY - (row.offsetTop - start)}px)`;
      };
      row.classList.add('dragging');
      document.body.classList.add('sorting');
      const move = (ev: PointerEvent) => {
        // The row follows the pointer; it changes places when it passes the middle of a neighbour.
        follow(ev);
        const others = rows().filter(o => o !== row);
        if (!others.length) return;
        const next = others.find(o => {
          const r = o.getBoundingClientRect();
          return ev.clientY < r.top + r.height / 2;
        });
        if (next ? row.nextElementSibling !== next : row !== others.at(-1)?.nextElementSibling) {
          next ? box.insertBefore(row, next) : others.at(-1)!.after(row);
          follow(ev);
        }
      };
      const up = () => {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', up);
        row.classList.remove('dragging');
        row.style.transform = '';
        document.body.classList.remove('sorting');
        if (
          rows()
            .map(r => r.dataset.wid)
            .join() !== before
        )
          done();
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
    };
  });
}
