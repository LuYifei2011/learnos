# 扩展资料、题型和交互组件

新资料可以直接填写自定义 `type`，并把扩展属性放在 `meta`。题目用 `question.kind` 命名和筛选，用 `question.mode` 决定如何作答。例如听写题可以直接选自由输入（`text`）或手写（`ink`）。需要新的交互方式时，再注册 React 组件。

## 添加内容块和作答组件

下面的例子用滑块模拟等分纸条，再让学生填写分数。在 `src/extensions.jsx` 写入组件，在 `src/main.jsx` 顶部加入 `import './extensions'`，重新构建前端。

```jsx
import { registerBlock } from './Rich'
import { registerAnswer } from './Practice'

function PaperStrip({ block, value, onChange }) {
  const parts = Number.isInteger(block.parts) && block.parts > 0 && block.parts <= 20
    ? block.parts : 4
  const count = Math.min(Math.max(Number(value) || 0, 0), parts)
  return <label>
    涂色份数 {count} / {parts}
    <input type="range" min={0} max={parts} value={count} disabled={!onChange}
      onChange={e => onChange(Number(e.target.value))} />
    <span>{'■'.repeat(count)}{'□'.repeat(parts - count)}</span>
  </label>
}

function Fraction({ value, onChange, readOnly }) {
  const [numerator = '', denominator = ''] = String(value).split('/')
  function set(n, d) {
    onChange(n || d ? n + '/' + d : '')
  }
  return <div>
    <input aria-label="分子" inputMode="numeric" value={numerator} readOnly={readOnly}
      onChange={e => set(e.target.value, denominator)} />
    /
    <input aria-label="分母" inputMode="numeric" value={denominator} readOnly={readOnly}
      onChange={e => set(numerator, e.target.value)} />
  </div>
}

registerBlock('paper-strip', PaperStrip)
registerAnswer('fraction', Fraction)
```

将下面的对象提交到 `POST $SPACE_URL/materials`。批量导入时，把它放入 `items` 数组。凭据配置和请求示例见 [资料导入 API](import.md)。

```json
{
  "title": "纸条等分",
  "subject": "数学",
  "tags": ["分数"],
  "question": {
    "kind": "涂色题",
    "mode": "fraction",
    "prompt": "纸条分成 8 等份。涂色 6 份，用最简分数表示涂色部分。",
    "blocks": [{ "type": "paper-strip", "id": "strip", "parts": 8 }],
    "answer": "3/4",
    "solution": "滑块取 6，分子与分母同除以 2。"
  }
}
```

## 状态与批改

- 内容块收到原始 `block` 和该块的 `value`。调用 `onChange(nextValue)` 保存可序列化的 JSON，作答过程中的更新会进入时间线。预览和复盘时 `onChange` 为空，复盘时 `readOnly` 为真。交互块宜有题目内唯一且稳定的字符串 `id`，省略时按数组下标保存。
- 作答组件收到 `q`、`value`、`onChange`、`readOnly`、`result`、`openDraft`。自定义模式初始值是空字符串，建议保存字符串或字符串数组。已提交时遵守 `readOnly`。组件可调用 `openDraft()` 打开草稿纸。
- AI 批改可读取题目、答案、内容块状态和手写快照。在题干或解析中说明交互值的含义。本地自动核对支持 `single`、`multiple` 和全部键入的 `blanks`。内置填空题无需改题库即可逐空手写。`state.handwritten` 记录使用手写的空号，从 1 开始。对应笔迹的 `layer` 为 `blank`，`page` 为该空号。自定义模式可自评，或在 `server/tutor.js` 的 `checkAnswer` 中添加核对逻辑。
- 注册名称与 JSON 中的 `block.type` 和 `question.mode` 对应。同名注册会覆盖已有组件。未注册的块显示文本或可展开的 JSON，未注册的作答方式使用自由输入。若要在编辑器或 AI 出题中直接选用新模式，分别更新 `src/MaterialEditor.jsx` 的预设和 `server/tutor.js` 的出题格式。
- 组件代码随前端发布，共享资料只承载数据。渲染前校验自定义字段，避免执行资料中的脚本。
- 题面圈画按每笔中心附近的文字或图形定位。响应式布局请保持 DOM 顺序稳定。自定义图形可在外层加 `data-ink-target`，圈画会随该元素按宽度等比缩放。无需出现在批改快照中的控件可加 `data-snapshot-ignore`。
