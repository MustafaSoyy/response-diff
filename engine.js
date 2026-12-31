'use strict';
// A path is a union of observed types. Keep the number of parent objects
// separately so a field lost from only some array items is visible too.
function profile(value) {
  const paths = new Map();
  function visit(item, path, depth) {
    if (depth > 100) throw new Error('Maximum depth is 100');
    const kind = item === null ? 'null' : Array.isArray(item) ? 'array' : typeof item;
    if (!['null','array','object','string','number','boolean'].includes(kind) || (kind === 'number' && !Number.isFinite(item)))
      throw new TypeError('Expected a JSON-compatible value');
    if (!paths.has(path)) paths.set(path, { types: new Set(), seen: 0, objects: 0 });
    const entry = paths.get(path);
    entry.types.add(kind);
    entry.seen++;
    if (kind === 'array') {
      for (const child of item) visit(child, path + '/*', depth + 1);
    } else if (kind === 'object') {
      if (Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null)
        throw new TypeError('Expected a JSON object');
      entry.objects++;
      for (const [key, child] of Object.entries(item)) {
        const token = key.replaceAll('~', '~0').replaceAll('/', '~1').replaceAll('*', '~2');
        visit(child, path + '/' + token, depth + 1);
      }
    }
  }
  visit(value, '', 0);
  return paths;
}

function compare(before, after) {
  const left = profile(before), right = profile(after);
  const changes = [];
  const labels = entry => entry ? [...entry.types].sort().join(' | ') : '—';
  for (const path of new Set([...left.keys(), ...right.keys()])) {
    const old = left.get(path), next = right.get(path);
    const parent = path.slice(0, path.lastIndexOf('/'));
    const emit = (risk, reason) => changes.push({risk, path, reason, before: labels(old), after: labels(next)});
    if (!old || !next) {
      // Suppress descendants of a wholly added or removed subtree.
      if (!left.has(parent) || !right.has(parent)) continue;
      if (path.endsWith('/*')) emit('review', 'Array sample changed emptiness');
      else if (old) emit('risk', 'Field missing');
      else emit('added', 'New field');
    } else {
      if (labels(old) !== labels(next)) emit('risk', 'Observed types changed');
      if (path && !path.endsWith('/*')) {
        const oldParents = left.get(parent).objects;
        const newParents = right.get(parent).objects;
        if (next.seen * oldParents < old.seen * newParents) {
          changes.push({
            risk: 'review', path, reason: 'Missing in some objects',
            before: labels(old), after: labels(next),
            coverage: {
              before: {present: old.seen, total: oldParents},
              after: {present: next.seen, total: newParents}
            }
          });
        }
      }
    }
  }
  return {paths: left.size, compared: right.size, risks: changes.filter(c => c.risk === 'risk').length, changes};
}

if (typeof module !== 'undefined') {
  module.exports = {compare};
  if (require.main === module) {
    try {
      const read = file => JSON.parse(require('node:fs').readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      const args = process.argv.slice(2);
      const strict = args[0] === '--fail-on-review';
      if (strict) args.shift();
      if (args.length !== 2) throw Error('Expected two files');
      const result = compare(read(args[0]), read(args[1]));
      console.log(JSON.stringify(result, null, 2));
      process.exitCode = (result.risks || (strict && result.changes.some(c => c.risk === 'review'))) ? 1 : 0;
    } catch {
      console.error('Provide two valid JSON files with depth <= 100: node engine.js [--fail-on-review] old.json new.json');
      process.exitCode = 2;
    }
  }
}
