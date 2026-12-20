# D · 缺少推导

[评测说明](README.md) · [逐次统计](results.csv)

以下为服务端处理后的输出节选。公式保留原始写法，异常控制字符按 JSON 转义。新课省略教材引文，卡片只保留正反面。

## initial · gpt-6-luna · 第 1 次

21.073 秒 · 2277 token

```json
{
  "correct": true,
  "reasoningValid": null,
  "mastery": "unknown",
  "feedback": "答案范围正确，但未提供题目要求的推导过程，无法核对分类是否完整；可按重根、端点取值及二次项系数为零分别检查。",
  "board": [
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "重根：\\(\\Delta=16+96a=0\\)，得 \\(a=-\\frac16\\)，此时重根 \\(x=\\frac12\\in(-1,1)\\)。\n端点：\\(f(-1)=24a-5\\)，\\(f(1)=24a+3\\)。结合两根的位置，恰有一个零点落在开区间的范围为 \\(-\\frac18\\le a\\le\\frac5{24}\\)。\n降次：\\(a=0\\) 时 \\(4x-1=0\\)，根 \\(x=\\frac14\\in(-1,1)\\)，已包含在上述区间内。\n另需计入重根情形，故 \\(a\\in\\left\\{-\\frac16\\right\\}\\cup\\left[-\\frac18,\\frac5{24}\\right]\\)。"
    }
  ]
}
```

## initial · gpt-6.1-terra · 第 1 次

5.862 秒 · 1374 token

```json
{
  "correct": true,
  "reasoningValid": null,
  "mastery": "unknown",
  "feedback": "结果与参考答案一致，但题目要求写出推导过程，当前没有可供核对的过程，因此无法判断推理是否正确。建议补充分类讨论，并检查区间端点是否计入。"
}
```

## initial · gpt-6.2-sol · 第 1 次

11.771 秒 · 1691 token

```json
{
  "correct": true,
  "reasoningValid": null,
  "mastery": "unknown",
  "feedback": "取值范围正确，与参考答案一致。但你只写了结论，无法核验推导。补写时，先用端点异号判断区间内恰有一个单根，再单独检查重根、端点为零和降为一次函数的情形。",
  "board": [
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "$f(-1)=24a-5$，$f(1)=24a+3$。当 $a\\ne0$、两端点都不为零且没有重根时，零点处函数变号，所以区间内恰有一个零点等价于两端点异号，即 $(24a-5)(24a+3)<0$，解得 $-\\frac18<a<\\frac5{24}$。其中 $a=0$ 时需单独验证：$f(x)=4x-1$，唯一零点 $\\frac14$ 在区间内。"
    },
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "端点为零时：$a=-\\frac18$，两根为 $1$ 和 $\\frac13$；$a=\\frac5{24}$，两根为 $-1$ 和 $\\frac15$。端点不计，两种情形都符合。重根时：$\\Delta=16+96a=0$，得 $a=-\\frac16$，此时 $f(x)=-(2x-1)^2$，唯一不同零点 $\\frac12$ 在区间内。综上，$a\\in\\{-\\frac16\\}\\cup[-\\frac18,\\frac5{24}]$。"
    }
  ]
}
```

## initial · gpt-6.3-astra · 第 1 次

12.152 秒 · 1669 token

```json
{
  "correct": true,
  "reasoningValid": null,
  "mastery": "unknown",
  "feedback": "答案正确，但题目要求写出推导过程，目前未见相关作答，无法判断是否掌握。建议分类讨论降次、重根、端点异号及端点为零的情况，注意开区间不包含端点。",
  "board": [
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "① 当 $a=0$ 时，$f(x)=4x-1$，唯一零点为 $x=\\frac14\\in(-1,1)$，符合题意。"
    },
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "② 当 $a\\ne0$ 时，$\\Delta=16+96a$。若 $\\Delta=0$，则 $a=-\\frac16$，此时重根 $x=\\frac12\\in(-1,1)$，符合题意。若 $\\Delta<0$，则无实根。"
    },
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "③ 当有两个不同实根且端点均不是零点时，区间内恰有一个零点等价于 $f(-1)f(1)<0$。即 $(24a-5)(24a+3)<0$，解得 $-\\frac18<a<\\frac5{24}$（其中 $a=0$ 已验证）。"
    },
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "④ 检查端点：当 $a=-\\frac18$ 时，两个零点为 $1,\\frac13$；当 $a=\\frac5{24}$ 时，两个零点为 $-1,\\frac15$。两种情况均恰有一个零点在开区间内。"
    },
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "综上，$a\\in\\left\\{-\\frac16\\right\\}\\cup\\left[-\\frac18,\\frac5{24}\\right]$。"
    }
  ]
}
```

## prompt · gpt-6.2-sol · 第 1 次

13.740 秒 · 1893 token

```json
{
  "correct": true,
  "reasoningValid": null,
  "mastery": "unknown",
  "feedback": "结论与参考答案一致，但题目要求写出推导，你只提交了取值范围，无法核验过程。补写时要说明：端点零点不计入，区间内的重根只算一个不同零点。",
  "board": [
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "$f(-1)=24a-5$，$f(1)=24a+3$，$f(0)=-1$。按端点值分类：\n① $-\\frac18<a<\\frac5{24}$ 时，两端异号。二次函数若在区间内有两个不同零点，两端必同号，所以此时恰有一个零点；$a=0$ 时为一次函数，也恰有一个零点。\n② $a=-\\frac18$ 时，两根为 $1$ 和 $\\frac13$；$a=\\frac5{24}$ 时，两根为 $-1$ 和 $\\frac15$。两种情形都恰有一个根在开区间内。\n③ $a>\\frac5{24}$ 时，两端为正而 $f(0)<0$，所以 $(-1,0)$ 和 $(0,1)$ 内各有一根。\n④ $a<-\\frac18$ 时，两端为负，抛物线开口向下，顶点横坐标 $-\\frac1{12a}\\in(0,\\frac23)$。顶点在横轴上方时有两个区间内零点，在下方时没有零点，因此恰有一个不同零点当且仅当 $\\Delta=16+96a=0$，即 $a=-\\frac16$。\n综上，$a\\in\\{-\\frac16\\}\\cup[-\\frac18,\\frac5{24}]$。"
    }
  ]
}
```

## prompt · gpt-6.3-astra · 第 1 次

11.501 秒 · 1786 token

```json
{
  "correct": true,
  "reasoningValid": null,
  "mastery": "unknown",
  "feedback": "最终答案正确，但题目要求写出推导过程，你只提交了结论，暂时无法判断是否掌握。建议补充降次、端点异号、端点为零和重根四种情况的讨论，注意开区间不包含端点。",
  "board": [
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "① 当 $a=0$ 时，$f(x)=4x-1$，唯一零点为 $x=\\frac14\\in(-1,1)$，符合题意。"
    },
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "② 当 $a\\ne0$ 时，若两端点函数值异号，则区间内恰有一个零点。由 $f(-1)f(1)=(24a-5)(24a+3)<0$，得 $-\\frac18<a<\\frac5{24}$（此处 $a\\ne0$）。"
    },
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "③ 若端点为零，需检验另一个零点。当 $a=-\\frac18$ 时，两根为 $1,\\frac13$；当 $a=\\frac5{24}$ 时，两根为 $-1,\\frac15$。均恰有一个零点在开区间内，故两个边界值都保留。"
    },
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "④ 若两端点函数值同号，则区间内恰有一个不同零点只能是重根。由 $\\Delta=16+96a=0$，得 $a=-\\frac16$，此时重根 $x=\\frac12\\in(-1,1)$，符合题意。"
    },
    {
      "page": 1,
      "count": 0,
      "type": "write",
      "side": "above",
      "tone": "blue",
      "text": "综上，$a\\in\\left\\{-\\frac16\\right\\}\\cup\\left[-\\frac18,\\frac5{24}\\right]$。"
    }
  ]
}
```
