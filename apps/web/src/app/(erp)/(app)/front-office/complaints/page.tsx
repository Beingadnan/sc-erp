'use client';

import { useCampus } from '@/components/academic/campus-picker';
import { ComplaintsBoard } from '@/components/front-office/complaints-board';
import { PageHeader, Skeleton } from '@/components/ui';

/** Every complaint on the campus: take, assign and resolve. */
export default function ComplaintsPage() {
  const { campus, picker } = useCampus();
  return (
    <>
      <PageHeader
        title="Complaints"
        description="From the front desk and from parents in the app. Assign each one to the person who will sort it out; parents are told when it is resolved."
        actions={picker}
      />
      {campus ? <ComplaintsBoard key={campus.id} campusId={campus.id} /> : <Skeleton rows={4} />}
    </>
  );
}
