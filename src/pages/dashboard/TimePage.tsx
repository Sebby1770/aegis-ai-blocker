import { useMemo } from 'react'
import { TimeWorkspace } from './TimeWorkspace'
import { useSaas } from '../../lib/saas-context'
import { guest } from '../../lib/workspace'
import { useRules } from '../../lib/rules-context'
import { useWeek } from '../../lib/week-context'

export function TimePage() {
  const { session } = useSaas()
  return <TimePlanner key={session?.user.id ?? 'local'} temporary={guest}
    token={guest ? undefined : session?.access_token} />
}

export function TimePlanner({ temporary, token }: { temporary: boolean; token?: string }) {
  const rules = useRules()
  const [{ present }] = useWeek()
  const draft = useMemo(() => ({
    settings: rules, name: present.label, plan: present.plan,
  }), [present, rules])
  return <TimeWorkspace base={rules} draft={draft} temporary={temporary} token={token} />
}
