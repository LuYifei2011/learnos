import assert from 'node:assert/strict'
import test from 'node:test'
import { formatReactions } from '../server/chemistry.js'

test('new chemistry equations preserve conditions and product markers', () => {
  assert.equal(
    formatReactions(String.raw`反应为 $\mathrm{SO_2 + 2H_2S \rightarrow 3S\downarrow + 2H_2O}$。`),
    String.raw`反应为 $\mathrm{SO_2 + 2H_2S = 3S\downarrow + 2H_2O}$。`
  )
  assert.equal(
    formatReactions(String.raw`2\mathrm{KClO_3} \xrightarrow[\Delta]{\mathrm{MnO_2}} 2\mathrm{KCl} + 3\mathrm{O_2}\uparrow`),
    String.raw`2\mathrm{KClO_3} \xlongequal[\Delta]{\mathrm{MnO_2}} 2\mathrm{KCl} + 3\mathrm{O_2}\uparrow`
  )
  assert.equal(formatReactions('SO₂+2H₂S→3S↓+2H₂O'), 'SO₂+2H₂S=3S↓+2H₂O')
})

test('preserves reversible changes, routes, unbalanced exercises and mathematical arrows', () => {
  const text = String.raw`$N_2 + 3H_2 \rightleftharpoons 2NH_3$，$S → SO_2 → SO_3$，$H_2 + O_2 → H_2O$，$x \to 0$`
  assert.equal(formatReactions(text), text)
})
