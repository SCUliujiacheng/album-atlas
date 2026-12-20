// A recovery is a new copy operation, separate from undo. Only native-generated
// row numbers and a one-use preview token cross the bridge on confirmation.
export function recoveryPlan(plan) {
  for (const row of plan.rows) row.checked = row.eligible && row.state === 'missing';
  return plan;
}

export function chosenIndices(plan) {
  return plan.rows.flatMap((row, index) => row.eligible && row.checked ? [index] : []);
}

export function renderRecovery({ plan, panel, el, button, t, busy, apply, history }) {
  const completed = !!plan.completed;
  const date = new Date(Number(plan.id)).toLocaleString(t('zh-CN', 'en'), { dateStyle: 'medium', timeStyle: 'short' });
  panel.append(el('h2', completed ? t('恢复结果', 'Recovery results') : t('恢复照片', 'Restore photos')),
    el('p', t('原备份 · ', 'Original backup · ') + date, 'note'));
  const count = state => plan.rows.filter(row => row.state === state).length;
  const overview = el('div', '', 'restore-summary');
  const totals = completed
    ? [[count('restored'), t('已恢复', 'Restored')], [count('changed') + count('failed'), t('未完成', 'Incomplete')],
      [plan.rows.length - count('restored') - count('changed') - count('failed'), t('未选或跳过', 'Skipped')]]
    : [[count('missing'), t('原位缺失', 'Missing')], [count('conflict') + count('alternate') + count('uncertain'), t('可另存', 'Save as copy')],
      [plan.rows.filter(r => !r.eligible).length, t('跳过', 'Skip')]];
  for (const [value, label] of totals) {
    const block = el('div');
    block.append(el('b', String(value)), el('small', label));
    overview.append(block);
  }
  panel.append(overview, el('p', completed
    ? t('已有照片未改动。如有未完成项，请检查权限与空间，再次打开备份核对。', 'Existing photos were preserved. For incomplete items, check access and space and reopen the backup.')
    : t('只预选原位置缺失的照片。另存会放入独立恢复相册。已有照片、分配副本和撤回记录都不会改动。',
      'Only missing originals are preselected. Optional copies go to a separate album. Existing photos, filed copies and undo records stay unchanged.'), 'note'));
  const states = {
    missing: t('补回原位', 'Restore in place'),
    existing: t('已有相同文件', 'Already present'),
    moved: t('原图已移动，返回备份可撤回', 'Original was moved. Use Undo batch'),
    uncertain: t('本机记录无法核实，可另存', 'Local record unavailable. Save a separate copy'),
    damaged: t('本机备份受损，请尝试导出的 ZIP', 'Local copy damaged. Try the exported ZIP'),
    conflict: t('同名文件不同，可另存', 'Name in use. Save a separate copy'),
    alternate: t('原目录不可写，可另存', 'Use a separate album'),
    blocked: t('恢复相册内也有重名文件', 'Conflicting file in recovery album'),
    unsupported: t('格式不支持，请检查原备份', 'Unsupported image. Check the backup'),
    restored: t('已恢复', 'Restored'),
    changed: t('文件状态变化，已跳过', 'Changed since preview. Skipped'),
    failed: t('无法确认写入，请检查相册', 'Could not verify. Check the album'),
  };
  const controls = el('div', '', 'actions');
  const list = el('div', '', 'restore-list');
  const checks = [];
  const confirmButton = button('confirm-recovery', '', apply, 'button primary');
  const update = () => {
    const indices = chosenIndices(plan);
    const bytes = indices.reduce((sum, i) => sum + plan.rows[i].bytes, 0);
    const size = bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MiB' : Math.ceil(bytes / 1024) + ' KiB';
    confirmButton.disabled = busy || !indices.length;
    confirmButton.textContent = indices.length
      ? t('恢复 ' + indices.length + ' 张', 'Restore ' + indices.length) + ' · ' + size
      : t('尚未选择照片', 'No photos selected');
  };
  for (const [i, row] of plan.rows.entries()) {
    const editable = row.eligible && !completed;
    const line = el(editable ? 'label' : 'div', '', 'restore-row');
    if (editable) {
      const input = el('input');
      input.type = 'checkbox';
      input.checked = row.checked;
      input.disabled = busy;
      input.id = 'recover-item-' + i;
      input.onchange = () => { row.checked = input.checked; update(); };
      checks.push({input, row});
      line.append(input);
    }
    if (row.image) {
      const thumb = el('img');
      thumb.alt = '';
      thumb.src = 'data:image/jpeg;base64,' + row.image;
      line.append(thumb);
    }
    const info = el('div');
    const state = completed && row.eligible && !row.checked ? t('未选择', 'Not selected') : states[row.state];
    info.append(el('strong', state), el('span', row.source));
    if (row.dest !== row.source) info.append(el('span', '→ ' + row.dest));
    line.append(info);
    list.append(line);
  }
  if (checks.length) {
    for (const [label, choose] of [[t('只选缺失', 'Missing only'), true], [t('清空选择', 'Clear selection'), false]]) {
      const b = el('button', label, 'small-action');
      b.type = 'button';
      b.disabled = busy;
      b.onclick = () => {
        for (const {input, row} of checks) row.checked = input.checked = choose && row.state === 'missing';
        update();
      };
      controls.append(b);
    }
  }
  controls.append(button('close-recovery', t('返回备份', 'Back to backups'), history));
  panel.append(controls, list);
  if (checks.length) {
    update();
    const bar = el('div', '', 'commit-bar');
    bar.append(confirmButton);
    panel.append(bar);
  }
}
