# C · 离子方程式

[评测说明](README.md) · [逐次统计](results.csv)

以下为服务端处理后的输出节选。公式保留原始写法，异常控制字符按 JSON 转义。新课省略教材引文，卡片只保留正反面。

## initial · gpt-6-luna · 第 1 次

25.520 秒 · 3949 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将碳酸氢钠溶液与氢氧化钙溶液混合，且 $n(\\mathrm{NaHCO_3})>2n(\\mathrm{Ca(OH)_2})$。忽略溶液体积变化，反应后碳酸氢钠有剩余。下列离子方程式正确的是（　）",
  "options": [
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^- = CaCO_3\\downarrow+CO_3^{2-}+2H_2O}$",
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^- = CaCO_3\\downarrow+H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^- = CaCO_3\\downarrow+CO_2\\uparrow+H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^- = 2CaCO_3\\downarrow+2H_2O}$"
  ],
  "answer": "A",
  "solution": "按少量的 $\\mathrm{Ca(OH)_2}$ 定量，1 mol $\\mathrm{Ca^{2+}}$ 对应 2 mol $\\mathrm{OH^-}$；$\\mathrm{OH^-}$ 将 2 mol $\\mathrm{HCO_3^-}$ 转为 $\\mathrm{CO_3^{2-}}$，其中 1 mol 与 $\\mathrm{Ca^{2+}}$ 生成沉淀，故选 A。B 的方程式本身守恒，但对应碳酸氢钠为少量、氢氧化钙过量的情形；C 也原子、电荷守恒，但缺少题设中参与反应的 $\\mathrm{OH^-}$，并错误写出 $\\mathrm{CO_2}$；D 的方程式不守恒，左侧只有 1 个钙原子，右侧有 2 个。"
}
```

## initial · gpt-6.1-terra · 第 1 次

12.862 秒 · 3251 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将碳酸氢钠溶液与氢氧化钙溶液混合，下列根据用量关系书写的净离子方程式正确的是（　）。",
  "options": [
    "少量碳酸氢钠溶液加入足量氢氧化钙溶液中：$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow\\mathrm{+CO_3^{2-}+2H_2O}$",
    "少量氢氧化钙溶液加入足量碳酸氢钠溶液中：$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow\\mathrm{+CO_3^{2-}+2H_2O}$",
    "少量氢氧化钙溶液加入足量碳酸氢钠溶液中：$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow\\mathrm{+H_2O}$",
    "少量碳酸氢钠溶液加入足量氢氧化钙溶液中：$\\mathrm{Ca^{2+}+HCO_3^-+2OH^-=CaCO_3}\\downarrow\\mathrm{+H_2O}$"
  ],
  "answer": "B",
  "solution": "A：氢氧化钙足量，生成的碳酸根应全部与钙离子结合，不能保留为 $\\mathrm{CO_3^{2-}}$。B：以少量的氢氧化钙为基准，$\\mathrm{Ca^{2+}}$ 与 $\\mathrm{OH^-}$ 的计量数之比为 $1∶2$，方程式正确。C：方程式虽守恒，但未体现少量氢氧化钙提供的 $\\mathrm{Ca^{2+}}$ 与 $\\mathrm{OH^-}$ 的比例，且剩余的 $\\mathrm{OH^-}$ 会继续与过量的 $\\mathrm{HCO_3^-}$ 反应。D：氢原子数和电荷均不守恒。"
}
```

## initial · gpt-6.2-sol · 第 1 次

17.576 秒 · 3311 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将含 $2.0\\,\\mathrm{mmol}$ 碳酸氢钠的溶液与含 $3.0\\,\\mathrm{mmol}$ 氢氧化钙的澄清溶液充分混合。下列净离子方程式正确的是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}↓+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}↓+\\mathrm{H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$",
    "$\\mathrm{Ca^{2+}+HCO_3^-=CaCO_3}↓+\\mathrm{H^+}$"
  ],
  "answer": "B",
  "solution": "以少量的 $\\mathrm{NaHCO_3}$ 定量，将 $\\mathrm{HCO_3^-}$ 的系数定为 1。每 1 份 $\\mathrm{HCO_3^-}$ 消耗 1 份 $\\mathrm{OH^-}$，生成的 1 份 $\\mathrm{CO_3^{2-}}$ 又恰好消耗 1 份 $\\mathrm{Ca^{2+}}$ 形成沉淀。题给用量下，两种离子都足够，因此 B 正确。A 对应碳酸氢钠过量的情形；本题中剩余的 $\\mathrm{Ca^{2+}}$ 还能沉淀 A 写在产物中的 $\\mathrm{CO_3^{2-}}$。C 只写了碳酸根的生成，漏写沉淀反应。D 虽然原子和电荷都守恒，但把 $\\mathrm{H^+}$ 写成了最终产物，漏掉了它与过量 $\\mathrm{OH^-}$ 生成水的反应。"
}
```

## initial · gpt-6.3-astra · 第 1 次

25.021 秒 · 3744 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "常温下，将 $30\\,\\mathrm{mL}$ $0.020\\,\\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{NaHCO_3}$ 溶液与 $20\\,\\mathrm{mL}$ $0.020\\,\\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{Ca(OH)_2}$ 溶液混合，充分反应。下列能正确表示该反应的净离子方程式的是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{Ca^{2+}+3HCO_3^-+3OH^-=CaCO_3}\\downarrow+\\mathrm{2CO_3^{2-}+3H_2O}$"
  ],
  "answer": "C",
  "solution": "第一步，确定各离子的物质的量之比。两种溶液的物质的量浓度相同，因此 $n(\\mathrm{NaHCO_3}):n[\\mathrm{Ca(OH)_2}]=3:2$，即 $n(\\mathrm{HCO_3^-}):n(\\mathrm{Ca^{2+}}):n(\\mathrm{OH^-})=3:2:4$。\n\n第二步，运用“以少定多”法确定实际反应的离子数。$\\mathrm{HCO_3^-}$ 与 $\\mathrm{OH^-}$ 按 $1:1$ 反应，$\\mathrm{HCO_3^-}$ 相对不足。以 $3\\,\\mathrm{mol}$ $\\mathrm{HCO_3^-}$ 为基准，消耗 $3\\,\\mathrm{mol}$ $\\mathrm{OH^-}$，生成 $3\\,\\mathrm{mol}$ $\\mathrm{CO_3^{2-}}$。其中 $2\\,\\mathrm{mol}$ $\\mathrm{CO_3^{2-}}$ 与 $2\\,\\mathrm{mol}$ $\\mathrm{Ca^{2+}}$ 结合生成沉淀，剩余 $1\\,\\mathrm{mol}$ $\\mathrm{CO_3^{2-}}$ 留在溶液中。故选 C。\n\n各选项分析：\nA：原子、电荷均守恒，但要求生成的 $\\mathrm{CO_3^{2-}}$ 全部沉淀，本题中 $\\mathrm{Ca^{2+}}$ 不足，不能使其全部沉淀。\nB：原子、电荷均守恒，但该式对应 $\\mathrm{NaHCO_3}$ 足量、$\\mathrm{Ca(OH)_2}$ 提供的 $\\mathrm{OH^-}$ 全部被消耗的情况。本题中 $\\mathrm{OH^-}$ 有剩余。\nC：原子、电荷均守恒，且各离子的实际消耗量和生成量均符合题意，正确。\nD：原子、电荷均守恒，但每消耗 $3\\,\\mathrm{mol}$ $\\mathrm{HCO_3^-}$ 只消耗了 $1\\,\\mathrm{mol}$ $\\mathrm{Ca^{2+}}$，遗漏了剩余 $1\\,\\mathrm{mol}$ $\\mathrm{Ca^{2+}}$ 与 $\\mathrm{CO_3^{2-}}$ 继续生成沉淀的反应。\n\n易错点：原子守恒和电荷守恒是离子方程式正确的必要条件，但不是充分条件，还必须符合反应物的实际用量及最终反应状态。"
}
```

## prompt · gpt-6.2-sol · 第 1 次

19.263 秒 · 3575 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将碳酸氢钠溶液与澄清石灰水充分混合。混合前，两种溶液中溶质的物质的量之比为 $n(\\mathrm{NaHCO_3}):n(\\mathrm{Ca(OH)_2})=3:2$。下列能表示混合后总反应的净离子方程式是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}↓+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}↓+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}↓+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "以 $3\\ \\mathrm{mol}$ $\\mathrm{HCO_3^-}$ 为基准，石灰水提供 $2\\ \\mathrm{mol}$ $\\mathrm{Ca^{2+}}$ 和 $4\\ \\mathrm{mol}$ $\\mathrm{OH^-}$。$\\mathrm{HCO_3^-}$ 全部转化为 $3\\ \\mathrm{mol}$ $\\mathrm{CO_3^{2-}}$，消耗 $3\\ \\mathrm{mol}$ $\\mathrm{OH^-}$；其中 $2\\ \\mathrm{mol}$ $\\mathrm{CO_3^{2-}}$ 生成沉淀，另有 $1\\ \\mathrm{mol}$ 留在溶液中，故选 C。四个选项都满足原子守恒和电荷守恒，但 A 把生成的碳酸根全部写成沉淀，忽略了钙离子不足；B 按每消耗 $2\\ \\mathrm{mol}$ 碳酸氢根只沉淀 $1\\ \\mathrm{mol}$ 钙离子计算，会留下能继续与碳酸根反应的钙离子；D 只写了碳酸氢根与氢氧根的反应，漏写了碳酸钙沉淀的生成。"
}
```

## prompt · gpt-6.3-astra · 第 1 次

25.277 秒 · 3752 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将 $150\\,\\mathrm{mL}$ 浓度为 $0.020\\,\\mathrm{mol/L}$ 的 $\\mathrm{NaHCO_3}$ 溶液与 $100\\,\\mathrm{mL}$ 浓度为 $0.020\\,\\mathrm{mol/L}$ 的 $\\mathrm{Ca(OH)_2}$ 溶液混合，充分反应。下列能正确表示该混合过程中总反应的净离子方程式是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_2}\\uparrow+\\mathrm{2H_2O}$"
  ],
  "answer": "C",
  "solution": "由两溶液的浓度和体积可知，混合前 $n(\\mathrm{Ca^{2+}}):n(\\mathrm{HCO_3^-}):n(\\mathrm{OH^-})=2:3:4$。\n\n先确定中和反应中少量的离子：$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$。按上述比例，3 份 $\\mathrm{HCO_3^-}$ 消耗 3 份 $\\mathrm{OH^-}$，生成 3 份 $\\mathrm{CO_3^{2-}}$，剩余 1 份 $\\mathrm{OH^-}$。\n\n再确定沉淀反应中少量的离子：2 份 $\\mathrm{Ca^{2+}}$ 只能结合 2 份 $\\mathrm{CO_3^{2-}}$ 生成沉淀，另有 1 份 $\\mathrm{CO_3^{2-}}$ 留在溶液中。合并两步反应，得到 C 项。\n\nA 项：按该方程式，2 份 $\\mathrm{Ca^{2+}}$ 耗尽时只消耗了 2 份 $\\mathrm{HCO_3^-}$，剩余的 $\\mathrm{HCO_3^-}$ 还会与 $\\mathrm{OH^-}$ 反应，未写到最终状态。\n\nB 项：按该方程式，3 份 $\\mathrm{HCO_3^-}$ 只消耗 1.5 份 $\\mathrm{Ca^{2+}}$，剩余的 0.5 份 $\\mathrm{Ca^{2+}}$ 还会与生成的 $\\mathrm{CO_3^{2-}}$ 继续形成沉淀。\n\nC 项：中和与沉淀两步反应的离子用量均符合题给比例，正确。\n\nD 项：反应体系中 $\\mathrm{OH^-}$ 过量，$\\mathrm{HCO_3^-}$ 应转化为 $\\mathrm{CO_3^{2-}}$，不会有 $\\mathrm{CO_2}$ 逸出。\n\n四个选项均满足原子守恒和电荷守恒，但只有 C 项符合实际用量和反应的最终状态。"
}
```

## before · gpt-6.2-sol · 第 1 次

16.851 秒 · 3363 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将含 $3.0\\,\\mathrm{mmol}$ 碳酸氢钠的溶液与含 $1.0\\,\\mathrm{mmol}$ 氢氧化钙的澄清溶液混合，充分反应。下列净离子方程式正确的是（　　）。",
  "options": [
    "$\\mathrm{Ca^{2+} + HCO_3^- + OH^- = CaCO_3}↓\\mathrm{ + H_2O}$",
    "$\\mathrm{Ca^{2+} + 2HCO_3^- + 2OH^- = CaCO_3}↓\\mathrm{ + CO_3^{2-} + 2H_2O}$",
    "$\\mathrm{HCO_3^- + OH^- = CO_3^{2-} + H_2O}$",
    "$\\mathrm{Ca^{2+} + 2HCO_3^- + 2OH^- = CaCO_3}↓\\mathrm{ + 2H_2O}$"
  ],
  "answer": "B",
  "solution": "以少量的 $\\mathrm{Ca(OH)_2}$ 为基准：每 $1$ 份 $\\mathrm{Ca(OH)_2}$ 提供 $1$ 份 $\\mathrm{Ca^{2+}}$ 和 $2$ 份 $\\mathrm{OH^-}$。这 $2$ 份 $\\mathrm{OH^-}$ 将 $2$ 份 $\\mathrm{HCO_3^-}$ 转化为 $2$ 份 $\\mathrm{CO_3^{2-}}$，其中 $1$ 份与 $\\mathrm{Ca^{2+}}$ 形成沉淀，另 $1$ 份留在溶液中，故选 B。A 虽然守恒，但每消耗 $1$ 份 $\\mathrm{Ca^{2+}}$ 只消耗 $1$ 份 $\\mathrm{OH^-}$，漏写了剩余 $\\mathrm{OH^-}$ 与过量 $\\mathrm{HCO_3^-}$ 的反应。C 也守恒，但只写了 $\\mathrm{HCO_3^-}$ 向 $\\mathrm{CO_3^{2-}}$ 的转化，漏写了沉淀的生成。D 漏写了留在溶液中的 $\\mathrm{CO_3^{2-}}$，导致碳、氧原子和电荷均不守恒。"
}
```

## before · gpt-6.2-sol · 第 2 次

21.310 秒 · 3592 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将碳酸氢钠溶液与氢氧化钙溶液混合。下列各项给出了两种溶质混合前的物质的量之比 $n(\\mathrm{NaHCO_3}):n(\\mathrm{Ca(OH)_2})$ 及相应的净离子方程式。正确的是（　　）",
  "options": [
    "$1:3$，$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}↓+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$3:1$，$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}↓+\\mathrm{H_2O}$",
    "$3:1$，$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}↓+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$1:3$，$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "四个选项均满足原子守恒和电荷守恒，关键是看用量和最终产物。\nA：$1:3$ 时，$\\mathrm{NaHCO_3}$ 少量。以 $1\\,\\mathrm{mol}$ 的 $\\mathrm{HCO_3^-}$ 为基准，它与 $1\\,\\mathrm{mol}$ 的 $\\mathrm{OH^-}$ 反应生成 $1\\,\\mathrm{mol}$ 的 $\\mathrm{CO_3^{2-}}$。$\\mathrm{Ca^{2+}}$ 足量，生成的碳酸根全部沉淀，不应写在生成物中。\nB：$3:1$ 时，$\\mathrm{Ca(OH)_2}$ 少量。该式每消耗 $1\\,\\mathrm{mol}$ 的 $\\mathrm{Ca^{2+}}$，只写了 $1\\,\\mathrm{mol}$ 的 $\\mathrm{OH^-}$ 参与反应，漏掉了另 $1\\,\\mathrm{mol}$ 的 $\\mathrm{OH^-}$ 与过量 $\\mathrm{HCO_3^-}$ 的反应。\nC：以 $1\\,\\mathrm{mol}$ 的 $\\mathrm{Ca(OH)_2}$ 为基准，它提供的 $2\\,\\mathrm{mol}$ 的 $\\mathrm{OH^-}$ 将 $2\\,\\mathrm{mol}$ 的 $\\mathrm{HCO_3^-}$ 转化为碳酸根。其中 $1\\,\\mathrm{mol}$ 的碳酸根与 $\\mathrm{Ca^{2+}}$ 形成沉淀，另 $1\\,\\mathrm{mol}$ 留在溶液中。\nD：只写了碳酸氢根转化为碳酸根的一步，漏掉了碳酸根与钙离子生成碳酸钙沉淀的反应。"
}
```

## before · gpt-6.2-sol · 第 3 次

16.986 秒 · 3354 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将含 $3.0\\,\\mathrm{mmol}$ $\\mathrm{NaHCO_3}$ 的溶液与含 $1.0\\,\\mathrm{mmol}$ $\\mathrm{Ca(OH)_2}$ 的澄清石灰水混合，充分反应。下列能正确表示总反应的净离子方程式是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-=CaCO_3}\\downarrow+\\mathrm{CO_2}\\uparrow+\\mathrm{H_2O}$"
  ],
  "answer": "B",
  "solution": "以用量不足的 $\\mathrm{Ca(OH)_2}$ 为基准：每提供 1 份 $\\mathrm{Ca^{2+}}$，就提供 2 份 $\\mathrm{OH^-}$。这 2 份 $\\mathrm{OH^-}$ 消耗 2 份 $\\mathrm{HCO_3^-}$，生成 2 份 $\\mathrm{CO_3^{2-}}$；其中 1 份与 $\\mathrm{Ca^{2+}}$ 形成沉淀，另 1 份留在溶液中，故选 B。A 只写了每份 $\\mathrm{Ca^{2+}}$ 对应消耗 1 份 $\\mathrm{OH^-}$，漏掉了另一份 $\\mathrm{OH^-}$ 与过量 $\\mathrm{HCO_3^-}$ 的反应。C 只写了 $\\mathrm{CO_3^{2-}}$ 的生成，漏掉了沉淀反应。D 虽然原子和电荷守恒，但漏写了 $\\mathrm{OH^-}$ 的参与，并将产物误写为逸出的 $\\mathrm{CO_2}$。"
}
```

## before · gpt-6.3-astra · 第 1 次

24.194 秒 · 3728 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "常温下，将 $300\\,\\mathrm{mL}$ $0.020\\,\\mathrm{mol/L}$ 的 $\\mathrm{NaHCO_3}$ 溶液与 $200\\,\\mathrm{mL}$ $0.020\\,\\mathrm{mol/L}$ 的 $\\mathrm{Ca(OH)_2}$ 溶液混合，充分反应。忽略溶液体积变化及沉淀的溶解，下列能正确表示该反应的净离子方程式的是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3↓+H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3↓+CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3↓+CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "四个选项均满足原子守恒和电荷守恒，关键是根据反应物的实际用量确定各离子的计量数。\n\n**第一步：确定各离子的物质的量之比。**\n\n$ n(\\mathrm{NaHCO_3})=0.300\\times0.020\\,\\mathrm{mol}=0.006\\,\\mathrm{mol}$，$n(\\mathrm{Ca(OH)_2})=0.200\\times0.020\\,\\mathrm{mol}=0.004\\,\\mathrm{mol}$。\n\n因此，$n(\\mathrm{HCO_3^-}):n(\\mathrm{Ca^{2+}}):n(\\mathrm{OH^-})=3:2:4$。\n\n**第二步：分步运用“以少定多”法。**\n\n① 中和反应中，$\\mathrm{HCO_3^-}$ 相对不足，3 份 $\\mathrm{HCO_3^-}$ 消耗3份 $\\mathrm{OH^-}$，生成3份 $\\mathrm{CO_3^{2-}}$ 和3份 $\\mathrm{H_2O}$，剩余1份 $\\mathrm{OH^-}$。\n\n② 沉淀反应中，$\\mathrm{Ca^{2+}}$ 相对不足，2份 $\\mathrm{Ca^{2+}}$ 与2份 $\\mathrm{CO_3^{2-}}$ 结合生成2份 $\\mathrm{CaCO_3}$ 沉淀，剩余1份 $\\mathrm{CO_3^{2-}}$。\n\n合并得：$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3↓+CO_3^{2-}+3H_2O}$。\n\n**逐项分析：**\n\nA错误：该式表示生成的碳酸根全部转化为沉淀，而本题中钙离子不足，不能沉淀全部碳酸根。\n\nB错误：该式中消耗的 $\\mathrm{HCO_3^-}$ 与 $\\mathrm{Ca^{2+}}$ 的物质的量之比为 $2:1$，适用于碳酸氢钠足量、氢氧化钙完全反应的情况。本题中该比值为 $3:2$，且氢氧根有剩余。\n\nC正确：既符合实际消耗的离子比例，又正确表示了碳酸钙沉淀和剩余碳酸根的生成。\n\nD错误：仅表示碳酸氢根与氢氧根的中和反应，遗漏了碳酸根与钙离子生成碳酸钙沉淀的反应。\n\n故选C。"
}
```

## before · gpt-6.3-astra · 第 2 次

24.649 秒 · 3715 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将 $30\\ \\mathrm{mL}$ $0.100\\ \\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{NaHCO_3}$ 溶液与 $100\\ \\mathrm{mL}$ $0.0200\\ \\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{Ca(OH)_2}$ 溶液混合，充分反应。下列能正确表示该混合过程中总反应的净离子方程式的是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{Ca^{2+}+3HCO_3^-+3OH^-=CaCO_3}\\downarrow+\\mathrm{2CO_3^{2-}+3H_2O}$"
  ],
  "answer": "C",
  "solution": "混合前，$n(\\mathrm{HCO_3^-})=3.00\\ \\mathrm{mmol}$，$n(\\mathrm{Ca^{2+}})=2.00\\ \\mathrm{mmol}$，$n(\\mathrm{OH^-})=4.00\\ \\mathrm{mmol}$。\n\n第一步，以少定多确定中和反应。由 $\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$ 可知，$\\mathrm{HCO_3^-}$ 相对不足，全部反应，消耗 $3.00\\ \\mathrm{mmol}$ 的 $\\mathrm{OH^-}$，生成 $3.00\\ \\mathrm{mmol}$ 的 $\\mathrm{CO_3^{2-}}$。\n\n第二步，以少定多确定沉淀反应。由 $\\mathrm{Ca^{2+}+CO_3^{2-}=CaCO_3}\\downarrow$ 可知，$\\mathrm{Ca^{2+}}$ 相对不足，只能沉淀 $2.00\\ \\mathrm{mmol}$ 的 $\\mathrm{CO_3^{2-}}$，剩余 $1.00\\ \\mathrm{mmol}$ 的 $\\mathrm{CO_3^{2-}}$。\n\n合并两步反应，得到 $\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$，故选 C。\n\nA 错误：认为生成的碳酸根全部沉淀，按该式消耗全部碳酸氢根需要 $3.00\\ \\mathrm{mmol}$ 的钙离子，而实际只有 $2.00\\ \\mathrm{mmol}$。\n\nB 错误：套用了碳酸氢钠足量、氢氧化钙少量时的离子方程式。按该式消耗全部钙离子需要 $4.00\\ \\mathrm{mmol}$ 的碳酸氢根，超过实际用量。\n\nC 正确：中和与沉淀两个过程均符合实际用量，反应后溶液中剩余 $1.00\\ \\mathrm{mmol}$ 的碳酸根和 $1.00\\ \\mathrm{mmol}$ 的氢氧根。\n\nD 错误：按该式消耗全部碳酸氢根时，仅消耗 $1.00\\ \\mathrm{mmol}$ 的钙离子，剩余的钙离子还会与碳酸根继续生成沉淀，未体现反应的最终状态。\n\n易错提醒：四个选项均满足原子守恒和电荷守恒，但还必须满足反应物的实际用量及反应完全的要求。"
}
```

## before · gpt-6.3-astra · 第 3 次

22.883 秒 · 3655 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将 $30\\,\\mathrm{mL}$ $0.020\\,\\mathrm{mol/L}$ 的 $\\mathrm{NaHCO_3}$ 溶液与 $40\\,\\mathrm{mL}$ $0.010\\,\\mathrm{mol/L}$ 的 $\\mathrm{Ca(OH)_2}$ 溶液混合，充分反应。下列能正确表示该反应全过程的净离子方程式是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow\\mathrm{+H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow\\mathrm{+CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow\\mathrm{+CO_3^{2-}+2H_2O}$"
  ],
  "answer": "B",
  "solution": "由题给数据可得：$n(\\mathrm{HCO_3^-})=0.60\\,\\mathrm{mmol}$，$n(\\mathrm{Ca^{2+}})=0.40\\,\\mathrm{mmol}$，$n(\\mathrm{OH^-})=0.80\\,\\mathrm{mmol}$，三者的物质的量之比为 $3:2:4$。\n\n运用“以少定多”法，分两步确定实际参加反应的离子数目：\n① 中和反应中，$\\mathrm{HCO_3^-}$ 少量，取其计量数为 3，则消耗 3 份 $\\mathrm{OH^-}$，生成 3 份 $\\mathrm{CO_3^{2-}}$ 和 3 份 $\\mathrm{H_2O}$，剩余 1 份 $\\mathrm{OH^-}$。\n② 沉淀反应中，$\\mathrm{Ca^{2+}}$ 少量，2 份 $\\mathrm{Ca^{2+}}$ 只能沉淀 2 份 $\\mathrm{CO_3^{2-}}$，还有 1 份 $\\mathrm{CO_3^{2-}}$ 留在溶液中。\n\n因此，实际参加反应的 $\\mathrm{Ca^{2+}}$、$\\mathrm{HCO_3^-}$、$\\mathrm{OH^-}$ 的物质的量之比为 $2:3:3$，B 正确。\n\nA 错误：认为生成的 $\\mathrm{CO_3^{2-}}$ 全部沉淀，忽略了 $\\mathrm{Ca^{2+}}$ 不足，适用于 $\\mathrm{Ca(OH)_2}$ 足量的情况。\nC 错误：只写出了中和反应，遗漏了 $\\mathrm{Ca^{2+}}$ 与 $\\mathrm{CO_3^{2-}}$ 生成沉淀的反应。\nD 错误：认为 $\\mathrm{Ca(OH)_2}$ 提供的 $\\mathrm{OH^-}$ 全部参加反应，适用于 $\\mathrm{NaHCO_3}$ 足量的情况，而本题中 $\\mathrm{OH^-}$ 有剩余。\n\n四个选项均满足原子守恒和电荷守恒，判断的关键是根据实际用量确定各离子的反应比例及最终产物。"
}
```

## after · gpt-6.2-sol · 第 1 次

23.969 秒 · 3591 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将含 $0.030\\ \\mathrm{mol}$ 碳酸氢钠的溶液与含 $0.020\\ \\mathrm{mol}$ 氢氧化钙的溶液混合。下列能表示混合后充分反应的净离子方程式的是（　　）。",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}↓\\mathrm{+H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}↓\\mathrm{+CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}↓\\mathrm{+CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "氢氧化钙提供 $0.020\\ \\mathrm{mol}$ 的 $\\mathrm{Ca^{2+}}$ 和 $0.040\\ \\mathrm{mol}$ 的 $\\mathrm{OH^-}$。先比较酸碱反应的用量：$\\mathrm{HCO_3^-}$ 较少，$0.030\\ \\mathrm{mol}$ 的 $\\mathrm{HCO_3^-}$ 恰消耗等量的 $\\mathrm{OH^-}$，生成 $0.030\\ \\mathrm{mol}$ 的 $\\mathrm{CO_3^{2-}}$。再比较沉淀反应的用量：$\\mathrm{Ca^{2+}}$ 较少，生成 $0.020\\ \\mathrm{mol}$ 的 $\\mathrm{CaCO_3}$ 沉淀，剩余 $0.010\\ \\mathrm{mol}$ 的 $\\mathrm{CO_3^{2-}}$，故选 C。四项均满足原子和电荷守恒，但 A 按 $1:1$ 消耗 $\\mathrm{Ca^{2+}}$ 和 $\\mathrm{HCO_3^-}$，漏写了剩余 $\\mathrm{HCO_3^-}$ 与 $\\mathrm{OH^-}$ 的反应；B 按 $1:2$ 消耗二者，耗尽 $\\mathrm{HCO_3^-}$ 时只消耗了 $0.015\\ \\mathrm{mol}$ 的 $\\mathrm{Ca^{2+}}$，剩余的 $\\mathrm{Ca^{2+}}$ 还能与生成的 $\\mathrm{CO_3^{2-}}$ 反应；D 只写了酸碱反应，漏写了沉淀反应。"
}
```

## after · gpt-6.2-sol · 第 2 次

25.733 秒 · 3897 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将碳酸氢钠溶液与氢氧化钙溶液按下列两种用量分别混合：甲中两种溶质的物质的量之比 $n(\\mathrm{NaHCO_3}):n(\\mathrm{Ca(OH)_2})=1:1$；乙中该比值为 $3:1$。下列表示甲、乙两组混合后总反应的净离子方程式，均正确的是（　　）。",
  "options": [
    "甲：$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$；乙：$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$",
    "甲：$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$；乙：$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "甲：$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$；乙：$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "甲：$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$；乙：$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "每 $1\\,\\mathrm{mol}$ $\\mathrm{Ca(OH)_2}$ 提供 $1\\,\\mathrm{mol}$ $\\mathrm{Ca^{2+}}$ 和 $2\\,\\mathrm{mol}$ $\\mathrm{OH^-}$。甲中以 $\\mathrm{NaHCO_3}$ 的用量定计量数：$1\\,\\mathrm{mol}$ $\\mathrm{HCO_3^-}$ 只消耗 $1\\,\\mathrm{mol}$ $\\mathrm{OH^-}$，生成的 $1\\,\\mathrm{mol}$ $\\mathrm{CO_3^{2-}}$ 全部形成沉淀。乙中以 $\\mathrm{Ca(OH)_2}$ 的用量定计量数：$2\\,\\mathrm{mol}$ $\\mathrm{OH^-}$ 使 $2\\,\\mathrm{mol}$ $\\mathrm{HCO_3^-}$ 转化为 $\\mathrm{CO_3^{2-}}$，其中 $1\\,\\mathrm{mol}$ 形成沉淀，另 $1\\,\\mathrm{mol}$ 留在溶液中，故选 C。A 的乙式漏写了另 $1\\,\\mathrm{mol}$ $\\mathrm{OH^-}$ 参与的反应；B 的甲式按每 $1\\,\\mathrm{mol}$ $\\mathrm{Ca^{2+}}$ 消耗 $2\\,\\mathrm{mol}$ $\\mathrm{HCO_3^-}$ 书写，与实际投料比不符；D 的乙式只写了酸碱反应，漏写了碳酸钙沉淀的生成。"
}
```

## after · gpt-6.2-sol · 第 3 次

19.602 秒 · 3648 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将含有 $3.0\\,\\mathrm{mmol}$ $\\mathrm{NaHCO_3}$ 的溶液与含有 $2.0\\,\\mathrm{mmol}$ $\\mathrm{Ca(OH)_2}$ 的澄清溶液充分混合。按高中化学常用的反应计量模型，忽略沉淀的微量溶解，下列能表示混合后总反应的净离子方程式是（　　）。",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}↓+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}↓+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}↓+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "四个选项均满足原子守恒和电荷守恒，关键是核对实际消耗量。两种溶液分别提供 $3.0\\,\\mathrm{mmol}$ 的 $\\mathrm{HCO_3^-}$ 和 $2.0\\,\\mathrm{mmol}$ 的 $\\mathrm{Ca^{2+}}$、$4.0\\,\\mathrm{mmol}$ 的 $\\mathrm{OH^-}$。先按较少的 $\\mathrm{HCO_3^-}$ 确定转化量：它消耗等量的 $\\mathrm{OH^-}$，生成 $3.0\\,\\mathrm{mmol}$ 的 $\\mathrm{CO_3^{2-}}$。其中 $2.0\\,\\mathrm{mmol}$ 与 $\\mathrm{Ca^{2+}}$ 形成沉淀，余下 $1.0\\,\\mathrm{mmol}$ 留在溶液中，故选 C。\n\nA 错：生成的碳酸根并非全部沉淀；若按该式让 $3.0\\,\\mathrm{mmol}$ 的 $\\mathrm{HCO_3^-}$ 全部反应，则需要 $3.0\\,\\mathrm{mmol}$ 的 $\\mathrm{Ca^{2+}}$，超过实际用量。B 错：按该式消耗全部 $\\mathrm{HCO_3^-}$ 时只消耗 $1.5\\,\\mathrm{mmol}$ 的 $\\mathrm{Ca^{2+}}$，却留下碳酸根和未沉淀的钙离子，反应没有写到最终状态。D 错：只写了碳酸氢根向碳酸根的转化，漏写了碳酸钙沉淀的生成。"
}
```

## after · gpt-6.3-astra · 第 1 次

24.429 秒 · 3814 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将 $30\\,\\mathrm{mL}$ $0.10\\,\\mathrm{mol/L}$ 的碳酸氢钠溶液与 $100\\,\\mathrm{mL}$ $0.020\\,\\mathrm{mol/L}$ 的氢氧化钙溶液混合，充分反应后，下列能正确表示该反应的净离子方程式的是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "先计算混合前各反应离子的物质的量：\n$ n(\\mathrm{HCO_3^-})=0.030\\times0.10\\,\\mathrm{mol}=3\\,\\mathrm{mmol}$；\n$ n(\\mathrm{Ca^{2+}})=0.100\\times0.020\\,\\mathrm{mol}=2\\,\\mathrm{mmol}$；\n$ n(\\mathrm{OH^-})=2n(\\mathrm{Ca^{2+}})=4\\,\\mathrm{mmol}$。\n\n按“以少定多”法分两步判断：\n① $\\mathrm{HCO_3^-}$ 与 $\\mathrm{OH^-}$ 按 $1:1$ 反应，$\\mathrm{HCO_3^-}$ 不足，故消耗 $3\\,\\mathrm{mmol}$ $\\mathrm{OH^-}$，生成 $3\\,\\mathrm{mmol}$ $\\mathrm{CO_3^{2-}}$。\n② $\\mathrm{Ca^{2+}}$ 与 $\\mathrm{CO_3^{2-}}$ 按 $1:1$ 反应，$\\mathrm{Ca^{2+}}$ 不足，故生成 $2\\,\\mathrm{mmol}$ $\\mathrm{CaCO_3}$ 沉淀，剩余 $1\\,\\mathrm{mmol}$ $\\mathrm{CO_3^{2-}}$。\n\n因此，实际参加反应的 $\\mathrm{Ca^{2+}}$、$\\mathrm{HCO_3^-}$、$\\mathrm{OH^-}$ 的物质的量之比为 $2:3:3$，C正确。\n\nA错误：该式适用于 $\\mathrm{Ca^{2+}}$ 足以沉淀全部生成的 $\\mathrm{CO_3^{2-}}$ 的情况，本题中 $\\mathrm{Ca^{2+}}$ 不足。\nB错误：该式要求每消耗 $1\\,\\mathrm{mol}$ $\\mathrm{Ca^{2+}}$，同时消耗 $2\\,\\mathrm{mol}$ $\\mathrm{HCO_3^-}$。本题中若消耗全部 $2\\,\\mathrm{mmol}$ $\\mathrm{Ca^{2+}}$，则按该式需要 $4\\,\\mathrm{mmol}$ $\\mathrm{HCO_3^-}$，超过实际用量。\nD错误：只表示了酸碱反应，遗漏了生成的 $\\mathrm{CO_3^{2-}}$ 与 $\\mathrm{Ca^{2+}}$ 形成沉淀的反应。\n\n四个选项均满足原子守恒和电荷守恒，但只有C同时符合实际用量和最终反应状态。"
}
```

## after · gpt-6.3-astra · 第 2 次

22.047 秒 · 3697 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将 $30\\ \\mathrm{mL}$ 浓度为 $0.020\\ \\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{NaHCO_3}$ 溶液与 $20\\ \\mathrm{mL}$ 浓度为 $0.020\\ \\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{Ca(OH)_2}$ 溶液混合，充分反应后，下列能正确表示该过程的净离子方程式的是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "由 $n=cV$ 可知，$n(\\mathrm{NaHCO_3}):n[\\mathrm{Ca(OH)_2}]=3:2$，故混合前 $n(\\mathrm{HCO_3^-}):n(\\mathrm{Ca^{2+}}):n(\\mathrm{OH^-})=3:2:4$。\n\n先判断中和反应：$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$。以少量的 $\\mathrm{HCO_3^-}$ 定量，3 份 $\\mathrm{HCO_3^-}$ 消耗3份 $\\mathrm{OH^-}$，生成3份 $\\mathrm{CO_3^{2-}}$，剩余1份 $\\mathrm{OH^-}$。\n\n再判断沉淀反应：$\\mathrm{Ca^{2+}+CO_3^{2-}=CaCO_3}\\downarrow$。以少量的 $\\mathrm{Ca^{2+}}$ 定量，2份 $\\mathrm{Ca^{2+}}$ 只能沉淀2份 $\\mathrm{CO_3^{2-}}$，另有1份 $\\mathrm{CO_3^{2-}}$ 留在溶液中。合并两个反应，得到C项。\n\nA项错误：认为生成的 $\\mathrm{CO_3^{2-}}$ 全部形成沉淀，但题给的 $\\mathrm{Ca^{2+}}$ 不足以沉淀全部 $\\mathrm{CO_3^{2-}}$。\n\nB项错误：该式适用于 $\\mathrm{NaHCO_3}$ 足量、$\\mathrm{Ca(OH)_2}$ 提供的 $\\mathrm{OH^-}$ 全部被消耗的情况。本题中 $\\mathrm{OH^-}$ 有剩余，实际消耗的 $\\mathrm{Ca^{2+}}$ 与 $\\mathrm{HCO_3^-}$ 的物质的量之比为 $2:3$，而非 $1:2$。\n\nC项正确：符合中和反应和沉淀反应的实际用量关系。\n\nD项错误：只写出了中和反应，遗漏了 $\\mathrm{Ca^{2+}}$ 与 $\\mathrm{CO_3^{2-}}$ 生成沉淀的反应。\n\n四个选项均满足原子守恒和电荷守恒，但只有C项同时符合题给用量和反应的最终状态。"
}
```

## after · gpt-6.3-astra · 第 3 次

27.139 秒 · 3954 token

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "向 $100\\,\\mathrm{mL}$ $0.015\\,\\mathrm{mol/L}$ 的碳酸氢钠溶液中加入 $100\\,\\mathrm{mL}$ $0.010\\,\\mathrm{mol/L}$ 的氢氧化钙溶液，充分反应。下列能正确表示该反应全过程的净离子方程式是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow\\mathrm{+CO_3^{2-}+2H_2O}$",
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow\\mathrm{+H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow\\mathrm{+CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "第一步：根据用量确定各离子的物质的量。\n\n$n(\\mathrm{HCO_3^-})=0.100\\times0.015\\,\\mathrm{mol}=1.5\\times10^{-3}\\,\\mathrm{mol}$，$n(\\mathrm{Ca^{2+}})=1.0\\times10^{-3}\\,\\mathrm{mol}$，$n(\\mathrm{OH^-})=2.0\\times10^{-3}\\,\\mathrm{mol}$。\n\n故 $n(\\mathrm{HCO_3^-}):n(\\mathrm{Ca^{2+}}):n(\\mathrm{OH^-})=3:2:4$。\n\n第二步：分别对中和反应和沉淀反应运用“以少定多”法。\n\n① 中和反应中，$\\mathrm{HCO_3^-}$ 相对不足。以各离子的初始物质的量之比为基准，3 份 $\\mathrm{HCO_3^-}$ 消耗 3 份 $\\mathrm{OH^-}$，生成 3 份 $\\mathrm{CO_3^{2-}}$，剩余 1 份 $\\mathrm{OH^-}$。\n\n② 沉淀反应中，$\\mathrm{Ca^{2+}}$ 相对不足。2 份 $\\mathrm{Ca^{2+}}$ 只能与 2 份 $\\mathrm{CO_3^{2-}}$ 生成沉淀，剩余 1 份 $\\mathrm{CO_3^{2-}}$。\n\n第三步：逐项判断。\n\nA 错误：虽然原子、电荷均守恒，但该式中消耗的 $\\mathrm{HCO_3^-}$ 与 $\\mathrm{Ca^{2+}}$ 的物质的量之比为 $2:1$，适用于碳酸氢钠足量、氢氧化钙中的两种离子均完全反应的情况，与题给用量不符。\n\nB 错误：虽然原子、电荷均守恒，但该式认为生成的 $\\mathrm{CO_3^{2-}}$ 全部转化为沉淀，忽略了本题中 $\\mathrm{Ca^{2+}}$ 不足，仍有部分 $\\mathrm{CO_3^{2-}}$ 留在溶液中。\n\nC 正确：实际消耗的 $\\mathrm{Ca^{2+}}$、$\\mathrm{HCO_3^-}$、$\\mathrm{OH^-}$ 的物质的量之比为 $2:3:3$，生成的 $\\mathrm{CaCO_3}$ 与剩余的 $\\mathrm{CO_3^{2-}}$ 的物质的量之比为 $2:1$，符合题意。\n\nD 错误：虽然原子、电荷均守恒，但只表示了 $\\mathrm{HCO_3^-}$ 与 $\\mathrm{OH^-}$ 的中和反应，遗漏了 $\\mathrm{Ca^{2+}}$ 与 $\\mathrm{CO_3^{2-}}$ 生成沉淀的反应。\n\n故选 C。\n\n关键点：四个选项均满足原子守恒和电荷守恒，还需分别判断中和反应与沉淀反应中哪种离子不足，不能机械套用某一种反应物过量时的离子方程式。"
}
```
