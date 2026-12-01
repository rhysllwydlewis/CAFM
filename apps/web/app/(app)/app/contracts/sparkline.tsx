/** A small line of a KPI's last months. Months with nothing are left as gaps. */
export function Sparkline({ values, met, label }: { values: (number | null)[]; met: boolean | null; label: string }) {
  const present = values.filter((value): value is number => value !== null);
  if (present.length < 2) return <span className="muted">—</span>;
  const [low, high] = [Math.min(...present), Math.max(...present)];
  const width = 96;
  const height = 28;
  const x = (index: number) => (index / (values.length - 1)) * (width - 4) + 2;
  const y = (value: number) => (high === low ? height / 2 : height - 3 - ((value - low) / (high - low)) * (height - 6));
  // A gap in the data breaks the line.
  const segments: string[] = [];
  let current: string[] = [];
  values.forEach((value, index) => {
    if (value === null) {
      if (current.length > 1) segments.push(current.join(' '));
      current = [];
    } else current.push(`${x(index).toFixed(1)},${y(value).toFixed(1)}`);
  });
  if (current.length > 1) segments.push(current.join(' '));
  const colour = met === false ? 'var(--danger)' : 'var(--success)';
  return (
    <svg role="img" aria-label={label} width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {segments.map((points) => (
        <polyline
          key={points}
          points={points}
          fill="none"
          stroke={colour}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}
