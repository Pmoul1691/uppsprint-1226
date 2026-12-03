/*
 * Regenerate backend/static/sprint-day-capture.html — a self-contained, frozen
 * render of frontend/src/components/SprintScheduleDay.jsx (the "90-Minute Sprint
 * Day" schedule), used to produce the /sprint-day.png marketing-email asset.
 *
 * Usage (from repo root):
 *   node backend/static/build_sprint_day_capture.js
 *
 * The buildSchedule() logic below is a verbatim port of the component's so the
 * SVG wave paths stay pixel-accurate. If SprintScheduleDay.jsx changes, update
 * this file in lockstep, re-run it, then re-capture the PNG (generate_preview).
 */
const fs = require("fs");
const path = require("path");

const FOCUS_COLOR = "#EA4335";
const REST_COLOR = "#0F9D58";
const MONO = "'Roboto Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

const CYCLES = [
  { name: "Revenue Generation", key: true, desc: "New outreach, warm-lead follow-up, the relationships that make money. First work of the day — before the phone, before the inbox." },
  { name: "Creative & Strategic", key: false, desc: "One defined output: a piece of content, a proposal, a strategy memo. Your second peak cognitive window of the morning." },
  { name: "Revenue Rhythm", key: true, desc: "Pipeline movement, CRM review, three personal touches with existing relationships — the hour that compounds into more wealth than any other." },
  { name: "Administrative", key: false, desc: "Email, operations, systems work. Transactional — admin runs fine on tired attention, so it lives after lunch when capacity has drawn down." },
  { name: "Field & Development", key: false, desc: "Client meetings, market research, professional development. What you have left in the tank goes here." },
  { name: "Close Loops", key: false, desc: "Close out the day's open loops, run the intention ritual for tomorrow, and log your sprints. Clarity, not fire." },
];

// Total window per sprint (focus + 15 recovery): S1 90, S2 90, S3 60, S4 90,
// S5 60, S6 60. A 30-min lunch sits between S3 and S4. Day = 8:00am to 4:00pm.
const DURATIONS = [90, 90, 60, 90, 60, 60];
const RECOVERY = 15;
const LUNCH_MIN = 30;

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
  const totalMin = 480; // 8:00am to 4:00pm
  const midY = 260;
  const xOf = (m) => X0 + (m / totalMin) * (X1 - X0);

  const dayStart = 8 * 60; // 08:00
  // Diagram-space offsets (from 0) and real wall-clock starts. A 30-min lunch
  // is inserted after sprint 3 (index 2).
  const offsets = [];
  const realStarts = [];
  let off = 0;
  let r = dayStart;
  for (let i = 0; i < 6; i++) {
    offsets.push(off);
    realStarts.push(r);
    off += DURATIONS[i];
    r += DURATIONS[i];
    if (i === 2) { off += LUNCH_MIN; r += LUNCH_MIN; }
  }

  const ampStart = 150;
  const decay = 0.14;

  const pathOf = (pts) =>
    "M " + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L ");

  // Symmetric crest scaled to each sprint's own window length.
  const yAt = (t, dur, amp) => midY - Math.sin(Math.PI * (t / dur)) * amp;

  const sprints = offsets.map((o, i) => {
    const amp = ampStart * (1 - decay * i);
    const dur = DURATIONS[i];
    const focus = dur - RECOVERY;
    const fPts = [];
    for (let t = 0; t <= focus; t += 1.5) fPts.push([xOf(o + t), yAt(t, dur, amp)]);
    const rPts = [];
    for (let t = focus; t <= dur; t += 0.75) rPts.push([xOf(o + t), yAt(t, dur, amp)]);
    return {
      num: i + 1,
      focusPath: pathOf(fPts),
      restPath: pathOf(rPts),
      peakX: xOf(o + focus / 2),
      peakLabelY: midY - amp - 14,
    };
  });

  const rows = offsets.map((o, i) => ({
    label: String(i + 1).padStart(2, "0"),
    name: CYCLES[i].name,
    desc: CYCLES[i].desc,
    key: CYCLES[i].key,
    range: `${fmt(realStarts[i])} – ${fmt(realStarts[i] + DURATIONS[i])}`,
  }));

  // Lunch occupies diagram offsets 240–270 (after sprint 3, before sprint 4).
  const lunchStart = DURATIONS[0] + DURATIONS[1] + DURATIONS[2]; // 240
  const lunchEnd = lunchStart + LUNCH_MIN; // 270

  const ticks = [
    { x: xOf(0), label: "8:00 AM", anchor: "start" },
    { x: xOf(lunchStart), label: "12:00 PM", anchor: "middle" },
    { x: xOf(lunchEnd), label: "12:30 PM", anchor: "middle" },
    { x: xOf(totalMin), label: "4:00 PM", anchor: "end" },
  ];

  return {
    sprints,
    rows,
    ticks,
    midY,
    lunchX1: xOf(lunchStart),
    lunchX2: xOf(lunchEnd),
    lunchMidX: xOf((lunchStart + lunchEnd) / 2),
    lunchLabelY: midY - 14,
  };
}

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const v = buildSchedule();

const sprintsSvg = v.sprints
  .map(
    (s) => `      <g>
        <path d="${s.focusPath}" fill="none" stroke="${FOCUS_COLOR}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />
        <path d="${s.restPath}" fill="none" stroke="${REST_COLOR}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
        <text x="${s.peakX.toFixed(1)}" y="${s.peakLabelY.toFixed(1)}" text-anchor="middle" font-family="'Roboto', sans-serif" font-size="15" font-weight="500" fill="#5F6368">${s.num}</text>
      </g>`
  )
  .join("\n");

const ticksSvg = v.ticks
  .map(
    (t) => `      <g>
        <line x1="${t.x.toFixed(1)}" y1="346" x2="${t.x.toFixed(1)}" y2="354" stroke="#9AA0A6" stroke-width="1.5" />
        <text x="${t.x.toFixed(1)}" y="372" text-anchor="${t.anchor}" font-family=${JSON.stringify(MONO)} font-size="12" fill="#5F6368">${esc(t.label)}</text>
      </g>`
  )
  .join("\n");

const rowsHtml = v.rows
  .map(
    (s) => `        <div class="flex gap-4 py-5 border-t border-[#E8EAED]">
          <div class="pt-1 w-[22px] text-[#9AA0A6]" style="font-family:${MONO};font-size:0.75rem;">${s.label}</div>
          <div class="flex-1">
            <div class="flex items-baseline gap-3 flex-wrap">
              <div class="text-xl font-medium tracking-[-0.005em] text-[#202124]">${esc(s.name)}</div>
              <div class="text-[#5F6368]" style="font-family:${MONO};font-size:0.75rem;">${esc(s.range)}</div>
              ${s.key ? `<span class="text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-[#1A73E8] bg-[#E8F0FE] rounded-full px-2.5 py-[3px]">Non-negotiable</span>` : ""}
            </div>
            <div class="text-sm text-[#5F6368] mt-[7px] leading-[1.6] max-w-[48ch]">${esc(s.desc)}</div>
          </div>
        </div>`
  )
  .join("\n");

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=1300">
  <title>Upsprint — The Ultradian Sprint Day</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600&family=Roboto+Mono:wght@400;500&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; }
    /* zoom is capture-only: shrinks the (near-square) card so the full schedule
       fits inside the screenshot tool's 1280x720 viewport in one shot. */
    body { font-family: 'Roboto', system-ui, -apple-system, sans-serif; background: #ffffff; margin: 0; padding: 20px; zoom: 0.66; }
  </style>
</head>
<body>
  <div style="width:1180px;margin:0 auto;">
    <div class="w-full rounded-3xl bg-white border border-[#DADCE0] p-6 sm:p-10 lg:p-14 shadow-[0_1px_3px_rgba(60,64,67,0.10),0_4px_14px_rgba(60,64,67,0.06)]" data-testid="sprint-schedule-day">

      <!-- Header -->
      <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between pb-6 sm:pb-7 border-b border-[#DADCE0]">
        <div>
          <div class="text-xs font-medium uppercase tracking-[0.08em] text-[#1A73E8]">6 ultradian sprints · 6 hours focus</div>
          <h2 class="mt-3 text-3xl sm:text-4xl lg:text-[2.75rem] font-normal tracking-tight leading-[1.15] text-[#202124]">The Ultradian Sprint Day</h2>
        </div>
        <div class="text-left sm:text-right text-[#5F6368]" style="font-family:${MONO};font-size:0.8125rem;line-height:1.7;">
          <div>8:00 AM — 4:00 PM</div>
          <div class="text-[#9AA0A6]">each sprint = focus + 15m recovery</div>
        </div>
      </div>

      <!-- Legend -->
      <div class="flex flex-wrap items-center gap-x-6 gap-y-2 mt-8 text-[#5F6368]" style="font-family:${MONO};font-size:0.75rem;letter-spacing:0.02em;">
        <div class="flex items-center gap-2"><span class="rounded-full" style="width:24px;height:6px;background:${FOCUS_COLOR};"></span>FOCUS</div>
        <div class="flex items-center gap-2"><span class="rounded-full" style="width:24px;height:6px;background:${REST_COLOR};"></span>15m RECOVERY</div>
        <div class="flex items-center gap-2"><span class="rounded-full" style="width:24px;height:6px;background:#BDC1C6;"></span>LUNCH</div>
        <div class="text-[#9AA0A6] sm:ml-auto">peak focus diminishes through the day ↓</div>
      </div>

      <!-- Wave timeline -->
      <svg viewBox="0 0 1200 380" class="w-full h-auto mt-3" style="overflow:visible;">
        <line x1="60" y1="${v.midY}" x2="1140" y2="${v.midY}" stroke="#E8EAED" stroke-width="1.5" />
        <line x1="${v.lunchX1.toFixed(1)}" y1="${v.midY}" x2="${v.lunchX2.toFixed(1)}" y2="${v.midY}" stroke="#BDC1C6" stroke-width="6" stroke-linecap="round" stroke-dasharray="1 11" />
        <text x="${v.lunchMidX.toFixed(1)}" y="${v.lunchLabelY.toFixed(1)}" text-anchor="middle" font-family=${JSON.stringify(MONO)} font-size="11" letter-spacing="1.5" fill="#9AA0A6">LUNCH</text>
${sprintsSvg}
        <line x1="60" y1="350" x2="1140" y2="350" stroke="#DADCE0" stroke-width="1.5" />
${ticksSvg}
      </svg>

      <!-- Detail rows -->
      <div class="mt-10 sm:mt-11 grid grid-cols-1 md:grid-cols-2 gap-x-14">
${rowsHtml}
      </div>

    </div>
  </div>
</body>
</html>
`;

const out = path.join(__dirname, "sprint-day-capture.html");
fs.writeFileSync(out, html, "utf-8");
console.log(`Wrote ${out} (${html.length} bytes)`);
