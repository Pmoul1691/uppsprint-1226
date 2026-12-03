import React, { useMemo } from "react";

// LOCKSTEP: this component is also rendered as a static marketing-email PNG
// (https://upsprint.io/sprint-day.png). If you change the schedule data, copy,
// or wave math below, update backend/static/build_sprint_day_capture.js to match
// and regenerate the PNG (see backend/static/generate_preview.py). The DEFAULT
// render (no props) is the canonical email-matching variant; the public landing
// passes presentational props (firstCycleName / showPeakNumbers / showAxisLabels)
// for its cleaner "Deep Work, no-axis" look, those overrides do NOT affect the
// email PNG.

const FOCUS_COLOR = "var(--status-error)";
const REST_COLOR = "var(--status-success)";
const MONO = "'Roboto Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

const CYCLES = [
  {
    name: "Revenue Generation",
    key: true,
    desc: "New outreach, warm-lead follow-up, the relationships that make money. First work of the day, before the phone, before the inbox.",
  },
  {
    name: "Creative & Strategic",
    key: false,
    desc: "One defined output: a piece of content, a proposal, a strategy memo. Your second peak cognitive window of the morning.",
  },
  {
    name: "Revenue Rhythm",
    key: true,
    desc: "Pipeline movement, CRM review, three personal touches with existing relationships, the hour that compounds into more wealth than any other.",
  },
  {
    name: "Administrative Excellence",
    key: false,
    desc: "Email, operations, systems work. Contained so it can't infect the others. Increasingly the block where you just direct your other brain.",
  },
  {
    name: "Field & Development",
    key: false,
    desc: "Client meetings, market research, professional development. The block that flexes most with daily reality.",
  },
  {
    name: "Completion & Planning",
    key: false,
    desc: "Close out the day's open loops, run the intention ritual for tomorrow, and log your sprints.",
  },
];

function buildSchedule() {
  const fmt = (mins) => {
    let h = Math.floor(mins / 60) % 24;
    const m = mins % 60;
    const ampm = h >= 12 ? "PM" : "AM";
    let hh = h % 12;
    if (hh === 0) hh = 12;
    return `${hh}:${String(m).padStart(2, "0")} ${ampm}`;
  };

  const X0 = 60;
  const X1 = 1140;
  const totalMin = 600;
  const midY = 260;
  const xOf = (m) => X0 + (m / totalMin) * (X1 - X0);

  const dayStart = 7 * 60 + 30;
  const offsets = [];
  let off = 0;
  for (let i = 0; i < 6; i++) {
    offsets.push(off);
    off += 90;
    if (i === 2) off += 60;
  }
  const realStarts = [];
  let r = dayStart;
  for (let i = 0; i < 6; i++) {
    realStarts.push(r);
    r += 90;
    if (i === 2) r += 60;
  }

  const ampStart = 150;
  const decay = 0.14;

  const path = (pts) =>
    "M " + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L ");

  // symmetric crest per sprint (sin 0..pi over 90m): equal rise & fall, waning amp
  const yAt = (t, amp) => midY - Math.sin(Math.PI * (t / 90)) * amp;

  const sprints = offsets.map((o, i) => {
    const amp = ampStart * (1 - decay * i);
    const fPts = [];
    for (let t = 0; t <= 75; t += 1.5) fPts.push([xOf(o + t), yAt(t, amp)]);
    const rPts = [];
    for (let t = 75; t <= 90; t += 0.75) rPts.push([xOf(o + t), yAt(t, amp)]);

    return {
      num: i + 1,
      focusPath: path(fPts),
      restPath: path(rPts),
      peakX: xOf(o + 45),
      peakLabelY: midY - amp - 14,
    };
  });

  const rows = offsets.map((o, i) => ({
    label: String(i + 1).padStart(2, "0"),
    name: CYCLES[i].name,
    desc: CYCLES[i].desc,
    key: CYCLES[i].key,
    range: `${fmt(realStarts[i])} – ${fmt(realStarts[i] + 90)}`,
  }));

  const ticks = [
    { x: xOf(0), label: "7:30 AM", anchor: "start" },
    { x: xOf(270), label: "12:00 PM", anchor: "middle" },
    { x: xOf(330), label: "1:00 PM", anchor: "middle" },
    { x: xOf(600), label: "5:30 PM", anchor: "end" },
  ];

  // Combine the repeating wave/tick geometry into single multi-subpath `d`
  // strings. These render as plain <path> elements (geometry lives in the `d`
  // attribute, no dynamic JSX children inside the <svg>), which is what keeps
  // them visible, see the note on the <svg> in the render below.
  const focusPath = sprints.map((s) => s.focusPath).join(" ");
  const restPath = sprints.map((s) => s.restPath).join(" ");
  const tickMarks = ticks.map((t) => `M ${t.x.toFixed(1)} 346 L ${t.x.toFixed(1)} 354`).join(" ");

  return {
    sprints,
    rows,
    ticks,
    focusPath,
    restPath,
    tickMarks,
    midY,
    lunchX1: xOf(270),
    lunchX2: xOf(330),
    lunchMidX: xOf(300),
    lunchLabelY: midY - 14,
  };
}

export default function SprintScheduleDay({
  firstCycleName = "Revenue Generation",
  showPeakNumbers = true,
  showAxisLabels = true,
} = {}) {
  const v = useMemo(buildSchedule, []);
  const rows =
    firstCycleName === "Revenue Generation"
      ? v.rows
      : v.rows.map((row, i) => (i === 0 ? { ...row, name: firstCycleName } : row));

  return (
    <div
      className="w-full rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-6 shadow-md sm:p-10 lg:p-14"
      data-testid="sprint-schedule-day"
    >
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-light)] pb-6 sm:flex-row sm:items-end sm:justify-between sm:pb-7">
        <div>
          <div className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--app-action)]">
            6 ultradian waves · 8 hours focus
          </div>
          <h2 className="mt-3 text-3xl font-normal leading-[1.15] tracking-tight text-[var(--ink)] sm:text-4xl lg:text-[2.75rem]">
            The 90-Minute Sprint Day
          </h2>
        </div>
        <div
          className="text-left text-[var(--text-secondary)] sm:text-right"
          style={{ fontFamily: MONO, fontSize: "0.8125rem", lineHeight: 1.7 }}
        >
          <div>7:30 AM to 5:30 PM</div>
          <div className="text-[var(--text-light)]">90m = 75m focus + 15m rest</div>
        </div>
      </div>

      {/* Legend */}
      <div
        className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-[var(--text-secondary)]"
        style={{ fontFamily: MONO, fontSize: "0.75rem", letterSpacing: "0.02em" }}
      >
        <div className="flex items-center gap-2">
          <span className="rounded-full" style={{ width: 24, height: 6, background: FOCUS_COLOR }} />
          75m FOCUS
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full" style={{ width: 24, height: 6, background: REST_COLOR }} />
          15m RECOVERY
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-[var(--border-light)]" style={{ width: 24, height: 6 }} />
          LUNCH
        </div>
        <div className="text-[var(--text-light)] sm:ml-auto">peak focus diminishes through the day ↓</div>
      </div>

      {/* Wave timeline */}
      <svg
        viewBox="0 0 1200 380"
        className="w-full h-auto mt-3"
        style={{ overflow: "visible" }}
        role="img"
        aria-label="The 90-Minute Sprint Day: six ultradian focus waves from 7:30 AM to 5:30 PM. Each 90-minute cycle is 75 minutes of focus plus 15 minutes of recovery, with peak focus diminishing through the day."
      >
        <line x1="60" y1={v.midY} x2="1140" y2={v.midY} stroke="var(--border-light)" strokeWidth="1.5" />

        <line
          x1={v.lunchX1}
          y1={v.midY}
          x2={v.lunchX2}
          y2={v.midY}
          stroke="var(--text-light)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray="1 11"
        />
        <text
          x={v.lunchMidX}
          y={v.lunchLabelY}
          textAnchor="middle"
          fontFamily={MONO}
          fontSize="11"
          letterSpacing="1.5"
          fill="var(--text-light)"
        >
          LUNCH
        </text>

        {/*
          The six focus crests and six recovery dips are each drawn as ONE
          multi-subpath <path>: the per-sprint segments are concatenated into a
          single `d` string in buildSchedule. This is deliberate, the geometry
          must live in the `d` attribute rather than in a `{...map}` expression
          *child* of the <svg>. (A dynamic JSX expression child inside an <svg>
          gets wrapped by the dev visual-edits instrumentation in a
          display:contents <span>, which is layout-neutral in HTML but
          non-rendering inside SVG, silently blanking the arcs in the preview.)
        */}
        <path d={v.focusPath} fill="none" stroke={FOCUS_COLOR} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        <path d={v.restPath} fill="none" stroke={REST_COLOR} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        {showPeakNumbers &&
          v.sprints.map((s) => (
            <text
              key={s.num}
              x={s.peakX}
              y={s.peakLabelY}
              textAnchor="middle"
              fontFamily="'Roboto', sans-serif"
              fontSize="15"
              fontWeight="500"
                fill="var(--text-secondary)"
            >
              {s.num}
            </text>
          ))}

        <line x1="60" y1="350" x2="1140" y2="350" stroke="var(--border-light)" strokeWidth="1.5" />
        <path d={v.tickMarks} fill="none" stroke="var(--text-light)" strokeWidth="1.5" />
        {showAxisLabels &&
          v.ticks.map((t, i) => (
            <text key={i} x={t.x} y="372" textAnchor={t.anchor} fontFamily={MONO} fontSize="12" fill="var(--text-secondary)">
              {t.label}
            </text>
          ))}
      </svg>

      {/* Detail rows */}
      <div className="mt-10 sm:mt-11 grid grid-cols-1 md:grid-cols-2 gap-x-14">
        {rows.map((s) => (
          <div key={s.label} className="flex gap-4 border-t border-[var(--border-light)] py-5">
            <div className="w-[22px] pt-1 text-[var(--text-light)]" style={{ fontFamily: MONO, fontSize: "0.75rem" }}>
              {s.label}
            </div>
            <div className="flex-1">
              <div className="flex items-baseline gap-3 flex-wrap">
                <div className="text-xl font-medium tracking-[-0.005em] text-[var(--ink)]">{s.name}</div>
                <div className="text-[var(--text-secondary)]" style={{ fontFamily: MONO, fontSize: "0.75rem" }}>
                  {s.range}
                </div>
                {s.key && (
                  <span className="text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-[var(--app-action)] bg-[var(--app-action-dim)] rounded-full px-2.5 py-[3px]">
                    Non-negotiable
                  </span>
                )}
              </div>
              <div className="mt-[7px] max-w-[48ch] text-sm leading-[1.6] text-[var(--text-secondary)]">{s.desc}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
