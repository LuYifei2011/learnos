import test from 'node:test'
import assert from 'node:assert/strict'
import { historyAt } from '../shared/ink.js'
import { transformInk } from '../src/draftTransfer.js'
import { localMatrix, selectionMatrix, projectStroke } from '../src/selectionTransform.js'

const line = { type: 'stroke', layer: 'draft', tool: 'pen', size: 2, color: '#123456', page: 1,
  at: 1, width: 200, height: 80, paperX: -150, paperY: 32000, points: [[10,20,.4,0],[30,20,.6,10]] }

test('rotating and scaling on offset paper gives the same endpoints in the preview and native drawing', () => {
  const matrix = selectionMatrix([line], [0], { angle: 90, scale: 2, dx: 10, dy: 12 })
  const rotated = projectStroke(line, matrix)
  assert.equal(rotated.size, 4)
  const [a,b,c,d,x,y] = localMatrix(matrix, line.paperX, line.paperY)
  for (const [i,[u,v,pressure,time]] of line.points.entries()) {
    const [X,Y,p,t] = rotated.points[i]
    assert.ok(Math.abs(X + rotated.paperX - (a*u + c*v + x + line.paperX)) < 1e-5)
    assert.ok(Math.abs(Y + rotated.paperY - (b*u + d*v + y + line.paperY)) < 1e-5)
    assert.deepEqual([p,t], [pressure,time])
  }
})

test('a web transform moves the erasure with the selected stroke, undo and redo are atomic', async () => {
  const eraser = { ...line, tool: 'eraser' }
  const untouched = { ...line, paperX: 800 }
  const log = [line, eraser, untouched]
  const options = { log, indices: [0], page: 1, matrix: [1,0,0,1,950,12] }
  const { changes } = await transformInk({ ...options, duplicate: false })
  log.push(...changes)
  const moved = historyAt(log, 1).strokes
  assert.equal(moved[1], untouched)
  assert.equal(moved[2].paperX, 800)
  assert.equal(moved[2].cuts[0].paperY, 0)
  log.push({ type: 'undo', page: 1 })
  assert.deepEqual(historyAt(log, 1).strokes, [line, eraser, untouched])
  log.push({ type: 'redo', page: 1 })
  assert.deepEqual(historyAt(log, 1).strokes, moved)
  const duplicate = await transformInk({ ...options, indices: [2], duplicate: true })
  assert.equal(historyAt(log.concat(duplicate.changes), 1).strokes.length, 4)
})
