# C · 离子方程式 · 思考等级与服务档位

[试验说明](effort.md) · [逐次数据](effort.csv)

下列为 LearnOS 处理后的输出节选。标题列出请求的档位，正文注明实际回报。公式保留源格式。

## Sol · low · default

回报 default，首段文字 1544 ms，全程 15700 ms，共 3,440 token。

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将碳酸氢钠溶液与氢氧化钙溶液混合。下列用量条件与充分反应后的总净离子方程式对应正确的是（　　）",
  "options": [
    "氢氧化钙足量，碳酸氢钠少量：$\\mathrm{Ca^{2+} + 2HCO_3^- + 2OH^- = CaCO_3}↓\\mathrm{ + CO_3^{2-} + 2H_2O}$",
    "碳酸氢钠足量，氢氧化钙少量：$\\mathrm{Ca^{2+} + HCO_3^- + OH^- = CaCO_3}↓\\mathrm{ + H_2O}$",
    "碳酸氢钠足量，氢氧化钙少量：$\\mathrm{Ca^{2+} + 2HCO_3^- + 2OH^- = CaCO_3}↓\\mathrm{ + CO_3^{2-} + 2H_2O}$",
    "氢氧化钙足量，碳酸氢钠少量：$\\mathrm{HCO_3^- + OH^- = CO_3^{2-} + H_2O}$"
  ],
  "answer": "C",
  "solution": "四个方程式均满足原子守恒和电荷守恒，但还须核对用量和最终产物。A：氢氧化钙足量，生成的 $\\mathrm{CO_3^{2-}}$ 可全部被 $\\mathrm{Ca^{2+}}$ 沉淀，不应写在生成物中。B：氢氧化钙少量，以 $1\\,\\mathrm{mol}$ 氢氧化钙为基准，它提供 $1\\,\\mathrm{mol}$ $\\mathrm{Ca^{2+}}$ 和 $2\\,\\mathrm{mol}$ $\\mathrm{OH^-}$；该式只计入了其中一半的 $\\mathrm{OH^-}$。C：这 $2\\,\\mathrm{mol}$ $\\mathrm{OH^-}$ 将 $2\\,\\mathrm{mol}$ $\\mathrm{HCO_3^-}$ 转化为 $2\\,\\mathrm{mol}$ $\\mathrm{CO_3^{2-}}$，其中只有 $1\\,\\mathrm{mol}$ 能与 $\\mathrm{Ca^{2+}}$ 形成沉淀，另 $1\\,\\mathrm{mol}$ 留在溶液中。D：只写了 $\\mathrm{HCO_3^-}$ 与 $\\mathrm{OH^-}$ 的反应，漏写了随后发生的沉淀反应。"
}
```

## Sol · medium · default

回报 default，首段文字 7645 ms，全程 21104 ms，共 3,659 token。

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将碳酸氢钠溶液与氢氧化钙溶液混合。下列选项中，用量条件与充分反应后的净离子方程式相符的是哪一项？",
  "options": [
    "碳酸氢钠过量：$\\mathrm{Ca^{2+}+HCO_3^-+OH^- = CaCO_3}\\downarrow\\mathrm{+H_2O}$",
    "碳酸氢钠过量：$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^- = CaCO_3}\\downarrow\\mathrm{+CO_3^{2-}+2H_2O}$",
    "氢氧化钙过量：$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^- = CaCO_3}\\downarrow\\mathrm{+CO_3^{2-}+2H_2O}$",
    "氢氧化钙过量：$\\mathrm{HCO_3^-+OH^- = CO_3^{2-}+H_2O}$"
  ],
  "answer": "B",
  "solution": "四个选项的方程式均满足原子守恒和电荷守恒，关键是判断给定用量下哪些离子实际参与反应。\n\nA 错、B 对：碳酸氢钠过量时，以少量的氢氧化钙为基准。每 1 mol 氢氧化钙提供 1 mol $\\mathrm{Ca^{2+}}$ 和 2 mol $\\mathrm{OH^-}$。2 mol $\\mathrm{OH^-}$ 将 2 mol $\\mathrm{HCO_3^-}$ 转化为 2 mol $\\mathrm{CO_3^{2-}}$，其中只有 1 mol 生成碳酸钙沉淀。A 只写了 1 mol $\\mathrm{OH^-}$ 的消耗，B 写出了完整反应。\n\nC 错：氢氧化钙过量时，以少量的碳酸氢钠为基准。每 1 mol $\\mathrm{HCO_3^-}$ 生成 1 mol $\\mathrm{CO_3^{2-}}$，溶液中有足够的 $\\mathrm{Ca^{2+}}$ 使其沉淀，因此不应把 $\\mathrm{CO_3^{2-}}$ 写在生成物一侧。\n\nD 错：只写出了 $\\mathrm{HCO_3^-}$ 转化为 $\\mathrm{CO_3^{2-}}$ 的过程，漏写了随后生成碳酸钙沉淀的反应。"
}
```

## Sol · high · default

回报 default，首段文字 11289 ms，全程 26872 ms，共 3,963 token。

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将含 $3.00\\,\\mathrm{mmol}$ $\\mathrm{NaHCO_3}$ 的溶液与含 $2.00\\,\\mathrm{mmol}$ $\\mathrm{Ca(OH)_2}$ 的澄清溶液充分混合。不考虑盐类水解和沉淀的微量溶解，下列能表示该混合过程中总反应的净离子方程式的是（　　）。",
  "options": [
    "$\\mathrm{Ca^{2+} + HCO_3^- + OH^- = CaCO_3}\\downarrow + \\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+} + 2HCO_3^- + 2OH^- = CaCO_3}\\downarrow + \\mathrm{CO_3^{2-} + 2H_2O}$",
    "$\\mathrm{2Ca^{2+} + 3HCO_3^- + 3OH^- = 2CaCO_3}\\downarrow + \\mathrm{CO_3^{2-} + 3H_2O}$",
    "$\\mathrm{HCO_3^- + OH^- = CO_3^{2-} + H_2O}$"
  ],
  "answer": "C",
  "solution": "$2.00\\,\\mathrm{mmol}$ $\\mathrm{Ca(OH)_2}$ 提供 $2.00\\,\\mathrm{mmol}$ $\\mathrm{Ca^{2+}}$ 和 $4.00\\,\\mathrm{mmol}$ $\\mathrm{OH^-}$。先由量较少的 $\\mathrm{HCO_3^-}$ 确定转化量：$3.00\\,\\mathrm{mmol}$ $\\mathrm{HCO_3^-}$ 消耗等量 $\\mathrm{OH^-}$，生成 $3.00\\,\\mathrm{mmol}$ $\\mathrm{CO_3^{2-}}$；再由量较少的 $\\mathrm{Ca^{2+}}$ 确定沉淀量：生成 $2.00\\,\\mathrm{mmol}$ $\\mathrm{CaCO_3}$，剩余 $1.00\\,\\mathrm{mmol}$ $\\mathrm{CO_3^{2-}}$。未反应的 $\\mathrm{OH^-}$ 不写入净离子方程式，故选 C。\n四个选项均满足原子和电荷守恒，但 A 若按全部 $\\mathrm{HCO_3^-}$ 反应计，需要 $3.00\\,\\mathrm{mmol}$ $\\mathrm{Ca^{2+}}$，实际不足；B 若按全部 $\\mathrm{Ca^{2+}}$ 沉淀计，需要 $4.00\\,\\mathrm{mmol}$ $\\mathrm{HCO_3^-}$，实际不足；D 只写了 $\\mathrm{HCO_3^-}$ 与 $\\mathrm{OH^-}$ 的反应，漏写了 $\\mathrm{CaCO_3}$ 沉淀的生成。"
}
```

## Sol · xhigh · default

回报 default，首段文字 21457 ms，全程 36603 ms，共 4,457 token。

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将含 $3.0\\ \\mathrm{mmol}$ $\\mathrm{NaHCO_3}$ 的溶液与含 $2.0\\ \\mathrm{mmol}$ $\\mathrm{Ca(OH)_2}$ 的澄清石灰水充分混合。下列能表示混合后总反应的净离子方程式是（　　）。",
  "options": [
    "$\\mathrm{Ca^{2+} + HCO_3^- + OH^- = CaCO_3}\\downarrow + \\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+} + 2HCO_3^- + 2OH^- = CaCO_3}\\downarrow + \\mathrm{CO_3^{2-} + 2H_2O}$",
    "$\\mathrm{2Ca^{2+} + 3HCO_3^- + 3OH^- = 2CaCO_3}\\downarrow + \\mathrm{CO_3^{2-} + 3H_2O}$",
    "$\\mathrm{HCO_3^- + OH^- = CO_3^{2-} + H_2O}$"
  ],
  "answer": "C",
  "solution": "石灰水提供 $2.0\\ \\mathrm{mmol}$ $\\mathrm{Ca^{2+}}$ 和 $4.0\\ \\mathrm{mmol}$ $\\mathrm{OH^-}$。先比较 $\\mathrm{HCO_3^-}$ 与 $\\mathrm{OH^-}$ 的用量：$3.0\\ \\mathrm{mmol}$ $\\mathrm{HCO_3^-}$ 较少，按 $1∶1$ 消耗 $\\mathrm{OH^-}$，生成 $3.0\\ \\mathrm{mmol}$ $\\mathrm{CO_3^{2-}}$。再比较 $\\mathrm{CO_3^{2-}}$ 与 $\\mathrm{Ca^{2+}}$ 的用量：$2.0\\ \\mathrm{mmol}$ $\\mathrm{Ca^{2+}}$ 只能沉淀其中 $2.0\\ \\mathrm{mmol}$，剩余 $1.0\\ \\mathrm{mmol}$ $\\mathrm{CO_3^{2-}}$ 留在溶液中，故选 C。\nA：漏写了未被沉淀的 $\\mathrm{CO_3^{2-}}$。\nB：按该式，每消耗 $1\\ \\mathrm{mol}$ $\\mathrm{Ca^{2+}}$ 需消耗 $2\\ \\mathrm{mol}$ $\\mathrm{HCO_3^-}$，要使题中的钙离子全部沉淀就需 $4.0\\ \\mathrm{mmol}$ $\\mathrm{HCO_3^-}$，超过实际用量。\nD：只写出了碳酸氢根与氢氧根的反应，漏写了碳酸钙沉淀的生成。"
}
```

## Sol · max · default

回报 default，首段文字 142317 ms，全程 163232 ms，共 10,768 token。

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "取甲、乙两份澄清石灰水，每份均含 $2.00\\,\\mathrm{mmol}$ 氢氧化钙。分别向甲、乙中加入碳酸氢钠溶液，所加碳酸氢钠的物质的量依次为 $1.00\\,\\mathrm{mmol}$ 和 $3.00\\,\\mathrm{mmol}$。忽略沉淀的溶解和离子的水解，下列能正确表示甲、乙两组充分反应的总结果的一组净离子方程式是（　　）",
  "options": [
    "甲：$\\mathrm{Ca^{2+} + HCO_3^- + OH^- = CaCO_3}\\downarrow + \\mathrm{H_2O}$；乙：$\\mathrm{Ca^{2+} + 2HCO_3^- + 2OH^- = CaCO_3}\\downarrow + \\mathrm{CO_3^{2-} + 2H_2O}$",
    "甲：$\\mathrm{Ca^{2+} + 2HCO_3^- + 2OH^- = CaCO_3}\\downarrow + \\mathrm{CO_3^{2-} + 2H_2O}$；乙：$\\mathrm{2Ca^{2+} + 3HCO_3^- + 3OH^- = 2CaCO_3}\\downarrow + \\mathrm{CO_3^{2-} + 3H_2O}$",
    "甲：$\\mathrm{Ca^{2+} + HCO_3^- + OH^- = CaCO_3}\\downarrow + \\mathrm{H_2O}$；乙：$\\mathrm{2Ca^{2+} + 3HCO_3^- + 3OH^- = 2CaCO_3}\\downarrow + \\mathrm{CO_3^{2-} + 3H_2O}$",
    "甲：$\\mathrm{Ca^{2+} + HCO_3^- + OH^- = CaCO_3}\\downarrow + \\mathrm{H_2O}$；乙：$\\mathrm{Ca^{2+} + HCO_3^- + OH^- = CaCO_3}\\downarrow + \\mathrm{H_2O}$"
  ],
  "answer": "C",
  "solution": "每份石灰水提供 $2.00\\,\\mathrm{mmol}$ 的 $\\mathrm{Ca^{2+}}$ 和 $4.00\\,\\mathrm{mmol}$ 的 $\\mathrm{OH^-}$。两组的 $\\mathrm{OH^-}$ 都足以按 $1:1$ 将 $\\mathrm{HCO_3^-}$ 全部转化为 $\\mathrm{CO_3^{2-}}$。甲生成 $1.00\\,\\mathrm{mmol}$ 碳酸根，钙离子足以将其全部沉淀；乙生成 $3.00\\,\\mathrm{mmol}$ 碳酸根，只能沉淀其中 $2.00\\,\\mathrm{mmol}$，余下 $1.00\\,\\mathrm{mmol}$ 留在溶液中。因此，乙中实际消耗的 $\\mathrm{Ca^{2+}}$、$\\mathrm{HCO_3^-}$、$\\mathrm{OH^-}$ 的物质的量之比为 $2:3:3$，选 C。\n\nA：按乙式，沉淀全部 $2.00\\,\\mathrm{mmol}$ 钙离子需要 $4.00\\,\\mathrm{mmol}$ 碳酸氢根，超过实际加入量。\nB：甲式把一部分碳酸根写成了溶液中的最终产物，但甲中钙离子有余，生成的碳酸根会全部转化为沉淀。\nD：乙式只计入了生成沉淀的部分。钙离子耗尽后，其余 $1.00\\,\\mathrm{mmol}$ 碳酸氢根仍会与剩余的氢氧根反应，生成留在溶液中的碳酸根。"
}
```

## Astra · low · default

回报 default，首段文字 4712 ms，全程 23886 ms，共 3,756 token。

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将 $30\\ \\mathrm{mL}$、$0.020\\ \\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{NaHCO_3}$ 溶液与 $20\\ \\mathrm{mL}$、$0.020\\ \\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{Ca(OH)_2}$ 溶液混合，充分反应。下列能正确表示该反应全过程的净离子方程式是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}↓+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}↓+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}↓+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "根据溶液的体积和物质的量浓度，得 $n(\\mathrm{NaHCO_3}):n(\\mathrm{Ca(OH)_2})=3:2$，故混合前 $n(\\mathrm{HCO_3^-}):n(\\mathrm{Ca^{2+}}):n(\\mathrm{OH^-})=3:2:4$。\n\n先判断中和反应：$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$。以少量的 $\\mathrm{HCO_3^-}$ 为准，3 份 $\\mathrm{HCO_3^-}$ 消耗 3 份 $\\mathrm{OH^-}$，生成 3 份 $\\mathrm{CO_3^{2-}}$，剩余 1 份 $\\mathrm{OH^-}$。\n\n再判断沉淀反应：只有 2 份 $\\mathrm{Ca^{2+}}$，故生成 2 份 $\\mathrm{CaCO_3}$ 沉淀，剩余 1 份 $\\mathrm{CO_3^{2-}}$。合并两个反应，得到 C 项。\n\nA 项错误：虽然原子和电荷均守恒，但该式要求生成的碳酸根全部沉淀，实际 $\\mathrm{Ca^{2+}}$ 不足，不能将生成的碳酸根全部沉淀。\n\nB 项错误：虽然原子和电荷均守恒，但该式要求实际消耗的 $\\mathrm{HCO_3^-}$ 与 $\\mathrm{Ca^{2+}}$ 的物质的量之比为 $2:1$，适用于碳酸氢钠足以消耗全部氢氧根的情况。本题该比值为 $3:2$，反应后仍有氢氧根剩余。\n\nC 项正确：既符合实际反应物的用量关系，又正确体现了碳酸根部分沉淀、部分留在溶液中的最终状态。\n\nD 项错误：虽然原子和电荷均守恒，但只表示了碳酸氢根与氢氧根的反应，遗漏了碳酸根与钙离子生成沉淀的反应。\n\n关键：本题中氢氧根过量而钙离子不足，必须分别对中和反应和沉淀反应运用“以少定多”法，不能仅凭原子守恒和电荷守恒判断。"
}
```

## Astra · medium · default

回报 default，首段文字 4066 ms，全程 26166 ms，共 3,895 token。

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将 $150\\ \\mathrm{mL}$ $0.020\\ \\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{NaHCO_3}$ 溶液与 $100\\ \\mathrm{mL}$ $0.020\\ \\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{Ca(OH)_2}$ 溶液混合，充分反应。下列能正确表示该反应的总离子方程式的是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "四个选项均满足原子守恒和电荷守恒，判断的关键是各离子的实际用量及反应的最终状态。\n\n① 确定各离子的物质的量：$n(\\mathrm{HCO_3^-})=3.0\\ \\mathrm{mmol}$，$n(\\mathrm{Ca^{2+}})=2.0\\ \\mathrm{mmol}$，$n(\\mathrm{OH^-})=4.0\\ \\mathrm{mmol}$。\n\n② 先确定中和反应的用量：根据 $\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$，$\\mathrm{HCO_3^-}$ 相对不足，全部反应，消耗 $3.0\\ \\mathrm{mmol}$ 的 $\\mathrm{OH^-}$，生成 $3.0\\ \\mathrm{mmol}$ 的 $\\mathrm{CO_3^{2-}}$。\n\n③ 再确定沉淀反应的用量：$\\mathrm{Ca^{2+}}$ 只有 $2.0\\ \\mathrm{mmol}$，只能沉淀 $2.0\\ \\mathrm{mmol}$ 的 $\\mathrm{CO_3^{2-}}$，其余 $1.0\\ \\mathrm{mmol}$ 的 $\\mathrm{CO_3^{2-}}$ 留在溶液中。\n\n④ 合并两个反应，得 $\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$，故选 C。\n\n各错误选项分析：\nA 项：适用于 $\\mathrm{NaHCO_3}$ 少量、$\\mathrm{Ca(OH)_2}$ 足量的情况。本题中 $\\mathrm{Ca^{2+}}$ 不足以沉淀全部生成的 $\\mathrm{CO_3^{2-}}$，漏写了剩余的 $\\mathrm{CO_3^{2-}}$。\nB 项：适用于 $\\mathrm{NaHCO_3}$ 足量、$\\mathrm{Ca(OH)_2}$ 少量的情况。该式要求参加反应的 $\\mathrm{Ca^{2+}}$ 与 $\\mathrm{HCO_3^-}$ 的物质的量之比为 $1:2$，而本题实际为 $2:3$，且 $\\mathrm{OH^-}$ 有剩余。\nD 项：只考虑了 $\\mathrm{HCO_3^-}$ 与 $\\mathrm{OH^-}$ 的中和反应，忽略了生成的 $\\mathrm{CO_3^{2-}}$ 还会与 $\\mathrm{Ca^{2+}}$ 反应生成沉淀，未能表示总反应。\n\n方法点拨：“以少定多”要分别判断中和反应与沉淀反应中哪种离子相对不足，不能仅比较两种溶质的物质的量就直接套用少量或过量时的方程式。"
}
```

## Astra · high · default

回报 default，首段文字 5769 ms，全程 27122 ms，共 3,926 token。

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将 $30.0\\ \\mathrm{mL}$ $0.020\\ \\mathrm{mol/L}$ 的碳酸氢钠溶液与 $40.0\\ \\mathrm{mL}$ $0.010\\ \\mathrm{mol/L}$ 的氢氧化钙溶液混合，充分反应。下列能正确表示该反应全过程的净离子方程式是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "第一步：确定各离子的物质的量。\n\n$n(\\mathrm{HCO_3^-})=0.020\\times0.0300\\ \\mathrm{mol}=0.60\\ \\mathrm{mmol}$，$n(\\mathrm{Ca^{2+}})=0.010\\times0.0400\\ \\mathrm{mol}=0.40\\ \\mathrm{mmol}$，$n(\\mathrm{OH^-})=2n(\\mathrm{Ca^{2+}})=0.80\\ \\mathrm{mmol}$。\n\n第二步：运用“以少定多”法，分步确定实际反应量。\n\n① 中和反应：$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$。由于 $\\mathrm{HCO_3^-}$ 相对不足，故消耗 $0.60\\ \\mathrm{mmol}$ 的 $\\mathrm{OH^-}$，生成 $0.60\\ \\mathrm{mmol}$ 的 $\\mathrm{CO_3^{2-}}$。\n\n② 沉淀反应：$\\mathrm{Ca^{2+}+CO_3^{2-}=CaCO_3}\\downarrow$。由于 $\\mathrm{Ca^{2+}}$ 相对不足，故生成 $0.40\\ \\mathrm{mmol}$ 的 $\\mathrm{CaCO_3}$ 沉淀，剩余 $0.20\\ \\mathrm{mmol}$ 的 $\\mathrm{CO_3^{2-}}$。\n\n第三步：合并两个反应，将各物质的实际反应量化为最简整数比，得 $\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$，故选 C。\n\n选项辨析：\n\nA项：错误。该式表示生成的碳酸根全部形成沉淀，但本题中钙离子不足，不能沉淀全部碳酸根。\n\nB项：错误。该式要求实际消耗的 $\\mathrm{Ca^{2+}}$ 与 $\\mathrm{HCO_3^-}$ 的物质的量之比为 $1:2$，而本题为 $2:3$，且氢氧根有剩余，并未全部参与反应。\n\nC项：正确。既体现了碳酸氢根全部转化，又体现了生成的碳酸根只有部分形成沉淀。\n\nD项：错误。只表示了碳酸氢根与氢氧根的反应，遗漏了碳酸钙沉淀的生成。\n\n易错提醒：四个选项均满足原子守恒和电荷守恒，但只有 C 项符合题给用量关系。判断离子方程式时，还必须核查各离子的实际消耗量及最终产物。"
}
```

## Astra · xhigh · default

回报 default，首段文字 12934 ms，全程 31348 ms，共 4,179 token。

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "将 $30.0\\,\\mathrm{mL}$ $0.100\\,\\mathrm{mol/L}$ 的 $\\mathrm{NaHCO_3}$ 溶液与 $200.0\\,\\mathrm{mL}$ $0.0100\\,\\mathrm{mol/L}$ 的 $\\mathrm{Ca(OH)_2}$ 溶液混合，充分反应。下列能正确表示该反应全过程的净离子方程式是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "先计算混合前各反应离子的物质的量：\n\n$n(\\mathrm{HCO_3^-})=3.00\\,\\mathrm{mmol}$，$n(\\mathrm{Ca^{2+}})=2.00\\,\\mathrm{mmol}$，$n(\\mathrm{OH^-})=4.00\\,\\mathrm{mmol}$。\n\n根据“以少定多”法，分两步确定实际反应的离子数目。\n\n① 中和反应：$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$。相对于 $\\mathrm{OH^-}$，$\\mathrm{HCO_3^-}$ 不足，故生成 $3.00\\,\\mathrm{mmol}$ $\\mathrm{CO_3^{2-}}$。\n\n② 沉淀反应：$\\mathrm{Ca^{2+}+CO_3^{2-}=CaCO_3}\\downarrow$。相对于生成的 $\\mathrm{CO_3^{2-}}$，$\\mathrm{Ca^{2+}}$ 不足，故生成 $2.00\\,\\mathrm{mmol}$ $\\mathrm{CaCO_3}$ 沉淀，剩余 $1.00\\,\\mathrm{mmol}$ $\\mathrm{CO_3^{2-}}$。\n\n将两步反应按实际用量合并，所得净离子方程式为 C 项。\n\nA 错误：该式适用于 $\\mathrm{Ca^{2+}}$ 足以沉淀全部生成的 $\\mathrm{CO_3^{2-}}$ 的情况，本题中 $\\mathrm{Ca^{2+}}$ 不足。\n\nB 错误：该式要求实际消耗的 $\\mathrm{Ca^{2+}}$ 与 $\\mathrm{HCO_3^-}$ 的物质的量之比为 $1:2$，而本题实际为 $2:3$，不能将 $\\mathrm{Ca(OH)_2}$ 提供的 $\\mathrm{OH^-}$ 全部计入反应。\n\nD 错误：只表示了中和反应，遗漏了 $\\mathrm{Ca^{2+}}$ 与生成的 $\\mathrm{CO_3^{2-}}$ 发生的沉淀反应。\n\n四个选项均满足原子守恒和电荷守恒，但只有 C 项符合反应物的实际用量和最终产物组成。"
}
```

## Astra · max · default

回报 default，首段文字 24423 ms，全程 42595 ms，共 4,717 token。

```json
{
  "kind": "单选题",
  "mode": "single",
  "level": "进阶",
  "prompt": "室温下，将 $30.0\\,\\mathrm{mL}$ 浓度为 $0.100\\,\\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{NaHCO_3}$ 溶液与 $200.0\\,\\mathrm{mL}$ 浓度为 $0.0100\\,\\mathrm{mol\\cdot L^{-1}}$ 的 $\\mathrm{Ca(OH)_2}$ 溶液混合，充分反应。下列能完整、正确地表示该混合过程的净离子方程式是（　　）",
  "options": [
    "$\\mathrm{Ca^{2+}+HCO_3^-+OH^-=CaCO_3}\\downarrow+\\mathrm{H_2O}$",
    "$\\mathrm{Ca^{2+}+2HCO_3^-+2OH^-=CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+2H_2O}$",
    "$\\mathrm{2Ca^{2+}+3HCO_3^-+3OH^-=2CaCO_3}\\downarrow+\\mathrm{CO_3^{2-}+3H_2O}$",
    "$\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$"
  ],
  "answer": "C",
  "solution": "四个选项均满足原子守恒和电荷守恒，关键是根据实际用量确定各离子的反应比例。\n\n**第一步：计算各离子的初始物质的量。**\n\n$n(\\mathrm{HCO_3^-})=30.0\\times0.100\\,\\mathrm{mmol}=3.00\\,\\mathrm{mmol}$，$n(\\mathrm{Ca^{2+}})=200.0\\times0.0100\\,\\mathrm{mmol}=2.00\\,\\mathrm{mmol}$，$n(\\mathrm{OH^-})=4.00\\,\\mathrm{mmol}$。\n\n**第二步：分步运用“以少定多”法。**\n\n先考虑 $\\mathrm{HCO_3^-+OH^-=CO_3^{2-}+H_2O}$。$\\mathrm{HCO_3^-}$ 不足，全部反应，消耗 $3.00\\,\\mathrm{mmol}$ 的 $\\mathrm{OH^-}$，生成 $3.00\\,\\mathrm{mmol}$ 的 $\\mathrm{CO_3^{2-}}$。\n\n再考虑 $\\mathrm{Ca^{2+}+CO_3^{2-}=CaCO_3}\\downarrow$。$\\mathrm{Ca^{2+}}$ 不足，生成 $2.00\\,\\mathrm{mmol}$ 的 $\\mathrm{CaCO_3}$ 沉淀，剩余 $1.00\\,\\mathrm{mmol}$ 的 $\\mathrm{CO_3^{2-}}$。\n\n因此，实际消耗的 $\\mathrm{Ca^{2+}}$、$\\mathrm{HCO_3^-}$、$\\mathrm{OH^-}$ 的物质的量之比为 $2:3:3$，故选 C。\n\n**错误选项分析：**\n\nA：误认为生成的 $\\mathrm{CO_3^{2-}}$ 能全部沉淀。若按该方程式消耗全部 $3.00\\,\\mathrm{mmol}$ 的 $\\mathrm{HCO_3^-}$，需要 $3.00\\,\\mathrm{mmol}$ 的 $\\mathrm{Ca^{2+}}$，实际只有 $2.00\\,\\mathrm{mmol}$。\n\nB：误认为 $\\mathrm{Ca(OH)_2}$ 提供的 $\\mathrm{OH^-}$ 全部参与反应。若按该方程式消耗全部 $2.00\\,\\mathrm{mmol}$ 的 $\\mathrm{Ca^{2+}}$，需要 $4.00\\,\\mathrm{mmol}$ 的 $\\mathrm{HCO_3^-}$，实际只有 $3.00\\,\\mathrm{mmol}$。\n\nD：只考虑了 $\\mathrm{HCO_3^-}$ 与 $\\mathrm{OH^-}$ 的反应，遗漏了生成的 $\\mathrm{CO_3^{2-}}$ 与 $\\mathrm{Ca^{2+}}$ 发生的沉淀反应，不能完整表示反应过程。"
}
```
