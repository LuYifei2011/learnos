// The serialized journal holds only the small crop. Page copies share its
// decoded image until the last reference to this exercise goes away.
const images = new WeakMap()

export async function prepareExcerpt(excerpt) {
  if (images.has(excerpt)) return
  const image = new Image()
  image.src = excerpt.image
  await image.decode()
  images.set(excerpt, image)
}

export function prepareExcerpts(events) {
  return Promise.all(events.filter(e => e.tool === 'excerpt').map(e => prepareExcerpt(e.excerpt)))
}

export function excerptImage(excerpt) {
  return images.get(excerpt)
}
