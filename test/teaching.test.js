import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, withBank } from '../fixtures/server.js'
import { boardActions } from '../server/teaching.js'

test('auxiliary lines stay within the referenced drawing', () => {
  const maps = new Map([[1, new Map([['R1', [20, 40, 260, 260]]])]])
  const altitude = {
    type: 'path',
    anchor: 'R1',
    points: [
      [0.5, 0],
      [0.5, 1],
    ],
    dashed: true,
  }
  const board = boardActions(
    [
      altitude,
      { ...altitude, anchor: 'R99' },
      {
        ...altitude,
        points: [
          [0.5, 0],
          [0.5, 1.2],
        ],
      },
    ],
    { page: 1, counts: new Map([[1, 9]]), maps }
  )
  assert.equal(board.length, 1)
  assert.deepEqual(board[0].anchor, [20, 40, 260, 260])
  assert.deepEqual(board[0].points, altitude.points)
})

test('a board follows the shared ink version from a hint through grading and private follow-up', async (t) => {
  const steps = [{ type: 'write', text: '先比较两式。' }]
  const label = { type: 'label', anchor: { region: 'R1', span: [0.2, 0.6] }, text: '分母' }
  const inputs = []
  let response
  const { client } = await setup(t, () => ({
    ask: (_, { prompt, images }) => {
      inputs.push({ ...JSON.parse(prompt), images })
      return JSON.stringify(response)
    },
  }))
  const user = client()
  const space = (await withBank(user)).spaces[0].id
  const { item, session } = await user('/study/' + space, { config: { kind: '单选题' } })
  const path = '/items/' + item.id
  const ask = async (options = {}) =>
    (
      await user(path + '/chat', {
        message: '请帮我看看下一步',
        requestId: 'hint' + inputs.length,
        includeDraft: true,
        ...options,
      })
    ).at(-1)
  response = { reply: '先看右边。', board: [label, ...steps] }
  const empty = await ask()
  assert.deepEqual(
    empty.board.map((e) => [e.type, e.count]),
    [['write', 0]]
  )

  const ink = {
    type: 'stroke',
    layer: 'draft',
    tool: 'pen',
    page: 1,
    at: 10,
    width: 640,
    height: 480,
    size: 2,
    color: '#000000',
    points: [
      [55, 20, 0.7, 0],
      [190, 30, 0.5, 5],
    ],
  }
  const { revision } = await user(
    path,
    { state: item.state, events: [ink], revision: item.revision, saveId: 'ink' },
    'PUT'
  )
  const regions = [
    [10, 10, 110, 40, 55, 20],
    [160, 10, 200, 40, 190, 30],
  ]
  const frame = {
    layer: 'draft',
    page: 1,
    at: 10,
    count: 1,
    final: true,
    draftMap: { regions },
    url: 'data:image/png;base64,AQ==',
  }
  response = {
    reply: '先找公分母。',
    board: [label, { ...label, page: 2 }, { type: 'connect', anchor: 'R1', to: 'R99' }],
  }
  assert.equal((await ask({ captures: [{ ...frame, count: 0 }] })).board, undefined)
  const hint = await ask({ captures: [frame] })
  assert.equal(hint.board.length, 1)
  assert.deepEqual(hint.board[0].anchor, [30, 10, 70, 40])
  assert.equal(hint.board[0].count, 1)
  assert.deepEqual(inputs.at(-1).previousBoard, [])
  assert.equal(inputs.at(-1).chat[0].previousTeaching, steps[0].text)

  // Another device may assign different region numbers to the same strokes.
  const captures = [{ ...frame, draftMap: { regions: regions.toReversed() } }]
  const connect = {
    type: 'connect',
    anchor: { region: 'R2', span: [0.2, 0.6] },
    to: 'R1',
    side: 'below',
    text: '同乘',
  }
  response = {
    correct: false,
    reasoningValid: false,
    mastery: 'review',
    feedback: '检查分母。',
    board: [connect, { ...connect, anchor: { region: 'R2', span: [0.5, 1.4] } }],
    annotations: [{ page: 1, type: 'note', region: 'R1', text: '重复' }],
    work: ['重复'],
  }
  const { result } = (await user(path + '/grade', { revision, captures })).item
  assert.equal(inputs.at(-1).previousBoard[0].anchor.region, 'R2')
  assert.equal(result.board.length, 1)
  assert.deepEqual(result.board[0].anchor, hint.board[0].anchor)
  assert.deepEqual(result.board[0].to, [160, 10, 200, 40])
  assert.equal(result.annotations, undefined)
  assert.equal(result.work, undefined)

  response = { reply: '再比较两边的系数。', board: steps, replaceBoard: true }
  const followup = await ask({ captures })
  assert(followup.replaceBoard)
  assert.deepEqual(
    inputs.at(-1).previousBoard.map((e) => e.type),
    ['connect']
  )
  assert.equal((await ask({ includeDraft: false, captures })).board, undefined)
  const privateTurn = inputs.at(-1)
  assert.deepEqual(privateTurn.images, [])
  assert.equal(privateTurn.timeline, undefined)
  assert.equal(privateTurn.previousBoard, undefined)
  assert.equal(privateTurn.result.board, undefined)
  assert(privateTurn.chat.every((p) => !p.board && !p.previousTeaching))
  const saved = (await user('/practice/' + session.id)).item
  assert.deepEqual(saved.result.board, result.board)
  assert.deepEqual(saved.chat.at(-2).board, followup.board)
})
