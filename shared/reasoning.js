const standard = ['low', 'medium', 'high']
const extended = [...standard, 'xhigh', 'max']
export const reasoningEfforts = ['none', 'minimal', ...extended]

// Fallback for API keys and model catalogs without per-model capabilities.
export function modelEfforts(id) {
  const model = id.replace(/-\d{4}-\d\d-\d\d$/, '')
  if (['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-astra'].includes(model)) return extended
  if (['gpt-6.1-terra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna'].includes(model))
    return ['none', ...extended]
  if (['gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini', 'gpt-5.4-nano', 'gpt-5.2'].includes(model))
    return ['none', ...standard, 'xhigh']
  if (['gpt-5.5-pro', 'gpt-5.4-pro'].includes(model)) return ['medium', 'high', 'xhigh']
  if (model === 'gpt-5.1') return ['none', ...standard]
  if (/^gpt-5(-(mini|nano))?$/.test(model)) return ['minimal', ...standard]
  if (/^gpt-(3\.5|4o?|4\.1)(-|$)/.test(model)) return []
  return reasoningEfforts
}
