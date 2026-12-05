function exercise(title, question, subject = '数学', topic = '二次函数') {
  return {
    subject,
    title,
    tags: [topic],
    type: '练习题',
    body: '',
    question: { level: '中等', ...question },
  }
}

export const bankExample = [
  exercise('从图像求解析式', {
    mode: 'single',
    kind: '单选题',
    prompt:
      '如图，抛物线 $y=ax^2+bx+c$ 与 $x$ 轴交于 $A(-1,0)$、$B(3,0)$，经过点 $(0,-3)$。这条抛物线的解析式是（　）。',
    blocks: [
      {
        type: 'graph',
        alt: '开口向上的抛物线穿过 x 轴上的 A 和 B 两点，顶点位于第四象限',
        expression: '(x-1)^2-4',
        x: [-5, 7],
        y: [-5, 5],
        points: [
          { label: 'A', x: -1, y: 0 },
          { label: 'B', x: 3, y: 0 },
        ],
      },
    ],
    options: ['$y=x^2+2x-3$', '$y=x^2-2x-3$', '$y=-x^2+2x+3$', '$y=x^2-2x+3$'],
    answer: 'B',
    solution: '由交点可设 $y=a(x+1)(x-3)$。代入 $(0,-3)$ 得 $-3=-3a$，所以 $a=1$。展开得 $y=x^2-2x-3$。',
  }),
  exercise('读出顶点', {
    mode: 'blanks',
    kind: '填空题',
    level: '基础',
    prompt: '抛物线 $y=2(x+3)^2-5$ 的顶点坐标为（____，____）。',
    answer: ['-3', '-5'],
    solution: '顶点式 $y=a(x-h)^2+k$ 对应顶点 $(h,k)$，这里 $h=-3$，$k=-5$。',
  }),
  exercise('函数的性质', {
    mode: 'multiple',
    kind: '多选题',
    prompt: '关于函数 $y=-x^2+4x$，下列说法正确的是哪些？',
    options: ['开口向下', '对称轴为 $x=-2$', '最大值为 $4$', '图像经过原点'],
    answer: ['A', 'C', 'D'],
    solution: '配方得 $y=-(x-2)^2+4$，对称轴为 $x=2$。当 $x=0$ 时 $y=0$。',
  }),
  exercise('描点作图', {
    mode: 'ink',
    kind: '作图题',
    prompt: '在草稿纸上画出 $y=x^2-4$ 的大致图像，并标出顶点及与 $x$ 轴的交点。',
    answer: '开口向上，顶点 $(0,-4)$，交点 $(-2,0)$、$(2,0)$。',
    solution: '先标顶点，再取关于 $y$ 轴对称的点，用光滑曲线连接。',
  }),
  exercise('图像平移', {
    mode: 'single',
    kind: '单选题',
    level: '基础',
    prompt: '把 $y=x^2$ 的图像向右平移 $2$ 个单位，再向上平移 $1$ 个单位，所得图像对应哪个函数？',
    options: ['$y=(x+2)^2+1$', '$y=(x-2)^2-1$', '$y=(x-2)^2+1$', '$y=(x+2)^2-1$'],
    answer: 'C',
    solution: '顶点移至 $(2,1)$，开口方向与形状保持一致。',
  }),
  exercise('矩形面积的最大值', {
    mode: 'text',
    kind: '解答题',
    level: '进阶',
    prompt: '用长 $20$ 米的篱笆围成一个矩形。设一边长为 $x$ 米，求面积的最大值，说明取到最大值的条件。',
    answer: '最大面积为 $25$ 平方米，两边均长 $5$ 米。',
    solution: '$S=x(10-x)=25-(x-5)^2$，定义域为 $0<x<10$，在 $x=5$ 处取最大值。',
  }),
  exercise('由对称轴求系数', {
    mode: 'blanks',
    kind: '填空题',
    prompt: '函数 $y=3x^2+bx-1$ 的对称轴是直线 $x=2$，求 $b$。',
    answer: ['-12'],
    solution: '由 $-b/(2a)=2$，得 $b=-12$。',
  }),
  exercise('判别式与交点', {
    mode: 'text',
    kind: '解答题',
    level: '进阶',
    prompt: '若抛物线 $y=x^2-2mx+m+2$ 与 $x$ 轴有两个不同交点，求 $m$ 的取值范围。',
    answer: '$m<-1$ 或 $m>2$。',
    solution: '判别式 $4(m-2)(m+1)>0$，两因式同号。',
  }),
  exercise('对称轴公式', {
    mode: 'text',
    kind: '默写题',
    level: '基础',
    prompt: '默写二次函数一般式及其对称轴公式，写出对二次项系数的限制。',
    answer: '$y=ax^2+bx+c,\\ a\\ne0$，对称轴为 $x=-b/(2a)$。',
  }),
  exercise('同值点', {
    mode: 'blanks',
    kind: '填空题',
    prompt: '在抛物线 $y=x^2-6x+1$ 上，点 $(1,t)$ 与 $(p,t)$ 不重合。求 $p$。',
    answer: ['5'],
    solution: '两点关于 $x=3$ 对称，故 $p=6-1=5$。',
  }),
  exercise(
    '《登鹳雀楼》',
    {
      mode: 'text',
      kind: '默写题',
      level: '基础',
      prompt: '默写王之涣《登鹳雀楼》的后两句。',
      answer: '欲穷千里目，更上一层楼。',
    },
    '语文',
    '古诗词'
  ),
  exercise(
    '条件句',
    {
      mode: 'ink',
      kind: '抄写题',
      level: '基础',
      prompt: '抄写下面的句子，并圈出条件从句。\n\n> If it rains tomorrow, we will stay at home.',
      answer: '完整抄写并圈出 If it rains tomorrow。',
    },
    '英语',
    '条件句'
  ),
  {
    title: '二次函数的三种表示',
    subject: '数学',
    tags: ['二次函数'],
    type: '知识笔记',
    body: '- 一般式 $y=ax^2+bx+c$，其中 $a\\ne0$。\n- 顶点式 $y=a(x-h)^2+k$，顶点为 $(h,k)$。\n- 有实根时可用交点式 $y=a(x-x_1)(x-x_2)$。',
    meta: {
      重点: '根据已知条件选用适当形式',
      难点: '用对称轴和交点相互验证',
      roadmap: {
        topic: '二次函数', stage: '初中',
        goal: '根据顶点、交点和图像选择合适的解析式。',
        prerequisites: [{ topic: '平面直角坐标系', stage: '初中' }, { topic: '一元二次方程', stage: '初中' }],
      },
    },
  },
].map((material, order) => ({
  ...material,
  externalId: 'learnos:sample:' + material.title,
  meta: { ...material.meta, order },
}))
