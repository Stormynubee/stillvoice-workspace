export const MAX_VOICE_TARGETS = 24;

export const viewVoiceActions = new Set([
  'show-numbers', 'hide-numbers', 'select-number', 'scroll', 'reader-page', 'go-back',
]);

export function createNumberedNavigation() {
  let generation = 0;
  let current = null;
  function clear() {
    if (!current) return;
    generation += 1;
    current = null;
  }
  return {
    get generation() { return generation; },
    clear,
    show(scope, items) {
      const ids = new Set();
      const targets = items.filter(item => {
        if (!item.id || ids.has(item.id)) return false;
        ids.add(item.id);
        return true;
      }).slice(0, MAX_VOICE_TARGETS).map((item, index) => ({ ...item, number: index + 1 }));
      generation += 1;
      current = targets.length ? { scope, targets } : null;
      return targets;
    },
    take(scope, version, number, available) {
      if (!current || current.scope !== scope || generation !== version || !Number.isInteger(number)) return null;
      const target = current.targets[number - 1];
      if (!target || !available(target)) return null;
      clear();
      return target;
    },
  };
}
