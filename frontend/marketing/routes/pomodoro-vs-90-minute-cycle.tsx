import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/pomodoro-vs-90-minute-cycle");
}

export default function PomodoroVs90MinuteCycleRoute() {
  return <SeoLandingPage slug="pomodoro-vs-90-minute-cycle" />;
}
