import { useParams } from 'react-router-dom'
import ModulePage from '../../components/ModulePage.jsx'
import { useAuth } from '../../features/auth/AuthContext.jsx'

export function Cases() {
  const { user } = useAuth()
  return <ModulePage title={`Cases involving ${user.bank?.name}`} what="The list of cases that involve your bank" />
}

export function CaseDetail() {
  const { caseId } = useParams()
  return <ModulePage title={`Case ${caseId}`} icon="file" what="The case timeline, money trail and decisions" />
}

export const Freezes = () => <ModulePage title="Freezes" icon="lock" what="Freezes on your bank's accounts" />
export const Notices = () => <ModulePage title="Notices" icon="megaphone" what="Your bank's notices" />
export const Documents = () => <ModulePage title="Documents" icon="book" what="Your bank's rule documents" />
export const Corrections = () => <ModulePage title="Corrections" icon="undo" what="Officer corrections" />
export const Settings = () => <ModulePage title="Profile" icon="user" what="Your profile settings" />
