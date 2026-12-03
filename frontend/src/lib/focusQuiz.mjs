// A transparent self-report exercise, not a validated psychometric assessment.
export const QUIZ_SEEN_KEY = "upsprint-focus-quiz-seen-v1";
export const QUIZ_ANSWERS_KEY = "upsprint-focus-quiz-answers-v1";
export const QUIZ_VERSION = 1;

const frequencyOptions = [
  { value: 0, label: "Almost never" },
  { value: 25, label: "Rarely" },
  { value: 50, label: "Sometimes" },
  { value: 75, label: "Often" },
  { value: 100, label: "Almost always" },
];

export const QUIZ_QUESTIONS = [
  { id: "clarity", kind: "focus", prompt: "How often do you start work knowing your most important Commitment?", hint: "Think about a typical week, not your best day.", options: frequencyOptions },
  { id: "protectedTime", kind: "focus", prompt: "How often do you protect time to work on one thing without switching?", hint: "A short stretch counts. It doesn't have to last all morning.", options: frequencyOptions },
  { id: "distractions", kind: "focus", prompt: "How often do you put notifications and other distractions aside during focused work?", hint: "Include email, messages, and checking your phone.", options: frequencyOptions },
  { id: "recovery", kind: "focus", prompt: "How often do you take a deliberate break before returning to demanding work?", hint: "Think of a pause to move, rest, or step away from the screen.", options: frequencyOptions },
  {
    id: "wake", kind: "rhythm", prompt: "Without an alarm or other obligations, when would you naturally wake up?",
    hint: "Choose what feels natural when you've had enough sleep.",
    options: [{ value: "early", label: "Before 7 am" }, { value: "afternoon", label: "7 to 9 am" }, { value: "evening", label: "After 9 am" }],
  },
  {
    id: "sleep", kind: "rhythm", prompt: "Without an early start the next day, when would you naturally feel ready to sleep?",
    options: [{ value: "early", label: "Before 10 pm" }, { value: "afternoon", label: "10 pm to midnight" }, { value: "evening", label: "After midnight" }],
  },
  {
    id: "sharpest", kind: "rhythm", prompt: "When does demanding work usually feel easiest?",
    options: [{ value: "early", label: "In the morning" }, { value: "afternoon", label: "Around midday or early afternoon" }, { value: "evening", label: "Late afternoon or evening" }],
  },
  {
    id: "incomeShare", kind: "income", prompt: "About what percentage of your workday goes toward work that directly earns money or brings in business?",
    hint: "For example, delivering paid work, following up with potential clients, or making sales. This doesn't change your focus score or chronotype.",
  },
  {
    id: "availableStart", kind: "availability", prompt: "Can you choose when your eight-hour workday starts?",
    hint: "Your natural rhythm and your real schedule don't have to match.",
  },
];

export const RHYTHMS = {
  early: { label: "Morning type", startMinute: 480, peakStart: 420, peakEnd: 720, description: "Your answers lean toward earlier sleep, waking, or demanding work. Mornings may be a useful place to protect your most important Commitment." },
  afternoon: { label: "Middle type", startMinute: 540, peakStart: 750, peakEnd: 885, description: "Your answers suggest a rhythm between early mornings and late evenings. Midday or early afternoon may be a useful place to protect demanding work." },
  evening: { label: "Evening type", startMinute: 660, peakStart: 900, peakEnd: 1200, description: "Your answers lean toward later sleep, waking, or demanding work. Later hours may be a useful place to protect your most important Commitment." },
};

export function isAnswerComplete(question, answers) {
  const value = answers?.[question.id];
  if (question.kind === "income") {
    return value === "not_sure" || value === "not_relevant" ||
      (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100);
  }
  if (question.kind === "availability") {
    return value === "flexible" || (typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value));
  }
  return question.options.some(option => option.value === value);
}

export function formatQuizTime(minutes) {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  const hour = Math.floor(normalized / 60);
  const minute = normalized % 60;
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""} ${hour < 12 ? "am" : "pm"}`;
}

export function getFocusQuizResult(answers) {
  if (!QUIZ_QUESTIONS.every(question => isAnswerComplete(question, answers))) {
    throw new Error("Answer each question to see your results.");
  }
  const focusQuestions = QUIZ_QUESTIONS.filter(question => question.kind === "focus");
  const focusScore = Math.round(focusQuestions.reduce((sum, question) => sum + answers[question.id], 0) / focusQuestions.length);
  const votes = { early: 0, afternoon: 0, evening: 0 };
  QUIZ_QUESTIONS.filter(question => question.kind === "rhythm").forEach(question => { votes[answers[question.id]] += 1; });
  const winner = Object.keys(votes).find(key => votes[key] >= 2);
  const chronotype = winner || "afternoon";
  const mixedRhythm = !winner;
  const rhythm = RHYTHMS[chronotype];
  const startMinute = answers.availableStart === "flexible" ? rhythm.startMinute :
    Number(answers.availableStart.slice(0, 2)) * 60 + Number(answers.availableStart.slice(3));
  const endMinute = startMinute + 480;
  const focusOffsets = [30, 120, 240, 330];
  const strengths = focusOffsets.map((offset, index) => {
    const midpoint = (startMinute + offset + 37.5) % 1440;
    const distance = midpoint < rhythm.peakStart ? rhythm.peakStart - midpoint :
      midpoint > rhythm.peakEnd ? midpoint - rhythm.peakEnd : 0;
    return { index, strength: Math.max(0, 120 - distance) };
  });
  const preferred = strengths.filter(slot => slot.strength > 0)
    .sort((a, b) => b.strength - a.strength || a.index - b.index).slice(0, 2).map(slot => slot.index);
  // Put the main Commitment in a suggested demanding-work slot, not
  // automatically in Sprint 1. Fixed schedules still receive four useful roles.
  const slotOrder = [...preferred, ...focusOffsets.map((_, index) => index).filter(index => !preferred.includes(index))];
  const sprintRoles = [
    {
      purpose: "Move your main Commitment forward",
      steps: [
        "Choose one concrete result, such as a draft, a decision, or a finished piece of work.",
        "Put messages aside and work on that result without switching.",
        "Note what you finished and the next step before you pause.",
      ],
    },
    {
      purpose: "Finish a meaningful next step",
      steps: [
        "Continue your main Commitment or choose the next important one.",
        "Build, write, solve, or review one defined piece of work.",
        "Save your progress and leave a clear place to restart.",
      ],
    },
    {
      purpose: "Calls, messages, and follow-through",
      steps: [
        "Gather the calls or messages you need to send.",
        "Work through that queue without checking unrelated channels.",
        "Record any next Commitment before you stop.",
      ],
    },
    {
      purpose: "Finish smaller Commitments",
      steps: [
        "Choose one manageable result, such as an update or a review.",
        "Finish it before opening the next item.",
        "Leave a clear next step for anything unfinished.",
      ],
    },
  ];
  const recoveryDescriptions = [
    "Stand up, get water, and look away from screens.",
    "Take a short walk or stretch. Give work messages a break too.",
    "Rest your eyes and move away from your workspace.",
    "Step away before wrap-up. Give yourself a real pause.",
  ];
  const blocks = [
    { id: "prepare", title: "Choose your Commitment", offset: 0, duration: 30, description: "Choose what you want to move forward and prepare what you need." },
    ...focusOffsets.map((offset, index) => ({
      id: `sprint-${index + 1}`, title: `Sprint ${index + 1}`, offset, duration: 90,
      focusMinutes: 75, recoveryMinutes: 15, preferred: preferred.includes(index),
      ...sprintRoles[slotOrder.indexOf(index)],
      focusEndMinute: startMinute + offset + 75,
      recoveryStartMinute: startMinute + offset + 75,
      recoveryEndMinute: startMinute + offset + 90,
      recoveryDescription: recoveryDescriptions[index],
      description: preferred.includes(index) ? "Try a demanding or high-value Commitment here." : "Use this for follow-through, planned calls, or a lighter Commitment.",
    })),
    { id: "lunch", title: "Lunch / longer break", offset: 210, duration: 30, description: "Step away from work. Adjust this break to fit your day." },
    { id: "wrap", title: "Admin, buffer, and wrap-up", offset: 420, duration: 60, description: "Close loose ends, note what moved forward, and choose tomorrow's first Commitment. Save your work and stop at the finish time." },
  ].sort((a, b) => a.offset - b.offset).map(block => ({
    ...block, start: formatQuizTime(startMinute + block.offset), end: formatQuizTime(startMinute + block.offset + block.duration),
    startMinute: startMinute + block.offset, endMinute: startMinute + block.offset + block.duration,
  }));
  const hasIncomeEstimate = typeof answers.incomeShare === "number";
  return {
    focusScore, focusLabel: focusScore >= 75 ? "Strong focus habits" : focusScore >= 50 ? "Some useful habits in place" : "A starting point you can build on",
    chronotype, chronotypeLabel: rhythm.label, mixedRhythm,
    chronotypeDescription: mixedRhythm ? "Your answers point in different directions. A middle rhythm is a starting point to test, not a firm classification." : rhythm.description,
    workWindow: { start: formatQuizTime(startMinute), end: formatQuizTime(endMinute), nextDay: endMinute >= 1440, startMinute, endMinute },
    naturalWindow: { start: formatQuizTime(rhythm.startMinute), end: formatQuizTime(rhythm.startMinute + 480) },
    constrained: answers.availableStart !== "flexible",
    blocks,
    incomeShare: hasIncomeEstimate ? answers.incomeShare : null,
    incomeHours: hasIncomeEstimate ? Math.round(answers.incomeShare * 8 / 100 * 10) / 10 : null,
    incomeSuggestion: answers.incomeShare === "not_relevant" ? "Use a protected Sprint for the Commitment that matters most to you." :
      "If income-related work is a priority, choose one concrete Commitment for a protected Sprint. The percentage is your estimate, not a measure of your productivity.",
    scoringExplanation: "Your focus score is the equally weighted average of four self-reported habits: choosing a Commitment, protecting single-focus time, reducing distractions, and taking deliberate breaks. Income and working hours do not affect the score. Chronotype is estimated separately from your three timing preferences. This short quiz is not a validated assessment or a medical diagnosis.",
  };
}