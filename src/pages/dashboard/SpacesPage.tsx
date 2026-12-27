import { useSaas } from '../../lib/saas-context'
import { guest } from '../../lib/workspace'
import { navigate } from '../../router'
import { Spaces } from './Spaces'
export function SpacesPage() {
  const { session } = useSaas()
  return (
    <Spaces
      key={session?.user.id ?? 'local'}
      token={guest ? undefined : session?.access_token}
      temporary={guest}
      goToWeek={() => navigate('/app/week')}
    />
  )
}
