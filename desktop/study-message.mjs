export function typedStudyRequest(text, id) {
  const separated = /^(Ask:[^\r\n]+)\r?\nNote:\s*([\s\S]+)$/i.exec(text);
  return { v: 1, type: id ? 'replace' : 'propose', ...(id ? { id } : {}),
    text: separated ? separated[1] : text, ...(separated ? { note: separated[2] } : {}) };
}

export const studyReceiptMessages = new Set([
  'Opened write.', 'Opened study.', 'Opened focus.', 'Focus started.', 'Focus paused.', 'Focus resumed.',
  'Study task saved.', 'Low-stim is on.', 'Low-stim is off.',
  ...['Note saved.', 'Note and linked Study task saved.'].flatMap(message => [
    message, `${message} Focus started.`, `${message} The focus timer was not changed.`,
    `${message} The focus timer could not be saved.`,
  ]),
]);
