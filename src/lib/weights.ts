export interface SplitWeight {
  lbs: number;
  oz: number;
}

export function toTotalOz(lbs: number, oz: number): number {
  const safeLbs = Math.max(0, Math.floor(Number.isFinite(lbs) ? lbs : 0));
  const safeOz = Math.max(0, Math.floor(Number.isFinite(oz) ? oz : 0));
  return safeLbs * 16 + safeOz;
}

export function fromTotalOz(totalOz: number): SplitWeight {
  const safeTotal = Math.max(0, Math.round(Number.isFinite(totalOz) ? totalOz : 0));
  return {
    lbs: Math.floor(safeTotal / 16),
    oz: safeTotal % 16,
  };
}

export function formatWeight(totalOz: number, isDnw = false): string {
  if (isDnw) return 'DNW';
  const { lbs, oz } = fromTotalOz(totalOz);
  return `${lbs}lb ${String(oz).padStart(2, '0')}oz`;
}

export function formatShortWeight(totalOz: number, isDnw = false): string {
  if (isDnw) return 'DNW';
  const { lbs, oz } = fromTotalOz(totalOz);
  return oz === 0 ? `${lbs}lb` : `${lbs}lb ${oz}oz`;
}
