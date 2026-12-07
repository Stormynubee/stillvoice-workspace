export function createMicrophoneLease() {
  let owner;
  return {
    acquire(label = 'microphone') {
      if (owner) return null;
      const token = { id: Symbol(), label };
      owner = token;
      return () => {
        if (owner === token) owner = undefined;
      };
    },
    isBusy() { return Boolean(owner); },
    isOwnedBy(label) { return owner?.label === label; },
    currentOwner() { return owner?.label ?? null; },
  };
}
