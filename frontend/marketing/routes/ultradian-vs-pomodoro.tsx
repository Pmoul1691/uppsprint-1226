import ComparisonPage from "@/components/ComparisonPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/ultradian-vs-pomodoro");
}

export default function UltradianVsPomodoroRoute() {
  return <ComparisonPage slug="ultradian-vs-pomodoro" />;
}
