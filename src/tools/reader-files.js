import { addRecords, filesChanged, newId } from './tool-shared.js'

export const readerFileAccept = '.txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf'
export const readerSource = 'readerSource'
const formats = new Set(['txt', 'md', 'markdown', 'pdf'])
const mebibyte = 1024 * 1024

export function readerFormat(name) {
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase()
  return formats.has(extension) ? extension : null
}

export async function importReaderFiles(files) {
  const createdAt = Date.now()
  const records = files.map(file => {
    const format = readerFormat(file.name)
    if (!format || file.size > mebibyte * (format === 'pdf' ? 20 : 2)) {
      throw new Error('Choose TXT or Markdown files up to 2 MB each, or PDF files up to 20 MB each.')
    }
    return { id: newId(), name: file.name, format, blob: file, createdAt }
  })
  await addRecords('documents', records)
  if (records.length) filesChanged('documents')
  return records
}
