export const explorerKey = 'fileExplorer'

export function explorerData(value) {
  const folders = Array.isArray(value?.folders) ? value.folders.filter(folder =>
    typeof folder?.id === 'string' && folder.id && typeof folder.name === 'string' &&
    (folder.parentId === null || typeof folder.parentId === 'string')) : []
  const ids = new Set(folders.map(folder => folder.id))
  const places = Object.fromEntries(Object.entries(value?.places ?? {}).filter(([, id]) => ids.has(id)))
  return { folders, places }
}

export function folderTrail(folders, id) {
  const byId = new Map(folders.map(folder => [folder.id, folder]))
  const trail = []
  const seen = new Set()
  let folder = byId.get(id)
  while (folder && !seen.has(folder.id)) {
    seen.add(folder.id)
    trail.push(folder)
    folder = byId.get(folder.parentId)
  }
  return trail.reverse()
}

export function deviceTree(files) {
  const firstPath = files[0]?.webkitRelativePath?.split('/') ?? []
  const root = { name: firstPath[0], children: new Map(), entries: [] }
  for (const file of files) {
    const [base, ...path] = file.webkitRelativePath.split('/')
    if (base !== root.name || !path.length) continue
    let folder = root
    for (const name of path.slice(0, -1)) {
      if (!folder.children.has(name)) folder.children.set(name, { name, children: new Map(), entries: [] })
      folder = folder.children.get(name)
    }
    folder.entries.push(file)
  }
  return root.name ? root : null
}
