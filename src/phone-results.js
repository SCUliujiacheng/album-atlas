import { icon } from './phone-icons.js';

// This selection is separate from filing. Nothing is preselected and closing
// the dialog discards its state. Only visible, readable review rows qualify.
export function chooseKept({ rows, t, el, save }) {
  const dialog = el('dialog', '', 'keep-review');
  const title = t('已核对，留在原位', 'Keep in place');
  dialog.setAttribute('aria-label', title);
  const header = el('div', '', 'keep-toolbar');
  const close = el('button', t('取消', 'Cancel'), 'small-action');
  close.onclick = () => dialog.close();
  header.append(el('h3', title), close);
  const grid = el('div', '', 'keep-grid');
  const all = el('button', '', 'small-action');
  all.id = 'keep-all';
  const submit = el('button', '', 'button primary');
  submit.id = 'confirm-keep';
  const selected = new Set();
  function update() {
    const n = selected.size;
    submit.disabled = !n;
    submit.textContent = t('确认留在原位 · ' + n + ' 张', 'Keep in place · ' + n);
    all.textContent = n === rows.length ? t('取消全选', 'Deselect all') : t('本页全选', 'Select page');
    for (const [i, tile] of [...grid.children].entries()) {
      tile.setAttribute('aria-pressed', String(selected.has(rows[i].id)));
    }
  }
  for (const row of rows) {
    const tile = el('button');
    const name = (row.path || '') + row.name;
    tile.setAttribute('aria-label', name);
    tile.title = name;
    const img = el('img');
    img.src = row.thumb;
    img.alt = '';
    tile.append(img);
    tile.onclick = () => {
      if (!selected.delete(row.id)) selected.add(row.id);
      update();
    };
    grid.append(tile);
  }
  all.onclick = () => {
    if (selected.size === rows.length) selected.clear();
    else for (const row of rows) selected.add(row.id);
    update();
  };
  submit.onclick = () => {
    if (!dialog.open || !selected.size) return;
    dialog.close();
    save([...selected]);
  };
  const footer = el('div', '', 'keep-toolbar');
  footer.append(all, submit);
  dialog.append(header, el('p', t('选中的照片将移出待确认。原文件不变，可在整理范围中重新加入。',
    'Selected photos leave review. Files stay unchanged. Return them to review from the album screen.'), 'note'), grid, footer);
  update();
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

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

  function thumbnail(r) {
    const view = el('button', '', 'inspect');
    view.type = 'button';
    view.disabled = busy;
    view.setAttribute('aria-label', t('放大查看 ', 'Inspect ') + r.name);
    view.onclick = () => inspect(r);
    const img = el('img');
    img.src = r.thumb;
    img.alt = '';
    view.append(img);
    return view;
  }

  // An explicit individual choice, including "Unchanged", leaves the group.
  function choose(r, path) {
    delete r.groupChoice;
    r.choice = path;
    r.edited = true;
    update();
  }

  const groups = new Map();
  for (const r of results) {
    const path = r.suggestion;
    if (!path || !targets.includes(path) || r.strength !== 'similar' || !r.thumb ||
        r.unreadable || r.conflict || r.applied || r.target) continue;
    if (r.groupChoice !== path && (r.edited || r.choice)) continue;
    if (r.choice && r.choice !== path) continue;
    if (!groups.has(path)) groups.set(path, []);
    groups.get(path).push(r);
  }
  const review = el('div', '', 'album-review');
  for (const [path, rows] of groups) {
    if (rows.length < 2) continue;
    const selected = rows.every(r => r.choice === path);
    const group = el('div', '', 'review-group');
    const heading = el('div', '', 'group-heading');
    const name = albumLabel(path);
    const count = rows.length + t(' 张', ' photos');
    const toggle = el('button', selected ? t('取消整组', 'Deselect group') : t('选择整组', 'Select group'), 'group-toggle');
    toggle.type = 'button';
    toggle.disabled = busy;
    toggle.setAttribute('aria-label', toggle.textContent + ' · ' + name + ' · ' + count);
    toggle.setAttribute('aria-pressed', String(selected));
    toggle.onclick = () => {
      for (const r of rows) {
        r.choice = selected ? '' : path;
        r.edited = !selected;
        if (selected) delete r.groupChoice;
        else r.groupChoice = path;
      }
      update();
    };
    heading.append(el('strong', name), el('span', count), toggle);
    const grid = el('div', '', 'group-photos');
    grid.append(...rows.map(thumbnail));
    group.append(heading, grid);
    review.append(group);
  }
  if (review.childElementCount) {
    review.prepend(el('h3', t('按相册核对', 'Review by album')), el('p',
      t('点照片对照样片。整组选择后，仍需确认才会分配。',
        'Tap to compare with an example. Selecting a group only marks photos. Confirm to file.'), 'note'));
    panel.append(review);
  }

  const list = el('div', '', 'photo-list');
  panel.append(list);
  for (const r of results) {
    const row = el('div', '', 'album-row photo-row');
    row.append(r.thumb ? thumbnail(r) : icon('album'));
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
          pick.onclick = () => choose(r, r.suggestion);
          body.append(pick);
        } else body.append(el('small', why, r.strength === 'strong' ? 'match-strong' : 'match-weak'));
      }
      const select = el('select');
      select.setAttribute('aria-label', t('指定相册 ', 'File manually ') + r.name);
      select.add(new Option(t('暂不分配', 'Skip for now'), ''));
      const paths = new Set([r.suggestion, r.alternative, ...targets]);
      for (const path of paths) if (targets.includes(path)) select.add(new Option(albumLabel(path), path));
      select.value = r.choice || '';
      select.disabled = busy;
      select.onchange = () => choose(r, select.value);
      body.append(select);
    }
    list.append(row);
  }
}
