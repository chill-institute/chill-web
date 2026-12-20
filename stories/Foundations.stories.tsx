import { Sample, Specimen } from "./specimen";

export default { title: "Foundations/Design tokens" };
const colors = {
  Surfaces: ["bg-app", "bg-surface", "bg-surface-2", "bg-hover", "bg-active", "bg-skeleton"],
  Text: ["bg-fg-1", "bg-fg-2", "bg-fg-3", "bg-fg-4", "bg-fg-inverse"],
  Borders: ["bg-border-strong", "bg-border-control", "bg-border-soft", "bg-border-faint"],
  Feedback: [
    "bg-success",
    "bg-warn-bg",
    "bg-warn-text",
    "bg-error-bg",
    "bg-error-text",
    "bg-rating-amber",
  ],
};
export function Colors() {
  return (
    <Specimen title="Colors">
      {Object.entries(colors).map(([label, tokens]) => (
        <Sample key={label} label={label}>
          {tokens.map((token) => (
            <div key={token} className="flex w-24 flex-col gap-2 text-xs">
              <span className={`border-border-faint h-14 rounded border ${token}`} />
              {token.slice(3)}
            </div>
          ))}
        </Sample>
      ))}
    </Specimen>
  );
}
export function Typography() {
  return (
    <Specimen title="Typography">
      <Sample label="Family">
        <div className="space-y-3 font-serif">
          <p className="text-4xl">Welcome to The Institute</p>
          <p className="text-3xl">What to watch</p>
          <p className="text-2xl">Latest binge</p>
        </div>
      </Sample>
      <Sample label="Metric">
        <div className="space-y-3">
          <p className="text-lg">Search movies and TV shows</p>
          <p>What can we hook you up with?</p>
          <p className="text-sm">Signals in the dark · 2 titles</p>
          <p className="text-fg-3 text-xs tabular-nums">2160p · 8.0 GB · 200 seeders</p>
        </div>
      </Sample>
    </Specimen>
  );
}
export function Spacing() {
  return (
    <Specimen title="Spacing & shadows">
      <Sample label="Spacing">
        {["w-1", "w-2", "w-3", "w-4", "w-5", "w-6", "w-8", "w-12"].map((size) => (
          <div className="flex flex-col gap-2 text-xs" key={size}>
            <span className={`bg-fg-1 h-6 ${size}`} />
            {size}
          </div>
        ))}
      </Sample>
      <Sample label="Shadows">
        {["shadow-press", "shadow-poster", "shadow-modal"].map((shadow) => (
          <span
            className={`border-border-strong bg-surface-2 rounded border p-4 text-sm ${shadow}`}
            key={shadow}
          >
            {shadow}
          </span>
        ))}
      </Sample>
    </Specimen>
  );
}
