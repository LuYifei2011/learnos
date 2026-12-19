import assert from 'node:assert/strict'
import test from 'node:test'
import { originalStrokes, selectionView } from '../src/draftOriginal.js'
import { setup } from '../fixtures/server.js'

test('a shared region keeps its exact ink even after edits and reuse of that page slot', () => {
  const mark = { layer: 'draft', type: 'stroke', page: 2, at: 21 }
  const events = [{ ...mark, layer: 'blank' }, { ...mark, type: 'page' }, mark,
    { ...mark, type: 'clear', reset: true }, { ...mark, at: 25 }]
  const region = { page: 2, at: 21, count: 1, left: -300, top: 10000, width: 35, height: 40 }
  assert.deepEqual(originalStrokes(events, region), [mark])
  assert.equal(originalStrokes(events, { ...region, at: 22 }), null)
  assert.equal(originalStrokes(events, { ...region, count: 8 }), null)
  const view = selectionView(region, 400, 300)
  assert.ok(view.scale > 1)
  assert.ok(Math.abs((region.left + region.width / 2 - view.left) * view.scale - 200) < .01)
})

test('recognition checks ownership and sends only the chosen crop, without writing a tutor turn', async t => {
  const requests = []
  const { client } = await setup(t, () => ({ ask(_, input) {
    requests.push(input)
    return 'x^2'
  }}))
  const learner = client(), other = client()
  const { item, session } = await learner('/study/' + (await learner('/me')).spaces[0].id + '/example', {})
  const path = '/items/' + item.id + '/transcribe'
  const crop = { image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', format: 'latex' }
  await other('/me')
  await assert.rejects(other(path, crop), { status: 404 })
  await assert.rejects(learner(path, { ...crop, format: 'invalid' }), { status: 400 })
  await assert.rejects(learner(path, { ...crop, image: 'data:image/png;base64,AA==' }), { status: 400 })
  assert.deepEqual(await learner(path, crop), { text: 'x^2' })
  assert.equal(requests.length, 1)
  assert.deepEqual(requests[0].images, [crop.image])
  assert.ok(!requests[0].prompt.includes(item.question.prompt))
  assert.deepEqual((await learner('/practice/' + session.id)).item.chat, [])
})
