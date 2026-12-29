import type { Metadata } from 'next';
import { CircuitSelect } from '@/components/select/CircuitSelect';
import { SelectHeader } from '@/components/select/SelectHeader';

export const metadata: Metadata = { title: 'Choose a circuit | UNDERCUT' };

export default function RacePage() {
  return (
    <main className="carbon flex min-h-[100svh] flex-col gap-6">
      <SelectHeader step={0} />
      <CircuitSelect />
    </main>
  );
}
