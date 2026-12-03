const cream = "#FAF6EF";
const ink = "#2A2622";
const sub = "#6E675F";
const crimson = "#D6153C";
const amber = "#C88A2D";
const border = "#E8E0D3";

export function GuaranteeSeal() {
  return (
    <div className="min-h-screen w-full flex items-center" style={{ background: cream, fontFamily: "Inter, sans-serif" }}>
      <section className="max-w-6xl mx-auto px-10 py-20 grid md:grid-cols-[320px_1fr] gap-14 items-center">
        {/* Seal */}
        <div className="relative w-[300px] h-[300px] mx-auto">
          <svg viewBox="0 0 300 300" className="w-full h-full">
            <defs>
              <path id="circlePath" d="M 150,150 m -110,0 a 110,110 0 1,1 220,0 a 110,110 0 1,1 -220,0" />
            </defs>
            <circle cx="150" cy="150" r="140" fill="none" stroke={crimson} strokeWidth="3" />
            <circle cx="150" cy="150" r="132" fill="none" stroke={crimson} strokeWidth="1" strokeDasharray="2 4" />
            <circle cx="150" cy="150" r="86" fill={crimson} />
            <text fill={crimson} style={{ fontSize: "21px", fontWeight: 700, letterSpacing: "4px" }}>
              <textPath href="#circlePath" startOffset="0%">GROWTH · DELIVERED · DAILY  ✦  OR YOUR MONEY BACK  ✦ </textPath>
            </text>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-16">
            <div className="text-white font-bold leading-tight" style={{ fontSize: "22px" }}>
              Or your<br />money back
            </div>
            <div className="text-white/80 text-xs mt-2 tracking-widest uppercase">30-day guarantee</div>
          </div>
        </div>

        {/* Terms */}
        <div>
          <div className="text-xs font-bold tracking-[0.2em] uppercase mb-3" style={{ color: amber }}>
            The Ultradia Guarantee
          </div>
          <h2 className="text-4xl font-bold leading-tight mb-4" style={{ color: ink }}>
            Growth. Delivered. Daily.<br />
            <span style={{ color: crimson }}>Or your money back.</span>
          </h2>
          <p className="text-lg mb-6" style={{ color: sub }}>
            We're that confident — but only if you show up.
          </p>
          <ul className="space-y-3 mb-6">
            {[
              "Log in and complete your daily action",
              "At least 3 days a week",
              "For 30 days",
            ].map((t) => (
              <li key={t} className="flex items-center gap-3 text-base" style={{ color: ink }}>
                <span className="w-6 h-6 rounded-full flex items-center justify-center text-white text-sm font-bold" style={{ background: crimson }}>✓</span>
                {t}
              </li>
            ))}
          </ul>
          <p className="text-base pb-1" style={{ color: sub, borderBottom: `1px solid ${border}`, display: "inline-block" }}>
            If your business hasn't moved, we refund every dollar.
          </p>
        </div>
      </section>
    </div>
  );
}
