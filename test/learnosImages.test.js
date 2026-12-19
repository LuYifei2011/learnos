import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanEngine, imageTag, revisionLabel, unusedImages } from '../scripts/learnos-images.mjs'

const current = 'a'.repeat(40), prior = 'b'.repeat(40), other = 'c'.repeat(40)
const image = (revision, Id = revision) => ({
  Id, RepoTags: [imageTag(revision)], Labels: { [revisionLabel]: revision },
})

test('cleanup requires a matching LearnOS git tag, image revision and ancestor commit', () => {
  const ancestors = new Set([prior])
  const images = [
    image(current), image(other), image(prior),
    { ...image(prior, 'different-app'), RepoTags: ['elsewhere/learnos:git-' + prior] },
    { ...image(prior, 'manual'), RepoTags: ['local/learnos:latest'] },
    { ...image(prior, 'no-label'), Labels: null },
    { ...image(prior, 'mismatch'), RepoTags: [imageTag(other)] },
    { ...image(prior, 'untagged'), RepoTags: null },
  ]
  assert.deepEqual([...unusedImages({ images, containers: [] }, current, ancestors)], [[imageTag(prior), prior]])
  const aliased = [image(current), image(prior, current)]
  assert.equal(unusedImages({ images: aliased, containers: [] }, current, ancestors).size, 0)
})

test('cleanup rechecks IDs and references before removing each tag, including stopped containers', async () => {
  const ancestors = new Set([prior, other])
  const initial = { images: [image(prior), image(other)], containers: [] }
  const changed = {
    images: [image(prior, 'rebuilt'), image(other)],
    containers: [{ Image: 'saved-alias', ImageID: other, State: 'exited' }],
  }
  const snapshots = [initial, changed, changed]
  const engine = {
    inventory: () => snapshots.shift(),
    remove: tag => assert.fail('unexpected removal of ' + tag),
  }
  assert.equal(await cleanEngine(engine, current, ancestors), 0)
  const containers = [{ Image: imageTag(prior), ImageID: 'original' }]
  assert.equal(unusedImages({ ...initial, containers }, current, ancestors).has(imageTag(prior)), false)
})
