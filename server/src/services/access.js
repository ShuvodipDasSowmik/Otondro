// Access state table from docs/plans/M0-foundation.md.
export function computeAccess({ role, status, portalStatus }) {
  if (role === 'admin') return 'full';
  if (status === 'rejected') return 'rejected';
  if (status === 'approved' && portalStatus === 'approved') return 'full';
  if (status === 'approved' && portalStatus === 'suspended') return 'suspended';
  // Pending officer, or an approved officer whose bank is not approved yet.
  return 'pending';
}
