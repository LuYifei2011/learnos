import { Rich } from './Rich'
import { marker } from '../shared/cards'

function complete(front, back, revealed) {
  // Keep the blank inside its original TeX group, e.g. a denominator.
  const formula = back.trim().match(/^\$([^$]+)\$$/)?.[1]
  const value = revealed && (formula || (/^[\w.+\-*/=]+$/.test(back) && back))
  const text = front.replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g,
    math => math.replace(marker, () => value ? '{' + value + '}' : '{\\boxed{\\phantom{00}}}'))
  return text.replace(marker, () => revealed && !back.includes('\n') ? back : '〔　　　〕')
}

export function CardPrompt({ card, revealed }) {
  const { kind, front, back } = card
  return <Rich text={kind === 'formula' ? complete(front, back, revealed) : front} />
}
