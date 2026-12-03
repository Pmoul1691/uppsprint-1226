const cream = "#FAF6EF";
const ink = "#2A2622";
const sub = "#6E675F";
const crimson = "#D6153C";
const amber = "#C88A2D";
const border = "#E8E0D3";

export function SignedContract() {
  return (
    <div className="min-h-screen w-full flex items-center" style={{ background: cream, fontFamily: "Inter, sans-serif" }}>
      <section className="max-w-3xl mx-auto px-8 py-20 w-full">
        <div className="text-center mb-8">
          <div className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: amber }}>
            Our promise, in writing
          </div>
        </div>
        <div
          className="bg-white rounded-xl px-12 py-12 shadow-sm relative"
          style={{ border: `1px solid ${border}`, boxShadow: "0 2px 24px rgba(42,38,34,0.06)" }}
        >
          <div className="absolute top-0 left-12 right-12 h-1 rounded-b" style={{ background: crimson }} />
          <h2 className="text-3xl font-bold leading-tight mb-2" style={{ color: ink }}>
            Growth. Delivered. Daily.
          </h2>
          <h3 className="text-3xl font-bold mb-8" style={{ color: crimson }}>
            Or your money back.
          </h3>
          <div className="space-y-4 text-lg leading-relaxed" style={{ color: ink }}>
            <p>
              Log in and complete your daily action at least <strong>3 days a week</strong> for <strong>30 days</strong>.
            </p>
            <p>
              If your business hasn't moved, <strong style={{ color: crimson }}>we refund every dollar</strong>.
            </p>
            <p style={{ color: sub }}>We're that confident — but only if you show up.</p>
          </div>
          <div className="mt-10 pt-6 flex items-end justify-between" style={{ borderTop: `1px solid ${border}` }}>
            <div>
              <div className="text-3xl italic mb-1" style={{ fontFamily: "Georgia, serif", color: ink }}>
                Pete Moulton
              </div>
              <div className="text-sm" style={{ color: sub }}>
                Pete Moulton · Founder, Ultradia
              </div>
            </div>
            <div className="text-right">
              <div className="text-sm font-semibold" style={{ color: amber }}>
                30-DAY GUARANTEE
              </div>
              <div className="text-xs" style={{ color: sub }}>
                No fine print. Just show up.
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
