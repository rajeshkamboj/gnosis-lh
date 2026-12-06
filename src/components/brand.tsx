import { BookOpen } from 'lucide-react';

export function Brand() {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#0b665a] text-white">
        <BookOpen size={22} aria-hidden />
      </span>
      <span>
        <strong className="block text-xl leading-tight">GnosisLH</strong>
        <span className="block text-xs opacity-90">Gnosis Learning Hub</span>
      </span>
    </div>
  );
}
