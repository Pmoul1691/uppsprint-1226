import ComparisonPage from "@/components/ComparisonPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/ultradia-vs-focusmate");
}

export default function UltradiaVsFocusmateRoute() {
  return <ComparisonPage slug="ultradia-vs-focusmate" />;
}
