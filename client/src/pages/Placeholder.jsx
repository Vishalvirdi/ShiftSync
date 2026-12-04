export default function Placeholder({ title, stage }) {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {stage && <p className="text-sm text-slate-500">Coming in Stage {stage}.</p>}
    </div>
  );
}
