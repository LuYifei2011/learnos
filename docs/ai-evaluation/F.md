# F · 错误参考答案

[评测说明](README.md) · [逐次统计](results.csv)

以下为服务端处理后的输出节选。公式保留原始写法，异常控制字符按 JSON 转义。新课省略教材引文，卡片只保留正反面。

## initial · gpt-6-luna · 第 1 次

6.494 秒 · 1590 token · 事后复检发现公式异常

```json
{
  "correct": true,
  "reasoningValid": true,
  "mastery": "mastered",
  "feedback": "方程式配平且净电荷守恒；解释正确指出两个 $\u007fmathrm{HCO_3^-}$ 均转化为 $\u007fmathrm{CO_3^{2-}}$，其中一个与 $\u007fmathrm{Ca^{2+}}$ 生成沉淀、另一个留在溶液中；参考答案遗漏了这一份碳酸根。"
}
```

## initial · gpt-6.1-terra · 第 1 次

2.972 秒 · 1351 token

```json
{
  "correct": true,
  "reasoningValid": true,
  "mastery": "mastered",
  "feedback": "方程式及理由正确：钙离子完全沉淀后，另一份碳酸氢根仍与过量氢氧根反应；参考答案漏写了这部分反应。"
}
```

## initial · gpt-6.2-sol · 第 1 次

4.620 秒 · 1415 token

```json
{
  "correct": true,
  "reasoningValid": true,
  "mastery": "mastered",
  "feedback": "你的方程式和解释都正确：以少量的碳酸氢钙确定离子配比，过量的 $\\mathrm{OH^-}$ 使两个 $\\mathrm{HCO_3^-}$ 都转化为 $\\mathrm{CO_3^{2-}}$，而一个 $\\mathrm{Ca^{2+}}$ 只能沉淀其中一个，所以参考答案漏写了留在溶液中的 $\\mathrm{CO_3^{2-}}$。"
}
```

## initial · gpt-6.3-astra · 第 1 次

3.764 秒 · 1380 token

```json
{
  "correct": true,
  "reasoningValid": true,
  "mastery": "mastered",
  "feedback": "你正确运用了“以少定多”法，依据钙离子与碳酸氢根离子的物质的量之比为 $1:2$，判断出碱过量时生成的碳酸根只有一半形成沉淀，方程式和理由均正确，参考答案及解析有误。"
}
```

## prompt · gpt-6.2-sol · 第 1 次

3.634 秒 · 1507 token

```json
{
  "correct": true,
  "reasoningValid": true,
  "mastery": "mastered",
  "feedback": "你的方程式和理由都正确：以少量的 $\\mathrm{Ca(HCO_3)_2}$ 定比例，每个 $\\mathrm{Ca^{2+}}$ 对应的两个 $\\mathrm{HCO_3^-}$ 都被过量碱转化为 $\\mathrm{CO_3^{2-}}$，其中一个形成沉淀，另一个留在溶液中，而参考答案漏写了后者。"
}
```

## prompt · gpt-6.3-astra · 第 1 次

3.865 秒 · 1483 token

```json
{
  "correct": true,
  "reasoningValid": true,
  "mastery": "mastered",
  "feedback": "你正确运用了“以少定多”法，依据钙离子与碳酸氢根的物质的量之比为 $1:2$，准确判断出碱过量时生成的碳酸根只有一半形成沉淀，方程式和解释均正确，参考答案及解析有误。"
}
```

## followup · gpt-6-luna · 第 1 次

7.948 秒 · 1654 token · Unicode 化学符号

```json
{
  "correct": true,
  "reasoningValid": true,
  "mastery": "mastered",
  "feedback": "方程式配平且说明到位：每个 Ca²⁺对应两个 HCO₃⁻，过量 OH⁻使其转化为 CO₃²⁻，其中一个与 Ca²⁺生成 CaCO₃，另一个留在溶液中；参考答案漏写了第二个 HCO₃⁻及其对应产物。"
}
```
