export const mainGoal = 3
export const repairGoal = 2
export const repairLimit = 3
export const defaultLimit = 12

export function independentSuccess(result, state, config) {
  return (
    result?.correct === true &&
    result.mastery === 'mastered' &&
    result.reasoningValid !== false &&
    !result.self &&
    !result.assisted &&
    !result.skipped &&
    !state.uncertain &&
    (!config.target || state.elapsed <= config.target * 1000)
  )
}

// Reconstruct from submitted questions so regrading changes the evidence,
// never the route or the content of questions already shown to the learner.
export function adaptiveProgress(config, items) {
  const outstanding = new Map()
  let streak = 0
  let submitted = 0
  for (const [position, item] of items.entries()) {
    if (!item.result) break
    submitted++
    const { phase, focus, origin } = item.path
    const branch = outstanding.get(focus)
    // A disputed attempt still used a slot, including the limit on repairs.
    // Only an active branch can affect progress after its origin is corrected.
    if (phase === 'repair') {
      if (branch?.origin === origin) {
        branch.count++
        if (item.excluded) continue
        streak = 0
        branch.streak = item.independent ? branch.streak + 1 : 0
      }
      continue
    }
    if (item.excluded) continue
    if (phase === 'return' && branch?.origin === origin) {
      branch.returning = true
      if (item.independent) outstanding.delete(focus)
    }
    streak = item.independent ? streak + 1 : 0
    const gap = item.result.gap
    if (gap && !item.independent) {
      outstanding.delete(gap.focus)
      outstanding.set(gap.focus, { focus: gap.focus, origin: position, count: 0, streak: 0 })
    }
  }

  // Keep older gaps open when a return question reveals another weakness.
  const branches = [...outstanding.values()]
  const branch = branches.at(-1)
  const allSubmitted = submitted === items.length
  const mastered = allSubmitted && streak >= mainGoal && !branch
  const reason = mastered ? 'mastered' : submitted >= config.count ? 'limit' : null
  let next = null
  if (!reason) {
    if (!allSubmitted) next = items[submitted].path
    else if (branch) {
      const verify =
        branch.returning || branch.streak >= repairGoal || branch.count >= repairLimit || submitted + 1 >= config.count
      next = { phase: verify ? 'return' : 'repair', focus: branch.focus, origin: branch.origin }
    } else next = { phase: 'main', focus: config.topic }
  }
  return {
    done: !!reason,
    reason,
    streak: Math.min(streak, mainGoal),
    repairStreak: branch?.streak || 0,
    unresolved: branches.map(({ focus, origin }) => ({ focus, origin })),
    next,
  }
}
