// Only select membership. Vitest keeps its own project ordering, isolation and workers.
export function distribute(files, count, weights) {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('Invalid shard count');
  const groups = Array.from({length: count}, () => ({ cost: 0, files: [] }));
  const ranked = files.map(file => {
    const key = file.project + ':' + file.path;
    const cost = weights.files[key] ?? weights.defaults[file.project];
    if (!Number.isFinite(cost) || cost <= 0) throw new Error('Invalid Vitest weight for ' + key);
    return { key, cost, file };
  });
  // Discovery order and locale can differ across runners. Every runner must get the same partition.
  ranked.sort((a, b) => b.cost - a.cost || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const { file, cost } of ranked) {
    const target = groups.reduce((a, b) => a.cost <= b.cost ? a : b);
    target.files.push(file);
    target.cost += cost;
  }
  return groups.map(group => group.files);
}
