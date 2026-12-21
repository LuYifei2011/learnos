// Keys are persisted per provider. Missing entries always follow the learning model.
export const aiTasks = {
  practice: '逐题练习与选题',
  advanced: '进阶出题',
  worksheet: '整卷生成与深入规划',
  basicGrading: '基础题简批',
  grading: '综合批改',
  review: '独立审题、纠错复核与考卷分析',
  lesson: 'AI 新课',
  cards: 'AI 制卡',
  tutor: '题目助教与手写转录',
  assistant: 'AI 助手与知识库整理',
  study: '学习规划与复盘',
}

export const recommendedModel = 'gpt-6.2-sol'
export const recommendedTasks = {
  advanced: 'gpt-6.3-astra',
  worksheet: 'gpt-6.3-astra',
  review: 'gpt-6.3-astra',
  basicGrading: 'gpt-6.1-terra',
}

// Pin Standard even when an API project defaults to a premium tier.
const recommendedEfforts = {
  practice: 'low',
  advanced: 'medium',
  worksheet: 'high',
  review: 'high',
  basicGrading: 'low',
  cards: 'low',
}

export const recommendedOptions = Object.fromEntries(Object.keys(aiTasks).map(task =>
  [task, { effort: recommendedEfforts[task] || '', speed: 'standard' }]))

export function taskModel(overrides, task) {
  return overrides[task] ||
    (task === 'advanced' && overrides.practice) ||
    (task === 'basicGrading' && overrides.grading) || ''
}
