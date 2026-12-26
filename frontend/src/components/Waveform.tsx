const BARS = 120;
// the part of the song that is "yours", in bars
const SLICE_START = 46;
const SLICE_END = 62;

// made-up but fixed heights: a slow swell, loudest at the slice, with a beat and some detail on top, 0 to 1
const heights = Array.from({ length: BARS }, (_, i) => {
  const swell = 0.6 + 0.4 * Math.cos((i - 54) / 13);
  const beat = i % 8 === 0 ? 1 : 0.6;
  const detail = 0.55 + 0.45 * Math.abs(Math.sin(i * 2.4) * Math.cos(i * 0.7));
  return Math.max(0.06, swell * beat * detail);
});

// A song's waveform. "found" lifts one slice out of it, "searching" sweeps along it.
export default function Waveform({ mode }: { mode: "found" | "searching" }) {
  return (
    <svg className={`wave wave-${mode}`} viewBox={`0 0 ${BARS * 10} 100`} preserveAspectRatio="none" aria-hidden="true">
      {heights.map((height, i) => (
        <rect
          key={i}
          className={mode === "found" && i >= SLICE_START && i < SLICE_END ? "slice" : undefined}
          x={i * 10}
          y={50 - height * 40}
          width={6}
          height={height * 80}
          style={mode === "searching" ? { animationDelay: `${i * 15}ms` } : undefined}
        />
      ))}
    </svg>
  );
}
