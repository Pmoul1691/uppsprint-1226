/**
 * Shared "What industry are you in?" options. Used by the first-login prompt
 * (second step, after occupation) and persisted to the user's `industry`
 * field. The industry feeds the in-app "My Plan" calculator so it can tailor
 * the conversion model to the user's field.
 *
 * `value` is what gets persisted. "Other" reveals a free-text field so the
 * list never boxes anyone in.
 */
export const INDUSTRIES = [
  { value: "Real Estate", label: "Real Estate", emoji: "🏠" },
  { value: "Technology / Software", label: "Technology / Software", emoji: "💻" },
  { value: "Sales", label: "Sales", emoji: "💼" },
  { value: "Finance / Insurance", label: "Finance / Insurance", emoji: "📊" },
  { value: "Healthcare / Wellness", label: "Healthcare / Wellness", emoji: "🩺" },
  { value: "Education", label: "Education", emoji: "🎓" },
  { value: "Marketing / Advertising", label: "Marketing / Advertising", emoji: "📣" },
  { value: "Consulting / Professional Services", label: "Consulting / Pro Services", emoji: "🧭" },
  { value: "E-commerce / Retail", label: "E-commerce / Retail", emoji: "🛍️" },
  { value: "Construction / Trades", label: "Construction / Trades", emoji: "🛠️" },
  { value: "Creative / Media", label: "Creative / Media", emoji: "🎬" },
  { value: "Hospitality / Food", label: "Hospitality / Food", emoji: "🍽️" },
  { value: "Nonprofit", label: "Nonprofit", emoji: "🤝" },
  { value: "Other", label: "Other", emoji: "✨" },
];
