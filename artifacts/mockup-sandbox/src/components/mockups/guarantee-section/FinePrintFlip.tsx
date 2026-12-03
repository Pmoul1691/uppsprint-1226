const cream = "#FAF6EF";
const crimson = "#D6153C";

export function FinePrintFlip() {
  return (
    <div className="min-h-screen w-full flex flex-col" style={{ fontFamily: "Inter, sans-serif" }}>
      <div className="h-16" style={{ background: cream }} />
      <section className="flex-1 flex flex-col items-center justify-center text-center px-8 py-20" style={{ background: crimson }}>
        <h2 className="text-white font-extrabold leading-[1.05] tracking-tight" style={{ fontSize: "56px" }}>
          Growth. Delivered. Daily.
          <br />
          <span className="text-white/90">Or your money back.</span>
        </h2>
        <div className="mt-8 max-w-3xl">
          <div className="text-white/70 text-xs tracking-[0.3em] uppercase mb-4">
            The fine print — in large print, because we mean it
          </div>
          <p className="text-white text-2xl leading-relaxed font-medium">
            Log in and complete your daily action at least 3 days a week for 30 days. If your business
            hasn't moved, we refund every dollar.
          </p>
          <p className="text-white/85 text-xl mt-4">We're that confident — but only if you show up.</p>
        </div>
        <button
          className="mt-10 px-8 py-4 rounded-full text-lg font-semibold bg-white hover:bg-white/90 transition-colors"
          style={{ color: crimson }}
        >
          Start for free — fully backed
        </button>
        <div className="text-white/70 text-sm mt-3">7 days free · No card to start · Cancel anytime</div>
      </section>
      <div className="h-16" style={{ background: cream }} />
    </div>
  );
}
