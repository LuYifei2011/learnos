const functions = new Map(
  Object.entries({
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    sqrt: Math.sqrt,
    cbrt: Math.cbrt,
    abs: Math.abs,
    ln: Math.log,
    log: Math.log10,
    exp: Math.exp,
    floor: Math.floor,
    ceil: Math.ceil,
    round: Math.round,
  })
)
const operators = new Map([
  ['+', [1, (a, b) => a + b]],
  ['-', [1, (a, b) => a - b]],
  ['*', [2, (a, b) => a * b]],
  ['/', [2, (a, b) => a / b]],
  ['^', [3, (a, b) => a ** b]],
])

// Parse only arithmetic and the named functions above. Expressions may come
// directly from shared materials or generated questions.
export function parseFunction(source) {
  if (typeof source !== 'string' || source.length > 512) throw new Error('函数表达式过长或格式无效')
  const tokens =
    source
      .toLowerCase()
      .trim()
      .replace(/^(?:y|[a-z]\s*\(\s*x\s*\))\s*=\s*/, '')
      .replace(/\*\*/g, '^')
      .replace(/²/g, '^2')
      .replace(/³/g, '^3')
      .replace(/×|·/g, '*')
      .replace(/÷/g, '/')
      .replace(/−/g, '-')
      .match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z]+|\S/g) ?? []
  if (tokens.length > 150) throw new Error('函数表达式过长')
  let index = 0

  function group() {
    const value = expression(0)
    if (tokens[index++] !== ')') throw new Error('缺少右括号')
    return value
  }

  function atom() {
    const token = tokens[index++]
    if (token === '-') {
      const operand = expression(3)
      return (x) => -operand(x)
    }
    if (token === '+') return expression(3)
    if (token === '(') return group()
    if (token === 'x') return (x) => x
    if (token === 'pi' || token === 'π') return () => Math.PI
    if (token === 'e') return () => Math.E
    const value = Number(token)
    if (Number.isFinite(value)) return () => value
    if (functions.has(token)) {
      if (tokens[index++] !== '(') throw new Error('函数参数需要括号')
      const argument = group()
      const fn = functions.get(token)
      return (x) => fn(argument(x))
    }
    throw new Error(token ? '无法识别符号 ' + token : '缺少表达式')
  }

  function expression(minPrecedence) {
    let value = atom()
    while (index < tokens.length && tokens[index] !== ')') {
      const token = tokens[index]
      const implicit = token === '(' || token === 'π' || /^[a-z]+$/.test(token)
      const operator = operators.get(implicit ? '*' : token)
      if (!operator) throw new Error('无法识别运算符 ' + token)
      const [precedence, evaluate] = operator
      if (precedence < minPrecedence) break
      if (!implicit) index++
      const left = value
      const right = expression(token === '^' ? precedence : precedence + 1)
      value = (x) => evaluate(left(x), right(x))
    }
    return value
  }

  const fn = expression(0)
  if (index !== tokens.length) throw new Error('括号不匹配')
  return fn
}
