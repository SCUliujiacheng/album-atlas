import { icon } from './phone-icons.js';

// Nothing outside the current panel owns preview thumbnails. Release the modal
// when closed so a later scan cannot reopen images from the previous selection.
export function renderPhotos({ panel, results, targets, albumLabel, t, el, busy, update }) {
  function inspect(row) {
    const dialog = el('dialog', '', 'inspect-photo');
    const close = el('button', t('关闭', 'Close'), 'button quiet');
    close.onclick = () => dialog.close();
    dialog.setAttribute('aria-label', row.name);
    dialog.append(close);
    for (const [src, title] of [[row.thumb, (row.path || '') + row.name],
      [row.example, t('最相似的样片 · ', 'Closest example · ') + (row.suggestion ? albumLabel(row.suggestion) : '')]]) {
      if (!src) continue;
      const image = el('img');
      image.src = src;
      image.alt = title;
      dialog.append(image, el('p', title));
    }
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }

  const list = el('div', '', 'photo-list');
  panel.append(list);
  for (const r of results) {
    const row = el('div', '', 'album-row photo-row');
    if (r.thumb) {
      const view = el('button', '', 'inspect');
      view.type = 'button';
      view.disabled = busy;
      view.setAttribute('aria-label', t('放大查看 ', 'Inspect ') + r.name);
      view.onclick = () => inspect(r);
      const img = el('img');
      img.src = r.thumb;
      img.alt = '';
      view.append(img);
      row.append(view);
    } else row.append(icon('album'));
    const body = el('div', '', 'photo-meta');
    const title = el('span', r.name, 'photo-name');
    title.title = r.name;
    body.append(title);
    row.append(body);
    if (r.unreadable) body.append(el('strong', t('无法读取', 'Unreadable')));
    else if (r.applied) {
      body.append(el('strong', (r.moved ? t('已移动至 ', 'Moved to ') : t('已复制到 ', 'Copied to ')) + albumLabel(r.target)));
    } else {
      if (r.conflict) body.append(el('small', t('重名或写入冲突', 'Name or write conflict')));
      else if (r.suggestion) {
        const name = albumLabel(r.suggestion);
        const why = r.strength === 'strong' ? t('建议 · ', 'Suggested · ') + name
          : r.strength === 'similar' ? t('相似，待核对 · ', 'Similar · ') + name
          : r.alternative ? t('难以区分 · ', 'Close call · ') + name + ' / ' + albumLabel(r.alternative)
          : t('匹配较弱，请手动选择', 'Weak match. Choose manually.');
        if (r.strength === 'similar' && !r.choice) {
          const pick = el('button', why + ' ＋', 'suggest-album');
          pick.type = 'button';
          pick.disabled = busy;
          pick.onclick = () => {
            r.choice = r.suggestion;
            r.edited = true;
            update();
          };
          body.append(pick);
        } else body.append(el('small', why, r.strength === 'strong' ? 'match-strong' : 'match-weak'));
      }
      const select = el('select');
      select.setAttribute('aria-label', t('指定相册 ', 'File manually ') + r.name);
      select.add(new Option(t('留在原位', 'Unchanged'), ''));
      const paths = new Set([r.suggestion, r.alternative, ...targets]);
      for (const path of paths) if (targets.includes(path)) select.add(new Option(albumLabel(path), path));
      select.value = r.choice || '';
      select.disabled = busy;
      select.onchange = () => {
        r.choice = select.value;
        r.edited = true;
        update();
      };
      body.append(select);
    }
    list.append(row);
  }
}
