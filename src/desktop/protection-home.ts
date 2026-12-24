import type { RulesSettings } from '../lib/rules-storage'
import { planDesktopSetup } from './setup'
import { MAX_DESKTOP_ENTRIES } from './import-policy'
import type { Installation } from './desktop-health'

type Guidance = {
  action:
    | 'check'
    | 'inspect'
    | 'fix'
    | 'repair'
    | 'diagnostics'
    | 'checks'
    | 'customize'
    | 'guide'
    | 'apply'
  label: string
  description: string
}

type Status = {
  installation: Installation
  enabled: boolean
  canRepair: boolean
  pending: boolean
  entries: number
  conflicts: number
  canFix: boolean
  installedConflicts: number | null
  checks: number
}

// Readback comes first. A good draft does not tell us what is installed,
// and a repair would restore the confirmed snapshot, not the current draft.
export function nextStep({
  installation,
  enabled,
  canRepair,
  pending,
  entries,
  conflicts,
  canFix,
  installedConflicts,
  checks,
}: Status): Guidance {
  if (installation.state === 'unknown')
    return {
      action: 'check',
      label: 'Try again',
      description: 'Read the installed entries before making a change.',
    }
  if (installation.repair) {
    const { added, removed } = installation.repair
    return {
      action: canRepair ? 'repair' : 'diagnostics',
      label: canRepair ? 'Review repair' : 'Inspect changes',
      description:
        added.length +
        ' missing and ' +
        removed.length +
        ' unexpected entries since your last confirmation.' +
        (canRepair ? '' : ' A repair would conflict with your site checks.'),
    }
  }
  if (conflicts && canFix)
    return {
      action: 'fix',
      label: 'Preview fixes',
      description: 'Review the exceptions that would satisfy every desktop check.',
    }
  if (conflicts)
    return {
      action: 'checks',
      label: 'Review conflicts',
      description:
        conflicts +
        (conflicts === 1 ? ' site check needs' : ' site checks need') +
        ' attention before you can install this draft.',
    }
  if (!entries || entries > MAX_DESKTOP_ENTRIES)
    return {
      action: 'customize',
      label: 'Edit categories',
      description: entries
        ? 'Reduce your draft to 2,000 entries before applying.'
        : 'The draft contains no blocks. Select a category or add an exception to block a site.',
    }
  if (!enabled && !checks)
    return {
      action: 'guide',
      label: 'Set up step by step',
      description: 'Choose what to block and check the sites you need before installing.',
    }
  if (pending)
    return {
      action: 'apply',
      label: enabled ? 'Apply changes' : 'Turn protection on',
      description: installedConflicts
        ? 'This draft resolves ' +
          installedConflicts +
          (installedConflicts === 1 ? ' site conflict.' : ' site conflicts.') +
          ' Review the changes before applying.'
        : 'Review the draft before approving changes on this computer.',
    }
  if (installation.state === 'fileChanged' || installation.state === 'legacy')
    return {
      action: 'diagnostics',
      label: 'View diagnostics',
      description: 'Your draft matches. Other changes to the hosts file need review.',
    }
  return {
    action: 'inspect',
    label: checks ? 'Inspect saved sites' : 'Inspect a site',
    description: 'Installed entries match your draft. Recheck any site locally.',
  }
}

// Share setup's safeguards, including aliases, conflicting requirements,
// transfer limits and the final check across the entire revised policy.
export function suggestedDraft(draft: RulesSettings) {
  try {
    const proposal = planDesktopSetup(draft, 'custom', {
      mustWork: '',
      mustBlock: '',
    }).proposed
    return proposal?.ready ? proposal.settings : null
  } catch {
    // Opposing imported goals need a human choice in Policy checks.
    return null
  }
}
