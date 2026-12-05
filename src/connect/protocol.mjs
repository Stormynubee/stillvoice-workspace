export function commandMatchesDocument(command, snapshot) {
  if (command.action !== 'insert' && command.action !== 'undo' && command.action !== 'readBack') return true;
  if (!snapshot || command.documentId !== snapshot.documentId || command.baseRevision !== snapshot.revision) return false;
  return command.action !== 'insert' || (
    command.selectionStart === snapshot.selectionStart && command.selectionEnd === snapshot.selectionEnd
  );
}

export function companionUrl(base, inviteToken) {
  const url = new URL('/phone', base);
  if (inviteToken) url.hash = new URLSearchParams({ pair: inviteToken }).toString();
  return url.toString();
}

export async function pairRequest(route, body = {}, token) {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 4500);
  try {
    const response = await fetch('/api/pair/' + route, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      credentials: 'omit',
      body: JSON.stringify(body),
      signal: abort.signal,
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) throw new Error(result?.error ?? 'offline');
    return result;
  } finally {
    clearTimeout(timeout);
  }
}

const errors = {
  command_expired: 'The PC did not receive that action in time. Try again.',
  command_failed: 'The PC could not complete that action.',
  command_pending: 'The PC is still working on the previous action.',
  forbidden_origin: 'Open the workspace at its local address to pair.',
  host_must_be_local: 'Create the pairing invitation on the host PC.',
  invalid_or_expired_code: 'That code is unavailable. Generate a new code on the PC.',
  invalid_text: 'Enter up to 1,500 characters to send.',
  not_approved: 'Approve this device on the host PC first.',
  readback_unavailable: 'Read-aloud needs text and an installed local voice on the PC.',
  no_pending_request: 'That pairing request has expired. Create a new invitation.',
  offline: 'The PC cannot be reached. Check that both devices are on the same network.',
  session_closed: 'The session has ended. Pair again when you’re ready.',
  stale_document: 'The document or cursor changed on the PC. Review it and try again.',
  too_many_attempts: 'Too many attempts. Wait a minute and ask the PC for a new code.',
  too_many_sessions: 'Too many pairing sessions are open. Close an older session or wait for it to expire.',
  unavailable: 'That action is unavailable in the current PC app.',
};

export function pairingError(code) {
  return errors[code] ?? errors.offline;
}
