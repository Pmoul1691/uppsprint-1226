/**
 * Shared "What do you do?" options. Used by
 * and by the profile editor so the two surfaces never drift apart.
 *
 * `value` is what gets persisted to the user's `occupation` field and shown
 * on their profile + their tile inside live rooms. "Other" reveals a free-text
 * field in the prompt so the list never boxes anyone in.
 */
export const OCCUPATIONS = [
  { value: "Student", label: "Student", emoji: "🎓" },
  { value: "Entrepreneur / Founder", label: "Entrepreneur / Founder", emoji: "🚀" },
  { value: "Small business owner", label: "Small business owner", emoji: "🏪" },
  { value: "Mid-size business", label: "Mid-size business", emoji: "🏢" },
  { value: "Sales professional", label: "Sales professional", emoji: "💼" },
  { value: "Real estate agent", label: "Real estate agent", emoji: "🏠" },
  { value: "Freelancer / Solopreneur", label: "Freelancer / Solopreneur", emoji: "🧑‍💻" },
  { value: "Coach / Consultant", label: "Coach / Consultant", emoji: "🧭" },
  { value: "Creator / Writer", label: "Creator / Writer", emoji: "✍️" },
  { value: "Developer / Engineer", label: "Developer / Engineer", emoji: "👨‍💻" },
  { value: "Designer", label: "Designer", emoji: "🎨" },
  { value: "Marketer", label: "Marketer", emoji: "📈" },
  { value: "Virtual nomad / Remote", label: "Virtual nomad / Remote", emoji: "🌍" },
  { value: "Other", label: "Other", emoji: "✨" },
];
