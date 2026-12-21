// Keep only references to trash rows so a large deletion does not duplicate text.
export function trashBatch(data, scope, keys, time = new Date().toISOString()) {
  if (!scope) throw Error('请先打开聊天');
  const ui = data.archiveUI || {};
  const trash = { ...ui.trash };
  const deletedKeys = { ...data.deletedKeys };
  const removed = [];
  for (const key of keys) {
    const row = data.records?.[key];
    if (!row || deletedKeys[key]) continue;
    trash[key] = { ...row, deletedAt: time };
    deletedKeys[key] = true;
    removed.push(key);
  }
  if (!removed.length) throw Error('所选摘要已变化，请重新选择');
  const batches = [{ scope, time, keys: removed }, ...(ui.batches || [])].slice(0, 10);
  return { ...data, deletedKeys, archiveUI: { ...ui, trash, batches } };
}

export function availableBatches(data, scope) {
  const ui = data.archiveUI || {};
  return (ui.batches || []).filter(b => b.scope === scope).map(b => ({
    ...b, keys: b.keys.filter(k => data.deletedKeys?.[k] && ui.trash?.[k]?.deletedAt === b.time),
  })).filter(b => b.keys.length);
}

export function recoverBatch(data, scope, batch, verify) {
  if (!scope || batch.scope !== scope) throw Error('聊天已切换，请重新打开剧情档案');
  const ui = data.archiveUI || {};
  const trash = { ...ui.trash };
  const deletedKeys = { ...data.deletedKeys };
  const records = { ...data.records };
  const restored = [];
  for (const key of batch.keys) {
    const row = trash[key];
    if (!row || !deletedKeys[key] || row.deletedAt !== batch.time || !verify(row.sourceMessage, key)) continue;
    const current = records[key];
    if (current && (current.content !== row.content || current.title !== row.title)) continue;
    const { deletedAt, ...original } = row;
    records[key] = current || original;
    delete trash[key];
    delete deletedKeys[key];
    restored.push(key);
  }
  return { restored, next: { ...data, records, deletedKeys, archiveUI: { ...ui, trash } } };
}
