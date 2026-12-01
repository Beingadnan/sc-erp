'use client';

import { useCampus } from '@/components/academic/campus-picker';
import { ComplaintsBoard } from '@/components/front-office/complaints-board';
import { PageHeader, Skeleton } from '@/components/ui';

/** Complaints the office has assigned to me. */
export default function MyAssignedComplaintsPage() {
  const { campus, picker } = useCampus();
  return (
    <>
      <PageHeader
        title="Complaints assigned to me"
        description="Write what was done and mark it resolved; the parent is told."
        actions={picker}
      />
      {campus ? (
        <ComplaintsBoard key={campus.id} campusId={campus.id} mine />
      ) : (
        <Skeleton rows={4} />
      )}
    </>
  );
}
