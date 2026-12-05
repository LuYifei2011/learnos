function note(id, subject, title, tags, body, type = '课堂笔记') {
  return { id, subject, title, tags, body, type }
}

export const materials = [
  note(
    'disc',
    '数学',
    '一元二次方程根的判别式',
    ['方程'],
    'Δ=b²−4ac。Δ>0 时有两个不相等的实数根，Δ=0 时有两个相等的实数根，Δ<0 时没有实数根。'
  ),
  note(
    'vieta',
    '数学',
    '根与系数的关系',
    ['方程'],
    '已知一元二次方程的两个实数根，可以用 −b/a 和 c/a 分别表示它们的和与积。'
  ),
  note(
    'lun',
    '语文',
    '《论语》十二章字词整理',
    ['文言文'],
    '“学而不思则罔，思而不学则殆”中，“罔”指迷惑，“殆”指疑惑。这一章强调学习和思考要结合。'
  ),
  note('xun', '语文', '《劝学》论证思路', ['文言文'], '荀子用积土成山、积水成渊等比喻说明积累对学习的重要性。'),
  note(
    'dew',
    '物理',
    '液化',
    ['物态变化'],
    '空气中的水蒸气遇冷可凝结成小水滴。要判断滴液出现在哪一面，先找出湿暖空气与低温表面接触的位置。'
  ),
  note('lens', '物理', '眼镜与视力矫正', ['光学'], '近视眼看远处的景物模糊，凹透镜使光线发散，可以矫正近视。'),
  note(
    'evap',
    '物理',
    '蒸发快慢的影响因素',
    ['物态变化'],
    '提高液体温度、增大液体表面积或加快其表面空气流动，都可以加快蒸发。'
  ),
  note(
    'trip',
    '物理',
    '分段运动的平均速率',
    ['机械运动'],
    '总路程除以总时间得到全程平均速率。两段路程相等时，较慢的一段耗时更长。各段耗时相等时，可直接取各段速率的算术平均值。'
  ),
  note(
    'mean',
    '数学',
    '平均数与中位数',
    ['统计'],
    '把全班的跑步成绩相加再除以人数，得到平均成绩。极端值对中位数的影响较小。'
  ),
  note(
    'opp',
    '地理',
    '南北半球的季节差异',
    ['地球公转'],
    '地轴倾斜，公转时太阳直射点南北移动。两半球中纬度地区的季节相反。北半球夏至前后，南半球昼短夜长。'
  ),
  note(
    'zone',
    '地理',
    '区时换算',
    ['地球自转'],
    '沿经线划分时区。计算不同城市的钟表时间时，向东加时差，向西减时差。'
  ),
  note(
    'cond',
    '英语',
    '第一条件句',
    ['时态'],
    '谈论未来可能发生的事情，if 引导的条件状语从句用一般现在时，主句可用 will 加动词原形。条件句主语是第三人称单数时，谓语也要用相应的单数形式。'
  ),
  note(
    'modal',
    '英语',
    '情态动词 can',
    ['谓语'],
    'can 表示能力时没有人称变化，后接动词原形。把 I 换成 she 也一样。'
  ),
  note(
    'exam',
    '数学',
    '初三数学十月月考评分细则',
    ['月考'],
    '最后一道题的第三问满分 4 分。列出面积关系得 2 分，解方程并舍去不合题意的根得 2 分。',
    '评分细则'
  ),
]

// expected 只在检索结束后用于评分，不能作为检索或模型输入。
export const cases = [
  { id: 'roots', message: '用判别式判断一元二次方程有两个不相等的实数根，要满足什么条件？', expected: ['disc'] },
  { id: 'words', message: '《论语》里的“学而不思则罔，思而不学则殆”，罔和殆分别怎么解释？', expected: ['lun'] },
  { id: 'glasses', message: '冬天我从操场进教室，眼镜一下就白蒙蒙的。这层雾是从哪儿来的？', expected: ['dew'] },
  {
    id: 'bike',
    message: '骑车去图书馆每小时 12 公里，原路回来每小时 18 公里。这一趟能算每小时 15 公里吗？',
    expected: ['trip'],
  },
  { id: 'july', message: '七月份北京正热，为什么同一天悉尼的同学却要穿厚外套？', expected: ['opp'] },
  {
    id: 'pronoun',
    history: [
      {
        message: '“If you study hard, you will pass.” 说的是将来，为什么前半句不用 will？',
        reply: '这里用一般现在时表达将来可能满足的条件。',
        materials: [],
        citations: [],
        attachments: [],
      },
    ],
    message: '那把两处主语都换成 she，前后两个动词要怎么改？',
    expected: ['cond'],
  },
  { id: 'score', message: '帮我查一下初三数学十二月月考评分细则，最后一道题的第三问占几分？', expected: [] },
  { id: 'music', message: '钢琴谱上的延音踏板记号怎么看，什么时候该松脚？', expected: [] },
]

// 独立留出集，不参与调参。expected 仅用于评分。
export const validation = {
  materials: [
    note(
      'back',
      '英语',
      '时光倒流句',
      ['口语'],
      '对已经发生的事感到遗憾，可用 I wish 加过去完成时。否定式用 had not 加过去分词，例如 I wish I hadn’t stayed up so late.'
    ),
    note(
      'ifpast',
      '英语',
      '过去的假设和结果',
      ['条件句'],
      'If we had left sooner, we would have caught the train. 前半句假设过去的条件发生变化，后半句说明本来会出现的结果。'
    ),
    note(
      'hope',
      '英语',
      '表达期待',
      ['口语'],
      'I hope we can meet again soon. 用 hope 说出自己盼望发生、仍有可能实现的事。'
    ),
    note(
      'han',
      '历史',
      '推恩令的作用',
      ['西汉'],
      '诸侯王得以分邑封子弟为侯。侯国隶属于郡，一代代析分后，王国的辖境和实力逐渐缩减，中央集权得到加强。'
    ),
    note(
      'zhou',
      '历史',
      '分封制与宗法制',
      ['西周'],
      '周王将土地和人民分给宗亲、功臣等。受封诸侯须镇守疆土，向周王朝贡并随军出征。'
    ),
    note(
      'mapa',
      '地理',
      '地图技能训练单 A 卷',
      ['地图'],
      '用比例尺计算实地距离，再用指向标判断图中两处村庄的相对方位。',
      '练习单'
    ),
    note(
      'mapb',
      '地理',
      '地图技能训练单 B 卷',
      ['地图'],
      '读等高线图，判断鞍部和山脊的位置，比较两条登山路线的坡度。',
      '练习单'
    ),
  ],
  cases: [
    {
      id: 'argument',
      message: '“唉，昨天没跟他吵那一架就好了。”跟朋友聊天时用英语怎么说比较自然？',
      expected: ['back'],
    },
    {
      id: 'heirs',
      message: '汉武帝准许王爷们把地分给更多儿子，听着像是给了他们好处，怎么反而让朝廷更管得住他们了？',
      expected: ['han'],
    },
    { id: 'sheet', message: '只按《地图技能训练单 C 卷》给我安排三道复习题，别用其他卷子。', expected: [] },
  ],
}

// The same two questions with and without a school-specific marking requirement.
const scenarios = cases.filter((c) => ['glasses', 'bike'].includes(c.id))
export const paired = {
  materials: [
    ...materials,
    note(
      'fogkey',
      '物理',
      '液化现象',
      ['液化'],
      '本班阅卷要点：填“室内空气中的水蒸气”得 1 分，指出遇冷镜片液化成小水滴得 2 分。只写“温差”不得分。',
      '阅卷记录'
    ),
    note(
      'tripkey',
      '物理',
      '往返的平均速率',
      ['平均速度'],
      '本班阅卷要点：往返作为整体，列总路程与总时间的比值式得 3 分，数值和单位齐全再得 1 分。只写最后结果最多 1 分。',
      '阅卷记录'
    ),
  ],
  cases: [
    ...scenarios,
    ...scenarios.map((c) => ({
      id: c.id + '-exam',
      message: c.message + '只按我们老师的评分细则，应该怎么写，每一步各占几分？',
      expected: [c.id === 'glasses' ? 'fogkey' : 'tripkey'],
    })),
  ],
}
