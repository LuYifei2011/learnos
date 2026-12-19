import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, withBank } from '../fixtures/server.js'
import { boardStages } from '../shared/boardHistory.js'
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

test('a valid complete construction survives missing anchors but untrusted replacement content does not', () => {
  const targets = {
    page: 1, counts: new Map([[1, 9]]), maps: new Map([[1, new Map([['R1', [20, 40, 260, 260]]])]]),
  }
  const construction = {
    type: 'path', anchor: 'R1', points: [[0.5, 0], [0.5, 1]], text: '作高',
    standalone: '从顶点 A 向底边 BC 作高 AD。',
    redraw: {
      type: 'diagram', alt: '三角形及高 AD',
      svg: '<svg viewBox="0 0 100 80"><path d="M50 5L5 75H95Z M50 5V75" fill="none" stroke="black"/></svg>',
    },
  }
  const board = boardActions([
    construction,
    { ...construction, anchor: 'R99' },
    { ...construction, redraw: { type: 'diagram', svg: '<svg onload="alert(1)"/>' } },
    { type: 'connect', anchor: 'R1', to: 'R99', standalone: '$2x=6 \\Rightarrow x=3$' },
    { type: 'label', anchor: 'R99', standalone: '![image](https://example.org)' },
  ], targets)
  assert.equal(board.length, 4)
  assert.equal(board[0].redraw.svg, construction.redraw.svg)
  assert.equal(board[0].standalone, construction.standalone)
  assert.equal(board[1].anchor, undefined)
  assert.equal(board[1].block.svg, construction.redraw.svg)
  assert.equal(board[1].text, construction.standalone)
  assert.equal(board[2].redraw, undefined)
  assert.equal(board[3].type, 'write')
  assert.equal(board[3].text, '$2x=6 \\Rightarrow x=3$')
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
  const intermediate = { ...frame, final: false, url: 'data:image/png;base64,Ag==' }
  const hint = await ask({ captures: [intermediate, frame] })
  assert.deepEqual(inputs.at(-1).images, [frame.url])
  assert.equal(inputs.at(-1).timeline, undefined)
  assert.equal(inputs.at(-1).eventCount, undefined)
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

test('a selected step supplements its exact draft version and keeps board anchors in paper coordinates', async (t) => {
  const calls = []
  const { client } = await setup(t, () => ({
    ask: (_, { prompt, images }) => {
      calls.push({ data: JSON.parse(prompt), images })
      return JSON.stringify({ reply: '请检查这一项。', board: [{ type: 'circle', anchor: 'R2' }] })
    },
  }))
  const user = client()
  const space = (await withBank(user)).spaces[0].id
  const { item } = await user('/study/' + space, { config: { kind: '单选题' } })
  const path = '/items/' + item.id
  const stroke = {
    layer: 'draft', page: 2, at: 35, type: 'stroke', tool: 'pen', color: '#000000', size: 2,
    width: 320, height: 480, paperX: -120, paperY: 0, points: [[20, 10, 1, 0], [40, 10, 1, 5]],
  }
  const { revision } = await user(path, {
    revision: item.revision, state: item.state, saveId: 'ink', events: [stroke],
  }, 'PUT')
  const frame = {
    layer: 'draft', page: 2, count: 1, at: 35, final: true, url: 'data:image/jpeg;base64,AQ==',
    draftMap: { regions: [[0, 5, 50, 15, 25, 8], [-102, 8, -78, 12, -98, 9]] },
  }
  const area = { page: 2, count: 1, at: 35, left: -110, top: 0, width: 46, height: 30 }
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const ask = (options = {}) => user(path + '/chat', {
    requestId: 'step', includeDraft: true, draftPage: 2, captures: [frame], draftSelection: { ...area, image }, ...options,
  })
  await assert.rejects(ask({ includeDraft: false }), { status: 400 })
  await assert.rejects(ask({ draftPage: 1 }), { status: 400 })
  await assert.rejects(ask({ draftSelection: { ...area, image: frame.url } }), { status: 400 })
  await assert.rejects(ask({ captures: [] }), { status: 409 })
  const chat = await ask()
  assert.deepEqual(calls[0].images, [frame.url, image])
  assert.deepEqual(calls[0].data.imageOrder, [{ layer: 'draft', page: 2, final: true }, { layer: 'draftSelection', page: 2 }])
  assert.deepEqual(calls[0].data.draftSelection, { page: 2, regions: ['R2'] })
  assert.deepEqual(chat[0].draftSelection, area)
  assert.deepEqual(chat[0].board[0].anchor, [-102, 8, -78, 12])
  assert.equal(chat[0].board[0].page, 2)
  // A PencilKit edit can share the previous edit's timestamp.
  await user(path, { revision, state: item.state, events: [stroke], saveId: 'more' }, 'PUT')
  assert.deepEqual(await ask(), chat)
  await assert.rejects(ask({ requestId: 'stale' }), { status: 409 })
  assert.equal(calls.length, 1)
  await user(path + '/chat', { requestId: 'private', includeDraft: false, message: '再提示一下。' })
  assert.deepEqual(calls[1].images, [])
  assert.equal(calls[1].data.chat[0].draftSelection, undefined)
})

test('the cause can be reviewed before the related corrections, derivation and final result', () => {
  const maps = new Map([
    [
      1,
      new Map([
        ['R1', [10, 20, 40, 50]],
        ['R2', [80, 20, 120, 50]],
      ]),
    ],
  ])
  const board = boardActions(
    [
      { type: 'circle', anchor: 'R1', role: 'root', text: '对照上式' },
      { type: 'strike', anchor: 'R2', role: 'consequence', text: '氧化剂' },
      {
        type: 'connect',
        role: 'reasoning',
        anchor: 'R1',
        to: 'R2',
        text: '得电子',
        standalone: '溴分子得电子生成溴离子',
      },
      { type: 'write', role: 'conclusion', text: '溴的氧化性更强' },
    ],
    { page: 1, counts: new Map([[1, 3]]), maps },
    (text) => text
  )
  const [original, cause, derivation, full] = boardStages(board)
  assert.equal(original.entries.length, 0)
  assert.deepEqual(
    cause.entries.map((e) => e.text),
    ['对照上式']
  )
  assert.deepEqual(
    derivation.entries.map((e) => e.text),
    ['对照上式', '氧化剂', '得电子']
  )
  assert.equal(derivation.entries.at(-1).standalone, '溴分子得电子生成溴离子')
  assert.equal(full.entries.at(-1).text, '溴的氧化性更强')
})

test('a missing ink reference preserves both changes in a balanced redox diagram', () => {
  const redox = {
    type: 'redox',
    equation: 'Br₂ + 2KI = 2KBr + I₂',
    electrons: 2,
    gain: { element: 'Br', fromVal: 0, toVal: -1, anchor: 'R1', to: 'R3' },
    loss: { element: 'I', fromVal: -1, toVal: 0, anchor: 'R2', to: 'R4' },
  }
  const refs = new Map([
    ['R1', [20, 30, 35, 55]],
    ['R2', [90, 30, 99, 55]],
    ['R3', [160, 30, 177, 55]],
  ])
  const targets = { page: 1, maps: new Map([[1, refs]]), counts: new Map([[1, 10]]) }
  const [fallback] = boardActions([redox], targets)
  assert.equal(fallback.reaction.links, undefined)
  assert.equal(fallback.reaction.equation, 'Br2+2KI=2KBr+I2')
  assert.deepEqual(
    fallback.reaction.changes.map((c) => c.indices),
    [
      [0, 10],
      [6, 13],
    ]
  )
  refs.set('R4', [253, 30, 266, 55])
  const [inline] = boardActions([redox], targets)
  assert.deepEqual(
    inline.reaction.links.map((link) => link.to),
    [refs.get('R3'), refs.get('R4')]
  )
  assert.equal(
    boardActions(
      [
        { ...redox, electrons: 1 },
        { ...redox, equation: 'Br2 + KI = KBr + I2' },
      ],
      targets
    ).length,
    0
  )
})
